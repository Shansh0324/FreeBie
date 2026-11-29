import { Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { aiService, detectGarmentType } from './ai.service';
import { ApiResponse } from '../../utils/ApiResponse';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiError } from '../../utils/ApiError';
import { IAuthenticatedRequest } from '../auth/auth.types';
import { productImageDownloaderService } from '../upload/image-downloader.service';
import { cloudinaryService } from '../upload/cloudinary.service';
import { VirtualTryOn, IVirtualTryOnDocument } from '../../models/VirtualTryOn';
import { User } from '../../models/User';
import { Product } from '../../models/Product';
import { notificationService } from '../notification/notification.service';

// A job still pending/processing after this long was interrupted (e.g. server restart)
const STALE_JOB_MS = 10 * 60 * 1000;

const toJobResponse = (job: IVirtualTryOnDocument) => ({
  jobId: job._id,
  status: job.status,
  progressMessage: job.progressMessage,
  provider: job.provider,
  error: job.error,
  resultUrl: job.generatedImageUrl || null,
  historyId: job._id,
});

export class AiController {
  /**
   * Starts a try-on job and responds immediately with its id.
   * Generation on the free Hugging Face Spaces can take minutes, so the app polls getTryOnStatus.
   */
  tryOn = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    let file = req.file;

    // 1. Get product information
    const { productId, garmentUrl } = req.body;
    if (!productId || !garmentUrl) {
      throw new ApiError(400, 'Product ID and garment image URL are required.');
    }

    // The app sends either the catalogue productId (e.g. "OVR_011") or the MongoDB _id
    let productDoc = await Product.findOne({ productId });
    if (!productDoc && isValidObjectId(productId)) {
      productDoc = await Product.findById(productId);
    }
    if (!productDoc) {
      throw new ApiError(404, 'Product not found.');
    }

    // 2. Resolve User Profile Image if req.file is not provided
    if (!file) {
      const user = await User.findById(req.userId);
      if (!user || !user.profileImageUrl) {
        throw new ApiError(400, 'Please upload an image or set a profile image first.');
      }

      console.log('[AiController] No file uploaded, downloading user profile image...');
      const buffer = await productImageDownloaderService.downloadImage(user.profileImageUrl);

      file = {
        fieldname: 'image',
        originalname: 'profile-image.jpg',
        encoding: '7bit',
        mimetype: 'image/jpeg',
        size: buffer.length,
        buffer: buffer,
        destination: '',
        filename: 'profile-image.jpg',
        path: '',
        stream: null as any
      };
    }

    // 3. Create the job record and hand off to the background runner
    const job = await VirtualTryOn.create({
      userId: req.userId,
      productId: productDoc._id,
      status: 'pending',
      progressMessage: 'Starting try-on...',
    });

    const doc: any = productDoc;
    const garmentType = detectGarmentType(doc.category, doc.styleType, doc.title);
    const garmentDescription = doc.title || 'clothing';

    // Only fetch images that belong to this product, never an arbitrary client-supplied URL
    const productImages: string[] = [doc.thumbnail, ...(doc.images || [])].filter(Boolean);
    const safeGarmentUrl = productImages.includes(garmentUrl) ? garmentUrl : doc.thumbnail;

    void this.processTryOnJob(job._id.toString(), req.userId!, doc.productId, garmentDescription, file, safeGarmentUrl, garmentType);

    res.status(202).json(new ApiResponse(202, toJobResponse(job), 'Try-on started.'));
  });

  getTryOnStatus = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const { jobId } = req.params;
    if (!isValidObjectId(jobId)) {
      throw new ApiError(400, 'Invalid try-on job id.');
    }

    const job = await VirtualTryOn.findOne({ _id: jobId, userId: req.userId });
    if (!job) {
      throw new ApiError(404, 'Try-on job not found.');
    }

    const isRunning = job.status === 'pending' || job.status === 'processing';
    if (isRunning && Date.now() - job.updatedAt.getTime() > STALE_JOB_MS) {
      job.status = 'failed';
      job.error = 'The try-on was interrupted. Please try again.';
      await job.save();
    }

    res.status(200).json(new ApiResponse(200, toJobResponse(job), 'Try-on status fetched.'));
  });

  private async processTryOnJob(
    jobId: string,
    userId: string,
    catalogueProductId: string,
    garmentDescription: string,
    file: Express.Multer.File,
    garmentUrl: string,
    garmentType: ReturnType<typeof detectGarmentType>
  ): Promise<void> {
    let lastMessage = '';
    const setProgress = (message: string, provider: string) => {
      if (message === lastMessage) return;
      lastMessage = message;
      // The status filter stops a late progress write from overwriting the final result
      VirtualTryOn.updateOne(
        { _id: jobId, status: { $in: ['pending', 'processing'] } },
        { status: 'processing', progressMessage: message, provider }
      ).catch((err) => console.warn('[AiController] Failed to save try-on progress:', err));
    };

    try {
      await VirtualTryOn.updateOne({ _id: jobId }, { status: 'processing', progressMessage: 'Preparing images...' });

      const { imageUrl, provider } = await aiService.generateTryOn(file, garmentUrl, {
        garmentDescription,
        garmentType,
        onProgress: setProgress,
      });

      // Gradio result URLs are temporary, so persist to Cloudinary when it's configured
      let finalImageUrl = imageUrl;
      let publicId = '';

      const isCloudinaryConfigured =
        process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_CLOUD_NAME !== 'your_cloud_name' &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_KEY !== 'your_api_key';

      if (isCloudinaryConfigured) {
        try {
          setProgress('Saving your look...', provider);
          const generatedImageBuffer = await productImageDownloaderService.downloadImage(imageUrl);
          const uploadResult = await cloudinaryService.uploadImage(generatedImageBuffer, 'freebie/try-ons');
          finalImageUrl = uploadResult.url;
          publicId = uploadResult.publicId;
          productImageDownloaderService.cleanup(generatedImageBuffer);
        } catch (cloudErr) {
          console.warn('[AiController] Cloudinary upload failed, falling back to direct URL:', cloudErr);
        }
      }

      await VirtualTryOn.updateOne(
        { _id: jobId },
        {
          status: 'completed',
          progressMessage: 'Done',
          provider,
          generatedImageUrl: finalImageUrl,
          generatedImagePublicId: publicId,
        }
      );
      console.log(`[AiController] Try-on job ${jobId} completed via ${provider}`);
      await notificationService.notify(userId, {
        type: 'try_on',
        title: 'Your try-on is ready',
        body: `See how ${garmentDescription} looks on you.`,
        data: { productId: catalogueProductId, jobId },
      });
    } catch (error: any) {
      console.error(`[AiController] Try-on job ${jobId} failed:`, error);
      await VirtualTryOn.updateOne(
        { _id: jobId },
        {
          status: 'failed',
          progressMessage: 'Failed',
          error: error instanceof ApiError ? error.message : 'Failed to generate AI Try-On. Please try again later.',
        }
      ).catch(() => undefined);
      await notificationService.notify(userId, {
        type: 'try_on',
        title: "Try-on didn't finish",
        body: `We couldn't create your look for ${garmentDescription}. Please try again.`,
        data: { productId: catalogueProductId, jobId },
      });
    } finally {
      productImageDownloaderService.cleanup(file.buffer);
    }
  }
}

export const aiController = new AiController();
export default aiController;
