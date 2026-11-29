import apiClient from '../axios/client';
import { ENDPOINTS } from '../endpoints';
import { INotification, INotificationPage } from '../../types/commerce.types';

export const notificationService = {
  list: async (page = 1, limit = 20): Promise<INotificationPage> => {
    const response = await apiClient.get(ENDPOINTS.NOTIFICATIONS.LIST, { params: { page, limit } });
    return response.data.data;
  },

  unreadCount: async (): Promise<number> => {
    const response = await apiClient.get(ENDPOINTS.NOTIFICATIONS.UNREAD_COUNT);
    return response.data.data.unreadCount;
  },

  markRead: async (id: string): Promise<INotification> => {
    const response = await apiClient.patch(ENDPOINTS.NOTIFICATIONS.READ(id));
    return response.data.data;
  },

  markAllRead: async (): Promise<void> => {
    await apiClient.patch(ENDPOINTS.NOTIFICATIONS.READ_ALL);
  },

  remove: async (id: string): Promise<void> => {
    await apiClient.delete(ENDPOINTS.NOTIFICATIONS.DETAIL(id));
  },
};

export default notificationService;
