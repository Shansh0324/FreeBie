import apiClient from '../axios/client';
import { ENDPOINTS } from '../endpoints';
import { IOrder, OrderFilter } from '../../types/commerce.types';

export const orderService = {
  /** Places an order for everything in the server-side cart */
  checkout: async (addressId: string): Promise<IOrder> => {
    const response = await apiClient.post(ENDPOINTS.ORDERS.CHECKOUT, { addressId });
    return response.data.data;
  },

  getOrders: async (status?: OrderFilter): Promise<IOrder[]> => {
    const response = await apiClient.get(ENDPOINTS.ORDERS.LIST, { params: status ? { status } : undefined });
    return response.data.data;
  },

  getOrder: async (id: string): Promise<IOrder> => {
    const response = await apiClient.get(ENDPOINTS.ORDERS.DETAIL(id));
    return response.data.data;
  },

  cancelOrder: async (id: string, reason?: string): Promise<IOrder> => {
    const response = await apiClient.post(ENDPOINTS.ORDERS.CANCEL(id), { reason });
    return response.data.data;
  },
};

export default orderService;
