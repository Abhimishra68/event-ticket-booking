import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { UserRepository } from './repositories/user.repository';
import { healthRouter } from './routes/health.routes';

export interface AppDependencies {
  userRepository?: UserRepository;
  jwtSecret?: string;
  jwtExpiresIn?: string;
  bcryptSaltRounds?: number;
  enableRateLimit?: boolean;
}

/**
 * Builds and configures the Express application instance without binding a port.
 */
export function createApp(_deps: AppDependencies = {}): Express {
  void _deps;
  const app = express();

  const corsOrigin = process.env.CORS_ORIGIN ?? 'http://localhost:5173';

  app.use(helmet());
  app.use(
    cors({
      origin: corsOrigin.split(',').map((origin) => origin.trim()),
      credentials: true,
    }),
  );
  app.use(express.json());

  app.use('/api/health', healthRouter);

  return app;
}
