import crypto from 'crypto';
import {
  Order,
  IOrder,
  OrderStatus,
  CANCELLABLE_STATUSES,
  ORDER_STATUS_FLOW,
} from '../../models/Order';
import { Cart } from '../../models/Cart';
import { Address } from '../../models/Address';
import { Product, IProduct, DEFAULT_PRODUCT_SIZES } from '../../models/Product';
import { ApiError } from '../../utils/ApiError';
import { assertObjectId } from '../../utils/query';
import { notificationService } from '../notification/notification.service';

// Delivery is free on every order (matches the product page)
const SHIPPING_FEE = 0;

const STATUS_NOTIFICATIONS: Record<OrderStatus, (orderNumber: string) => { title: string; body: string }> = {
  placed: (n) => ({ title: 'Order placed', body: `We've received your order ${n}.` }),
  packed: (n) => ({ title: 'Order packed', body: `Order ${n} is packed and ready to ship.` }),
  shipped: (n) => ({ title: 'Order shipped', body: `Order ${n} is on its way.` }),
  out_for_delivery: (n) => ({ title: 'Out for delivery', body: `Order ${n} will reach you today.` }),
  delivered: (n) => ({ title: 'Order delivered', body: `Order ${n} has been delivered.` }),
  cancelled: (n) => ({ title: 'Order cancelled', body: `Order ${n} has been cancelled.` }),
};

const STATUS_FILTERS: Record<string, OrderStatus[]> = {
  active: ['placed', 'packed', 'shipped', 'out_for_delivery'],
  completed: ['delivered'],
  cancelled: ['cancelled'],
};

type StockProduct = Pick<IProduct, 'productId' | 'slug' | 'title' | 'thumbnail' | 'finalPrice' | 'price' | 'stock' | 'status' | 'sizes'>;

