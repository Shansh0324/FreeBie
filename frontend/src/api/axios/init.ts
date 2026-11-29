import client from './client';
import setupInterceptors from './interceptors';
import { useAuthStore } from '../../store/useAuthStore';
import { logger } from '../../utils/logger';
import { resetUserState } from '../../store/resetUserState';

export const initializeAxiosInterceptors = (): void => {
  setupInterceptors(
    client,
    // 1. Get access token lazily from Zustand to avoid circular imports
    () => {
      return useAuthStore.getState().accessToken;
    },
    // 2. Update access token on successful rotation
    (newAccessToken: string) => {
      const state = useAuthStore.getState();
      if (state.user) {
        state.setCredentials(state.user, {
          accessToken: newAccessToken,
          refreshToken: '', // Kept securely in SecureStore, not in Zustand store persistence
        });
      }
    },
    // 3. Dispatch logout clear action on refresh failure
    () => {
      logger.info('[AxiosInit] Auth failure detected in intercepts, logging user out...');
      resetUserState();
      useAuthStore.getState().clearCredentials();
    }
  );
};

export default initializeAxiosInterceptors;
