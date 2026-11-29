import { Cart } from '../../models/Cart';
import Wishlist from '../../models/Wishlist';
import { Address } from '../../models/Address';
import { Notification } from '../../models/Notification';
import { UserProfile } from '../../models/UserProfile';
import { WardrobeItem } from '../../models/WardrobeItem';
import { VirtualTryOn } from '../../models/VirtualTryOn';
import { SkinToneAnalysis } from '../../models/SkinToneAnalysis';
import { ChatConversation } from '../../models/ChatConversation';
import { ChatMessage } from '../../models/ChatMessage';
import { ChatAttachment } from '../../models/ChatAttachment';
import { FashionRecommendation } from '../../models/FashionRecommendation';
import { ProductInteraction } from '../../models/ProductInteraction';
import { cloudinaryService } from '../upload/cloudinary.service';

/**
 * Removes a deleted user's personal data. Orders are kept for accounting but no longer
 * point at a usable account. Failures are logged rather than thrown: the account is
 * already deleted by the time this runs.
 */
export const purgeUserData = async (userId: string): Promise<void> => {
  try {
    const [wardrobe, tryOns, conversations] = await Promise.all([
      WardrobeItem.find({ user_id: userId }, 'imagePublicId').lean(),
      VirtualTryOn.find({ userId }, 'generatedImagePublicId').lean(),
      ChatConversation.find({ user_id: userId }, '_id').lean(),
    ]);
    const conversationIds = conversations.map((c) => c._id);
    const messageIds = (await ChatMessage.find({ conversation_id: { $in: conversationIds } }, '_id').lean()).map((m) => m._id);

    await Promise.all([
      Cart.deleteOne({ userId }),
      Wishlist.deleteOne({ userId }),
      Address.deleteMany({ userId }),
      Notification.deleteMany({ userId }),
      UserProfile.deleteOne({ user_id: userId }),
      WardrobeItem.deleteMany({ user_id: userId }),
      VirtualTryOn.deleteMany({ userId }),
      SkinToneAnalysis.deleteMany({ user_id: userId }),
      FashionRecommendation.deleteMany({ user_id: userId }),
      ProductInteraction.deleteMany({ user_id: userId }),
      ChatAttachment.deleteMany({ message_id: { $in: messageIds } }),
      ChatMessage.deleteMany({ conversation_id: { $in: conversationIds } }),
      ChatConversation.deleteMany({ user_id: userId }),
    ]);

    const publicIds = [
      ...wardrobe.map((w) => w.imagePublicId),
      ...tryOns.map((t) => t.generatedImagePublicId),
    ].filter(Boolean);
    await Promise.all(publicIds.map((id) => cloudinaryService.deleteImage(id)));
  } catch (error) {
    console.error(`[UserCleanup] Failed to purge data for user ${userId}:`, error);
  }
};
