import { Response } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiResponse } from '../../utils/ApiResponse';
import { IAuthenticatedRequest } from '../auth/auth.types';
import { orderService } from './order.service';

export const checkout = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
  const order = await orderService.checkout(req.userId!, req.body.addressId);
  res.status(201).json(new ApiResponse(201, order, 'Order placed.'));
});

export const getOrders = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
  const orders = await orderService.list(req.userId!, req.query.status as string | undefined);
  res.status(200).json(new ApiResponse(200, orders, 'Orders fetched.'));
});

export const getOrder = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
  const order = await orderService.get(req.userId!, req.params.id);
  res.status(200).json(new ApiResponse(200, order, 'Order fetched.'));
});

export const cancelOrder = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
  const order = await orderService.cancel(req.userId!, req.params.id, req.body.reason ?? '');
  res.status(200).json(new ApiResponse(200, order, 'Order cancelled.'));
});

export const updateOrderStatus = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
  const order = await orderService.updateStatus(req.params.id, req.body.status, req.body.note ?? '');
  res.status(200).json(new ApiResponse(200, order, 'Order status updated.'));
});
