import { ChatMessage } from '../models/ChatMessage';
import { ChatConversation } from '../models/ChatConversation';

// Older messages are dropped from the model context so long chats stay within token limits
const HISTORY_MESSAGE_LIMIT = 30;
const TITLE_MAX_LENGTH = 48;

/**
 * Conversation history loading and auto-titling.
 */
export class ChatMemoryService {
  /**
   * Titles a new conversation from its first user message (first words, trimmed to fit the drawer).
   */
  static async generateConversationTitle(conversationId: string, firstMessage: string): Promise<string> {
    try {
      const cleaned = (firstMessage || '').replace(/\s+/g, ' ').trim();
      if (!cleaned) return 'New Conversation';

      const title = cleaned.length > TITLE_MAX_LENGTH ? `${cleaned.slice(0, TITLE_MAX_LENGTH).replace(/\s+\S*$/, '')}...` : cleaned;
      await ChatConversation.findByIdAndUpdate(conversationId, { title });
      return title;
    } catch (error) {
      console.error('Failed to generate conversation title:', error);
      return 'New Conversation';
    }
  }

  /**
   * Loads the most recent conversation history, formatted for the LLM with alternating roles.
   */
  static async loadConversationHistory(conversationId: string) {
    const recent = await ChatMessage.find({ conversation_id: conversationId })
      .sort({ createdAt: -1 })
      .limit(HISTORY_MESSAGE_LIMIT)
      .lean();
    const messages = recent.reverse();

    const formatted: { role: 'user' | 'model'; parts: { text: string }[] }[] = [];
    for (const msg of messages) {
      const role = msg.role === 'user' ? 'user' : 'model';
      const content = msg.content || ' '; // Fallback to avoid empty content

      if (formatted.length === 0) {
        if (role === 'model') {
          // Gemini requires the first message to be user, so if it's model, we insert a placeholder user message
          formatted.push({ role: 'user', parts: [{ text: 'Hello' }] });
        }
        formatted.push({ role, parts: [{ text: content }] });
      } else {
        const last = formatted[formatted.length - 1];
        if (last.role === role) {
          // Combine adjacent messages with the same role
          last.parts[0].text += '\n\n' + content;
        } else {
          formatted.push({ role, parts: [{ text: content }] });
        }
      }
    }

    return formatted;
  }
}
