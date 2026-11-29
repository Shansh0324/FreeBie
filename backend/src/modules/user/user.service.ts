import userRepository from './user.repository';
import authRepository from '../auth/auth.repository';
import { ApiError } from '../../utils/ApiError';
import { MESSAGES } from '../../constants/messages';
import { hashPassword, comparePassword } from '../../utils/password';
import { sendEmail, emailTemplates } from '../../utils/email';
import { IUser } from '../auth/auth.types';
import { cloudinaryService } from '../upload/cloudinary.service';
import { purgeUserData } from './user.cleanup';

export class UserService {
  /**
   * Safe mapping helper to omit sensitive parameters when returning User model outputs
   */
  private getSafeUser(user: IUser) {
    return {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      avatar: user.avatar,
      profileImageUrl: user.profileImageUrl,
      profileImagePublicId: user.profileImagePublicId,
      isVerified: user.isVerified,
      lastLogin: user.lastLogin,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  /**
   * Uploads and sets the user's profile image
   */
  async uploadProfileImage(userId: string, buffer: Buffer) {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw new ApiError(404, MESSAGES.AUTH.USER_NOT_FOUND);
    }


    // 1. Upload the new image first so a failed upload never leaves the user without a photo
    const { url, publicId } = await cloudinaryService.uploadImage(buffer);

    // 2. Update database
    const updatedUser = await userRepository.update(userId, {
      profileImageUrl: url,
      profileImagePublicId: publicId,
    });

    if (!updatedUser) {
      await cloudinaryService.deleteImage(publicId);
      throw new ApiError(404, MESSAGES.AUTH.USER_NOT_FOUND);
    }

    // 3. Remove the previous image
    if (user.profileImagePublicId) {
      await cloudinaryService.deleteImage(user.profileImagePublicId);
    }

    return url;
  }

  /**
   * Retrieves profile details of the currently authenticated user
   */
  async getCurrentUser(userId: string) {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw new ApiError(404, MESSAGES.AUTH.USER_NOT_FOUND);
    }
    return this.getSafeUser(user);
  }

  /**
   * Updates profile fields (name, avatar) of a user
   */
  async updateProfile(userId: string, name?: string, avatar?: string) {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw new ApiError(404, MESSAGES.AUTH.USER_NOT_FOUND);
    }

    const updates: Partial<IUser> = {};
    if (name !== undefined) updates.name = name.trim();
    if (avatar !== undefined) updates.avatar = avatar.trim();

    const updatedUser = await userRepository.update(userId, updates);
    if (!updatedUser) {
      throw new ApiError(404, MESSAGES.AUTH.USER_NOT_FOUND);
    }

    return this.getSafeUser(updatedUser);
  }

  /**
   * Updates/Changes account password securely
   */
  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<string> {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw new ApiError(404, MESSAGES.AUTH.USER_NOT_FOUND);
    }

    // Verify current password is valid
    const isCurrentValid = await comparePassword(currentPassword, user.password);
    if (!isCurrentValid) {
      throw new ApiError(400, 'Current password provided is incorrect.');
    }

    // Enforce password reuse limit (last 3 passwords)
    for (const historicHash of user.passwordHistory || []) {
      const matches = await comparePassword(newPassword, historicHash);
      if (matches) {
        throw new ApiError(400, MESSAGES.AUTH.PASSWORD_REUSE_ERROR);
      }
    }

    // Hash the new password and update passwordHistory array
    const hashedNewPassword = await hashPassword(newPassword);
    const updatedHistory = [...(user.passwordHistory || []), hashedNewPassword].slice(-3);

    // Save changes to DB
    await userRepository.updatePassword(userId, hashedNewPassword, updatedHistory);

    // Terminate all sessions across other devices
    await authRepository.revokeAllSessionsForUser(userId);

    // Send confirmation alert email
    await sendEmail({
      to: user.email,
      subject: 'Security Alert: Password Changed',
      html: emailTemplates.passwordChanged(user.name),
    });

    return MESSAGES.AUTH.PASSWORD_CHANGED_SUCCESS;
  }

  /**
   * Soft-deletes a user profile and revokes all active login sessions
   */
  async deleteAccount(userId: string): Promise<string> {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw new ApiError(404, MESSAGES.AUTH.USER_NOT_FOUND);
    }

    // Revoke all sessions immediately
    await authRepository.revokeAllSessionsForUser(userId);

    // Soft delete the account record (kept for order history), release the email so the person
    // can sign up again, and remove personal data that has no reason to outlive the account
    // (anonymise before soft-deleting: the user query helpers skip deleted accounts)
    await userRepository.update(userId, {
      email: `deleted+${userId}@deleted.freebie.app`,
      name: 'Deleted user',
      avatar: '',
      profileImageUrl: null,
      profileImagePublicId: null,
    });
    await userRepository.deleteSoft(userId);
    if (user.profileImagePublicId) {
      await cloudinaryService.deleteImage(user.profileImagePublicId);
    }
    await purgeUserData(userId);

    return MESSAGES.USER.ACCOUNT_DELETED;
  }
}

export const userService = new UserService();
export default userService;
