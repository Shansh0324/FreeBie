import { Router, Response } from 'express';
import { protect } from '../../middleware/auth.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiResponse } from '../../utils/ApiResponse';
import { IAuthenticatedRequest } from '../auth/auth.types';
import { profileService } from './profile.service';

/**
 * Style profile: skin tone (from chat photo analysis), body measurements and 3D avatar.
 */
export const profileRouter = Router();

profileRouter.use(protect);

profileRouter.get(
  '/',
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const profile = await profileService.get(req.userId!);
    res.status(200).json(new ApiResponse(200, profile, 'Profile fetched.'));
  })
);

profileRouter.put(
  '/measurements',
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    await profileService.saveMeasurements(req.userId!, req.body);
    const profile = await profileService.get(req.userId!);
    res.status(200).json(new ApiResponse(200, profile, 'Measurements saved.'));
  })
);

profileRouter.put(
  '/avatar',
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const profile = await profileService.saveAvatar(req.userId!, req.body);
    res.status(200).json(new ApiResponse(200, profile, 'Avatar saved.'));
  })
);

export default profileRouter;
