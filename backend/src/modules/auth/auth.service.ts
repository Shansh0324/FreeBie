import crypto from 'crypto';
import userRepository from '../user/user.repository';
import authRepository from './auth.repository';
import { ApiError } from '../../utils/ApiError';
import { MESSAGES } from '../../constants/messages';
import { generateOTP, hashOTP, compareOTP } from '../../utils/otp';
import { hashPassword, comparePassword } from '../../utils/password';
import {
  generateAccessToken,
  generateRefreshToken,
  generateResetToken,
  verifyToken,
  IRefreshTokenPayload,
  IResetTokenPayload,
} from '../../utils/jwt';
import { sendEmail, emailTemplates } from '../../utils/email';
import jwtConfig from '../../config/jwt';
import { config } from '../../config/app';
import { ISessionInfo, IAuthResponseData } from './auth.types';

const OTP_EXPIRY_MINUTES = 15;
const MAX_OTP_ATTEMPTS = 5;
const OTP_LOCKOUT_MINUTES = 15;

export class AuthService {
  /**
   * Helper to hash refresh token strings using SHA-256.
   */
  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  /**
   * Signup business logic
   */
  async signup(name: string, email: string, password: string): Promise<string> {
    const normalizedEmail = email.toLowerCase().trim();

    // Check if user already exists
    const existingUser = await userRepository.findByEmail(normalizedEmail);
    if (existingUser) {
      // Account enumeration protection: return success message even if email is registered
      // But to allow the client to know, let's return the generic signup success message
      // and do not send duplicate emails. If they are registered but unverified, they can resend OTP.
      return MESSAGES.AUTH.SIGNUP_SUCCESS;
    }

    // Hash password & generate OTP
    const hashedPassword = await hashPassword(password);
    const rawOtp = generateOTP();
    const otpHashValue = hashOTP(rawOtp);
    const otpExpiryDate = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

    // Create new user in DB
    const user = await userRepository.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      isVerified: false,
      otpHash: otpHashValue,
      otpExpiry: otpExpiryDate,
      otpAttempts: 0,
      passwordHistory: [hashedPassword], // Initial password in history
    });

    // Send verification email
    await sendEmail({
      to: user.email,
      subject: 'Verify Your Email Address',
      html: emailTemplates.verificationOtp(user.name, rawOtp, OTP_EXPIRY_MINUTES),
    });

    return MESSAGES.AUTH.SIGNUP_SUCCESS;
  }

  /**
   * Email OTP verification
   */
  async verifyEmail(email: string, otp: string, sessionInfo: ISessionInfo): Promise<IAuthResponseData> {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await userRepository.findByEmail(normalizedEmail);

    // Account enumeration protection: if user not found, throw generic OTP error
    if (!user) {
      throw new ApiError(400, MESSAGES.AUTH.OTP_INVALID_OR_EXPIRED);
    }

    if (user.isVerified) {
      throw new ApiError(400, 'Email is already verified. Please login.');
    }

    // Check for lockout
    if (user.otpLockoutUntil && user.otpLockoutUntil > new Date()) {
      throw new ApiError(423, MESSAGES.AUTH.OTP_LOCKOUT);
    }

    // Verify OTP expiry
    if (!user.otpHash || !user.otpExpiry || user.otpExpiry < new Date()) {
      throw new ApiError(400, MESSAGES.AUTH.OTP_INVALID_OR_EXPIRED);
    }

    // Compare hashed OTP
    const isMatched = compareOTP(otp, user.otpHash);
    if (!isMatched) {
      const attempts = user.otpAttempts + 1;
      const updates: any = { otpAttempts: attempts };

      if (attempts >= MAX_OTP_ATTEMPTS) {
        updates.otpLockoutUntil = new Date(Date.now() + OTP_LOCKOUT_MINUTES * 60 * 1000);
        updates.otpAttempts = 0; // Reset attempts for next window
      }

      await userRepository.update(user._id.toString(), updates);
      throw new ApiError(400, MESSAGES.AUTH.OTP_INVALID_OR_EXPIRED);
    }

    // OTP Verified successfully!
    await userRepository.update(user._id.toString(), {
      isVerified: true,
      otpHash: null,
      otpExpiry: null,
      otpAttempts: 0,
      otpLockoutUntil: null,
    });

    // Send welcome email
    await sendEmail({
      to: user.email,
      subject: 'Welcome to Our Platform!',
      html: emailTemplates.welcomeEmail(user.name),
    });

    // Create session in Database (expires in 30 days)
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const session = await authRepository.createSession({
      userId: user._id,
      refreshTokenHash: 'temp_placeholder',
      ipAddress: sessionInfo.ipAddress,
      userAgent: sessionInfo.userAgent,
      deviceInfo: sessionInfo.deviceInfo,
      expiresAt,
    });

    // Generate Access & Refresh tokens
    const accessToken = generateAccessToken({
      userId: user._id.toString(),
      role: user.role,
    });

    const refreshToken = generateRefreshToken({
      userId: user._id.toString(),
      sessionId: session._id!.toString(),
    });

    // Update session with actual hashed refresh token
    const refreshTokenHash = this.hashToken(refreshToken);
    await authRepository.updateSessionHash(session._id!.toString(), refreshTokenHash, expiresAt);

    // Update user login history
    await userRepository.update(user._id.toString(), {
      lastLogin: new Date(),
    });

    return {
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        avatar: user.avatar,
        isVerified: user.isVerified,
      },
      tokens: {
        accessToken,
        refreshToken,
      },
    };
  }

  /**
   * Resend verification OTP
   */
  async resendOtp(email: string): Promise<string> {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await userRepository.findByEmail(normalizedEmail);

    // Account enumeration protection: return success message even if email is missing or already verified
    if (!user || user.isVerified) {
      return MESSAGES.AUTH.OTP_SENT_GENERIC;
    }

    // Check for lockout
    if (user.otpLockoutUntil && user.otpLockoutUntil > new Date()) {
      throw new ApiError(423, MESSAGES.AUTH.OTP_LOCKOUT);
    }

    // Generate new OTP
    const rawOtp = generateOTP();
    const otpHashValue = hashOTP(rawOtp);
    const otpExpiryDate = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

    // Save details to database
    await userRepository.update(user._id.toString(), {
      otpHash: otpHashValue,
      otpExpiry: otpExpiryDate,
      otpAttempts: 0,
    });

    // Dispatch email
    await sendEmail({
      to: user.email,
      subject: 'Your New Verification Code',
      html: emailTemplates.verificationOtp(user.name, rawOtp, OTP_EXPIRY_MINUTES),
    });

    return MESSAGES.AUTH.OTP_SENT_GENERIC;
  }

  /**
   * Login logic
   */
  async login(
    email: string,
    password: string,
    sessionInfo: ISessionInfo
  ): Promise<IAuthResponseData> {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await userRepository.findByEmail(normalizedEmail);

    // Validate account exists and is not deleted
    if (!user || user.isDeleted) {
      throw new ApiError(401, MESSAGES.AUTH.LOGIN_GENERIC_ERROR);
    }

    // Verify email verified status
    if (!user.isVerified) {
      throw new ApiError(403, MESSAGES.AUTH.EMAIL_NOT_VERIFIED);
    }

    // Verify password hash
    const isPasswordValid = await comparePassword(password, user.password);
    if (!isPasswordValid) {
      throw new ApiError(401, MESSAGES.AUTH.LOGIN_GENERIC_ERROR);
    }

    // Create session in Database (expires in 30 days)
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const session = await authRepository.createSession({
      userId: user._id,
      refreshTokenHash: 'temp_placeholder', // Will be replaced by actual token hash below
      ipAddress: sessionInfo.ipAddress,
      userAgent: sessionInfo.userAgent,
      deviceInfo: sessionInfo.deviceInfo,
      expiresAt,
    });

    // Generate Access & Refresh tokens
    const accessToken = generateAccessToken({
      userId: user._id.toString(),
      role: user.role,
    });

    const refreshToken = generateRefreshToken({
      userId: user._id.toString(),
      sessionId: session._id!.toString(),
    });

    // Update session with actual hashed refresh token
    const refreshTokenHash = this.hashToken(refreshToken);
    await authRepository.updateSessionHash(session._id!.toString(), refreshTokenHash, expiresAt);

    // Update user login history
    await userRepository.update(user._id.toString(), {
      lastLogin: new Date(),
    });

    return {
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        avatar: user.avatar,
        isVerified: user.isVerified,
      },
      tokens: {
        accessToken,
        refreshToken,
      },
    };
  }

  /**
   * Refresh Token Rotation with Reuse Detection
   */
  async refreshToken(
    refreshToken: string,
    sessionInfo: ISessionInfo
  ): Promise<{ accessToken: string; refreshToken: string }> {
    let decoded: IRefreshTokenPayload;

    try {
      // 1. Verify token signature and expiry
      decoded = verifyToken<IRefreshTokenPayload>(refreshToken, jwtConfig.refreshToken.secret);
    } catch (error) {
      throw new ApiError(401, MESSAGES.AUTH.SESSION_EXPIRED);
    }

    const { userId, sessionId } = decoded;

    // 2. Lookup session
    const session = await authRepository.findSessionById(sessionId);
    const incomingHash = this.hashToken(refreshToken);

    // 3. Token Reuse Detection
    // If the session is missing, is revoked, or the incoming token hash does not match
    // the stored hash, token reuse is detected!
    if (!session || session.isRevoked || session.refreshTokenHash !== incomingHash) {
      if (session) {
        // Revoke all sessions for this compromised user
        await authRepository.revokeAllSessionsForUser(session.userId.toString());
      } else {
        // If session not found, we should revoke all sessions for the token owner just in case
        await authRepository.revokeAllSessionsForUser(userId);
      }
      throw new ApiError(401, MESSAGES.AUTH.SESSION_EXPIRED);
    }

    // 4. Verify session expiry
    if (session.expiresAt < new Date()) {
      await authRepository.revokeSession(sessionId);
      throw new ApiError(401, MESSAGES.AUTH.SESSION_EXPIRED);
    }

    // 5. Generate new access token
    const newAccessToken = generateAccessToken({
      userId: session.userId.toString(),
      role: (await userRepository.findById(session.userId.toString()))?.role || 'user',
    });

    // 6. Extend validity window, but do NOT rotate refresh token hash (fixes React Native race conditions)
    const newExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    await authRepository.updateSessionHash(
      session._id!.toString(),
      session.refreshTokenHash, // Keep the same hash
      newExpiresAt
    );

    // Log the security/authentication rotation event
    console.log(
      `[Security Event] Session ${session._id!.toString()} successfully rotated for user ${userId} from IP ${sessionInfo.ipAddress}`
    );

    return {
      accessToken: newAccessToken,
      refreshToken, // Return the same refresh token to the client
    };
  }

  /**
   * Logout single current session
   */
  async logout(refreshToken: string): Promise<string> {
    try {
      const decoded = verifyToken<IRefreshTokenPayload>(refreshToken, jwtConfig.refreshToken.secret);
      await authRepository.revokeSession(decoded.sessionId);
    } catch (error) {
      // If token is invalid or expired, we return success anyway since we want client to clear tokens
    }
    return MESSAGES.AUTH.LOGOUT_SUCCESS;
  }

  /**
   * Logout all devices
   */
  async logoutAll(userId: string): Promise<string> {
    await authRepository.revokeAllSessionsForUser(userId);
    return MESSAGES.AUTH.LOGOUT_ALL_SUCCESS;
  }

  /**
   * Forgot Password request
   */
  async forgotPassword(email: string): Promise<string> {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await userRepository.findByEmail(normalizedEmail);

    // Account enumeration protection: return generic success message if user not found
    if (!user || user.isDeleted) {
      return MESSAGES.AUTH.OTP_SENT_GENERIC;
    }

    // Generate forgot password OTP
    const rawOtp = generateOTP();
    const otpHashValue = hashOTP(rawOtp);
    const otpExpiryDate = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

    // Store OTP in database
    await userRepository.update(user._id.toString(), {
      otpHash: otpHashValue,
      otpExpiry: otpExpiryDate,
      otpAttempts: 0,
      otpLockoutUntil: null,
    });

    // Send email with OTP code
    await sendEmail({
      to: user.email,
      subject: 'Reset Your Password - Verification Code',
      html: emailTemplates.forgotPasswordOtp(user.name, rawOtp, OTP_EXPIRY_MINUTES),
    });

    return MESSAGES.AUTH.OTP_SENT_GENERIC;
  }

  /**
   * Verify Reset OTP and return reset token
   */
  async verifyForgotPasswordOtp(email: string, otp: string): Promise<string> {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await userRepository.findByEmail(normalizedEmail);

    if (!user || user.isDeleted) {
      throw new ApiError(400, MESSAGES.AUTH.OTP_INVALID_OR_EXPIRED);
    }

    // Check lockout
    if (user.otpLockoutUntil && user.otpLockoutUntil > new Date()) {
      throw new ApiError(423, MESSAGES.AUTH.OTP_LOCKOUT);
    }

    // Verify OTP expiry
    if (!user.otpHash || !user.otpExpiry || user.otpExpiry < new Date()) {
      throw new ApiError(400, MESSAGES.AUTH.OTP_INVALID_OR_EXPIRED);
    }

    // Compare OTP hashes
    const isMatched = compareOTP(otp, user.otpHash);
    if (!isMatched) {
      const attempts = user.otpAttempts + 1;
      const updates: any = { otpAttempts: attempts };

      if (attempts >= MAX_OTP_ATTEMPTS) {
        updates.otpLockoutUntil = new Date(Date.now() + OTP_LOCKOUT_MINUTES * 60 * 1000);
        updates.otpAttempts = 0;
      }

      await userRepository.update(user._id.toString(), updates);
      throw new ApiError(400, MESSAGES.AUTH.OTP_INVALID_OR_EXPIRED);
    }

    // OTP verified! Generate single-use reset password token (expires in 15 mins)
    const resetToken = generateResetToken({ userId: user._id.toString() });

    // Clear OTP hash so it cannot be reused
    await userRepository.update(user._id.toString(), {
      otpHash: null,
      otpExpiry: null,
      otpAttempts: 0,
    });

    return resetToken;
  }

  /**
   * Reset password with token
   */
  async resetPassword(resetToken: string, newPassword: string): Promise<string> {
    let decoded: IResetTokenPayload;

    try {
      decoded = verifyToken<IResetTokenPayload>(resetToken, jwtConfig.resetToken.secret);
    } catch (error) {
      throw new ApiError(400, MESSAGES.AUTH.RESET_TOKEN_INVALID_OR_EXPIRED);
    }

    const user = await userRepository.findById(decoded.userId);
    if (!user || user.isDeleted) {
      throw new ApiError(404, MESSAGES.AUTH.USER_NOT_FOUND);
    }

    // Hash new password
    const newHashedPassword = await hashPassword(newPassword);

    // Keep only last 3 passwords in history
    const updatedHistory = [...(user.passwordHistory || []), newHashedPassword].slice(-3);

    // Update password
    await userRepository.updatePassword(user._id.toString(), newHashedPassword, updatedHistory);

    // Terminate all sessions across all devices (Force re-authentication)
    await authRepository.revokeAllSessionsForUser(user._id.toString());

    // Send email alert
    await sendEmail({
      to: user.email,
      subject: 'Security Alert: Password Updated',
      html: emailTemplates.passwordChanged(user.name),
    });

    return MESSAGES.AUTH.PASSWORD_RESET_SUCCESS;
  }

  /**
   * Google OAuth Login & Registration
   */
  async googleLogin(idToken: string, sessionInfo: ISessionInfo): Promise<IAuthResponseData> {
    try {
      // 1. Verify token with Google's tokeninfo API
      const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
      if (!response.ok) {
        throw new ApiError(400, 'Invalid Google ID Token');
      }

      const payload: any = await response.json();
      const { email, name, picture } = payload;

      // The token must have been issued for one of this app's client IDs, by Google, for a verified email
      const allowedAudiences = [config.google.clientIdIos, config.google.clientIdAndroid, config.google.clientIdWeb].filter(Boolean);
      const validIssuer = payload.iss === 'accounts.google.com' || payload.iss === 'https://accounts.google.com';
      if (!allowedAudiences.length || !allowedAudiences.includes(payload.aud) || !validIssuer) {
        throw new ApiError(401, 'Google sign-in is not configured for this app.');
      }
      if (payload.email_verified !== true && payload.email_verified !== 'true') {
        throw new ApiError(401, 'Your Google email address is not verified.');
      }

      if (!email) {
        throw new ApiError(400, 'Google account is missing an email address');
      }

      const normalizedEmail = email.toLowerCase().trim();

      // 2. Find or create user
      let user = await userRepository.findByEmail(normalizedEmail);
      if (!user) {
        // Create user with a secure random password since they login via Google
        const randomPassword = crypto.randomBytes(32).toString('hex');
        const hashedPassword = await hashPassword(randomPassword);

        user = await userRepository.create({
          name: name || 'Google User',
          email: normalizedEmail,
          password: hashedPassword,
          isVerified: true, // Google email is verified
          avatar: picture || '',
          passwordHistory: [hashedPassword],
        });
      } else {
        // If user exists but is not verified, verify them since they logged in via Google
        if (!user.isVerified) {
          await userRepository.update(user._id.toString(), { isVerified: true });
          user.isVerified = true;
        }
        // Update avatar if they didn't have one
        if (!user.avatar && picture) {
          await userRepository.update(user._id.toString(), { avatar: picture });
          user.avatar = picture;
        }
      }

      // 3. Create session in Database (expires in 30 days)
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      const session = await authRepository.createSession({
        userId: user._id,
        refreshTokenHash: 'temp_placeholder',
        ipAddress: sessionInfo.ipAddress,
        userAgent: sessionInfo.userAgent,
        deviceInfo: sessionInfo.deviceInfo,
        expiresAt,
      });

      // Generate Access & Refresh tokens
      const accessToken = generateAccessToken({
        userId: user._id.toString(),
        role: user.role,
      });

      const refreshToken = generateRefreshToken({
        userId: user._id.toString(),
        sessionId: session._id!.toString(),
      });

      // Update session with actual hashed refresh token
      const refreshTokenHash = this.hashToken(refreshToken);
      await authRepository.updateSessionHash(session._id!.toString(), refreshTokenHash, expiresAt);

      // Update user login history
      await userRepository.update(user._id.toString(), {
        lastLogin: new Date(),
      });

      return {
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          avatar: user.avatar,
          isVerified: user.isVerified,
        },
        tokens: {
          accessToken,
          refreshToken,
        },
      };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(400, `Google login failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Facebook OAuth Login & Registration
   */
  async facebookLogin(accessToken: string, sessionInfo: ISessionInfo): Promise<IAuthResponseData> {
    try {
      // 1. Confirm the token was issued to this Facebook app (a token from any other app is rejected)
      const { appId, appSecret } = config.facebook;
      if (!appId || !appSecret) {
        throw new ApiError(401, 'Facebook sign-in is not configured for this app.');
      }
      const debugResponse = await fetch(
        `https://graph.facebook.com/debug_token?input_token=${encodeURIComponent(accessToken)}&access_token=${encodeURIComponent(`${appId}|${appSecret}`)}`
      );
      const debugPayload: any = debugResponse.ok ? await debugResponse.json() : null;
      if (!debugPayload?.data?.is_valid || debugPayload.data.app_id !== appId) {
        throw new ApiError(401, 'Invalid Facebook Access Token');
      }

      // 2. Read the profile with the verified token
      const response = await fetch(`https://graph.facebook.com/me?fields=id,name,email,picture.type(large)&access_token=${encodeURIComponent(accessToken)}`);
      if (!response.ok) {
        throw new ApiError(400, 'Invalid Facebook Access Token');
      }

      const payload: any = await response.json();
      const { email, name, picture } = payload;
      const avatarUrl = picture?.data?.url || '';

      if (!email) {
        throw new ApiError(400, 'Facebook account is missing an email address');
      }

      const normalizedEmail = email.toLowerCase().trim();

      // 2. Find or create user
      let user = await userRepository.findByEmail(normalizedEmail);
      if (!user) {
        // Create user with a secure random password since they login via Facebook
        const randomPassword = crypto.randomBytes(32).toString('hex');
        const hashedPassword = await hashPassword(randomPassword);

        user = await userRepository.create({
          name: name || 'Facebook User',
          email: normalizedEmail,
          password: hashedPassword,
          isVerified: true, // Facebook email is verified
          avatar: avatarUrl,
          passwordHistory: [hashedPassword],
        });
      } else {
        // If user exists but is not verified, verify them since they logged in via Facebook
        if (!user.isVerified) {
          await userRepository.update(user._id.toString(), { isVerified: true });
          user.isVerified = true;
        }
        // Update avatar if they didn't have one
        if (!user.avatar && avatarUrl) {
          await userRepository.update(user._id.toString(), { avatar: avatarUrl });
          user.avatar = avatarUrl;
        }
      }

      // 3. Create session in Database (expires in 30 days)
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      const session = await authRepository.createSession({
        userId: user._id,
        refreshTokenHash: 'temp_placeholder',
        ipAddress: sessionInfo.ipAddress,
        userAgent: sessionInfo.userAgent,
        deviceInfo: sessionInfo.deviceInfo,
        expiresAt,
      });

      // Generate Access & Refresh tokens
      const accessTokenJwt = generateAccessToken({
        userId: user._id.toString(),
        role: user.role,
      });

      const refreshToken = generateRefreshToken({
        userId: user._id.toString(),
        sessionId: session._id!.toString(),
      });

      // Update session with actual hashed refresh token
      const refreshTokenHash = this.hashToken(refreshToken);
      await authRepository.updateSessionHash(session._id!.toString(), refreshTokenHash, expiresAt);

      // Update user login history
      await userRepository.update(user._id.toString(), {
        lastLogin: new Date(),
      });

      return {
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          avatar: user.avatar,
          isVerified: user.isVerified,
        },
        tokens: {
          accessToken: accessTokenJwt,
          refreshToken,
        },
      };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(400, `Facebook login failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Get public OAuth configurations (Client IDs and App IDs) dynamically
   */
  getOAuthConfig() {
    return {
      googleClientIdIos: config.google.clientIdIos || null,
      googleClientIdAndroid: config.google.clientIdAndroid || null,
      googleClientIdWeb: config.google.clientIdWeb || null,
      facebookAppId: config.facebook.appId || null,
    };
  }
}

export const authService = new AuthService();
export default authService;
