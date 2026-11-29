import { Router, Response } from 'express';
import { protect } from '../../middleware/auth.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiResponse } from '../../utils/ApiResponse';
import { parsePagination } from '../../utils/query';
import { IAuthenticatedRequest } from '../auth/auth.types';
import { notificationService } from './notification.service';

export const notificationRouter = Router();

notificationRouter.use(protect);

notificationRouter.get(
  '/',
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const { page, limit } = parsePagination(req.query);
    const result = await notificationService.list(req.userId!, page, limit);
    res.status(200).json(new ApiResponse(200, result, 'Notifications fetched.'));
  })
);

notificationRouter.get(
  '/unread-count',
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const unreadCount = await notificationService.unreadCount(req.userId!);
    res.status(200).json(new ApiResponse(200, { unreadCount }, 'Unread count fetched.'));
  })
);

notificationRouter.patch(
  '/read-all',
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    await notificationService.markAllRead(req.userId!);
    res.status(200).json(new ApiResponse(200, null, 'All notifications marked as read.'));
  })
);

notificationRouter.patch(
  '/:id/read',
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const notification = await notificationService.markRead(req.userId!, req.params.id);
    res.status(200).json(new ApiResponse(200, notification, 'Notification marked as read.'));
  })
);

notificationRouter.delete(
  '/:id',
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    await notificationService.remove(req.userId!, req.params.id);
    res.status(200).json(new ApiResponse(200, null, 'Notification deleted.'));
  })
);

export default notificationRouter;
