import { z } from 'zod';
import { UserProfile } from '../../models/UserProfile';
import { ApiError } from '../../utils/ApiError';

const MEASUREMENT_KEYS = ['shoulder', 'chest', 'waist', 'hip', 'arm_length', 'leg_length', 'inseam'] as const;

const measurementValue = z.coerce.number().min(0).max(300);

// Matches the aiMeasurementSystem MeasurementResponse (measurements in cm)
export const measurementInputSchema = z.object({
  measurements: z.object(Object.fromEntries(MEASUREMENT_KEYS.map((k) => [k, measurementValue.optional()]))).optional(),
  // Older app builds sent raw_measurements instead of measurements
  raw_measurements: z.object(Object.fromEntries(MEASUREMENT_KEYS.map((k) => [k, measurementValue.optional()]))).optional(),
  recommended_sizes: z.record(z.string().max(30), z.string().max(10)).optional(),
  body_type: z.string().trim().max(40).optional(),
  confidence: z.coerce.number().min(0).max(1).optional(),
  height_cm: z.coerce.number().min(50).max(272).optional(),
});

export const avatarInputSchema = z.object({
  avatar_id: z.string().trim().min(1).max(100),
  avatar_url: z.string().trim().url().max(500),
  version: z.coerce.number().int().min(1).optional(),
  body_type: z.string().trim().max(40).optional(),
  generated_at: z.coerce.date().optional(),
});

const serialize = (profile: any) => ({
  skinTone: profile?.skin_tone_profile ?? null,
  measurements: profile?.measurement_profile
    ? {
        ...profile.measurement_profile,
        recommended_sizes:
          profile.measurement_profile.recommended_sizes instanceof Map
            ? Object.fromEntries(profile.measurement_profile.recommended_sizes)
            : profile.measurement_profile.recommended_sizes ?? {},
      }
    : null,
  avatar: profile?.avatar_profile ?? null,
  updatedAt: profile?.updatedAt ?? null,
});

export class ProfileService {
  async get(userId: string) {
    const profile = await UserProfile.findOne({ user_id: userId }).lean();
    return serialize(profile);
  }

  /**
   * Saves the latest body measurements and returns the full profile document
   * (used as chat context right after a scan).
   */
  async saveMeasurements(userId: string, input: unknown) {
    const parsed = measurementInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ApiError(400, parsed.error.errors[0]?.message || 'Invalid measurement data.');
    }
    const data = parsed.data;
    const raw = data.measurements ?? data.raw_measurements;
    if (!raw || Object.values(raw).every((v) => v === undefined)) {
      throw new ApiError(400, 'Measurement data is missing.');
    }

    return UserProfile.findOneAndUpdate(
      { user_id: userId },
      {
        $set: {
          measurement_profile: {
            raw_measurements: raw,
            recommended_sizes: data.recommended_sizes ?? {},
            body_type: data.body_type,
            confidence: data.confidence,
            height_cm: data.height_cm,
          },
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).lean();
  }

  async saveAvatar(userId: string, input: unknown) {
    const parsed = avatarInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ApiError(400, parsed.error.errors[0]?.message || 'Invalid avatar data.');
    }
    const data = parsed.data;

    const profile = await UserProfile.findOneAndUpdate(
      { user_id: userId },
      {
        $set: {
          avatar_profile: {
            avatar_id: data.avatar_id,
            avatar_url: data.avatar_url,
            version: data.version ?? 1,
            body_type: data.body_type,
            generated_at: data.generated_at ?? new Date(),
          },
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).lean();
    return serialize(profile);
  }
}

export const profileService = new ProfileService();
export default profileService;
