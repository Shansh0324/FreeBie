import mongoose, { Schema, Types } from 'mongoose';

export const WARDROBE_CATEGORIES = [
  'T-Shirt',
  'Shirt',
  'Polo',
  'Hoodie',
  'Jacket',
  'Sweater',
  'Jeans',
  'Trousers',
  'Shorts',
  'Shoes',
  'Sneakers',
  'Accessories',
  'Other',
] as const;

export interface IWardrobeItem {
  _id: Types.ObjectId;
  user_id: Types.ObjectId;
  name: string;
  imageUrl: string;
  imagePublicId: string;
  category: (typeof WARDROBE_CATEGORIES)[number];
  color: string;
  brand: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const WardrobeItemSchema = new Schema<IWardrobeItem>(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, default: '', trim: true },
    imageUrl: { type: String, required: true },
    imagePublicId: { type: String, default: '' },
    category: { type: String, enum: WARDROBE_CATEGORIES, required: true },
    color: { type: String, required: true, trim: true },
    brand: { type: String, default: '', trim: true },
    notes: { type: String, default: '', trim: true },
  },
  { timestamps: true }
);

WardrobeItemSchema.index({ user_id: 1, createdAt: -1 });

export const WardrobeItem = mongoose.model<IWardrobeItem>('WardrobeItem', WardrobeItemSchema);
