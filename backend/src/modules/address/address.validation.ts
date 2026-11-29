import { z } from 'zod';
import { ADDRESS_LABELS } from '../../models/Address';

const addressFields = {
  label: z.enum(ADDRESS_LABELS).optional(),
  fullName: z.string().trim().min(2, 'Enter the full name').max(80),
  phone: z
    .string()
    .trim()
    .regex(/^(\+91[\-\s]?)?[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number'),
  line1: z.string().trim().min(3, 'Enter the house number and street').max(120),
  line2: z.string().trim().max(120).optional(),
  landmark: z.string().trim().max(80).optional(),
  city: z.string().trim().min(2, 'Enter the city').max(60),
  state: z.string().trim().min(2, 'Enter the state').max(60),
  postalCode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit PIN code'),
  isDefault: z.boolean().optional(),
};

const idParams = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid address id') });

export const createAddressSchema = z.object({
  body: z.object(addressFields),
});

export const updateAddressSchema = z.object({
  params: idParams,
  body: z
    .object(addressFields)
    .partial()
    .refine((data) => Object.keys(data).length > 0, { message: 'Nothing to update.' }),
});

export const addressIdSchema = z.object({ params: idParams });
