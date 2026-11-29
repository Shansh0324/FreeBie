import { Router } from 'express';
import { ChatController } from '../controllers/chat.controller';
import { protect } from '../middleware/auth.middleware';
import { imageUpload } from '../middleware/upload.middleware';
import { aiLimiter } from '../middleware/rateLimit.middleware';

const router = Router();

// Every chat route is per-user: conversations, skin tone and measurement profiles
router.use(protect);

router.post('/session/start', ChatController.startNewConversation);
router.post('/conversation/new', ChatController.startNewConversation); // Alias

// These call paid LLM / image analysis APIs, so they share a tighter limit
router.post('/message', aiLimiter, ChatController.sendMessage);
router.post('/message/image-analysis', aiLimiter, imageUpload.single('image'), ChatController.sendImageMessage);
router.post('/message/stream', aiLimiter, ChatController.streamMessage);
router.post('/message/measurement-callback-stream', aiLimiter, ChatController.measurementCallbackStream);

router.get('/session/:id/history', ChatController.getConversation);
router.put('/message/:message_id/feedback', ChatController.updateFeedback);
router.get('/conversations', ChatController.getConversations);
router.get('/conversation/:id', ChatController.getConversation);
router.delete('/conversation/:id', ChatController.deleteConversation);

router.post('/product/click', ChatController.trackProductInteraction);
router.post('/product/save', ChatController.trackProductInteraction);

// Avatar profile persistence (older app builds; new builds use /profile/avatar)
router.post('/profile/avatar', ChatController.saveAvatarProfile);
router.get('/profile/avatar', ChatController.getAvatarProfile);

export default router;
