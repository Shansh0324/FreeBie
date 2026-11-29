import rateLimit from 'express-rate-limit';
import { ApiError } from '../utils/ApiError';
import { MESSAGES } from '../constants/messages';

/**
 * Standard error response builder when rate limits are hit
 */
const rateLimitHandler = () => {
  throw new ApiError(429, MESSAGES.SYSTEM.RATE_LIMIT_EXCEEDED);
};

// 1. General Rate Limiter applied to every API request
// Generous enough for normal use (browsing, try-on status polling) but stops scripted abuse
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // Limit each IP to 1000 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

// 2. Auth Endpoint Limiter (Signup, Refresh Token, Profile Updates)
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 15, // Limit each IP to 15 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

// 2b. Token Refresh Limiter: every device on the same network (or emulator) shares one IP,
// and a 429 here used to log users out, so refresh gets its own, roomier budget
export const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 refreshes per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

// 2c. AI Limiter: chat answers and virtual try-on call paid or quota-limited AI services
export const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 60, // Limit each IP to 60 AI requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

// 3. Sensitive Auth Limiter (Login, Forgot Password, Reset Password)
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // Limit each IP to 5 failed logins/resets per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

// 4. OTP Request Limiter (Resend OTP, Verify OTP)
export const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 50, // Limit each IP to 50 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

export default { apiLimiter, authLimiter, refreshLimiter, aiLimiter, loginLimiter, otpLimiter };
