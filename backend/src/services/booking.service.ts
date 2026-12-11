import type { BookingRecord, BookingRepository } from '../repositories/booking.repository';

export class BookingService {
  constructor(
    protected readonly bookingRepository: BookingRepository,
    protected readonly now: () => Date = () => new Date(),
  ) {}

  async bookTickets(_userId: string, _eventId: string, _body: unknown): Promise<BookingRecord> {
    void _userId;
    void _eventId;
    void _body;
    throw new Error('Not implemented');
  }
}
