import { Router } from 'express';
import { aiController } from './ai.controller';
import { historyController } from './history.controller';
import { protect } from '../../middleware/auth.middleware';
import { imageUpload } from '../../middleware/upload.middleware';
import { aiLimiter } from '../../middleware/rateLimit.middleware';

export const aiRouter = Router();

aiRouter.use(protect);

// Single image upload with the key "image" (optional when the profile photo is used)
aiRouter.post('/try-on', aiLimiter, imageUpload.single('image'), aiController.tryOn);
aiRouter.get('/try-on/:jobId', aiController.getTryOnStatus);

// Try-on history
aiRouter.get('/history', historyController.getHistory);
aiRouter.delete('/history/:id', historyController.deleteHistoryItem);

export default aiRouter;
