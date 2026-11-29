import axiosClient from '../../../api/axios/client';
import { ENDPOINTS } from '../../../api/endpoints';
import { appendImage, prepareImage, uploadMultipart } from '../../../api/upload';

export interface WardrobeItem {
  id: string;
  userId: string;
  name: string;
  imageUrl: string;
  category: string;
  color?: string;
  brand?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface WardrobeItemFields {
  name?: string;
  category: string;
  color: string;
  brand?: string;
  notes?: string;
}

const toFormData = async (fields: Partial<WardrobeItemFields>, imageUri?: string) => {
  const formData = new FormData();
  Object.entries(fields).forEach(([key, value]) => {
    if (value !== undefined) formData.append(key, String(value).trim());
  });
  if (imageUri) appendImage(formData, 'image', await prepareImage(imageUri));
  return formData;
};

export const wardrobeService = {
  getCategories: async (): Promise<string[]> => {
    const response = await axiosClient.get(ENDPOINTS.WARDROBE.CATEGORIES);
    return response.data.data;
  },

  getWardrobeItems: async (category?: string): Promise<WardrobeItem[]> => {
    const response = await axiosClient.get(ENDPOINTS.WARDROBE.LIST, { params: category ? { category } : undefined });
    return response.data.data;
  },

  /** Uploads the photo and creates the item in one request */
  createWardrobeItem: async (fields: WardrobeItemFields, imageUri: string): Promise<WardrobeItem> => {
    const response = await uploadMultipart<WardrobeItem>(ENDPOINTS.WARDROBE.LIST, await toFormData(fields, imageUri));
    return response.data;
  },

  /** Updates fields, and replaces the photo when a new one is given */
  updateWardrobeItem: async (id: string, fields: Partial<WardrobeItemFields>, imageUri?: string): Promise<WardrobeItem> => {
    const response = await uploadMultipart<WardrobeItem>(ENDPOINTS.WARDROBE.DETAIL(id), await toFormData(fields, imageUri), 'PATCH');
    return response.data;
  },

  deleteWardrobeItem: async (id: string): Promise<void> => {
    await axiosClient.delete(ENDPOINTS.WARDROBE.DETAIL(id));
  },
};
