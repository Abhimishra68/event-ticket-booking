import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../errors/app-error';
import type { BookingService } from '../services/booking.service';

export class BookingController {
  constructor(private readonly bookingService: BookingService) {}

  listMine = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      const bookings = await this.bookingService.listMyBookings(req.user.id);
      res.status(200).json(bookings);
    } catch (error) {
      next(error);
    }
  };

  book = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      const eventId = String(req.params.id ?? '');
      const idempotencyKey = req.headers['idempotency-key'];
      const booking = await this.bookingService.bookTickets(
        req.user.id,
        eventId,
        req.body,
        idempotencyKey,
      );
      res.status(201).json(booking);
    } catch (error) {
      next(error);
    }
  };

  cancel = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      const bookingId = String(req.params.id ?? '');
      const cancelled = await this.bookingService.cancelBooking(req.user.id, bookingId);
      res.status(200).json(cancelled);
    } catch (error) {
      next(error);
    }
  };
}
