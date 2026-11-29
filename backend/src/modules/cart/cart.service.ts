import { Cart } from '../../models/Cart';
import { Product, IProduct, DEFAULT_PRODUCT_SIZES } from '../../models/Product';
import { ApiError } from '../../utils/ApiError';

export const MAX_QUANTITY_PER_ITEM = 10;

type CartProduct = Pick<IProduct, 'productId' | 'slug' | 'title' | 'finalPrice' | 'price' | 'thumbnail' | 'stock' | 'status' | 'sizes'>;

const PRODUCT_FIELDS = 'productId slug title finalPrice price thumbnail stock status sizes';

const productPrice = (product: CartProduct) => product.finalPrice ?? product.price;
const productSizes = (product: CartProduct) => (product.sizes?.length ? product.sizes : DEFAULT_PRODUCT_SIZES);

export class CartService {
  /**
   * Returns the cart with prices, names and stock refreshed from the catalogue.
   * Items whose product was removed are dropped; unavailable items are flagged.
   */
  public static async getCart(userId: string) {
    const cart = await Cart.findOne({ userId });
    if (!cart) return CartService.serialize([], new Map());

    const products = await CartService.loadProducts(cart.items.map((item: any) => item.productId));

    // Keep the stored snapshot in sync with the catalogue
    const before = cart.items.length;
    cart.items = cart.items.filter((item: any) => products.has(item.productId));
    let changed = cart.items.length !== before;
    for (const item of cart.items as any[]) {
      const product = products.get(item.productId)!;
      const price = productPrice(product);
      if (item.price !== price || item.name !== product.title || item.thumbnail !== product.thumbnail) {
        item.price = price;
        item.name = product.title;
        item.thumbnail = product.thumbnail;
        changed = true;
      }
    }
    if (changed) await cart.save();

    return CartService.serialize(cart.items, products);
  }

  public static async addToCart(userId: string, productId: string, size: string, quantity: number) {
    const product = await CartService.requirePurchasableProduct(productId, size);
    const cart = (await Cart.findOne({ userId })) ?? new Cart({ userId, items: [] });

    const existing = cart.items.find((i: any) => i.productId === productId && i.size === size);
    const nextQuantity = (existing?.quantity ?? 0) + quantity;
    CartService.assertQuantity(product, nextQuantity);

    if (existing) {
      existing.quantity = nextQuantity;
    } else {
      cart.items.push({
        productId,
        name: product.title,
        price: productPrice(product),
        thumbnail: product.thumbnail,
        quantity,
        size,
        addedAt: new Date(),
      });
    }

    await cart.save();
    return CartService.getCart(userId);
  }

  public static async updateQuantity(userId: string, productId: string, size: string, quantity: number) {
    const cart = await Cart.findOne({ userId });
    const existingIndex = cart?.items.findIndex((i: any) => i.productId === productId && i.size === size) ?? -1;
    if (!cart || existingIndex === -1) {
      throw new ApiError(404, 'This item is no longer in your cart.');
    }

    if (quantity <= 0) {
      cart.items.splice(existingIndex, 1);
    } else {
      const product = await CartService.requirePurchasableProduct(productId, size);
      CartService.assertQuantity(product, quantity);
      cart.items[existingIndex].quantity = quantity;
    }

    await cart.save();
    return CartService.getCart(userId);
  }

  public static async removeFromCart(userId: string, productId: string, size: string) {
    await Cart.updateOne({ userId }, { $pull: { items: { productId, size } } });
    return CartService.getCart(userId);
  }

  public static async clearCart(userId: string) {
    await Cart.updateOne({ userId }, { $set: { items: [] } });
    return CartService.serialize([], new Map());
  }

  private static async loadProducts(productIds: string[]) {
    const products = await Product.find({ productId: { $in: productIds } }, PRODUCT_FIELDS).lean<CartProduct[]>();
    return new Map(products.map((p) => [p.productId, p]));
  }

  private static async requirePurchasableProduct(productId: string, size: string): Promise<CartProduct> {
    const product = await Product.findOne({ productId }, PRODUCT_FIELDS).lean<CartProduct>();
    if (!product || product.status === 'inactive' || product.status === 'draft') {
      throw new ApiError(404, 'This product is no longer available.');
    }
    if (product.status === 'sold_out' || product.stock <= 0) {
      throw new ApiError(409, `${product.title} is out of stock.`);
    }
    if (!productSizes(product).includes(size)) {
      throw new ApiError(400, `Size ${size} is not available for ${product.title}.`);
    }
    return product;
  }

  private static assertQuantity(product: CartProduct, quantity: number) {
    const limit = Math.min(MAX_QUANTITY_PER_ITEM, product.stock);
    if (quantity > limit) {
      throw new ApiError(
        409,
        product.stock < MAX_QUANTITY_PER_ITEM
          ? `Only ${product.stock} left in stock for ${product.title}.`
          : `You can add up to ${MAX_QUANTITY_PER_ITEM} of each item.`
      );
    }
  }

  private static serialize(items: any[], products: Map<string, CartProduct>) {
    const lines = items.map((item) => {
      const product = products.get(item.productId);
      const stock = product?.stock ?? 0;
      return {
        productId: item.productId,
        slug: product?.slug ?? '',
        name: item.name,
        price: item.price,
        thumbnail: item.thumbnail,
        size: item.size,
        quantity: item.quantity,
        maxQuantity: Math.max(0, Math.min(MAX_QUANTITY_PER_ITEM, stock)),
        inStock: !!product && product.status === 'active' && stock >= item.quantity,
        addedAt: item.addedAt,
      };
    });

    const subtotal = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
    return {
      items: lines,
      itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
      subtotal,
    };
  }
}
