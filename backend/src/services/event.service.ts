import { ConflictError, NotFoundError } from '../errors/app-error';
import type {
  EventRecord,
  EventRepository,
  SoftDeleteEventResult,
} from '../repositories/event.repository';
import type { UserRole } from '../repositories/user.repository';
import {
  validateCreateEventInput,
  validateEventIdParam,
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
    _query: Record<string, unknown>,
    _requesterRole: UserRole,
  ): Promise<EventRecord[]> {
    void _query;
    void _requesterRole;
    throw new Error('Not implemented');
  }

  async searchEvents(_query: Record<string, unknown>): Promise<EventRecord[]> {
    void _query;
    throw new Error('Not implemented');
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

  async deleteEvent(id: string): Promise<SoftDeleteEventResult> {
    const eventId = validateEventIdParam(id);
    const result = await this.eventRepository.softDeleteWithBookings(eventId, new Date());
    if (!result) {
      throw new NotFoundError('Event not found');
    }
    return result;
  }
}
