import { Router, type RequestHandler } from 'express';
import type { BookingController } from '../controllers/booking.controller';
import type { EventController } from '../controllers/event.controller';
import { methodNotAllowed } from '../middleware/method-not-allowed';
import { requireRole } from '../middleware/role.middleware';

export function createEventRouter(
  eventController: EventController,
  authenticate: RequestHandler,
  bookingController?: BookingController,
): Router {
  const router = Router();
  const requireAdmin = requireRole('ADMIN');

  router.get('/', authenticate, eventController.list);
  router.post('/', authenticate, requireAdmin, eventController.create);
  router.all('/', authenticate, methodNotAllowed(['GET', 'POST']));

  router.get('/search', authenticate, eventController.search);
  router.all('/search', authenticate, methodNotAllowed(['GET']));

  router.put('/:id', authenticate, requireAdmin, eventController.update);
  router.delete('/:id', authenticate, requireAdmin, eventController.remove);
  router.all('/:id', authenticate, methodNotAllowed(['PUT', 'DELETE']));

  router.post('/:id/add-seats', authenticate, requireAdmin, eventController.addSeats);
  router.all('/:id/add-seats', authenticate, methodNotAllowed(['POST']));

  if (bookingController) {
    router.post('/:id/book', authenticate, bookingController.book);
    router.all('/:id/book', authenticate, methodNotAllowed(['POST']));
  }

  return router;
}
