import client from '../axios/client';
import { ENDPOINTS } from '../endpoints';
import { ApiResponse } from '../../types/api.types';
import { logger } from '../../utils/logger';
import { useAuthStore } from '../../store/useAuthStore';
import { API_BASE_URL } from '../../config/api';
import { refreshAccessToken } from '../axios/interceptors';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

export type TryOnStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface ITryOnJob {
  jobId: string;
  status: TryOnStatus;
  progressMessage: string;
  provider: string;
  error: string;
  resultUrl: string | null;
  historyId: string;
}

// The try-on models work at 768x1024, so a full-resolution photo only slows the upload
const TRY_ON_IMAGE_WIDTH = 768;
const START_REQUEST_TIMEOUT_MS = 60000;

const resizeForTryOn = async (imageUri: string): Promise<string> => {
  try {
    const rendered = await ImageManipulator.manipulate(imageUri).resize({ width: TRY_ON_IMAGE_WIDTH }).renderAsync();
    const saved = await rendered.saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
    return saved.uri;
  } catch (error) {
    logger.warn('[AIService] Could not resize try-on image, uploading original:', error);
    return imageUri;
  }
};

export const aiService = {
  /**
   * Starts a virtual try-on job on the backend. Generation runs in the background on free
   * GPU servers and can take minutes, so poll getTryOnStatus with the returned jobId.
   * @param imageUri The local URI of the user's picked image (null to use their profile image)
   * @param productId The catalogue ID of the product
   * @param garmentUrl The image URL of the garment (the product image)
   */
  startVirtualTryOn: async (
    imageUri: string | null,
    productId: string,
    garmentUrl: string
  ): Promise<ApiResponse<ITryOnJob>> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), START_REQUEST_TIMEOUT_MS);

    try {
      logger.info(`[AIService] Starting try-on job for product ${productId}...`);

      const formData = new FormData();
      formData.append('productId', productId);
      formData.append('garmentUrl', garmentUrl);

      if (imageUri) {
        const uploadUri = await resizeForTryOn(imageUri);
        // @ts-ignore React Native FormData file format
        formData.append('image', {
          uri: uploadUri,
          name: 'try-on-image.jpg',
          type: 'image/jpeg',
        });
      }

      // Use native fetch to avoid Axios FormData boundary issues in React Native
      const postTryOn = (token: string | null) =>
        fetch(`${API_BASE_URL}${ENDPOINTS.AI.TRY_ON}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            // Do NOT set Content-Type, fetch will automatically set it with the correct boundary
          },
          body: formData,
          signal: controller.signal,
        });

      let fetchResponse = await postTryOn(useAuthStore.getState().accessToken);

      // fetch bypasses the axios interceptors, so renew an expired access token here and retry once
      if (fetchResponse.status === 401) {
        const newAccessToken = await refreshAccessToken();
        fetchResponse = await postTryOn(newAccessToken);
      }

      if (!fetchResponse.ok) {
        let errorMsg = 'Failed to start try-on.';
        try {
          const errData = await fetchResponse.json();
          errorMsg = errData.message || errorMsg;
        } catch (e) {}
        throw new Error(errorMsg);
      }

      const responseData: ApiResponse<ITryOnJob> = await fetchResponse.json();
      logger.info(`[AIService] Try-on job started: ${responseData.data.jobId}`);
      return responseData;
    } catch (error: any) {
      logger.error('[AIService] Error starting Virtual Try-On:', error);
      if (error?.name === 'AbortError') {
        throw new Error('Upload timed out. Check your connection and try again.');
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  /**
   * Fetches the current state of a try-on job.
   */
  getTryOnStatus: async (jobId: string): Promise<ApiResponse<ITryOnJob>> => {
    const response = await client.get(ENDPOINTS.AI.TRY_ON_STATUS(jobId));
    return response.data;
  },

  /**
   * Fetches the try-on history for the authenticated user.
   */
  getTryOnHistory: async (): Promise<ApiResponse<{ history: any[] }>> => {
    try {
      const response = await client.get(ENDPOINTS.AI.HISTORY);
      return response.data;
    } catch (error) {
      logger.error('[AIService] Error fetching Try-On history:', error);
      throw error;
    }
  }
};

export default aiService;
