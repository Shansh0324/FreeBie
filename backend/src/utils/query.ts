import { isValidObjectId } from 'mongoose';
import { ApiError } from './ApiError';

/**
 * Escapes user input so it can be embedded in a RegExp without changing its meaning
 * (prevents both crashes on input like "(" and ReDoS patterns).
 */
export const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Throws a 400 instead of letting Mongoose raise a CastError deep inside a query.
 */
export const assertObjectId = (id: unknown, label = 'id'): string => {
  if (typeof id !== 'string' || !isValidObjectId(id)) {
    throw new ApiError(400, `Invalid ${label}.`);
  }
  return id;
};

/**
 * Parses page/limit query params with sane bounds.
 */
export const parsePagination = (query: Record<string, unknown>, defaultLimit = 20, maxLimit = 50) => {
  const page = Math.max(1, parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(String(query.limit ?? defaultLimit), 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
};
