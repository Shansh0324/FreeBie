import { Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse';
import { ApiError } from '../../utils/ApiError';
import { asyncHandler } from '../../utils/asyncHandler';
import { assertObjectId, parsePagination } from '../../utils/query';
import { IAuthenticatedRequest } from '../auth/auth.types';
import { VirtualTryOn } from '../../models/VirtualTryOn';
import { cloudinaryService } from '../upload/cloudinary.service';

// Finished try-ons only (older records have no status and count as completed)
const FINISHED = { status: { $nin: ['pending', 'processing', 'failed'] } };

export class HistoryController {
  getHistory = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const { page, limit, skip } = parsePagination(req.query, 20, 50);
    const filter = { userId: req.userId, ...FINISHED };

    const [history, total] = await Promise.all([
      VirtualTryOn.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('productId', 'productId title slug thumbnail finalPrice price')
        .lean(),
      VirtualTryOn.countDocuments(filter),
    ]);

    res.status(200).json(
      new ApiResponse(
        200,
        { history, pagination: { page, limit, total, hasNextPage: page * limit < total } },
        'Try-on history fetched successfully.'
      )
    );
  });

  deleteHistoryItem = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    assertObjectId(req.params.id, 'try-on id');
    const item = await VirtualTryOn.findOneAndDelete({ _id: req.params.id, userId: req.userId }).lean();
    if (!item) throw new ApiError(404, 'Try-on not found.');
    if (item.generatedImagePublicId) await cloudinaryService.deleteImage(item.generatedImagePublicId);
    res.status(200).json(new ApiResponse(200, null, 'Try-on deleted.'));
  });
}

export const historyController = new HistoryController();
export default historyController;
