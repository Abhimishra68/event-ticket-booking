import { Router } from 'express';
import { methodNotAllowed } from '../middleware/method-not-allowed';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

healthRouter.all('/', methodNotAllowed(['GET']));
