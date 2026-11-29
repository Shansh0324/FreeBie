import client from '../axios/client';
import ENDPOINTS from '../endpoints';
import { ApiResponse } from '../../types/api.types';
import { IWishlistItem } from '../../types/product.types';
import { logger } from '../../utils/logger';

export interface WishlistToggleResponse {
  added: boolean;
  items: IWishlistItem[];
}

export const wishlistService = {
  /**
   * Get user's wishlist from backend
   */
  getWishlist: async (): Promise<ApiResponse<IWishlistItem[]>> => {
    try {
      const response = await client.get<ApiResponse<IWishlistItem[]>>(ENDPOINTS.WISHLIST.LIST);
      return response.data;
    } catch (error) {
      logger.error('[WishlistService] Error fetching wishlist:', error);
      throw error;
    }
  },

  /**
   * Toggle item in wishlist (add/remove)
   */
  toggleItem: async (productId: string): Promise<ApiResponse<WishlistToggleResponse>> => {
    try {
      const response = await client.post<ApiResponse<WishlistToggleResponse>>(ENDPOINTS.WISHLIST.TOGGLE, { productId });
      return response.data;
    } catch (error) {
      logger.error('[WishlistService] Error toggling wishlist item:', error);
      throw error;
    }
  },

  /**
   * Remove specific item
   */
  removeItem: async (productId: string): Promise<ApiResponse<IWishlistItem[]>> => {
    try {
      const response = await client.delete<ApiResponse<IWishlistItem[]>>(ENDPOINTS.WISHLIST.REMOVE(productId));
      return response.data;
    } catch (error) {
      logger.error('[WishlistService] Error removing wishlist item:', error);
      throw error;
    }
  },
};

export default wishlistService;
