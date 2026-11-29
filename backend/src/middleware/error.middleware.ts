import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { ApiError } from '../utils/ApiError';
import config from '../config/app';
import { MESSAGES } from '../constants/messages';

export const errorHandler = (
  err: any,
  req: Request,
  res: Response,
  _next: NextFunction
): void => {
  let error: ApiError;

  if (err instanceof ApiError) {
    error = err;
  } else if (err instanceof multer.MulterError) {
    // Upload problems (too large, too many files, unexpected field)
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'Images must be 10MB or smaller.' : 'Invalid upload.';
    error = new ApiError(400, message);
  } else if (err?.code === 11000) {
    // Duplicate key (code 11000)
    const field = Object.keys(err.keyValue || {})[0] || 'value';
    error = new ApiError(409, `This ${field} is already in use.`);
  } else if (err?.name === 'CastError') {
    // Mongoose Cast Error (e.g. invalid ObjectId format)
    error = new ApiError(400, `Invalid ${err.path}.`);
  } else if (err?.name === 'ValidationError') {
    const errors = Object.values(err.errors || {}).map((e: any) => ({ field: e.path, message: e.message }));
    error = new ApiError(400, MESSAGES.SYSTEM.VALIDATION_ERROR, errors);
  } else if (err?.name === 'TokenExpiredError' || err?.message === 'TokenExpired') {
    error = new ApiError(401, MESSAGES.AUTH.SESSION_EXPIRED);
  } else if (err?.name === 'JsonWebTokenError' || err?.message === 'TokenInvalid') {
    error = new ApiError(401, MESSAGES.AUTH.UNAUTHORIZED);
  } else if (err?.type === 'entity.too.large') {
    error = new ApiError(413, 'Request is too large.');
  } else if (err?.type === 'entity.parse.failed') {
    error = new ApiError(400, 'Request body is not valid JSON.');
  } else {
    const statusCode = err?.statusCode || err?.status || 500;
    error = new ApiError(statusCode, err?.message || MESSAGES.SYSTEM.INTERNAL_SERVER_ERROR, [], err?.stack);
  }

  if (error.statusCode >= 500) {
    console.error(`[Error] ${req.method} ${req.originalUrl}:`, err);
  }

  // Internal error details are only shown in development
  const message =
    error.statusCode >= 500 && config.isProduction ? MESSAGES.SYSTEM.INTERNAL_SERVER_ERROR : error.message;

  res.status(error.statusCode).json({
    success: false,
    message,
    errors: error.errors,
    ...(config.isDevelopment && { stack: error.stack }),
  });
};

export default errorHandler;
