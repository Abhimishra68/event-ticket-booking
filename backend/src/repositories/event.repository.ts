export type AllowedEventCategory = 'CONCERT' | 'CONFERENCE' | 'SPORTS' | 'THEATRE';

export interface EventRecord {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: AllowedEventCategory | string;
  startsAt: Date;
  ticketPricePaise: number;
  seatsAvailable: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateEventRecordInput {
  code: string;
  name: string;
  venue: string;
  category: AllowedEventCategory;
  startsAt: Date;
  ticketPricePaise: number;
  seatsAvailable: number;
}

export interface UpdateEventRecordInput {
  code: string;
  name: string;
  venue: string;
  category: AllowedEventCategory;
  startsAt: Date;
  ticketPricePaise: number;
}

export interface EventSearchFilter {
  name?: string;
  venue?: string;
  category?: AllowedEventCategory;
  from?: Date;
  to?: Date;
  minPricePaise?: number;
  maxPricePaise?: number;
}

export interface SoftDeleteEventResult {
  eventId: string;
  deletedAt: Date;
  cancelledBookingsCount: number;
}

export interface EventRepository {
  findById(id: string): Promise<EventRecord | null>;
  findByCode(code: string): Promise<EventRecord | null>;
  findUpcoming(now: Date, options?: { includePast?: boolean }): Promise<EventRecord[]>;
  searchUpcoming(now: Date, filter: EventSearchFilter): Promise<EventRecord[]>;
  create(input: CreateEventRecordInput): Promise<EventRecord>;
  update(id: string, input: UpdateEventRecordInput): Promise<EventRecord | null>;
  addSeats(id: string, seats: number): Promise<EventRecord | null>;
  softDeleteWithBookings(id: string, deletedAt: Date): Promise<SoftDeleteEventResult | null>;
}
