import apiClient from '../axios/client';
import { ENDPOINTS } from '../endpoints';
import { AddressInput, IAddress } from '../../types/commerce.types';

export const addressService = {
  list: async (): Promise<IAddress[]> => {
    const response = await apiClient.get(ENDPOINTS.ADDRESSES.LIST);
    return response.data.data;
  },

  create: async (input: AddressInput): Promise<IAddress> => {
    const response = await apiClient.post(ENDPOINTS.ADDRESSES.LIST, input);
    return response.data.data;
  },

  update: async (id: string, input: Partial<AddressInput>): Promise<IAddress> => {
    const response = await apiClient.patch(ENDPOINTS.ADDRESSES.DETAIL(id), input);
    return response.data.data;
  },

  setDefault: async (id: string): Promise<IAddress> => {
    const response = await apiClient.patch(ENDPOINTS.ADDRESSES.SET_DEFAULT(id));
    return response.data.data;
  },

  remove: async (id: string): Promise<void> => {
    await apiClient.delete(ENDPOINTS.ADDRESSES.DETAIL(id));
  },
};

export default addressService;
