import type {
  EventRecord,
  EventRepository,
  SoftDeleteEventResult,
} from '../repositories/event.repository';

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

  async createEvent(_input: CreateEventInput): Promise<EventRecord> {
    void _input;
    throw new Error('Not implemented');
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
