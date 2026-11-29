export type AddressLabel = 'Home' | 'Work' | 'Other';

export interface IAddress {
  _id: string;
  label: AddressLabel;
  fullName: string;
  phone: string;
  line1: string;
  line2?: string;
  landmark?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AddressInput = Omit<IAddress, '_id' | 'country' | 'createdAt' | 'updatedAt' | 'isDefault'> & {
  isDefault?: boolean;
};

export type OrderStatus = 'placed' | 'packed' | 'shipped' | 'out_for_delivery' | 'delivered' | 'cancelled';
export type OrderFilter = 'active' | 'completed' | 'cancelled';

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

export interface IOrderStatusEvent {
  status: OrderStatus;
  note: string;
  at: string;
}

export interface IOrder {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  items: IOrderItem[];
  itemCount: number;
  subtotal: number;
  shippingFee: number;
  total: number;
  shippingAddress: Omit<IAddress, '_id' | 'label' | 'isDefault' | 'createdAt' | 'updatedAt'>;
  statusHistory: IOrderStatusEvent[];
  cancelReason: string;
  canCancel: boolean;
  createdAt: string;
  updatedAt: string;
}

export type NotificationType = 'order' | 'try_on' | 'account';

export interface INotification {
  _id: string;
  type: NotificationType;
  title: string;
  body: string;
  data: { orderId?: string; productId?: string; jobId?: string };
  readAt: string | null;
  createdAt: string;
}

export interface INotificationPage {
  items: INotification[];
  unreadCount: number;
  pagination: { page: number; limit: number; total: number; hasNextPage: boolean };
}

export interface IMeasurementProfile {
  raw_measurements: Partial<Record<'shoulder' | 'chest' | 'waist' | 'hip' | 'arm_length' | 'leg_length' | 'inseam', number>>;
  /** Size per garment type, e.g. { shirt: 'M', t_shirt: 'L', jeans: '32' } */
  recommended_sizes: Record<string, string>;
  body_type?: string;
  confidence?: number;
  /** Height the scan was calibrated with, in cm */
  height_cm?: number;
}

export interface IStyleProfile {
  skinTone: {
    skinTone: string;
    undertone: string;
    season: string;
  } | null;
  measurements: IMeasurementProfile | null;
  avatar: { avatar_id: string; avatar_url: string; version: number; body_type?: string; generated_at: string } | null;
  updatedAt: string | null;
}
