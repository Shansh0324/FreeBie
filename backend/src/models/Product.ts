import { Schema, model } from 'mongoose';

export const DEFAULT_PRODUCT_SIZES = ['S', 'M', 'L', 'XL', 'XXL'];

export interface IComment {
  commentId: string;
  userId: string;
  username: string;
  rating: number;
  comment: string;
  likes: number;
  verifiedPurchase: boolean;
  createdAt: Date;
}

export interface IProduct {
  productId: string;
  title: string;
  slug: string;
  description: string;
  category: string;
  styleType: string;
  fashionStyle: string;
  aesthetic: string;
  tags: string[];
  color: string;
  price: number;
  discountPercentage: number;
  finalPrice: number;
  thumbnail: string;
  images: string[];
  rating: number;
  totalReviews: number;
  comments: IComment[];
  stock: number;
  sizes: string[];
  views: number;
  wishlistCount: number;
  trendingScore: number;
  engagementScore: number;
  collection: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

const commentSchema = new Schema<IComment>(
  {
    commentId: {
      type: String,
      required: true,
    },
    userId: {
      type: String,
      default: '',
    },
    verifiedPurchase: {
      type: Boolean,
      default: false,
    },
    username: {
      type: String,
      required: true,
      trim: true,
    },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },
    comment: {
      type: String,
      required: true,
      trim: true,
    },
    likes: {
      type: Number,
      default: 0,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const productSchema = new Schema<IProduct>(
  {
    productId: {
      type: String,
      required: true,
      unique: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      required: true,
      index: true,
    },
    styleType: {
      type: String,
      required: true,
    },
    fashionStyle: {
      type: String,
      required: true,
    },
    aesthetic: {
      type: String,
      required: true,
    },
    tags: {
      type: [String],
      default: [],
      index: true,
    },
    color: {
      type: String,
      required: true,
      index: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    discountPercentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    finalPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    thumbnail: {
      type: String,
      required: true,
    },
    images: {
      type: [String],
      required: true,
    },
    rating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },
    totalReviews: {
      type: Number,
      default: 0,
    },
    comments: {
      type: [commentSchema],
      default: [],
    },
    stock: {
      type: Number,
      default: 0,
      min: 0,
    },
    sizes: {
      type: [String],
      default: () => [...DEFAULT_PRODUCT_SIZES],
    },
    views: {
      type: Number,
      default: 0,
    },
    wishlistCount: {
      type: Number,
      default: 0,
    },
    trendingScore: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    engagementScore: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    collection: {
      type: String,
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['active', 'inactive', 'draft', 'sold_out'],
      default: 'active',
      index: true,
    },
  },
  {
    timestamps: true,
    // `collection` is a catalogue field here (e.g. "Summer Drop"), not the Mongoose option
    suppressReservedKeysWarning: true,
  }
);

// Compound indexes for common query patterns
productSchema.index({ category: 1, status: 1 });
productSchema.index({ collection: 1, status: 1 });
productSchema.index({ trendingScore: -1 });
productSchema.index({ engagementScore: -1 });
productSchema.index({ finalPrice: 1 });

export const Product = model<IProduct>('Product', productSchema);
export default Product;
