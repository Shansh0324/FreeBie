import multer from 'multer';
import { ApiError } from '../utils/ApiError';

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/**
 * Single-image upload kept in memory (images are streamed on to Cloudinary or the AI services).
 * Rejects non-image files and anything over 10MB with a 400.
 */
export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (ALLOWED_IMAGE_TYPES.includes(file.mimetype.toLowerCase())) {
      callback(null, true);
    } else {
      callback(new ApiError(400, 'Please upload a JPG, PNG, WEBP or HEIC image.'));
    }
  },
});

export default imageUpload;
