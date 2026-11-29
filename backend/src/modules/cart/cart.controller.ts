import { Response } from 'express';
import { CartService } from './cart.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiResponse } from '../../utils/ApiResponse';
import { IAuthenticatedRequest } from '../auth/auth.types';

export class CartController {
  public static getCart = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const cart = await CartService.getCart(req.userId!);
    res.status(200).json(new ApiResponse(200, { cart }, 'Cart fetched.'));
  });

  public static addToCart = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const { productId, size, quantity } = req.body;
    const cart = await CartService.addToCart(req.userId!, productId, size, quantity);
    res.status(200).json(new ApiResponse(200, { cart }, 'Added to cart.'));
  });

  public static updateQuantity = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const { productId, size, quantity } = req.body;
    const cart = await CartService.updateQuantity(req.userId!, productId, size, quantity);
    res.status(200).json(new ApiResponse(200, { cart }, 'Cart updated.'));
  });

  public static removeFromCart = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const { productId, size } = req.params;
    const cart = await CartService.removeFromCart(req.userId!, productId, size);
    res.status(200).json(new ApiResponse(200, { cart }, 'Removed from cart.'));
  });

  public static clearCart = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const cart = await CartService.clearCart(req.userId!);
    res.status(200).json(new ApiResponse(200, { cart }, 'Cart cleared.'));
  });
}
