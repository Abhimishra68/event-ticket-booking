import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { AuthController } from './controllers/auth.controller';
import { BookingController } from './controllers/booking.controller';
import { EventController } from './controllers/event.controller';
import { openApiSpec } from './docs/openapi';
import { NotFoundError } from './errors/app-error';
import { createAuthenticateMiddleware } from './middleware/auth.middleware';
import { errorHandler } from './middleware/error-handler';
import type { BookingRepository } from './repositories/booking.repository';
import type { EventRepository } from './repositories/event.repository';
import { PrismaBookingRepository } from './repositories/prisma-booking.repository';
import { PrismaEventRepository } from './repositories/prisma-event.repository';
import { PrismaUserRepository } from './repositories/prisma-user.repository';
import type { UserRepository } from './repositories/user.repository';
import { createAuthRouter } from './routes/auth.routes';
import { createBookingRouter } from './routes/booking.routes';
import { createEventRouter } from './routes/event.routes';
import { healthRouter } from './routes/health.routes';
import { AuthService } from './services/auth.service';
import { BookingService } from './services/booking.service';
import { EventService } from './services/event.service';

export interface AppDependencies {
  userRepository?: UserRepository;
  eventRepository?: EventRepository;
  bookingRepository?: BookingRepository;
  jwtSecret?: string;
  jwtExpiresIn?: string;
  bcryptSaltRounds?: number;
  enableRateLimit?: boolean;
}

function resolveJwtSecret(explicitSecret?: string): string {
  const configured = explicitSecret ?? process.env.JWT_SECRET;
  if (configured && configured.trim().length > 0) {
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET environment variable must be set in production');
  }

  return 'dev-only-fallback-secret';
}

function resolveBcryptSaltRounds(explicitRounds?: number): number {
  if (explicitRounds !== undefined) {
    return explicitRounds;
  }
  const parsed = Number(process.env.BCRYPT_SALT_ROUNDS ?? 12);
  return Number.isInteger(parsed) && parsed >= 4 ? parsed : 12;
}

/**
 * Builds and configures the Express application instance without binding a port.
 */
export function createApp(deps: AppDependencies = {}): Express {
  const app = express();

  const corsOrigin = process.env.CORS_ORIGIN ?? 'http://localhost:5173';
  const jwtSecret = resolveJwtSecret(deps.jwtSecret);
  const jwtExpiresIn = deps.jwtExpiresIn ?? process.env.JWT_EXPIRES_IN ?? '1h';
  const bcryptSaltRounds = resolveBcryptSaltRounds(deps.bcryptSaltRounds);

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

  const bookingRepository = deps.bookingRepository ?? new PrismaBookingRepository();
  const bookingService = new BookingService(bookingRepository);
  const bookingController = new BookingController(bookingService);

  const authenticate = createAuthenticateMiddleware(jwtSecret);
  const allowedOrigins = corsOrigin
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin.length > 0 && origin !== '*');

  if (process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true') {
    app.set('trust proxy', 1);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins.length > 0 ? allowedOrigins : false,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  app.use('/api/health', healthRouter);
  app.get('/api/docs.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec, {
      customSiteTitle: 'Event Ticket Booking API Docs',
    }),
  );
  app.use(
    '/api/auth',
    createAuthRouter(authController, {
      enableRateLimit: deps.enableRateLimit ?? process.env.NODE_ENV !== 'test',
    }),
  );
  app.use('/api/events', createEventRouter(eventController, authenticate, bookingController));
  app.use('/api/bookings', createBookingRouter(bookingController, authenticate));

  app.use((_req, _res, next) => {
    next(new NotFoundError('Route not found'));
  });
  app.use(errorHandler);

  return app;
}
