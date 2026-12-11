import { randomUUID } from 'node:crypto';
import { ConflictError, ValidationError } from '../../src/errors/app-error';
import type {
  CreateEventRecordInput,
  EventRecord,
  EventRepository,
  EventSearchFilter,
  SoftDeleteEventResult,
  UpdateEventRecordInput,
} from '../../src/repositories/event.repository';
import { MAX_PG_INT } from '../../src/validators/zod-utils';

interface FakeBooking {
  id: string;
  eventId: string;
  status: 'CONFIRMED' | 'CANCELLED';
  cancelledAt: Date | null;
}

function sortByStartAsc(a: EventRecord, b: EventRecord): number {
  const diff = a.startsAt.getTime() - b.startsAt.getTime();
  return diff !== 0 ? diff : a.id.localeCompare(b.id);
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

  getMutableEventForTest(id: string): EventRecord | null {
    return this.events.get(id) ?? null;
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

  async findUpcoming(now: Date, options: { includePast?: boolean } = {}): Promise<EventRecord[]> {
    const includePast = options.includePast === true;
    const results: EventRecord[] = [];

    for (const event of this.events.values()) {
      if (event.deletedAt !== null) {
        continue;
      }
      if (!includePast && event.startsAt.getTime() <= now.getTime()) {
        continue;
      }
      results.push({ ...event });
    }

    return results.sort(sortByStartAsc);
  }

  async searchUpcoming(now: Date, filter: EventSearchFilter): Promise<EventRecord[]> {
    const nameTerm = filter.name?.toLowerCase();
    const venueTerm = filter.venue?.toLowerCase();

    const results: EventRecord[] = [];
    for (const event of this.events.values()) {
      if (event.deletedAt !== null) {
        continue;
      }
      if (event.startsAt.getTime() <= now.getTime()) {
        continue;
      }
      if (nameTerm && !event.name.toLowerCase().includes(nameTerm)) {
        continue;
      }
      if (venueTerm && !event.venue.toLowerCase().includes(venueTerm)) {
        continue;
      }
      if (filter.category && event.category !== filter.category) {
        continue;
      }
      if (filter.from && event.startsAt.getTime() < filter.from.getTime()) {
        continue;
      }
      if (filter.to && event.startsAt.getTime() > filter.to.getTime()) {
        continue;
      }
      if (filter.minPricePaise !== undefined && event.ticketPricePaise < filter.minPricePaise) {
        continue;
      }
      if (filter.maxPricePaise !== undefined && event.ticketPricePaise > filter.maxPricePaise) {
        continue;
      }
      results.push({ ...event });
    }

    return results.sort(sortByStartAsc);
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

  async addSeats(id: string, seats: number): Promise<EventRecord | null> {
    const existing = this.events.get(id);
    if (!existing || existing.deletedAt !== null) {
      return null;
    }

    if (existing.seatsAvailable + seats > MAX_PG_INT) {
      throw new ValidationError('Total seats available exceeds maximum supported integer');
    }

    existing.seatsAvailable += seats;
    existing.updatedAt = new Date();
    return { ...existing };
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
