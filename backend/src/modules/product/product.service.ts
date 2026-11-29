import { Types } from 'mongoose';
import Product, { IProduct, DEFAULT_PRODUCT_SIZES } from '../../models/Product';
import { Order } from '../../models/Order';
import { User } from '../../models/User';
import { ApiError } from '../../utils/ApiError';
import { escapeRegex } from '../../utils/query';

interface ProductFilters {
  category?: string;
  collection?: string;
  color?: string;
  tag?: string;
  minPrice?: number;
  maxPrice?: number;
  sortBy?: string;
  order?: string;
  page: number;
  limit: number;
}

interface PaginatedResult {
  products: IProduct[];
  pagination: {
    currentPage: number;
    totalPages: number;
    totalProducts: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
}

const PRODUCT_LIST_FIELDS =
  'productId title slug price finalPrice discountPercentage thumbnail category color stock tags rating totalReviews status collection fashionStyle sizes';

// Only these fields can be sorted on (each is indexed or cheap to sort)
const SORTABLE_FIELDS = ['trendingScore', 'finalPrice', 'rating', 'createdAt', 'totalReviews'];

const withSizes = <T extends { sizes?: string[] }>(product: T): T => ({
  ...product,
  sizes: product.sizes?.length ? product.sizes : DEFAULT_PRODUCT_SIZES,
});

const paginate = async (filter: Record<string, unknown>, sort: Record<string, 1 | -1>, page: number, limit: number) => {
  const safeLimit = Math.min(50, Math.max(1, limit || 20));
  const safePage = Math.max(1, page || 1);

  const [products, totalProducts] = await Promise.all([
    Product.find(filter)
      .select(PRODUCT_LIST_FIELDS)
      .sort(sort)
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    Product.countDocuments(filter),
  ]);

  const totalPages = Math.ceil(totalProducts / safeLimit);
  return {
    products: products.map(withSizes) as unknown as IProduct[],
    pagination: {
      currentPage: safePage,
      totalPages,
      totalProducts,
      hasNextPage: safePage < totalPages,
      hasPrevPage: safePage > 1,
    },
  };
};

class ProductService {
  /**
   * Fetch active products with optional filtering, sorting, and pagination
   */
  async getAllProducts(filters: ProductFilters): Promise<PaginatedResult> {
    const query: Record<string, any> = { status: 'active' };

    if (filters.category) query.category = { $regex: new RegExp(`^${escapeRegex(filters.category)}$`, 'i') };
    if (filters.collection) query.collection = filters.collection;
    if (filters.color) query.color = { $regex: new RegExp(`^${escapeRegex(filters.color)}$`, 'i') };
    if (filters.tag) query.tags = { $in: [filters.tag] };
    if (filters.minPrice !== undefined || filters.maxPrice !== undefined) {
      query.finalPrice = {};
      if (filters.minPrice !== undefined) query.finalPrice.$gte = filters.minPrice;
      if (filters.maxPrice !== undefined) query.finalPrice.$lte = filters.maxPrice;
    }

    const sortField = filters.sortBy && SORTABLE_FIELDS.includes(filters.sortBy) ? filters.sortBy : 'trendingScore';
    const sortOrder = filters.order === 'asc' ? 1 : -1;

    return paginate(query, { [sortField]: sortOrder, _id: 1 }, filters.page, filters.limit);
  }

  /**
   * Fetch a single active product by slug (or productId) and increment its view count
   */
  async getProductBySlug(slug: string): Promise<IProduct> {
    const product = await Product.findOneAndUpdate(
      { $or: [{ slug }, { productId: slug }], status: { $in: ['active', 'sold_out'] } },
      { $inc: { views: 1 } },
      { new: true }
    ).lean();

    if (!product) {
      throw new ApiError(404, 'Product not found.');
    }

    return withSizes(product) as IProduct;
  }

  /**
   * Fetch top trending products sorted by trendingScore
   */
  async getTrendingProducts(limit: number): Promise<IProduct[]> {
    const products = await Product.find({ status: 'active' })
      .select(PRODUCT_LIST_FIELDS)
      .sort({ trendingScore: -1 })
      .limit(Math.min(Math.max(1, limit || 10), 50))
      .lean();

    return products.map(withSizes) as unknown as IProduct[];
  }

