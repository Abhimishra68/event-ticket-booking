import type { EventRecord } from './event.repository';

export type BookingStatus = 'CONFIRMED' | 'CANCELLED';

export interface BookingRecord {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPricePaise: number;
  totalPricePaise: number;
  status: BookingStatus;
  bookedAt: Date;
  cancelledAt: Date | null;
}

export interface BookingWithEventRecord extends BookingRecord {
  event: Pick<
    EventRecord,
    'id' | 'code' | 'name' | 'venue' | 'category' | 'startsAt' | 'deletedAt'
  >;
}

export interface BookTicketsInput {
  userId: string;
  eventId: string;
  tickets: number;
  now: Date;
  idempotencyKey?: string;
}

export interface CancelBookingInput {
  bookingId: string;
  userId: string;
  now: Date;
}

export interface BookingRepository {
  bookTicketsAtomically(input: BookTicketsInput): Promise<BookingRecord>;
  cancelBookingAtomically(input: CancelBookingInput): Promise<BookingRecord>;
  findById(id: string): Promise<BookingRecord | null>;
  findByUserId(userId: string): Promise<BookingWithEventRecord[]>;
}
