import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { AuthController } from '../controllers/auth.controller';

export function createAuthRouter(
  authController: AuthController,
  options: { enableRateLimit?: boolean } = {},
): Router {
  const router = Router();

  if (options.enableRateLimit !== false) {
    const limiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 30,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        error: {
          code: 'TOO_MANY_REQUESTS',
          message: 'Too many authentication attempts, please try again later',
        },
      },
    });
    router.use(limiter);
  }

  router.post('/register', authController.register);
  router.post('/login', authController.login);

  return router;
}
