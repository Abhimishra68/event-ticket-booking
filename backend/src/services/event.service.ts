import { ConflictError, ForbiddenError, NotFoundError } from '../errors/app-error';
import type {
  EventRecord,
  EventRepository,
  SoftDeleteEventResult,
} from '../repositories/event.repository';
import type { UserRole } from '../repositories/user.repository';
import {
  validateAddSeatsInput,
  validateCreateEventInput,
  validateEventIdParam,
  validateEventSearchQuery,
  validateListEventsQuery,
  validateUpdateEventInput,
} from '../validators/event.validator';

export interface CreateEventInput {
  code: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string | Date;
  ticketPricePaise: number;
  seatsAvailable: number;
}

export interface UpdateEventInput {
  code: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string | Date;
  ticketPricePaise: number;
}

export class EventService {
  constructor(
    protected readonly eventRepository: EventRepository,
    protected readonly now: () => Date = () => new Date(),
  ) {}

  async listEvents(
    query: Record<string, unknown>,
    requesterRole: UserRole,
  ): Promise<EventRecord[]> {
    const { includePast } = validateListEventsQuery(query);
    if (includePast && requesterRole !== 'ADMIN') {
      throw new ForbiddenError('Only administrators can include past events');
    }

    return this.eventRepository.findUpcoming(this.now(), { includePast });
  }

  async searchEvents(query: Record<string, unknown>): Promise<EventRecord[]> {
    const filter = validateEventSearchQuery(query);
    return this.eventRepository.searchUpcoming(this.now(), filter);
  }

  async createEvent(input: CreateEventInput): Promise<EventRecord> {
    const validated = validateCreateEventInput(input);

    const existing = await this.eventRepository.findByCode(validated.code);
    if (existing) {
      throw new ConflictError(`Event with code "${validated.code}" already exists`);
    }

    return this.eventRepository.create(validated);
  }

  async updateEvent(id: string, input: UpdateEventInput): Promise<EventRecord> {
    const eventId = validateEventIdParam(id);
    const validated = validateUpdateEventInput(input);

    const existing = await this.eventRepository.findById(eventId);
    if (!existing || existing.deletedAt !== null) {
      throw new NotFoundError('Event not found');
    }

    if (validated.code !== existing.code) {
      const colliding = await this.eventRepository.findByCode(validated.code);
      if (colliding && colliding.id !== eventId) {
        throw new ConflictError(`Event with code "${validated.code}" already exists`);
      }
    }

    const updated = await this.eventRepository.update(eventId, validated);
    if (!updated) {
      throw new NotFoundError('Event not found');
    }

    return updated;
  }

  async addSeats(id: string, body: unknown): Promise<EventRecord> {
    const eventId = validateEventIdParam(id);
    const { seats } = validateAddSeatsInput(body);

    const updated = await this.eventRepository.addSeats(eventId, seats);
    if (!updated) {
      throw new NotFoundError('Event not found');
    }

    return updated;
  }

  async deleteEvent(id: string): Promise<SoftDeleteEventResult> {
    const eventId = validateEventIdParam(id);
    const result = await this.eventRepository.softDeleteWithBookings(eventId, this.now());
    if (!result) {
      throw new NotFoundError('Event not found');
    }
    return result;
  }
}
