import apiClient from '../axios/client';
import { ENDPOINTS } from '../endpoints';
import { IStyleProfile } from '../../types/commerce.types';

export const profileService = {
  /** Skin tone, body measurements and 3D avatar saved for the user */
  get: async (): Promise<IStyleProfile> => {
    const response = await apiClient.get(ENDPOINTS.PROFILE.GET);
    return response.data.data;
  },

  /** Saves a measurement scan result (aiMeasurementSystem response shape) */
  saveMeasurements: async (scan: {
    measurements: Record<string, number>;
    recommended_sizes?: Record<string, string>;
    body_type?: string;
    confidence?: number;
    height_cm?: number;
  }): Promise<IStyleProfile> => {
    const response = await apiClient.put(ENDPOINTS.PROFILE.MEASUREMENTS, scan);
    return response.data.data;
  },

  saveAvatar: async (avatar: {
    avatar_id: string;
    avatar_url: string;
    version?: number;
    body_type?: string;
    generated_at?: string;
  }): Promise<IStyleProfile> => {
    const response = await apiClient.put(ENDPOINTS.PROFILE.AVATAR, avatar);
    return response.data.data;
  },
};

export default profileService;
