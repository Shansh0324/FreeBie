import { Router } from 'express';
import { wishlistController } from './wishlist.controller';
import { z } from 'zod';
import { protect } from '../../middleware/auth.middleware';
import { validate } from '../../middleware/validation.middleware';

const productId = z.string().trim().min(1).max(64);
const toggleSchema = z.object({ body: z.object({ productId }) });
const removeSchema = z.object({ params: z.object({ productId }) });

const wishlistRouter = Router();

// All wishlist routes require authentication
wishlistRouter.use(protect);

// GET /wishlist — Fetch user's wishlist
wishlistRouter.get('/', wishlistController.getWishlist);

// POST /wishlist/toggle — Add or remove from wishlist
wishlistRouter.post('/toggle', validate(toggleSchema), wishlistController.toggleItem);

// DELETE /wishlist/:productId — Remove specific item
wishlistRouter.delete('/:productId', validate(removeSchema), wishlistController.removeItem);

// DELETE /wishlist — Clear entire wishlist
wishlistRouter.delete('/', wishlistController.clearWishlist);

export default wishlistRouter;
