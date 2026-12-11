import type {
  BookingRecord,
  BookingRepository,
  BookingWithEventRecord,
} from '../repositories/booking.repository';
import { validateBookTicketsInput, validateBookingIdParam } from '../validators/booking.validator';
import { validateEventIdParam } from '../validators/event.validator';

export class BookingService {
  constructor(
    protected readonly bookingRepository: BookingRepository,
    protected readonly now: () => Date = () => new Date(),
  ) {}

  async listMyBookings(userId: string): Promise<BookingWithEventRecord[]> {
    return this.bookingRepository.findByUserId(userId);
  }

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

  async cancelBooking(userId: string, bookingId: string): Promise<BookingRecord> {
    const validBookingId = validateBookingIdParam(bookingId);

    return this.bookingRepository.cancelBookingAtomically({
      bookingId: validBookingId,
      userId,
      now: this.now(),
    });
  }
}
