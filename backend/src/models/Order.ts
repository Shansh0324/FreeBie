import { Schema, model, Types } from 'mongoose';

export const ORDER_STATUSES = ['placed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Statuses from which the customer can still cancel */
export const CANCELLABLE_STATUSES: OrderStatus[] = ['placed', 'packed'];

/** Allowed forward moves for an order (cancellation is handled separately) */
export const ORDER_STATUS_FLOW: Record<OrderStatus, OrderStatus[]> = {
  placed: ['packed', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['out_for_delivery'],
  out_for_delivery: ['delivered'],
  delivered: [],
  cancelled: [],
};

export interface IOrderItem {
  productId: string;
  slug: string;
  name: string;
  thumbnail: string;
  size: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface IOrderAddress {
  fullName: string;
  phone: string;
  line1: string;
  line2: string;
  landmark: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface IOrderStatusEvent {
  status: OrderStatus;
  note: string;
  at: Date;
}

export interface IOrder {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  orderNumber: string;
  items: IOrderItem[];
  itemCount: number;
  subtotal: number;
  shippingFee: number;
  total: number;
  shippingAddress: IOrderAddress;
  status: OrderStatus;
  statusHistory: IOrderStatusEvent[];
  cancelReason: string;
  createdAt: Date;
  updatedAt: Date;
}

const orderItemSchema = new Schema<IOrderItem>(
  {
    productId: { type: String, required: true },
    slug: { type: String, required: true },
    name: { type: String, required: true },
    thumbnail: { type: String, required: true },
    size: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const orderAddressSchema = new Schema<IOrderAddress>(
  {
    fullName: { type: String, required: true },
    phone: { type: String, required: true },
    line1: { type: String, required: true },
    line2: { type: String, default: '' },
    landmark: { type: String, default: '' },
    city: { type: String, required: true },
    state: { type: String, required: true },
    postalCode: { type: String, required: true },
    country: { type: String, required: true },
  },
  { _id: false }
);

const statusEventSchema = new Schema<IOrderStatusEvent>(
  {
    status: { type: String, enum: ORDER_STATUSES, required: true },
    note: { type: String, default: '' },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const orderSchema = new Schema<IOrder>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    orderNumber: { type: String, required: true, unique: true },
    items: { type: [orderItemSchema], required: true },
    itemCount: { type: Number, required: true, min: 1 },
    subtotal: { type: Number, required: true, min: 0 },
    shippingFee: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },
    // The address is copied onto the order so later edits to the address book don't rewrite history
    shippingAddress: { type: orderAddressSchema, required: true },
    status: { type: String, enum: ORDER_STATUSES, default: 'placed' },
    statusHistory: { type: [statusEventSchema], default: [] },
    cancelReason: { type: String, default: '' },
  },
  { timestamps: true }
);

orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ userId: 1, status: 1 });

export const Order = model<IOrder>('Order', orderSchema);
export default Order;
