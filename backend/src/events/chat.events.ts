import { EventEmitter } from 'events';

class ChatEventEmitter extends EventEmitter {}

export const chatEvents = new ChatEventEmitter();
// Each in-flight image chat waits on these events; allow many concurrent waits without warnings
chatEvents.setMaxListeners(200);

export const CHAT_EVENTS = {
  IMAGE_UPLOADED: 'IMAGE_UPLOADED',
  SKIN_ANALYSIS_COMPLETED: 'SKIN_ANALYSIS_COMPLETED',
  ANALYSIS_FAILED: 'ANALYSIS_FAILED',
  AI_RESPONSE_READY: 'AI_RESPONSE_READY'
};

export interface ImageUploadPayload {
  analysisId: string;
  messageId: string;
  userId: string;
  buffer: Buffer;
  mimetype: string;
  filename: string;
}
