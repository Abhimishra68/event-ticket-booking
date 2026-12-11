import { Router, type RequestHandler } from 'express';
import type { BookingController } from '../controllers/booking.controller';
import { methodNotAllowed } from '../middleware/method-not-allowed';

export function createBookingRouter(
  bookingController: BookingController,
  authenticate: RequestHandler,
): Router {
  const router = Router();

  router.get('/me', authenticate, bookingController.listMine);
  router.all('/me', authenticate, methodNotAllowed(['GET']));

  router.post('/:id/cancel', authenticate, bookingController.cancel);
  router.all('/:id/cancel', authenticate, methodNotAllowed(['POST']));

  return router;
}
