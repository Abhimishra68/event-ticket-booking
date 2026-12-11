import type { BookingRecord, BookingRepository } from '../repositories/booking.repository';
import { validateBookTicketsInput } from '../validators/booking.validator';
import { validateEventIdParam } from '../validators/event.validator';

export class BookingService {
  constructor(
    protected readonly bookingRepository: BookingRepository,
    protected readonly now: () => Date = () => new Date(),
  ) {}

  async bookTickets(userId: string, eventId: string, body: unknown): Promise<BookingRecord> {
    void userId;
    validateEventIdParam(eventId);
    validateBookTicketsInput(body);
    throw new Error('Not implemented');
  }
}
