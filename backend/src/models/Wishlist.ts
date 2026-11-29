import { Schema, model, Types } from 'mongoose';

export interface IWishlistItem {
  _id?: Types.ObjectId;
  productId: string;
  name: string;
  price: number;
  thumbnail: string;
  addedAt: Date;
}

export interface IWishlist {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  items: IWishlistItem[];
  createdAt: Date;
  updatedAt: Date;
}

const wishlistItemSchema = new Schema<IWishlistItem>({
  productId: { type: String, required: true },
  name: { type: String, required: true },
  price: { type: Number, required: true },
  thumbnail: { type: String, required: true },
  addedAt: { type: Date, default: Date.now },
});

const wishlistSchema = new Schema<IWishlist>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    items: [wishlistItemSchema],
  },
  { timestamps: true }
);

export const Wishlist = model<IWishlist>('Wishlist', wishlistSchema);
export default Wishlist;
