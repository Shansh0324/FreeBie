import express, { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import mongoose from 'mongoose';
import config from './config/app';
import { ApiError } from './utils/ApiError';
import { errorHandler } from './middleware/error.middleware';
import { apiLimiter } from './middleware/rateLimit.middleware';
import { authRouter } from './modules/auth/auth.routes';
import { userRouter } from './modules/user/user.routes';
import { productRouter } from './modules/product/product.routes';
import wishlistRouter from './modules/wishlist/wishlist.routes';
import cartRouter from './modules/cart/cart.routes';
import { aiRouter } from './modules/ai/ai.routes';
import { orderRouter } from './modules/order/order.routes';
import { addressRouter } from './modules/address/address.routes';
import { notificationRouter } from './modules/notification/notification.routes';
import wardrobeRouter from './modules/wardrobe/wardrobe.routes';
import { profileRouter } from './modules/profile/profile.routes';
import chatRouter from './routes/chat.routes';

export const app = express();

// Behind a load balancer/reverse proxy every request would otherwise share the proxy's IP,
// which breaks per-IP rate limiting. Set TRUST_PROXY to the number of proxy hops in production.
app.set('trust proxy', config.trustProxy);

// 1. Core Security Middlewares
app.use(helmet()); // Secure HTTP headers
app.use(
  cors({
    origin: config.isDevelopment ? true : config.clientUrl,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

// 2. Request Parsers (With size limiters to avoid Denial of Service)
// Images are sent as multipart uploads, so JSON bodies stay small
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// 3. Logger Middleware (Morgan)
// Note: We utilize standard logger, making sure that raw payloads containing credentials are never logged.
if (!config.isTest) {
  app.use(morgan(config.isProduction ? 'combined' : 'dev'));
}

// Liveness/readiness probe for load balancers and uptime checks
app.get('/health', (_req: Request, res: Response) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady ? 200 : 503).json({ status: dbReady ? 'ok' : 'degraded', database: dbReady ? 'up' : 'down' });
});

// 4. API Endpoints — All routes scoped under /api/v1/freebie
const api = express.Router();
api.use(apiLimiter);
api.use('/auth', authRouter);
api.use('/users', userRouter);
api.use('/products', productRouter);
api.use('/wishlist', wishlistRouter);
api.use('/cart', cartRouter);
api.use('/ai', aiRouter);
api.use('/orders', orderRouter);
api.use('/addresses', addressRouter);
api.use('/notifications', notificationRouter);
api.use('/profile', profileRouter);
api.use('/chat', chatRouter);
api.use('/wardrobe', wardrobeRouter);
app.use('/api/v1/freebie', api);

// 5. Catch-all undefined pathways (404 Handler)
app.use((_req: Request, _res: Response, next: NextFunction) => {
  next(new ApiError(404, 'Requested endpoint could not be found on this server.'));
});

// 6. Global Error Handling Middleware
app.use(errorHandler);

export default app;
