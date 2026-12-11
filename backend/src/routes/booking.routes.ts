import { Router, type RequestHandler } from 'express';
import type { BookingController } from '../controllers/booking.controller';

export function createBookingRouter(
  bookingController: BookingController,
  authenticate: RequestHandler,
): Router {
  const router = Router();

  router.get('/me', authenticate, bookingController.listMine);
  router.post('/:id/cancel', authenticate, bookingController.cancel);

  return router;
}
