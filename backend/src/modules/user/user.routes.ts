import { Router } from 'express';
import { userController } from './user.controller';
import { protect } from '../../middleware/auth.middleware';
import { validate } from '../../middleware/validation.middleware';
import { updateProfileSchema, changePasswordSchema } from './user.validation';

import { imageUpload } from '../../middleware/upload.middleware';

export const userRouter = Router();

// Apply auth guard to all user pathways
userRouter.use(protect);

// Retrieve profile of current logged-in user
userRouter.get('/me', userController.getCurrentUser);

// Update user details (name, avatar)
userRouter.patch('/profile', validate(updateProfileSchema), userController.updateProfile);

// Upload profile image
userRouter.post('/profile-image', imageUpload.single('image'), userController.uploadProfileImage);

// Change user password
userRouter.post('/change-password', validate(changePasswordSchema), userController.changePassword);

// Soft delete account
userRouter.delete('/account', userController.deleteAccount);

export default userRouter;
