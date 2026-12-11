import { randomUUID } from 'node:crypto';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../src/errors/app-error';
import type {
  BookingRecord,
  BookingRepository,
  BookingWithEventRecord,
  BookTicketsInput,
  CancelBookingInput,
} from '../../src/repositories/booking.repository';
import { MAX_PG_INT } from '../../src/validators/zod-utils';
import type { InMemoryEventRepository } from './in-memory-event.repository';

/**
 * In-memory BookingRepository fake linked to InMemoryEventRepository for isolated unit tests.
 */
export class InMemoryBookingRepository implements BookingRepository {
  private readonly bookings = new Map<string, BookingRecord>();
  private readonly idempotencyIndex = new Map<
    string,
    { eventId: string; tickets: number; bookingId: string }
  >();

  constructor(private readonly eventRepository: InMemoryEventRepository) {}

  async bookTicketsAtomically(input: BookTicketsInput): Promise<BookingRecord> {
    if (input.idempotencyKey) {
      const cacheKey = `${input.userId}:${input.idempotencyKey}`;
      const existingEntry = this.idempotencyIndex.get(cacheKey);
      if (existingEntry) {
        if (existingEntry.eventId !== input.eventId || existingEntry.tickets !== input.tickets) {
          throw new ConflictError(
            'Idempotency-Key cannot be reused with different booking details',
          );
        }
        const existingBooking = this.bookings.get(existingEntry.bookingId);
        if (existingBooking) {
          return { ...existingBooking };
        }
      }
    }

    const event = this.eventRepository.getMutableEventForTest(input.eventId);
    if (!event || event.deletedAt !== null) {
      throw new NotFoundError('Event not found');
    }

    if (event.startsAt.getTime() <= input.now.getTime()) {
      throw new ConflictError('Cannot book tickets for an event that has already started');
    }

    if (event.seatsAvailable < input.tickets) {
      throw new ConflictError('Not enough seats available for this event');
    }

    const unitPricePaise = event.ticketPricePaise;
    const totalPricePaise = unitPricePaise * input.tickets;
    if (!Number.isSafeInteger(totalPricePaise) || totalPricePaise > MAX_PG_INT) {
      throw new ValidationError('Total booking price exceeds maximum supported amount');
    }

    event.seatsAvailable -= input.tickets;

    const record: BookingRecord = {
      id: randomUUID(),
      userId: input.userId,
      eventId: input.eventId,
      tickets: input.tickets,
      unitPricePaise,
      totalPricePaise,
      status: 'CONFIRMED',
      bookedAt: input.now,
      cancelledAt: null,
    };

    this.bookings.set(record.id, record);
    if (input.idempotencyKey) {
      this.idempotencyIndex.set(`${input.userId}:${input.idempotencyKey}`, {
        eventId: input.eventId,
        tickets: input.tickets,
        bookingId: record.id,
      });
    }
    return { ...record };
  }

  async cancelBookingAtomically(input: CancelBookingInput): Promise<BookingRecord> {
    const booking = this.bookings.get(input.bookingId);
    if (!booking) {
      throw new NotFoundError('Booking not found');
    }

    if (booking.userId !== input.userId) {
      throw new ForbiddenError('You can only cancel your own bookings');
    }

    if (booking.status !== 'CONFIRMED') {
      throw new ConflictError('Booking is already cancelled');
    }

    const event = this.eventRepository.getMutableEventForTest(booking.eventId);
    if (!event || event.deletedAt !== null) {
      throw new ConflictError('Cannot cancel booking for a deleted event');
    }

    if (event.startsAt.getTime() <= input.now.getTime()) {
      throw new ConflictError('Cannot cancel booking after the event has started');
    }

    booking.status = 'CANCELLED';
    booking.cancelledAt = input.now;
    event.seatsAvailable += booking.tickets;

    return { ...booking };
  }

  async findById(id: string): Promise<BookingRecord | null> {
    const booking = this.bookings.get(id);
    return booking ? { ...booking } : null;
  }

  async findByUserId(userId: string): Promise<BookingWithEventRecord[]> {
    const results: BookingWithEventRecord[] = [];
    for (const booking of this.bookings.values()) {
      if (booking.userId !== userId) {
        continue;
      }
      const event = this.eventRepository.getMutableEventForTest(booking.eventId);
      if (!event) {
        continue;
      }
      results.push({
        ...booking,
        event: {
          id: event.id,
          code: event.code,
          name: event.name,
          venue: event.venue,
          category: event.category,
          startsAt: event.startsAt,
          deletedAt: event.deletedAt,
        },
      });
    }
    return results.sort((a, b) => b.bookedAt.getTime() - a.bookedAt.getTime());
  }
}
