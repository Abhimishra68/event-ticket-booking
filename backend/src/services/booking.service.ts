import type { BookingRecord, BookingRepository } from '../repositories/booking.repository';
import { validateBookTicketsInput } from '../validators/booking.validator';
import { validateEventIdParam } from '../validators/event.validator';

export class BookingService {
  constructor(
    protected readonly bookingRepository: BookingRepository,
    protected readonly now: () => Date = () => new Date(),
  ) {}

  async bookTickets(userId: string, eventId: string, body: unknown): Promise<BookingRecord> {
    const validEventId = validateEventIdParam(eventId);
    const { tickets } = validateBookTicketsInput(body);

    return this.bookingRepository.bookTicketsAtomically({
      userId,
      eventId: validEventId,
      tickets,
      now: this.now(),
    });
  }
}
