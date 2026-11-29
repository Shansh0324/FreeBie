import { Router } from 'express';
import { z } from 'zod';
import { protect, authorize } from '../../middleware/auth.middleware';
import { validate } from '../../middleware/validation.middleware';
import { ORDER_STATUSES } from '../../models/Order';
import { checkout, getOrders, getOrder, cancelOrder, updateOrderStatus } from './order.controller';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

const checkoutSchema = z.object({ body: z.object({ addressId: objectId }) });

const listSchema = z.object({
  query: z.object({ status: z.enum(['active', 'completed', 'cancelled']).optional() }),
});

const orderIdSchema = z.object({ params: z.object({ id: objectId }) });

const cancelSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({ reason: z.string().trim().max(200).optional() }),
});

const statusSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({ status: z.enum(ORDER_STATUSES), note: z.string().trim().max(200).optional() }),
});

const router = Router();

router.use(protect);

router.get('/', validate(listSchema), getOrders);
router.post('/checkout', validate(checkoutSchema), checkout);
router.get('/:id', validate(orderIdSchema), getOrder);
router.post('/:id/cancel', validate(cancelSchema), cancelOrder);

// Fulfilment updates come from staff, not customers
router.patch('/:id/status', authorize('admin'), validate(statusSchema), updateOrderStatus);

export { router as orderRouter };
