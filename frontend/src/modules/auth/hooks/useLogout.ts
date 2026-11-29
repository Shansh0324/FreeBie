import { useAuthStore } from '../../../store/useAuthStore';
import secureStorage from '../../../utils/secureStorage';
import { STORAGE_KEYS } from '../../../constants/storage';
import authService from '../../../api/services/auth.service';
import { logger } from '../../../utils/logger';
import { resetUserState } from '../../../store/resetUserState';

export const useLogout = () => {
  const clearCredentials = useAuthStore((state) => state.clearCredentials);

  const handleLogout = async () => {
    try {
      logger.info('[useLogout] Retrieving active refresh token from SecureStore...');
      const refreshToken = await secureStorage.get(STORAGE_KEYS.REFRESH_TOKEN);
      
      if (refreshToken) {
        logger.info('[useLogout] Requesting session revocation from server...');
        await authService.logout({ refreshToken });
      }
    } catch (error) {
      logger.error('[useLogout] Session revocation server warning (silent fallback to local wipe)', error);
    } finally {
      // Always wipe credentials locally even if server logout request fails
      logger.info('[useLogout] Flushing local session caches and token storage...');
      await secureStorage.remove(STORAGE_KEYS.REFRESH_TOKEN).catch(() => undefined);
      resetUserState();
      clearCredentials();
    }
  };

  return {
    logout: handleLogout,
  };
};

export default useLogout;
