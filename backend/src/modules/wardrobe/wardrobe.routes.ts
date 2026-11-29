import { Router, Response } from 'express';
import { z } from 'zod';
import { protect } from '../../middleware/auth.middleware';
import { validate } from '../../middleware/validation.middleware';
import { imageUpload } from '../../middleware/upload.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiResponse } from '../../utils/ApiResponse';
import { ApiError } from '../../utils/ApiError';
import { WARDROBE_CATEGORIES } from '../../models/WardrobeItem';
import { IAuthenticatedRequest } from '../auth/auth.types';
import { wardrobeService } from './wardrobe.service';

// Only these fields can be written; anything else in the body (e.g. user_id) is dropped
const fields = {
  name: z.string().trim().max(80).optional(),
  category: z.enum(WARDROBE_CATEGORIES),
  color: z.string().trim().min(1, 'Enter the colour of the item').max(40),
  brand: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(300).optional(),
};
const itemId = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid item id') });

const listSchema = z.object({ query: z.object({ category: z.enum(WARDROBE_CATEGORIES).optional() }) });
const createSchema = z.object({ body: z.object(fields) });
const updateSchema = z.object({ params: itemId, body: z.object(fields).partial() });
const deleteSchema = z.object({ params: itemId });

const router = Router();

router.use(protect);

router.get(
  '/categories',
  (_req, res: Response) => {
    res.status(200).json(new ApiResponse(200, WARDROBE_CATEGORIES, 'Wardrobe categories fetched.'));
  }
);

router.get(
  '/',
  validate(listSchema),
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const items = await wardrobeService.list(req.userId!, req.query.category as string | undefined);
    res.status(200).json(new ApiResponse(200, items, 'Wardrobe fetched.'));
  })
);

// multipart/form-data: image + fields
router.post(
  '/',
  imageUpload.single('image'),
  validate(createSchema),
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    if (!req.file) throw new ApiError(400, 'Add a photo of the item.');
    const item = await wardrobeService.create(req.userId!, req.body, req.file.buffer);
    res.status(201).json(new ApiResponse(201, item, 'Added to your wardrobe.'));
  })
);

// multipart/form-data: optional new image + any fields
router.patch(
  '/:id',
  imageUpload.single('image'),
  validate(updateSchema),
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const item = await wardrobeService.update(req.userId!, req.params.id, req.body, req.file?.buffer);
    res.status(200).json(new ApiResponse(200, item, 'Wardrobe item updated.'));
  })
);

router.delete(
  '/:id',
  validate(deleteSchema),
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    await wardrobeService.remove(req.userId!, req.params.id);
    res.status(200).json(new ApiResponse(200, null, 'Removed from your wardrobe.'));
  })
);

export default router;
