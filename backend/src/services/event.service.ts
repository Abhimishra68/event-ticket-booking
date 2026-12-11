import { ConflictError } from '../errors/app-error';
import type {
  EventRecord,
  EventRepository,
  SoftDeleteEventResult,
} from '../repositories/event.repository';
import { validateCreateEventInput } from '../validators/event.validator';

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
  constructor(protected readonly eventRepository: EventRepository) {}

  async createEvent(input: CreateEventInput): Promise<EventRecord> {
    const validated = validateCreateEventInput(input);

    const existing = await this.eventRepository.findByCode(validated.code);
    if (existing) {
      throw new ConflictError(`Event with code "${validated.code}" already exists`);
    }

    return this.eventRepository.create(validated);
  }

  async updateEvent(_id: string, _input: UpdateEventInput): Promise<EventRecord> {
    void _id;
    void _input;
    throw new Error('Not implemented');
  }

  async deleteEvent(_id: string): Promise<SoftDeleteEventResult> {
    void _id;
    throw new Error('Not implemented');
  }
}
