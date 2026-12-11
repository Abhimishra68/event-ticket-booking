import { randomUUID } from 'node:crypto';
import { ConflictError } from '../../src/errors/app-error';
import type {
  CreateEventRecordInput,
  EventRecord,
  EventRepository,
  SoftDeleteEventResult,
  UpdateEventRecordInput,
} from '../../src/repositories/event.repository';

interface FakeBooking {
  id: string;
  eventId: string;
  status: 'CONFIRMED' | 'CANCELLED';
  cancelledAt: Date | null;
}

/**
 * In-memory EventRepository fake for fast, isolated EventService unit tests.
 */
export class InMemoryEventRepository implements EventRepository {
  private readonly events = new Map<string, EventRecord>();
  private readonly bookings: FakeBooking[] = [];

  seedConfirmedBooking(eventId: string): string {
    const id = randomUUID();
    this.bookings.push({
      id,
      eventId,
      status: 'CONFIRMED',
      cancelledAt: null,
    });
    return id;
  }

  getBookingsForEvent(eventId: string): FakeBooking[] {
    return this.bookings.filter((b) => b.eventId === eventId).map((b) => ({ ...b }));
  }

  async findById(id: string): Promise<EventRecord | null> {
    const event = this.events.get(id);
    return event ? { ...event } : null;
  }

  async findByCode(code: string): Promise<EventRecord | null> {
    for (const event of this.events.values()) {
      if (event.code === code) {
        return { ...event };
      }
    }
    return null;
  }

  async create(input: CreateEventRecordInput): Promise<EventRecord> {
    const existing = await this.findByCode(input.code);
    if (existing) {
      throw new ConflictError(`Event with code "${input.code}" already exists`);
    }

    const now = new Date();
    const record: EventRecord = {
      id: randomUUID(),
      code: input.code,
      name: input.name,
      venue: input.venue,
      category: input.category,
      startsAt: input.startsAt,
      ticketPricePaise: input.ticketPricePaise,
      seatsAvailable: input.seatsAvailable,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    this.events.set(record.id, record);
    return { ...record };
  }

  async update(id: string, input: UpdateEventRecordInput): Promise<EventRecord | null> {
    const existing = this.events.get(id);
    if (!existing || existing.deletedAt !== null) {
      return null;
    }

    for (const other of this.events.values()) {
      if (other.id !== id && other.code === input.code) {
        throw new ConflictError(`Event with code "${input.code}" already exists`);
      }
    }

    const updated: EventRecord = {
      ...existing,
      code: input.code,
      name: input.name,
      venue: input.venue,
      category: input.category,
      startsAt: input.startsAt,
      ticketPricePaise: input.ticketPricePaise,
      updatedAt: new Date(),
    };

    this.events.set(id, updated);
    return { ...updated };
  }

  async softDeleteWithBookings(id: string, deletedAt: Date): Promise<SoftDeleteEventResult | null> {
    const existing = this.events.get(id);
    if (!existing || existing.deletedAt !== null) {
      return null;
    }

    existing.deletedAt = deletedAt;
    existing.updatedAt = deletedAt;

    let cancelledBookingsCount = 0;
    for (const booking of this.bookings) {
      if (booking.eventId === id && booking.status === 'CONFIRMED') {
        booking.status = 'CANCELLED';
        booking.cancelledAt = deletedAt;
        cancelledBookingsCount += 1;
      }
    }

    return {
      eventId: id,
      deletedAt,
      cancelledBookingsCount,
    };
  }
}
