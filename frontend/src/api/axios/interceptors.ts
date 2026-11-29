import axios, { AxiosInstance, AxiosError, InternalAxiosRequestConfig } from 'axios';
import secureStorage from '../../utils/secureStorage';
import { STORAGE_KEYS } from '../../constants/storage';
import { logger } from '../../utils/logger';
import { ENDPOINTS } from '../endpoints';

const REFRESH_TIMEOUT_MS = 15000;

let refreshBaseUrl = '';
let handleTokenRefreshed: (accessToken: string) => void = () => {};
let handleAuthFailure: () => void = () => {};

// Concurrent 401s share one in-flight refresh instead of each starting their own
let refreshPromise: Promise<string> | null = null;

class SessionRejectedError extends Error {}

/**
 * Only the server rejecting the refresh token ends the session. Network errors, timeouts,
 * rate limits (429) and server errors (5xx) are temporary, e.g. the dev server restarting,
 * so the user stays logged in and the next request simply tries again.
 */
const isSessionRejected = (error: any): boolean => {
  if (error instanceof SessionRejectedError) return true;
  const status = error?.response?.status;
  return status === 401 || status === 403;
};

const performRefresh = async (): Promise<string> => {
  const refreshToken = await secureStorage.get(STORAGE_KEYS.REFRESH_TOKEN);
  if (!refreshToken) {
    throw new SessionRejectedError('Refresh token is missing from SecureStore');
  }

  logger.info('[Interceptors] Attempting silent token rotation...');

  // Bare axios call to avoid interceptor loops
  const response = await axios.post(
    `${refreshBaseUrl}${ENDPOINTS.AUTH.REFRESH}`,
    { refreshToken },
    { timeout: REFRESH_TIMEOUT_MS }
  );
  const { accessToken, refreshToken: newRefreshToken } = response.data.data;

  await secureStorage.set(STORAGE_KEYS.REFRESH_TOKEN, newRefreshToken);
  handleTokenRefreshed(accessToken);
  return accessToken;
};

/**
 * Gets a new access token using the stored refresh token. Logs the user out only if the
 * server rejected the session. Also used by requests that bypass axios (e.g. multipart fetch).
 */
export const refreshAccessToken = (): Promise<string> => {
  if (!refreshPromise) {
    refreshPromise = performRefresh()
      .catch((error) => {
        if (isSessionRejected(error)) {
          logger.warn(`[Interceptors] Session rejected, logging out: ${error?.message}`);
          handleAuthFailure();
        } else if (!axios.isCancel(error)) {
          logger.warn(`[Interceptors] Token refresh failed temporarily, staying logged in: ${error?.message}`);
        }
        throw error;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
};

export const setupInterceptors = (
  axiosInstance: AxiosInstance,
  getAccessToken: () => string | null,
  onTokenRefreshed: (accessToken: string) => void,
  onAuthFailure: () => void
): void => {
  refreshBaseUrl = axiosInstance.defaults.baseURL || '';
  handleTokenRefreshed = onTokenRefreshed;
  handleAuthFailure = onAuthFailure;

  // 1. Request Interceptor: Attach Access Token from Zustand store state memory
  axiosInstance.interceptors.request.use(
    (config: InternalAxiosRequestConfig) => {
      const token = getAccessToken();
      if (token && config.headers) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      return config;
    },
    (error: AxiosError) => {
      return Promise.reject(error);
    }
  );

  // 2. Response Interceptor: Manage Expired Tokens (401) dynamically
  axiosInstance.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
      const originalRequest: any = error.config;

      // Strict AbortController suppression: do not log or run rotation for cancelled requests
      if (axios.isCancel(error) || error.code === 'ERR_CANCELED' || error.message === 'canceled') {
        return Promise.reject(error);
      }

      // If error is not 401 or has already been retried, bubble it up
      if (!error.response || error.response.status !== 401 || originalRequest._retry) {
        return Promise.reject(error);
      }

      // Login and refresh failures are handled by their callers
      if (
        originalRequest.url?.includes(ENDPOINTS.AUTH.LOGIN) ||
        originalRequest.url?.includes(ENDPOINTS.AUTH.REFRESH)
      ) {
        return Promise.reject(error);
      }

      originalRequest._retry = true;

      try {
        const newAccessToken = await refreshAccessToken();
        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return axiosInstance(originalRequest);
      } catch (refreshError) {
        return Promise.reject(refreshError);
      }
    }
  );
};

export default setupInterceptors;
