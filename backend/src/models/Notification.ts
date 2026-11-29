import { Schema, model, Types } from 'mongoose';

export const NOTIFICATION_TYPES = ['order', 'try_on', 'account'] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface INotification {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  /** Where tapping the notification should take the user, e.g. { orderId } or { productId } */
  data: Record<string, string>;
  readAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const NOTIFICATION_RETENTION_DAYS = 90;

const notificationSchema = new Schema<INotification>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true, trim: true },
    data: { type: Schema.Types.Mixed, default: {} },
    readAt: { type: Date, default: null },
  },
  { timestamps: true, minimize: false }
);

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, readAt: 1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: NOTIFICATION_RETENTION_DAYS * 24 * 60 * 60 });

export const Notification = model<INotification>('Notification', notificationSchema);
export default Notification;
