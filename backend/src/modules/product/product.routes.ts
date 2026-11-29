import { Router } from 'express';
import { productController } from './product.controller';
import { z } from 'zod';
import { protect } from '../../middleware/auth.middleware';
import { validate } from '../../middleware/validation.middleware';

const reviewSchema = z.object({
  params: z.object({ slug: z.string().trim().min(1).max(120) }),
  body: z.object({
    rating: z.coerce.number().int().min(1, 'Choose a rating from 1 to 5').max(5),
    comment: z.string().trim().min(3, 'Write a few words about the product').max(1000),
  }),
});

export const productRouter = Router();

// GET /products/trending — Fetch top trending products
productRouter.get('/trending', productController.getTrending);

// GET /products/search?q=keyword — Search products
productRouter.get('/search', productController.search);

// GET /products/categories — Fetch all categories
productRouter.get('/categories', productController.getCategories);

// GET /products/colors — Colours available across active products
productRouter.get('/colors', productController.getColors);

// GET /products — Fetch all products (with filters & pagination)
productRouter.get('/', productController.getAll);

// GET /products/:slug — Fetch single product by slug
productRouter.get('/:slug', productController.getBySlug);

// POST /products/:slug/reviews — Add a review (Authenticated)
productRouter.post('/:slug/reviews', protect, validate(reviewSchema), productController.addReview);

export default productRouter;
