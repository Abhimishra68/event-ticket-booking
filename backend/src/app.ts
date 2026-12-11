import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';

/**
 * Builds and configures the Express application instance without binding a port.
 */
export function createApp(): Express {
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

  return app;
}
