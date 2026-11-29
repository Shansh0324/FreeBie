import { create } from 'zustand';
import { ICart, ICartItem } from '../types/product.types';
import { cartService } from '../api/services/cart.service';
import { getErrorMessage } from '../utils/errorHandler';

export const cartLineKey = (item: Pick<ICartItem, 'productId' | 'size'>) => `${item.productId}-${item.size}`;

interface CartState {
  items: ICartItem[];
  itemCount: number;
  subtotal: number;
  /** True until the first fetch finishes */
  isLoading: boolean;
  error: string | null;
  /** Lines with a request in flight, keyed by cartLineKey */
  pending: Record<string, boolean>;

  fetchCart: () => Promise<void>;
  /** Throws with a user-facing message (e.g. out of stock) */
  addToCart: (productId: string, size: string, quantity?: number) => Promise<void>;
  setQuantity: (item: ICartItem, quantity: number) => Promise<void>;
  removeFromCart: (item: ICartItem) => Promise<void>;
  clearCart: () => Promise<void>;
  /** Called after checkout: the server already emptied the cart */
  markCheckedOut: () => void;
  /** Wipes local state on logout */
  reset: () => void;
}

const EMPTY_CART = { items: [] as ICartItem[], itemCount: 0, subtotal: 0 };

const applyCart = (cart: ICart) => ({
  items: cart.items,
  itemCount: cart.itemCount,
  subtotal: cart.subtotal,
  error: null,
});

export const useCartStore = create<CartState>()((set, get) => {
  const withPending = async (item: ICartItem, request: () => Promise<ICart>) => {
    const key = cartLineKey(item);
    set((state) => ({ pending: { ...state.pending, [key]: true } }));
    try {
      set(applyCart(await request()));
    } catch (error) {
      const message = getErrorMessage(error);
      set({ error: message });
      throw new Error(message);
    } finally {
      set((state) => {
        const { [key]: _done, ...rest } = state.pending;
        return { pending: rest };
      });
    }
  };

  return {
    ...EMPTY_CART,
    isLoading: true,
    error: null,
    pending: {},

    fetchCart: async () => {
      try {
        set(applyCart(await cartService.getCart()));
      } catch (error) {
        set({ error: getErrorMessage(error) });
      } finally {
        set({ isLoading: false });
      }
    },

    addToCart: async (productId, size, quantity = 1) => {
      try {
        set(applyCart(await cartService.addToCart(productId, size, quantity)));
      } catch (error) {
        throw new Error(getErrorMessage(error));
      }
    },

    setQuantity: async (item, quantity) => {
      if (quantity === item.quantity) return;
      // Show the new quantity right away; the server response (or a refetch on failure) corrects it
      set((state) => ({
        items: state.items.map((line) => (cartLineKey(line) === cartLineKey(item) ? { ...line, quantity } : line)),
      }));
      try {
        await withPending(item, () => cartService.updateQuantity(item.productId, item.size, quantity));
      } catch (error) {
        await get().fetchCart();
        throw error;
      }
    },

    removeFromCart: async (item) => {
      await withPending(item, () => cartService.removeFromCart(item.productId, item.size));
    },

    clearCart: async () => {
      try {
        set(applyCart(await cartService.clearCart()));
      } catch (error) {
        throw new Error(getErrorMessage(error));
      }
    },

    markCheckedOut: () => set({ ...EMPTY_CART, error: null }),

    reset: () => set({ ...EMPTY_CART, isLoading: true, error: null, pending: {} }),
  };
});
