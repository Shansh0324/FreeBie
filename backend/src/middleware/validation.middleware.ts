import { Request, Response, NextFunction } from 'express';
import { AnyZodObject, ZodError } from 'zod';
import { ApiError } from '../utils/ApiError';
import { MESSAGES } from '../constants/messages';

/**
 * Express middleware factory to validate incoming requests against Zod schemas.
 * Validates req.body, req.query, and req.params in one go.
 */
export const validate = (schema: AnyZodObject) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const parsed = schema.parse({
        body: req.body,
        query: req.query,
        params: req.params,
      });

      // Assign back validated and type-cast values, only for the parts the schema describes
      if (parsed.body !== undefined) req.body = parsed.body;
      if (parsed.query !== undefined) req.query = parsed.query;
      if (parsed.params !== undefined) req.params = parsed.params;

      next();
    } catch (error) {
      if (error instanceof ZodError) {
        // Map individual Zod issues to simplified formats
        const formattedErrors = error.errors.map((err) => ({
          field: err.path.slice(1).join('.'), // Remove the first element ('body', 'query', etc)
          message: err.message,
        }));

        // Lead with the first problem so the app can show it as-is
        next(new ApiError(400, formattedErrors[0]?.message || MESSAGES.SYSTEM.VALIDATION_ERROR, formattedErrors));
        return;
      }
      next(error);
    }
  };
};

export default validate;
