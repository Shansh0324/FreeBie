import { Router } from 'express';
import { z } from 'zod';
import { CartController } from './cart.controller';
import { protect } from '../../middleware/auth.middleware';
import { validate } from '../../middleware/validation.middleware';
import { MAX_QUANTITY_PER_ITEM } from './cart.service';

const productId = z.string().trim().min(1).max(64);
const size = z.string().trim().min(1).max(8);

const addSchema = z.object({
  body: z.object({
    productId,
    size,
    quantity: z.coerce.number().int().min(1).max(MAX_QUANTITY_PER_ITEM).default(1),
  }),
});

const quantitySchema = z.object({
  body: z.object({
    productId,
    size,
    // 0 removes the line
    quantity: z.coerce.number().int().min(0).max(MAX_QUANTITY_PER_ITEM),
  }),
});

const removeSchema = z.object({ params: z.object({ productId, size }) });

const router = Router();

// All cart routes require authentication
router.use(protect);

router.get('/', CartController.getCart);
router.post('/add', validate(addSchema), CartController.addToCart);
router.put('/quantity', validate(quantitySchema), CartController.updateQuantity);
router.delete('/remove/:productId/:size', validate(removeSchema), CartController.removeFromCart);
router.delete('/clear', CartController.clearCart);

export default router;
