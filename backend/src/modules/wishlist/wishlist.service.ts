import Wishlist from '../../models/Wishlist';
import Product from '../../models/Product';
import { ApiError } from '../../utils/ApiError';

export class WishlistService {
  /**
   * Get the user's wishlist, with live product details (price, rating, slug, stock)
   */
  async getWishlist(userId: string): Promise<any[]> {
    const wishlist = await Wishlist.findOne({ userId }).lean();
    if (!wishlist || !wishlist.items.length) return [];

    const productIds = wishlist.items.map((item) => item.productId);
    const products = await Product.find(
      { productId: { $in: productIds } },
      'productId slug title thumbnail finalPrice price rating totalReviews stock status'
    ).lean();
    const productMap = new Map(products.map((p) => [p.productId, p]));

    return wishlist.items
      .filter((item) => productMap.has(item.productId))
      .map((item) => {
        const product = productMap.get(item.productId)!;
        return {
          productId: item.productId,
          slug: product.slug,
          name: product.title,
          price: product.finalPrice ?? product.price,
          thumbnail: product.thumbnail,
          rating: product.rating || 0,
          totalReviews: product.totalReviews || 0,
          inStock: product.status === 'active' && product.stock > 0,
          addedAt: item.addedAt,
        };
      });
  }

  /**
   * Toggle a product in the wishlist (add if missing, remove if present)
   */
  async toggleItem(userId: string, productId: string): Promise<{ added: boolean; items: any[] }> {
    const removed = await Wishlist.findOneAndUpdate(
      { userId, 'items.productId': productId },
      { $pull: { items: { productId } } }
    );

    if (removed) {
      await Product.updateOne({ productId, wishlistCount: { $gt: 0 } }, { $inc: { wishlistCount: -1 } });
      return { added: false, items: await this.getWishlist(userId) };
    }

    const product = await Product.findOne({ productId }, 'productId title finalPrice price thumbnail').lean();
    if (!product) throw new ApiError(404, 'This product is no longer available.');

    const item = {
      productId,
      name: product.title,
      price: product.finalPrice ?? product.price,
      thumbnail: product.thumbnail,
      addedAt: new Date(),
    };

    try {
      await Wishlist.findOneAndUpdate(
        { userId, 'items.productId': { $ne: productId } },
        { $push: { items: item } },
        { upsert: true }
      );
    } catch (error: any) {
      // The upsert races with a concurrent toggle; the item is already there
      if (error?.code !== 11000) throw error;
    }

    await Product.updateOne({ productId }, { $inc: { wishlistCount: 1 } });
    return { added: true, items: await this.getWishlist(userId) };
  }

  /**
   * Remove a specific item from the wishlist
   */
  async removeItem(userId: string, productId: string): Promise<any[]> {
    const removed = await Wishlist.findOneAndUpdate(
      { userId, 'items.productId': productId },
      { $pull: { items: { productId } } }
    );
    if (removed) {
      await Product.updateOne({ productId, wishlistCount: { $gt: 0 } }, { $inc: { wishlistCount: -1 } });
    }
    return this.getWishlist(userId);
  }

  /**
   * Clear entire wishlist
   */
  async clearWishlist(userId: string): Promise<void> {
    const wishlist = await Wishlist.findOneAndUpdate({ userId }, { items: [] });
    const productIds = wishlist?.items.map((item) => item.productId) ?? [];
    if (productIds.length) {
      await Product.updateMany(
        { productId: { $in: productIds }, wishlistCount: { $gt: 0 } },
        { $inc: { wishlistCount: -1 } }
      );
    }
  }
}

export const wishlistService = new WishlistService();
export default wishlistService;
