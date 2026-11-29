import { create } from 'zustand';
import { IWishlistItem } from '../types/product.types';
import wishlistService from '../api/services/wishlist.service';
import { logger } from '../utils/logger';
import { getErrorMessage } from '../utils/errorHandler';

interface FavoritesState {
  items: IWishlistItem[];
  isLoading: boolean;
  error: string | null;

  /** Fetch wishlist from backend (call after login) */
  fetchWishlist: () => Promise<void>;

  /** Toggle product in wishlist via backend API. Throws a user-facing message on failure. */
  toggleWishlist: (item: Pick<IWishlistItem, 'productId' | 'name' | 'price' | 'thumbnail'> & Partial<IWishlistItem>) => Promise<void>;

  /** Check if product is in wishlist */
  isInWishlist: (productId: string) => boolean;

  /** Wipes local state on logout */
  reset: () => void;
}

export const useFavoritesStore = create<FavoritesState>()((set, get) => ({
  items: [],
  isLoading: false,
  error: null,

  fetchWishlist: async () => {
    try {
      set({ isLoading: true, error: null });
      const response = await wishlistService.getWishlist();
      set({ items: response.data || [] });
    } catch (error) {
      logger.error('[FavoritesStore] Failed to fetch wishlist:', error);
      set({ error: getErrorMessage(error) });
    } finally {
      set({ isLoading: false });
    }
  },

  toggleWishlist: async (item) => {
    // Optimistic UI update
    const currentItems = get().items;
    const exists = currentItems.some((x) => x.productId === item.productId);

    set({
      items: exists
        ? currentItems.filter((x) => x.productId !== item.productId)
        : [...currentItems, { addedAt: new Date().toISOString(), ...item }],
    });

    try {
      const response = await wishlistService.toggleItem(item.productId);
      // Sync with server response (it includes live price, rating and slug)
      set({ items: response.data.items || [] });
    } catch (error) {
      logger.error('[FavoritesStore] Toggle failed, reverting:', error);
      set({ items: currentItems });
      throw new Error(getErrorMessage(error));
    }
  },

  isInWishlist: (productId) => {
    return get().items.some((item) => item.productId === productId);
  },

  reset: () => set({ items: [], isLoading: false, error: null }),
}));
