import { Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { ApiError } from '../utils/ApiError';
import { verifyToken, IAccessTokenPayload } from '../utils/jwt';
import jwtConfig from '../config/jwt';
import { User } from '../models/User';
import { MESSAGES } from '../constants/messages';
import { IAuthenticatedRequest } from '../modules/auth/auth.types';

/**
 * Authentication Guard Middleware.
 * Decodes the Bearer token from the Authorization header and appends the User instance to the Request.
 */
export const protect = async (
  req: IAuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  let token: string | undefined;

  // 1. Extract Bearer token from Authorization Header
  if (req.headers.authorization?.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    next(new ApiError(401, MESSAGES.AUTH.UNAUTHORIZED));
    return;
  }

  try {
    // 2. Verify token
    const decoded = verifyToken<IAccessTokenPayload>(token, jwtConfig.accessToken.secret);

    // 3. Find associated active, non-deleted user
    const user = await User.findOne({ _id: decoded.userId, isDeleted: { $ne: true } });

    if (!user) {
      next(new ApiError(401, MESSAGES.AUTH.USER_NOT_FOUND));
      return;
    }

    // Tokens issued before a password change are no longer valid
    // (iat has 1s resolution, so allow a second for a login right after the change)
    const issuedAt = (decoded as IAccessTokenPayload & { iat?: number }).iat;
    if (user.passwordChangedAt && issuedAt && user.passwordChangedAt.getTime() - 1000 > issuedAt * 1000) {
      next(new ApiError(401, MESSAGES.AUTH.SESSION_EXPIRED));
      return;
    }

    // 4. Attach decoded token properties and full user instance to request object
    req.user = user;
    req.userId = decoded.userId;
    req.role = decoded.role;

    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError || (error as Error).message === 'TokenExpired') {
      next(new ApiError(401, MESSAGES.AUTH.SESSION_EXPIRED));
      return;
    }
    next(new ApiError(401, MESSAGES.AUTH.UNAUTHORIZED));
  }
};

/**
 * Authorization Guard Middleware based on roles.
 * Must be used AFTER protect middleware.
 */
export const authorize = (...roles: string[]) => {
  return (req: IAuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      next(new ApiError(403, MESSAGES.AUTH.FORBIDDEN));
      return;
    }
    next();
  };
};

export default { protect, authorize };
