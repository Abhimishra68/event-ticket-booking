import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../errors/app-error';
import type { BookingService } from '../services/booking.service';

export class BookingController {
  constructor(private readonly bookingService: BookingService) {}

  book = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      const eventId = String(req.params.id ?? '');
      const booking = await this.bookingService.bookTickets(req.user.id, eventId, req.body);
      res.status(201).json(booking);
    } catch (error) {
      next(error);
    }
  };
}
