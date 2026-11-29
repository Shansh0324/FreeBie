import { Router } from 'express';
import { authController } from './auth.controller';
import { validate } from '../../middleware/validation.middleware';
import { protect } from '../../middleware/auth.middleware';
import { authLimiter, refreshLimiter, loginLimiter, otpLimiter } from '../../middleware/rateLimit.middleware';
import {
  signupSchema,
  verifyEmailSchema,
  resendOtpSchema,
  loginSchema,
  refreshSchema,
  forgotPasswordSchema,
  verifyForgotPasswordOtpSchema,
  resetPasswordSchema,
  googleLoginSchema,
  facebookLoginSchema,
} from './auth.validation';

export const authRouter = Router();

// Signup Route
authRouter.post('/signup', validate(signupSchema), authLimiter, authController.signup);

// Email Verification Route
authRouter.post('/verify-email', validate(verifyEmailSchema), otpLimiter, authController.verifyEmail);

// Resend OTP Route
authRouter.post('/resend-otp', validate(resendOtpSchema), otpLimiter, authController.resendOtp);

// Login Route
authRouter.post('/login', validate(loginSchema), loginLimiter, authController.login);

// Refresh Access Token Route
authRouter.post('/refresh', validate(refreshSchema), refreshLimiter, authController.refresh);

// Logout Route (Single session revocation)
authRouter.post('/logout', validate(refreshSchema), authController.logout);

// Logout All Devices Route (Authenticated)
authRouter.post('/logout-all', protect, authController.logoutAll);

// Forgot Password Request Route
authRouter.post('/forgot-password', validate(forgotPasswordSchema), loginLimiter, authController.forgotPassword);

// Verify Forgot Password OTP Route
authRouter.post('/verify-forgot-password-otp', validate(verifyForgotPasswordOtpSchema), otpLimiter, authController.verifyForgotPasswordOtp);

// Reset Password with Token Route
authRouter.post('/reset-password', validate(resetPasswordSchema), loginLimiter, authController.resetPassword);

// Google OAuth Login Route
authRouter.post('/google', validate(googleLoginSchema), loginLimiter, authController.googleLogin);

// Facebook OAuth Login Route
authRouter.post('/facebook', validate(facebookLoginSchema), loginLimiter, authController.facebookLogin);

// Dynamic public OAuth configurations route
authRouter.get('/config', authController.getOAuthConfig);

// OAuth Smart Proxy Callback Route for Physical Devices (Expo Go)
authRouter.get('/proxy-callback', authController.proxyCallback);

export default authRouter;
