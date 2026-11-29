import dotenv from 'dotenv';
import { z } from 'zod';
import path from 'path';

// Load environment variables from .env file
dotenv.config({ path: path.join(__dirname, '../../.env') });

const envSchema = z.object({
  PORT: z.coerce.number().default(5000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  ACCESS_TOKEN_SECRET: z.string().min(32, 'ACCESS_TOKEN_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_EXPIRES: z.string().default('15m'),
  REFRESH_TOKEN_SECRET: z.string().min(32, 'REFRESH_TOKEN_SECRET must be at least 32 characters'),
  REFRESH_TOKEN_EXPIRES: z.string().default('30d'),
  RESET_TOKEN_SECRET: z.string().min(32, 'RESET_TOKEN_SECRET must be at least 32 characters'),
  MAIL_HOST: z.string().min(1, 'MAIL_HOST is required'),
  MAIL_PORT: z.coerce.number().default(587),
  MAIL_USER: z.string().min(1, 'MAIL_USER is required'),
  MAIL_PASS: z.string().min(1, 'MAIL_PASS is required'),
  MAIL_FROM: z.string().min(1, 'MAIL_FROM is required'),
  CLIENT_URL: z.string().url('CLIENT_URL must be a valid URL'),
  // Number of reverse-proxy hops in front of the app (0 when the app is reached directly)
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  GOOGLE_CLIENT_ID_IOS: z.string().optional(),
  GOOGLE_CLIENT_ID_ANDROID: z.string().optional(),
  GOOGLE_CLIENT_ID_WEB: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  FACEBOOK_APP_ID: z.string().optional(),
  FACEBOOK_APP_SECRET: z.string().optional(),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error('[Environment Error] Environment validation failed:', JSON.stringify(parsedEnv.error.format(), null, 2));
  throw new Error('Environment validation failed. Please check your .env file.');
}

export const config = {
  port: parsedEnv.data.PORT,
  env: parsedEnv.data.NODE_ENV,
  isProduction: parsedEnv.data.NODE_ENV === 'production',
  isDevelopment: parsedEnv.data.NODE_ENV === 'development',
  isTest: parsedEnv.data.NODE_ENV === 'test',
  mongoUri: parsedEnv.data.MONGODB_URI,
  clientUrl: parsedEnv.data.CLIENT_URL,
  trustProxy: parsedEnv.data.TRUST_PROXY,
  jwt: {
    accessTokenSecret: parsedEnv.data.ACCESS_TOKEN_SECRET,
    accessTokenExpires: parsedEnv.data.ACCESS_TOKEN_EXPIRES,
    refreshTokenSecret: parsedEnv.data.REFRESH_TOKEN_SECRET,
    refreshTokenExpires: parsedEnv.data.REFRESH_TOKEN_EXPIRES,
    resetTokenSecret: parsedEnv.data.RESET_TOKEN_SECRET,
  },
  mail: {
    host: parsedEnv.data.MAIL_HOST,
    port: parsedEnv.data.MAIL_PORT,
    user: parsedEnv.data.MAIL_USER,
    pass: parsedEnv.data.MAIL_PASS,
    from: parsedEnv.data.MAIL_FROM,
  },
  google: {
    clientIdIos: parsedEnv.data.GOOGLE_CLIENT_ID_IOS,
    clientIdAndroid: parsedEnv.data.GOOGLE_CLIENT_ID_ANDROID,
    clientIdWeb: parsedEnv.data.GOOGLE_CLIENT_ID_WEB,
    clientSecret: parsedEnv.data.GOOGLE_CLIENT_SECRET,
  },
  facebook: {
    appId: parsedEnv.data.FACEBOOK_APP_ID,
    appSecret: parsedEnv.data.FACEBOOK_APP_SECRET,
  },
};
export default config;