const generateOrderNumber = () => {
  const date = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  return `FB${date}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
};

const serializeOrder = (order: IOrder) => ({
  id: order._id.toString(),
  orderNumber: order.orderNumber,
  status: order.status,
  items: order.items,
  itemCount: order.itemCount,
  subtotal: order.subtotal,
  shippingFee: order.shippingFee,
  total: order.total,
  shippingAddress: order.shippingAddress,
  statusHistory: order.statusHistory,
  cancelReason: order.cancelReason,
  canCancel: CANCELLABLE_STATUSES.includes(order.status),
  createdAt: order.createdAt,
  updatedAt: order.updatedAt,
});

export class OrderService {
  async checkout(userId: string, addressId: string) {
    assertObjectId(addressId, 'address id');

    const [address, cart] = await Promise.all([
      Address.findOne({ _id: addressId, userId }).lean(),
      Cart.findOne({ userId }),
    ]);
    if (!address) throw new ApiError(404, 'Choose a delivery address to continue.');
    if (!cart || cart.items.length === 0) throw new ApiError(400, 'Your cart is empty.');

    const cartItems: Array<{ productId: string; size: string; quantity: number }> = cart.items.map((item: any) => ({
      productId: item.productId,
      size: item.size,
      quantity: item.quantity,
    }));

    const products = await Product.find(
      { productId: { $in: cartItems.map((i) => i.productId) } },
      'productId slug title thumbnail finalPrice price stock status sizes'
    ).lean<StockProduct[]>();
    const productMap = new Map(products.map((p) => [p.productId, p]));

    // Stock is tracked per product, so add up the sizes of the same product
    const requested = new Map<string, number>();
    for (const item of cartItems) {
      const product = productMap.get(item.productId);
      if (!product || product.status !== 'active') {
        throw new ApiError(409, 'Some items in your cart are no longer available. Remove them to continue.');
      }
      const sizes = product.sizes?.length ? product.sizes : DEFAULT_PRODUCT_SIZES;
      if (!sizes.includes(item.size)) {
        throw new ApiError(409, `Size ${item.size} is no longer available for ${product.title}.`);
      }
      requested.set(item.productId, (requested.get(item.productId) ?? 0) + item.quantity);
    }

    const reserved = await this.reserveStock(requested, productMap);

    try {
      const items = cartItems.map((item) => {
        const product = productMap.get(item.productId)!;
        const unitPrice = product.finalPrice ?? product.price;
        return {
          productId: product.productId,
          slug: product.slug,
          name: product.title,
          thumbnail: product.thumbnail,
          size: item.size,
          quantity: item.quantity,
          unitPrice,
          lineTotal: unitPrice * item.quantity,
        };
      });
      const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);

      const order = await this.createWithUniqueNumber({
        userId,
        items,
        itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
        subtotal,
        shippingFee: SHIPPING_FEE,
        total: subtotal + SHIPPING_FEE,
        shippingAddress: {
          fullName: address.fullName,
          phone: address.phone,
          line1: address.line1,
          line2: address.line2,
          landmark: address.landmark,
          city: address.city,
          state: address.state,
          postalCode: address.postalCode,
          country: address.country,
        },
        status: 'placed',
        statusHistory: [{ status: 'placed', note: '', at: new Date() }],
      });

      await Cart.updateOne({ userId }, { $set: { items: [] } });
      await this.notifyStatus(userId, order);
      return serializeOrder(order);
    } catch (error) {
      await this.releaseStock(reserved);
      throw error;
    }
  }

  async list(userId: string, filter?: string) {
    const query: Record<string, unknown> = { userId, 'items.0': { $exists: true } };
    if (filter && STATUS_FILTERS[filter]) query.status = { $in: STATUS_FILTERS[filter] };

    const orders = await Order.find(query).sort({ createdAt: -1 }).limit(100).lean<IOrder[]>();
    return orders.map(serializeOrder);
  }

  async get(userId: string, orderId: string) {
    assertObjectId(orderId, 'order id');
    const order = await Order.findOne({ _id: orderId, userId }).lean<IOrder>();
    if (!order || !order.items?.length) throw new ApiError(404, 'Order not found.');
    return serializeOrder(order);
  }

  async cancel(userId: string, orderId: string, reason: string) {
    assertObjectId(orderId, 'order id');

    // Conditional update so two cancel taps (or a cancel racing a status change) can't both win
    const order = await Order.findOneAndUpdate(
      { _id: orderId, userId, status: { $in: CANCELLABLE_STATUSES } },
      {
        $set: { status: 'cancelled', cancelReason: reason },
        $push: { statusHistory: { status: 'cancelled', note: reason, at: new Date() } },
      },
      { new: true }
    ).lean<IOrder>();

    if (!order) {
      const existing = await Order.findOne({ _id: orderId, userId }, 'status').lean<IOrder>();
      if (!existing) throw new ApiError(404, 'Order not found.');
      throw new ApiError(409, 'This order can no longer be cancelled.');
    }

    await this.releaseStock(this.quantitiesByProduct(order));
    await this.notifyStatus(userId, order);
    return serializeOrder(order);
  }

  /**
   * Moves an order along its fulfilment flow (admin only).
   */
  async updateStatus(orderId: string, status: OrderStatus, note: string) {
    assertObjectId(orderId, 'order id');
    const order = await Order.findById(orderId).lean<IOrder>();
    if (!order) throw new ApiError(404, 'Order not found.');
    if (!ORDER_STATUS_FLOW[order.status].includes(status)) {
      throw new ApiError(409, `An order that is ${order.status.replace(/_/g, ' ')} can't move to ${status.replace(/_/g, ' ')}.`);
    }

    const updated = await Order.findOneAndUpdate(
      { _id: orderId, status: order.status },
      { $set: { status }, $push: { statusHistory: { status, note, at: new Date() } } },
      { new: true }
    ).lean<IOrder>();
    if (!updated) throw new ApiError(409, 'The order changed while updating. Please try again.');

    if (status === 'cancelled') await this.releaseStock(this.quantitiesByProduct(updated));
    await this.notifyStatus(updated.userId.toString(), updated);
    return serializeOrder(updated);
  }

  private async reserveStock(requested: Map<string, number>, productMap: Map<string, StockProduct>) {
    const reserved = new Map<string, number>();
    for (const [productId, quantity] of requested) {
      const result = await Product.updateOne(
        { productId, status: 'active', stock: { $gte: quantity } },
        { $inc: { stock: -quantity } }
      );
      if (result.modifiedCount === 0) {
        await this.releaseStock(reserved);
        const product = productMap.get(productId);
        throw new ApiError(
          409,
          product && product.stock > 0
            ? `Only ${product.stock} left in stock for ${product.title}. Update your cart to continue.`
            : `${product?.title ?? 'An item'} just sold out. Remove it from your cart to continue.`
        );
      }
      reserved.set(productId, quantity);
    }
    return reserved;
  }

  private async releaseStock(quantities: Map<string, number>) {
    await Promise.all(
      [...quantities].map(([productId, quantity]) =>
        Product.updateOne({ productId }, { $inc: { stock: quantity } }).catch((error) =>
          console.error(`[OrderService] Failed to restore stock for ${productId}:`, error)
        )
      )
    );
  }

  private quantitiesByProduct(order: IOrder) {
    const quantities = new Map<string, number>();
    for (const item of order.items) {
      quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
    }
    return quantities;
  }

  private async createWithUniqueNumber(data: Record<string, unknown>, attempts = 3) {
    for (let attempt = 1; ; attempt++) {
      try {
        const order = await Order.create({ ...data, orderNumber: generateOrderNumber() });
        return order.toObject() as IOrder;
      } catch (error: any) {
        if (error?.code === 11000 && error?.keyPattern?.orderNumber && attempt < attempts) continue;
        throw error;
      }
    }
  }

  private async notifyStatus(userId: string, order: IOrder) {
    const { title, body } = STATUS_NOTIFICATIONS[order.status](order.orderNumber);
    await notificationService.notify(userId, { type: 'order', title, body, data: { orderId: order._id.toString() } });
  }
}

export const orderService = new OrderService();
export default orderService;