  /**
   * Search products by title, description, tags, colour or category
   */
  async searchProducts(query: string, page: number, limit: number): Promise<PaginatedResult> {
    const term = (query ?? '').trim();
    if (!term) {
      throw new ApiError(400, 'Search query is required.');
    }

    const searchRegex = new RegExp(escapeRegex(term.slice(0, 100)), 'i');
    const searchFilter = {
      status: 'active',
      $or: [
        { title: searchRegex },
        { description: searchRegex },
        { tags: { $in: [searchRegex] } },
        { color: searchRegex },
        { category: searchRegex },
      ],
    };

    return paginate(searchFilter, { trendingScore: -1, _id: 1 }, page, limit);
  }

  /**
   * Categories with real product counts and a representative image
   */
  async getCategories() {
    const categories = await Product.aggregate<{ _id: string; productCount: number; image: string }>([
      { $match: { status: 'active' } },
      { $sort: { trendingScore: -1 } },
      { $group: { _id: '$category', productCount: { $sum: 1 }, image: { $first: '$thumbnail' } } },
      { $sort: { productCount: -1, _id: 1 } },
    ]);

    return categories.map((category) => ({
      id: category._id,
      name: category._id,
      slug: category._id.toLowerCase().replace(/[\s_]+/g, '-'),
      image: category.image,
      productCount: category.productCount,
    }));
  }

  /**
   * Colours that active products come in, with product counts (case-insensitive, most common first)
   */
  async getColors() {
    const colors = await Product.aggregate<{ _id: string; name: string; productCount: number }>([
      { $match: { status: 'active', color: { $nin: [null, ''] } } },
      { $group: { _id: { $toLower: '$color' }, name: { $first: '$color' }, productCount: { $sum: 1 } } },
      { $sort: { productCount: -1, _id: 1 } },
    ]);

    return colors.map((color) => ({ name: color.name, productCount: color.productCount }));
  }

  /**
   * Add a review. One review per user per product; the rating average is updated
   * atomically so concurrent reviews can't overwrite each other.
   */
  async addReview(slug: string, userId: string, rating: number, commentText: string): Promise<IProduct> {
    const user = await User.findById(userId, 'name');
    if (!user) {
      throw new ApiError(404, 'User not found');
    }

    const product = await Product.findOne({ slug }, 'productId status comments.userId').lean();
    if (!product || product.status === 'inactive' || product.status === 'draft') {
      throw new ApiError(404, 'Product not found');
    }
    if (product.comments?.some((c: any) => c.userId === userId)) {
      throw new ApiError(409, 'You have already reviewed this product.');
    }

    const verifiedPurchase = !!(await Order.exists({
      userId,
      status: 'delivered',
      'items.productId': product.productId,
    }));

    const newComment = {
      commentId: new Types.ObjectId().toHexString(),
      userId,
      username: user.name || 'Customer',
      rating,
      comment: commentText,
      likes: 0,
      verifiedPurchase,
      createdAt: new Date(),
    };

    const totalReviews = { $ifNull: ['$totalReviews', 0] };
    const updatedProduct = await Product.findOneAndUpdate(
      { slug, 'comments.userId': { $ne: userId } },
      [
        {
          $set: {
            comments: { $concatArrays: [{ $ifNull: ['$comments', []] }, [newComment]] },
            totalReviews: { $add: [totalReviews, 1] },
            rating: {
              $round: [
                {
                  $divide: [
                    { $add: [{ $multiply: [{ $ifNull: ['$rating', 0] }, totalReviews] }, rating] },
                    { $add: [totalReviews, 1] },
                  ],
                },
                1,
              ],
            },
          },
        },
      ],
      { new: true }
    ).lean();

    if (!updatedProduct) {
      throw new ApiError(409, 'You have already reviewed this product.');
    }

    return withSizes(updatedProduct) as IProduct;
  }
}

export const productService = new ProductService();
export default productService;
