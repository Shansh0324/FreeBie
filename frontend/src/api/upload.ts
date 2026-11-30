import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { API_BASE_URL } from '../config/api';
import { useAuthStore } from '../store/useAuthStore';
import { refreshAccessToken } from './axios/interceptors';
import { ApiResponse } from '../types/api.types';
import { logger } from '../utils/logger';

const UPLOAD_TIMEOUT_MS = 60000;

export class UploadError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

/**
 * Shrinks a photo before upload; phone photos are far larger than anything the app displays.
 */
export const prepareImage = async (uri: string, width = 1080): Promise<string> => {
  try {
    const rendered = await ImageManipulator.manipulate(uri).resize({ width }).renderAsync();
    const saved = await rendered.saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
    return saved.uri;
  } catch (error) {
    logger.warn('[Upload] Could not resize image, uploading original:', error);
    return uri;
  }
};

// Global fetch is expo/fetch (SDK 58), which rejects RN's `{ uri, name, type }` parts;
// it needs a Blob-like with bytes(), which expo-file-system's File is.
export const appendImage = (formData: FormData, field: string, uri: string) => {
  formData.append(field, new File(uri));
};

/**
 * Sends a multipart request with the user's token. Uses fetch (axios mangles RN FormData
 * boundaries), so it renews an expired token itself and retries once.
 */
export const uploadMultipart = async <T>(
  path: string,
  formData: FormData,
  method: 'POST' | 'PATCH' | 'PUT' = 'POST'
): Promise<ApiResponse<T>> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);

  const send = (token: string | null) =>
    fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      body: formData,
      signal: controller.signal,
    });

  try {
    let response = await send(useAuthStore.getState().accessToken);
    if (response.status === 401) {
      response = await send(await refreshAccessToken());
    }

    const body = await response.json().catch(() => null);
    if (!response.ok) {
      throw new UploadError(body?.message || 'Upload failed. Please try again.', response.status);
    }
    return body as ApiResponse<T>;
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw new UploadError('Upload timed out. Check your connection and try again.');
    }
    if (error instanceof UploadError) throw error;
    throw new UploadError("Couldn't reach the server. Check your connection and try again.");
  } finally {
    clearTimeout(timeoutId);
  }
};
