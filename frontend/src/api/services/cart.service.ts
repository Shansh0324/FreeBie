import api from '../axios/client';
import { ENDPOINTS } from '../endpoints';
import { ICart } from '../../types/product.types';

// Every cart call returns the full, server-priced cart
export const cartService = {
  getCart: async (): Promise<ICart> => {
    const response = await api.get(ENDPOINTS.CART.GET);
    return response.data.data.cart;
  },

  addToCart: async (productId: string, size: string, quantity = 1): Promise<ICart> => {
    const response = await api.post(ENDPOINTS.CART.ADD, { productId, size, quantity });
    return response.data.data.cart;
  },

  updateQuantity: async (productId: string, size: string, quantity: number): Promise<ICart> => {
    const response = await api.put(ENDPOINTS.CART.QUANTITY, { productId, size, quantity });
    return response.data.data.cart;
  },

  removeFromCart: async (productId: string, size: string): Promise<ICart> => {
    const response = await api.delete(ENDPOINTS.CART.REMOVE(productId, size));
    return response.data.data.cart;
  },

  clearCart: async (): Promise<ICart> => {
    const response = await api.delete(ENDPOINTS.CART.CLEAR);
    return response.data.data.cart;
  },
};

export default cartService;
