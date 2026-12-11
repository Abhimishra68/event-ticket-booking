import { Router, type RequestHandler } from 'express';
import type { BookingController } from '../controllers/booking.controller';
import type { EventController } from '../controllers/event.controller';
import { requireRole } from '../middleware/role.middleware';

export function createEventRouter(
  eventController: EventController,
  authenticate: RequestHandler,
  bookingController?: BookingController,
): Router {
  const router = Router();
  const requireAdmin = requireRole('ADMIN');

  router.get('/', authenticate, eventController.list);
  router.get('/search', authenticate, eventController.search);
  router.post('/', authenticate, requireAdmin, eventController.create);
  router.put('/:id', authenticate, requireAdmin, eventController.update);
  router.post('/:id/add-seats', authenticate, requireAdmin, eventController.addSeats);
  router.delete('/:id', authenticate, requireAdmin, eventController.remove);

  if (bookingController) {
    router.post('/:id/book', authenticate, bookingController.book);
  }

  return router;
}
