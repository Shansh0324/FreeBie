import { Notification, NotificationType } from '../../models/Notification';
import { ApiError } from '../../utils/ApiError';
import { assertObjectId } from '../../utils/query';

export interface CreateNotificationInput {
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, string>;
}

export class NotificationService {
  /**
   * Creates a notification. Never throws: a failed notification must not fail the
   * order/try-on operation that triggered it.
   */
  async notify(userId: string, input: CreateNotificationInput): Promise<void> {
    try {
      await Notification.create({ userId, ...input, data: input.data ?? {} });
    } catch (error) {
      console.error('[NotificationService] Failed to create notification:', error);
    }
  }

  async list(userId: string, page: number, limit: number) {
    const [items, total, unreadCount] = await Promise.all([
      Notification.find({ userId })
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Notification.countDocuments({ userId }),
      Notification.countDocuments({ userId, readAt: null }),
    ]);

    return {
      items,
      unreadCount,
      pagination: { page, limit, total, hasNextPage: page * limit < total },
    };
  }

  async unreadCount(userId: string): Promise<number> {
    return Notification.countDocuments({ userId, readAt: null });
  }

  async markRead(userId: string, notificationId: string) {
    assertObjectId(notificationId, 'notification id');
    const notification = await Notification.findOneAndUpdate(
      { _id: notificationId, userId },
      { $set: { readAt: new Date() } },
      { new: true }
    ).lean();
    if (!notification) throw new ApiError(404, 'Notification not found.');
    return notification;
  }

  async markAllRead(userId: string): Promise<void> {
    await Notification.updateMany({ userId, readAt: null }, { $set: { readAt: new Date() } });
  }

  async remove(userId: string, notificationId: string): Promise<void> {
    assertObjectId(notificationId, 'notification id');
    const result = await Notification.deleteOne({ _id: notificationId, userId });
    if (result.deletedCount === 0) throw new ApiError(404, 'Notification not found.');
  }
}

export const notificationService = new NotificationService();
export default notificationService;
