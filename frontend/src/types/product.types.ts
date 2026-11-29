export interface IProductComment {
  commentId: string;
  userId?: string;
  username: string;
  rating: number;
  comment: string;
  likes: number;
  verifiedPurchase?: boolean;
  createdAt: string;
}

export interface IProductAPI {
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
  comments: IProductComment[];
  stock: number;
  sizes: string[];
  views: number;
  wishlistCount: number;
  trendingScore: number;
  engagementScore: number;
  collection: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface IPaginatedProductResponse {
  products: IProductAPI[];
  pagination: {
    currentPage: number;
    totalPages: number;
    totalProducts: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
}

export interface IProduct {
  id: string;
  name: string;
  slug: string;
  description: string;
  price: number;
  compareAtPrice?: number;
  currency: string;
  images: string[];
  thumbnail: string;
  category: ICategory;
  brand: string;
  sku: string;
  stock: number;
  isActive: boolean;
  isFeatured: boolean;
  rating: number;
  reviewCount: number;
  tags: string[];
  attributes: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

/** Colour as returned by GET /products/colors */
export interface IProductColor {
  name: string;
  productCount: number;
}

/** Category as returned by GET /products/categories */
export interface IProductCategory {
  id: string;
  name: string;
  slug: string;
  image: string;
  productCount: number;
}

export interface ICategory {
  id: string;
  name: string;
  slug: string;
  description: string;
  image: string;
  parentId: string | null;
  isActive: boolean;
  productCount: number;
}

export interface IReview {
  id: string;
  userId: string;
  userName: string;
  userAvatar: string;
  productId: string;
  rating: number;
  title: string;
  comment: string;
  isVerifiedPurchase: boolean;
  createdAt: string;
}

/** A cart line as returned by the server (price, name and stock come from the catalogue) */
export interface ICartItem {
  productId: string;
  slug: string;
  name: string;
  price: number;
  quantity: number;
  thumbnail: string;
  size: string;
  /** Most of this item the user can have in the cart (stock and per-item limit) */
  maxQuantity: number;
  inStock: boolean;
  addedAt?: string;
}

export interface ICart {
  items: ICartItem[];
  itemCount: number;
  subtotal: number;
}

export interface IWishlistItem {
  productId: string;
  slug?: string;
  name: string;
  price: number;
  thumbnail: string;
  rating?: number;
  totalReviews?: number;
  inStock?: boolean;
  addedAt: string;
}

export interface IProductFilters {
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  brand?: string;
  rating?: number;
  sortBy?: "price" | "rating" | "newest" | "popular";
  sortOrder?: "asc" | "desc";
  search?: string;
}
