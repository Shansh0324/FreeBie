import client from '../axios/client';
import ENDPOINTS from '../endpoints';
import { IProductAPI, IPaginatedProductResponse, IProductCategory, IProductColor } from '../../types/product.types';
import { ApiResponse } from '../../types/api.types';
import { logger } from '../../utils/logger';
import axios from 'axios';

interface ProductFilters {
  category?: string;
  collection?: string;
  color?: string;
  status?: string;
  tag?: string;
  minPrice?: number;
  maxPrice?: number;
  sortBy?: string;
  order?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export const productService = {
  /**
   * Fetch a paginated list of products with optional filters
   */
  getProducts: async (
    filters?: ProductFilters,
    signal?: AbortSignal
  ): Promise<ApiResponse<IPaginatedProductResponse>> => {
    try {
      const response = await client.get<ApiResponse<IPaginatedProductResponse>>(
        ENDPOINTS.PRODUCTS.LIST,
        {
          params: filters,
          signal,
        }
      );
      return response.data;
    } catch (error) {
      if (!axios.isCancel(error)) {
        logger.error('[ProductService] Error fetching products:', error);
      }
      throw error;
    }
  },

  /**
   * Search for products with debounce and cancellation support
   */
  searchProducts: async (
    query: string,
    page: number = 1,
    limit: number = 20,
    signal?: AbortSignal
  ): Promise<ApiResponse<IPaginatedProductResponse>> => {
    try {
      const response = await client.get<ApiResponse<IPaginatedProductResponse>>(
        ENDPOINTS.PRODUCTS.SEARCH,
        {
          params: { q: query, page, limit },
          signal,
        }
      );
      return response.data;
    } catch (error) {
      if (!axios.isCancel(error)) {
        logger.error('[ProductService] Error searching products:', error);
      }
      throw error;
    }
  },

  /**
   * Get a single product by slug
   */
  getProductBySlug: async (slug: string): Promise<ApiResponse<IProductAPI>> => {
    try {
      const response = await client.get<ApiResponse<IProductAPI>>(
        ENDPOINTS.PRODUCTS.BY_SLUG(slug)
      );
      return response.data;
    } catch (error) {
      logger.error('[ProductService] Error fetching product by slug:', error);
      throw error;
    }
  },

  /**
   * Get trending products feed
   */
  getTrendingProducts: async (limit: number = 10): Promise<ApiResponse<IProductAPI[]>> => {
    try {
      const response = await client.get<ApiResponse<IProductAPI[]>>(
        ENDPOINTS.PRODUCTS.TRENDING,
        {
          params: { limit },
        }
      );
      return response.data;
    } catch (error) {
      logger.error('[ProductService] Error fetching trending products:', error);
      throw error;
    }
  },

  /**
   * Colours that active products come in, most common first
   */
  getColors: async (): Promise<ApiResponse<IProductColor[]>> => {
    const response = await client.get(ENDPOINTS.PRODUCTS.COLORS);
    return response.data;
  },

  /**
   * Categories that have active products, with real counts and a sample image
   */
  getCategories: async (): Promise<ApiResponse<IProductCategory[]>> => {
    const response = await client.get(ENDPOINTS.PRODUCTS.CATEGORIES);
    return response.data;
  },

  /**
   * Add a review to a product
   */
  addReview: async (slug: string, rating: number, comment: string): Promise<ApiResponse<IProductAPI>> => {
    try {
      const response = await client.post<ApiResponse<IProductAPI>>(
        ENDPOINTS.PRODUCTS.REVIEWS(slug),
        { rating, comment }
      );
      return response.data;
    } catch (error) {
      logger.error('[ProductService] Error adding review:', error);
      throw error;
    }
  }
};

export default productService;
