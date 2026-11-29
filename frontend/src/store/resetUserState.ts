import AsyncStorage from '@react-native-async-storage/async-storage';
import { queryClient } from '../api/queryClient';
import { useCartStore } from './useCartStore';
import { useFavoritesStore } from './useFavoritesStore';
import { useNotificationStore } from './useNotificationStore';

/**
 * Clears everything cached for the signed-in user, so the next account on this device
 * never sees the previous one's cart, wishlist, orders or chats.
 */
export const resetUserState = () => {
  useCartStore.getState().reset();
  useFavoritesStore.getState().reset();
  useNotificationStore.getState().reset();
  queryClient.clear();
  // The cart used to be cached on the device; drop any copy left by older app versions
  AsyncStorage.removeItem('cart-storage').catch(() => undefined);
};

export default resetUserState;
