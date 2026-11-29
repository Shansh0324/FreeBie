import { Schema, model, Document, Types } from 'mongoose';

export type TryOnStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface IVirtualTryOn {
  userId: Types.ObjectId;
  productId: Types.ObjectId;
  status: TryOnStatus;
  progressMessage: string;
  provider: string;
  error: string;
  generatedImageUrl: string;
  generatedImagePublicId: string;
  createdAt: Date;
  updatedAt: Date;
}

export type IVirtualTryOnDocument = IVirtualTryOn & Document;

const virtualTryOnSchema = new Schema<IVirtualTryOn>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    productId: {
      type: Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      index: true,
    },
    // Try-ons run as background jobs; records created before jobs existed have no status and count as completed
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed'],
      default: 'pending',
      index: true,
    },
    progressMessage: {
      type: String,
      default: '',
    },
    provider: {
      type: String,
      default: '',
    },
    error: {
      type: String,
      default: '',
    },
    generatedImageUrl: {
      type: String,
      default: '',
    },
    generatedImagePublicId: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

export const VirtualTryOn = model<IVirtualTryOn>('VirtualTryOn', virtualTryOnSchema);
export default VirtualTryOn;
