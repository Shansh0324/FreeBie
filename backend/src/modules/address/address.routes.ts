import { Router, Response } from 'express';
import { protect } from '../../middleware/auth.middleware';
import { validate } from '../../middleware/validation.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiResponse } from '../../utils/ApiResponse';
import { IAuthenticatedRequest } from '../auth/auth.types';
import { addressService } from './address.service';
import { createAddressSchema, updateAddressSchema, addressIdSchema } from './address.validation';

export const addressRouter = Router();

addressRouter.use(protect);

addressRouter.get(
  '/',
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const addresses = await addressService.list(req.userId!);
    res.status(200).json(new ApiResponse(200, addresses, 'Addresses fetched.'));
  })
);

addressRouter.post(
  '/',
  validate(createAddressSchema),
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const address = await addressService.create(req.userId!, req.body);
    res.status(201).json(new ApiResponse(201, address, 'Address saved.'));
  })
);

addressRouter.patch(
  '/:id',
  validate(updateAddressSchema),
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const address = await addressService.update(req.userId!, req.params.id, req.body);
    res.status(200).json(new ApiResponse(200, address, 'Address updated.'));
  })
);

addressRouter.patch(
  '/:id/default',
  validate(addressIdSchema),
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const address = await addressService.setDefault(req.userId!, req.params.id);
    res.status(200).json(new ApiResponse(200, address, 'Default address updated.'));
  })
);

addressRouter.delete(
  '/:id',
  validate(addressIdSchema),
  asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    await addressService.remove(req.userId!, req.params.id);
    res.status(200).json(new ApiResponse(200, null, 'Address deleted.'));
  })
);

export default addressRouter;
