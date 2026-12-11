import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { AuthController } from './controllers/auth.controller';
import { EventController } from './controllers/event.controller';
import { createAuthenticateMiddleware } from './middleware/auth.middleware';
import { errorHandler } from './middleware/error-handler';
import type { EventRepository } from './repositories/event.repository';
import { PrismaEventRepository } from './repositories/prisma-event.repository';
import { PrismaUserRepository } from './repositories/prisma-user.repository';
import type { UserRepository } from './repositories/user.repository';
import { createAuthRouter } from './routes/auth.routes';
import { createEventRouter } from './routes/event.routes';
import { healthRouter } from './routes/health.routes';
import { AuthService } from './services/auth.service';
import { EventService } from './services/event.service';

export interface AppDependencies {
  userRepository?: UserRepository;
  eventRepository?: EventRepository;
  jwtSecret?: string;
  jwtExpiresIn?: string;
  bcryptSaltRounds?: number;
  enableRateLimit?: boolean;
}

/**
 * Builds and configures the Express application instance without binding a port.
 */
export function createApp(deps: AppDependencies = {}): Express {
  const app = express();

  const corsOrigin = process.env.CORS_ORIGIN ?? 'http://localhost:5173';
  const jwtSecret = deps.jwtSecret ?? process.env.JWT_SECRET ?? 'dev-only-fallback-secret';
  const jwtExpiresIn = deps.jwtExpiresIn ?? process.env.JWT_EXPIRES_IN ?? '1h';
  const bcryptSaltRounds = deps.bcryptSaltRounds ?? Number(process.env.BCRYPT_SALT_ROUNDS ?? 12);

  const userRepository = deps.userRepository ?? new PrismaUserRepository();
  const authService = new AuthService(userRepository, {
    jwtSecret,
    jwtExpiresIn,
    bcryptSaltRounds,
  });
  const authController = new AuthController(authService);

  const eventRepository = deps.eventRepository ?? new PrismaEventRepository();
  const eventService = new EventService(eventRepository);
  const eventController = new EventController(eventService);
  const authenticate = createAuthenticateMiddleware(jwtSecret);

  app.use(helmet());
  app.use(
    cors({
      origin: corsOrigin.split(',').map((origin) => origin.trim()),
      credentials: true,
    }),
  );
  app.use(express.json());

  app.use('/api/health', healthRouter);
  app.use(
    '/api/auth',
    createAuthRouter(authController, {
      enableRateLimit: deps.enableRateLimit ?? process.env.NODE_ENV !== 'test',
    }),
  );
  app.use('/api/events', createEventRouter(eventController, authenticate));

  app.use(errorHandler);

  return app;
}
