export type UserRole = 'USER' | 'ADMIN';

export const ALLOWED_CATEGORIES = ['CONCERT', 'CONFERENCE', 'SPORTS', 'THEATRE'] as const;
export type EventCategory = (typeof ALLOWED_CATEGORIES)[number];

export interface PublicUserDto {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface LoginResponseDto {
  token: string;
  expiresIn: string;
  user: PublicUserDto;
}

export interface EventDto {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: EventCategory | string;
  startsAt: string;
  ticketPricePaise: number;
  seatsAvailable: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type BookingStatus = 'CONFIRMED' | 'CANCELLED';

export interface BookingDto {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPricePaise: number;
  totalPricePaise: number;
  status: BookingStatus;
  bookedAt: string;
  cancelledAt: string | null;
}

export interface BookingWithEventDto extends BookingDto {
  event: Pick<EventDto, 'id' | 'code' | 'name' | 'venue' | 'category' | 'startsAt' | 'deletedAt'>;
}

export interface DeleteEventResponseDto {
  message: string;
  eventId: string;
  deletedAt: string;
  cancelledBookingsCount: number;
}

export interface EventSearchParams {
  name?: string;
  venue?: string;
  category?: EventCategory | '';
  from?: string;
  to?: string;
  minPrice?: number;
  maxPrice?: number;
}

export interface CreateEventPayload {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: string;
  ticketPricePaise: number;
  seatsAvailable: number;
}

export interface UpdateEventPayload {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: string;
  ticketPricePaise: number;
}

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
  };
}
