import { Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { ChatConversation } from '../models/ChatConversation';
import { ChatMessage } from '../models/ChatMessage';
import { ChatAttachment } from '../models/ChatAttachment';
import { ProductInteraction } from '../models/ProductInteraction';
import { AIProviderService } from '../services/aiProvider.service';
import { ChatMemoryService } from '../services/chatMemory.service';
import { SkinToneAnalysis } from '../models/SkinToneAnalysis';
import { UserProfile } from '../models/UserProfile';
import { FashionRecommendation } from '../models/FashionRecommendation';
import { chatEvents, CHAT_EVENTS, ImageUploadPayload } from '../events/chat.events';
import { IAuthenticatedRequest } from '../modules/auth/auth.types';
import { escapeRegex } from '../utils/query';
import { profileService } from '../modules/profile/profile.service';

const ANALYSIS_WAIT_MS = 30000;
const MAX_MESSAGE_LENGTH = 4000;
const FEEDBACK_VALUES = ['like', 'dislike', null];
const INTERACTION_TYPES = ['viewed', 'clicked', 'saved', 'rejected'];

const badRequest = (res: Response, message: string) => res.status(400).json({ success: false, message });
const notFound = (res: Response, message = 'Conversation not found.') => res.status(404).json({ success: false, message });

/**
 * Opens a Server-Sent Events stream and returns helpers that stop writing once the client
 * has disconnected (closing the chat screen mid-answer must not throw on the server).
 */
const openEventStream = (req: IAuthenticatedRequest, res: Response) => {
  let closed = false;
  req.on('close', () => {
    closed = true;
  });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  return {
    send: (payload: unknown) => {
      if (!closed) res.write(`data: ${JSON.stringify(payload)}\n\n`);
    },
    end: () => {
      if (!closed) res.end();
    },
  };
};

const streamAiReply = async (
  stream: ReturnType<typeof openEventStream>,
  prompt: string,
  history: any[],
  analysisContext: any
) =>
  AIProviderService.generateResponseStream(
    prompt,
    history,
    (chunk) => stream.send({ text: chunk }),
    (recommendations) => stream.send({ recommendations }),
    (toolName) => stream.send({ tool: toolName }),
    analysisContext
  );

const saveBotMessage = async (conversationId: string, aiResponse: { text: string; provider: string; recommendations?: unknown }) => {
  const botMessage = new ChatMessage({
    conversation_id: conversationId,
    role: 'model',
    content: aiResponse.text,
    metadata: { provider: aiResponse.provider, recommendations: aiResponse.recommendations },
  });
  botMessage.markModified('metadata');
  await botMessage.save();
  return botMessage;
};

/**
 * Waits for the background skin tone analysis to finish (or fail, or time out).
 */
const waitForAnalysis = (analysisId: string) =>
  new Promise<void>((resolve) => {
    const cleanup = () => {
      clearTimeout(timeout);
      chatEvents.removeListener(CHAT_EVENTS.SKIN_ANALYSIS_COMPLETED, onSettled);
      chatEvents.removeListener(CHAT_EVENTS.ANALYSIS_FAILED, onSettled);
    };
    const onSettled = (payload: any) => {
      if (payload?.analysisId === analysisId) {
        cleanup();
        resolve();
      }
    };
    const timeout = setTimeout(() => {
      cleanup();
      resolve(); // Proceed without context if it takes too long
    }, ANALYSIS_WAIT_MS);

    chatEvents.on(CHAT_EVENTS.SKIN_ANALYSIS_COMPLETED, onSettled);
    chatEvents.on(CHAT_EVENTS.ANALYSIS_FAILED, onSettled);
  });

export class ChatController {
  static async startNewConversation(req: IAuthenticatedRequest, res: Response) {
    try {
      const newConversation = await ChatConversation.create({
        user_id: req.userId,
        title: 'New Conversation',
      });
      return res.status(201).json({ success: true, data: newConversation });
    } catch (error) {
      console.error('[ChatController] startNewConversation failed:', error);
      return res.status(500).json({ success: false, message: 'Failed to start conversation' });
    }
  }

  static async sendMessage(req: IAuthenticatedRequest, res: Response) {
    try {
      const userId = req.userId!;
      const { conversation_id } = req.body;
      const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';

      if (!isValidObjectId(conversation_id) || !content) {
        return badRequest(res, 'conversation_id and content are required');
      }
      if (content.length > MAX_MESSAGE_LENGTH) {
        return badRequest(res, `Messages can be up to ${MAX_MESSAGE_LENGTH} characters.`);
      }

      const conversation = await ChatConversation.findOne({ _id: conversation_id, user_id: userId });
      if (!conversation) return notFound(res);

      await ChatMessage.create({ conversation_id, role: 'user', content });
      conversation.last_message_at = new Date();
      await conversation.save();

      const messageCount = await ChatMessage.countDocuments({ conversation_id });
      if (messageCount === 1) {
        ChatMemoryService.generateConversationTitle(conversation_id, content);
      }

      const history = await ChatMemoryService.loadConversationHistory(conversation_id);
      // The just-saved user message is passed separately as the prompt
      const promptData = history.pop();
      const prompt = promptData?.parts[0].text || content;

      const aiResponse = await AIProviderService.generateResponse(prompt, history);
      const botMessage = await saveBotMessage(conversation_id, aiResponse);

      if (conversation.provider_used !== aiResponse.provider) {
        conversation.provider_used = aiResponse.provider;
        await conversation.save();
      }

      return res.status(200).json({ success: true, data: botMessage });
    } catch (error: any) {
      console.error('[ChatController] sendMessage failed:', error);
      return res.status(500).json({ success: false, message: 'Failed to process message' });
    }
  }

  static async sendImageMessage(req: IAuthenticatedRequest, res: Response) {
    try {
      const userId = req.userId!;
      const { conversation_id } = req.body;

      if (!req.file || !isValidObjectId(conversation_id)) {
        return badRequest(res, 'Image file and conversation_id are required');
      }

      const conversation = await ChatConversation.findOne({ _id: conversation_id, user_id: userId });
      if (!conversation) return notFound(res);

      const analysisRecord = await SkinToneAnalysis.create({ user_id: userId, conversation_id, status: 'pending' });
      const userMessage = await ChatMessage.create({ conversation_id, role: 'user', content: '[Image Attached]' });

      const payload: ImageUploadPayload = {
        analysisId: analysisRecord._id.toString(),
        messageId: userMessage._id.toString(),
        userId,
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
        filename: req.file.originalname || 'upload.jpg',
      };
      chatEvents.emit(CHAT_EVENTS.IMAGE_UPLOADED, payload);

      // Return immediately; the stream request waits for the analysis
      return res.status(200).json({
        success: true,
        data: { message_id: userMessage._id, analysis_id: analysisRecord._id },
      });
    } catch (error: any) {
      console.error('[ChatController] sendImageMessage failed:', error);
      return res.status(500).json({ success: false, message: 'Failed to process image message' });
    }
  }

  static async streamMessage(req: IAuthenticatedRequest, res: Response) {
    const userId = req.userId!;
    const { conversation_id, analysis_id } = req.body;
    const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';

    if (!isValidObjectId(conversation_id)) return void badRequest(res, 'Missing conversation_id');
    if (analysis_id !== undefined && analysis_id !== null && !isValidObjectId(analysis_id)) {
      return void badRequest(res, 'Invalid analysis_id');
    }
    if (!content && !analysis_id) return void badRequest(res, 'Message content is required');
    if (content.length > MAX_MESSAGE_LENGTH) {
      return void badRequest(res, `Messages can be up to ${MAX_MESSAGE_LENGTH} characters.`);
    }

    let stream: ReturnType<typeof openEventStream> | undefined;
    try {
      const conversation = await ChatConversation.findOne({ _id: conversation_id, user_id: userId });
      if (!conversation) return void notFound(res);

      // Image follow-ups already saved an "[Image Attached]" user message
      if (content && !analysis_id) {
        await ChatMessage.create({ conversation_id, role: 'user', content });
      }

      conversation.last_message_at = new Date();
      await conversation.save();

      const messageCount = await ChatMessage.countDocuments({ conversation_id });
      if (messageCount === 1 && content) {
        ChatMemoryService.generateConversationTitle(conversation_id, content);
      }

      const history = await ChatMemoryService.loadConversationHistory(conversation_id);
      const promptData = history.pop();
      const prompt = content || promptData?.parts[0].text || '';

      let userProfile: any = await UserProfile.findOne({ user_id: userId }).lean();

      if (analysis_id) {
        // Only the caller's own analysis can be used as context
        const findAnalysis = () => SkinToneAnalysis.findOne({ _id: analysis_id, user_id: userId });
        let analysisRecord = await findAnalysis();

        if (analysisRecord && (analysisRecord.status === 'pending' || analysisRecord.status === 'processing')) {
          await waitForAnalysis(analysis_id.toString());
          // The worker may have finished before the listeners were attached; read the final state
          analysisRecord = await findAnalysis();
        }

        if (!userProfile) userProfile = { user_id: userId };

        if (analysisRecord && analysisRecord.status === 'completed') {
          userProfile.skin_tone_profile = {
            skinTone: analysisRecord.skinTone || '',
            undertone: analysisRecord.undertone || '',
            season: analysisRecord.season || '',
            confidence: analysisRecord.confidence || { tone: 0, undertone: 0 },
            dominantColors: analysisRecord.dominantColors || [],
          };
          // Tells the AI to present this as a fresh photo analysis, with the exact measurements
          userProfile.skin_analysis_fresh = { measurement: analysisRecord.metrics?.measurement };
        } else {
          // Never answer about this photo with a profile saved from an earlier one
          userProfile.skin_tone_profile = undefined;
          userProfile.skin_analysis_failed = { reason: analysisRecord?.failure_reason };
        }
      }

      stream = openEventStream(req, res);
      const aiResponse = await streamAiReply(stream, prompt, history, userProfile);
      const botMessage = await saveBotMessage(conversation_id, aiResponse);

      if (userProfile?._id) {
        FashionRecommendation.create({
          user_id: userId,
          analysis_id: analysis_id || undefined,
          conversation_id,
          recommendation: aiResponse.text,
        }).catch((err) => console.error('Failed to cache fashion recommendation', err));
      }

      if (conversation.provider_used !== aiResponse.provider) {
        conversation.provider_used = aiResponse.provider;
        await conversation.save();
      }

      stream.send({ done: true, _id: botMessage._id });
      stream.end();
    } catch (error: any) {
      console.error('[ChatController] streamMessage failed:', error);
      if (stream) {
        stream.send({ error: 'Something went wrong while answering. Please try again.' });
        stream.end();
      } else if (!res.headersSent) {
        res.status(500).json({ success: false, message: 'Failed to process message' });
      }
    }
  }

  static async updateFeedback(req: IAuthenticatedRequest, res: Response) {
    try {
      const { message_id } = req.params;
      const feedback = req.body.feedback ?? null;

      if (!isValidObjectId(message_id)) return badRequest(res, 'Invalid message id');
      if (!FEEDBACK_VALUES.includes(feedback)) return badRequest(res, 'Feedback must be like, dislike or null');

      const message = await ChatMessage.findById(message_id);
      // Only messages in the caller's own conversations can be rated
      const ownsConversation =
        message && (await ChatConversation.exists({ _id: message.conversation_id, user_id: req.userId }));
      if (!message || !ownsConversation) return notFound(res, 'Message not found');

      message.metadata = { ...(message.metadata || {}), feedback };
      message.markModified('metadata');
      await message.save();

      return res.status(200).json({ success: true, data: { _id: message._id, feedback } });
    } catch (error: any) {
      console.error('[ChatController] updateFeedback failed:', error);
      return res.status(500).json({ success: false, message: 'Failed to update feedback' });
    }
  }

  static async getConversations(req: IAuthenticatedRequest, res: Response) {
    try {
      const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string, 10) || 20));
      const offset = Math.max(0, parseInt(req.query.offset as string, 10) || 0);
      const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';

      const filter: Record<string, unknown> = { user_id: req.userId, is_archived: false };
      if (search) filter.title = { $regex: escapeRegex(search), $options: 'i' };

      const conversations = await ChatConversation.find(filter).sort({ last_message_at: -1 }).skip(offset).limit(limit);
      return res.status(200).json({ success: true, data: conversations });
    } catch (error) {
      console.error('[ChatController] getConversations failed:', error);
      return res.status(500).json({ success: false, message: 'Failed to fetch conversations' });
    }
  }

  static async getConversation(req: IAuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      if (!isValidObjectId(id)) return badRequest(res, 'Invalid conversation id');

      const conversation = await ChatConversation.findOne({ _id: id, user_id: req.userId });
      if (!conversation) return notFound(res);

      const messages = await ChatMessage.find({ conversation_id: id }).sort({ createdAt: 1 }).lean();
      const attachments = await ChatAttachment.find({ message_id: { $in: messages.map((m) => m._id) } }).lean();
      const attachmentByMessage = new Map(attachments.map((a: any) => [a.message_id.toString(), a.imageUrl]));

      const messagesWithAttachments = messages.map((m) => ({
        ...m,
        attachmentUrl: attachmentByMessage.get(m._id.toString()),
      }));

      return res.status(200).json({ success: true, data: { conversation, messages: messagesWithAttachments } });
    } catch (error) {
      console.error('[ChatController] getConversation failed:', error);
      return res.status(500).json({ success: false, message: 'Failed to fetch conversation' });
    }
  }

  static async deleteConversation(req: IAuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      if (!isValidObjectId(id)) return badRequest(res, 'Invalid conversation id');

      const conversation = await ChatConversation.findOneAndDelete({ _id: id, user_id: req.userId });
      if (!conversation) return notFound(res);

      const messageIds = (await ChatMessage.find({ conversation_id: id }, '_id').lean()).map((m) => m._id);
      await Promise.all([
        ChatMessage.deleteMany({ conversation_id: id }),
        ChatAttachment.deleteMany({ message_id: { $in: messageIds } }),
      ]);

      return res.status(200).json({ success: true, message: 'Conversation deleted' });
    } catch (error) {
      console.error('[ChatController] deleteConversation failed:', error);
      return res.status(500).json({ success: false, message: 'Failed to delete conversation' });
    }
  }

  static async trackProductInteraction(req: IAuthenticatedRequest, res: Response) {
    try {
      const { product_id } = req.body;
      // The route decides the type for /product/click and /product/save
      const interaction_type = req.path.endsWith('/save') ? 'saved' : req.path.endsWith('/click') ? 'clicked' : req.body.interaction_type;

      if (typeof product_id !== 'string' || !product_id.trim() || !INTERACTION_TYPES.includes(interaction_type)) {
        return badRequest(res, 'product_id and a valid interaction_type are required');
      }

      await ProductInteraction.create({ user_id: req.userId, product_id: product_id.trim(), interaction_type });
      return res.status(200).json({ success: true, message: 'Interaction tracked' });
    } catch (error) {
      console.error('[ChatController] trackProductInteraction failed:', error);
      return res.status(500).json({ success: false, message: 'Failed to track interaction' });
    }
  }

  static async measurementCallbackStream(req: IAuthenticatedRequest, res: Response) {
    const userId = req.userId!;
    const { conversation_id, measurement_data } = req.body;

    if (!isValidObjectId(conversation_id) || !measurement_data || typeof measurement_data !== 'object') {
      return void badRequest(res, 'conversation_id and measurement_data required');
    }

    let stream: ReturnType<typeof openEventStream> | undefined;
    try {
      // Check ownership before writing anything
      const conversation = await ChatConversation.findOne({ _id: conversation_id, user_id: userId });
      if (!conversation) return void notFound(res);

      const userProfile = await profileService.saveMeasurements(userId, measurement_data);

      const autoPrompt =
        "I've just completed my measurement analysis! Please give me some fashion recommendations based on my newly saved sizes.";
      await ChatMessage.create({ conversation_id, role: 'user', content: autoPrompt });

      conversation.last_message_at = new Date();
      await conversation.save();

      const history = await ChatMemoryService.loadConversationHistory(conversation_id);
      history.pop(); // the auto prompt is passed separately

      stream = openEventStream(req, res);
      const aiResponse = await streamAiReply(stream, autoPrompt, history, userProfile);
      const botMessage = await saveBotMessage(conversation_id, aiResponse);

      if (conversation.provider_used !== aiResponse.provider) {
        conversation.provider_used = aiResponse.provider;
        await conversation.save();
      }

      stream.send({ done: true, _id: botMessage._id });
      stream.end();
    } catch (error: any) {
      console.error('[ChatController] measurementCallbackStream failed:', error);
      if (stream) {
        stream.send({ error: 'Something went wrong while answering. Please try again.' });
        stream.end();
      } else if (!res.headersSent) {
        res.status(error?.statusCode || 500).json({ success: false, message: error?.statusCode ? error.message : 'Failed to process measurement callback' });
      }
    }
  }

  /**
   * Save avatar profile to MongoDB UserProfile.
   * POST /chat/profile/avatar (kept for older app builds; see /profile/avatar)
   */
  static async saveAvatarProfile(req: IAuthenticatedRequest, res: Response) {
    try {
      await profileService.saveAvatar(req.userId!, req.body);
      return res.json({ success: true, message: 'Avatar profile saved.' });
    } catch (error: any) {
      console.error('Save avatar profile error:', error);
      return res.status(error?.statusCode || 500).json({ success: false, message: error?.statusCode ? error.message : 'Failed to save avatar profile.' });
    }
  }

  /**
   * Get the current user's avatar profile from MongoDB.
   * GET /chat/profile/avatar (kept for older app builds; see /profile)
   */
  static async getAvatarProfile(req: IAuthenticatedRequest, res: Response) {
    try {
      const userProfile = await UserProfile.findOne({ user_id: req.userId }, 'avatar_profile').lean();
      if (!userProfile?.avatar_profile) {
        return res.status(404).json({ success: false, message: 'No avatar profile found.' });
      }
      return res.json({ success: true, avatar_profile: userProfile.avatar_profile });
    } catch (error: any) {
      console.error('Get avatar profile error:', error);
      return res.status(500).json({ success: false, message: 'Failed to get avatar profile.' });
    }
  }
}
