import { Response } from 'express';
import { wishlistService } from './wishlist.service';
import { ApiResponse } from '../../utils/ApiResponse';
import { asyncHandler } from '../../utils/asyncHandler';
import { IAuthenticatedRequest } from '../auth/auth.types';

export class WishlistController {
  /**
   * GET /wishlist
   */
  getWishlist = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const items = await wishlistService.getWishlist(req.userId!);
    res.status(200).json(new ApiResponse(200, items, 'Wishlist fetched successfully.'));
  });

  /**
   * POST /wishlist/toggle
   * Body: { productId }
   */
  toggleItem = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const result = await wishlistService.toggleItem(req.userId!, req.body.productId);
    const message = result.added ? 'Added to wishlist.' : 'Removed from wishlist.';
    res.status(200).json(new ApiResponse(200, result, message));
  });

  /**
   * DELETE /wishlist/:productId
   */
  removeItem = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const items = await wishlistService.removeItem(req.userId!, req.params.productId);
    res.status(200).json(new ApiResponse(200, items, 'Item removed from wishlist.'));
  });

  /**
   * DELETE /wishlist
   */
  clearWishlist = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    await wishlistService.clearWishlist(req.userId!);
    res.status(200).json(new ApiResponse(200, null, 'Wishlist cleared.'));
  });
}

export const wishlistController = new WishlistController();
export default wishlistController;
