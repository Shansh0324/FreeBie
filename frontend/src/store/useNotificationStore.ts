import { create } from 'zustand';
import notificationService from '../api/services/notification.service';

interface NotificationState {
  unreadCount: number;
  refreshUnreadCount: () => Promise<void>;
  setUnreadCount: (count: number) => void;
  reset: () => void;
}

/**
 * Unread notification count for the bell badges. The notifications screen owns the list itself.
 */
export const useNotificationStore = create<NotificationState>()((set) => ({
  unreadCount: 0,

  refreshUnreadCount: async () => {
    try {
      set({ unreadCount: await notificationService.unreadCount() });
    } catch {
      // A missing badge is not worth an error message; the next refresh will retry
    }
  },

  setUnreadCount: (count) => set({ unreadCount: Math.max(0, count) }),

  reset: () => set({ unreadCount: 0 }),
}));
