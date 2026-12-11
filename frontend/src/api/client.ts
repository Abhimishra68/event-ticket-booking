import type {
  ApiErrorBody,
  ApiErrorDetail,
  BookingDto,
  BookingWithEventDto,
  CreateEventPayload,
  DeleteEventResponseDto,
  EventDto,
  EventSearchParams,
  LoginResponseDto,
  PublicUserDto,
  UpdateEventPayload,
} from '../types/api';

export const TOKEN_STORAGE_KEY = 'stagepass_token';
export const USER_STORAGE_KEY = 'stagepass_user';
export const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

export function normalizeApiBaseUrl(rawUrl?: string): string {
  const trimmed = rawUrl?.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return 'http://localhost:4000/api';
  }
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

const API_BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL as string | undefined);

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorDetail[];

  constructor(status: number, code: string, message: string, details?: ApiErrorDetail[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem(TOKEN_STORAGE_KEY) : null;
  const headers = new Headers(init.headers);

  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const controller = new AbortController();
  let timedOut = false;
  const externalSignal = init.signal;

  const handleExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', handleExternalAbort, { once: true });
    }
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('Request timed out', 'AbortError'));
  }, DEFAULT_REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new ApiError(408, 'REQUEST_TIMEOUT', 'Request timed out. Please try again.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', handleExternalAbort);
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/') && typeof window !== 'undefined') {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
      window.dispatchEvent(new CustomEvent('stagepass:unauthorized'));
    }

    const errBody = parsed as Partial<ApiErrorBody> | null;
    const code = errBody?.error?.code ?? 'REQUEST_FAILED';
    const message = errBody?.error?.message ?? `Request failed with status ${response.status}`;
    const details = errBody?.error?.details;
    throw new ApiError(response.status, code, message, details);
  }

  return parsed as T;
}

export const apiClient = {
  register(input: { name: string; email: string; password: string }): Promise<PublicUserDto> {
    return request<PublicUserDto>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  login(input: { email: string; password: string }): Promise<LoginResponseDto> {
    return request<LoginResponseDto>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  listEvents(options: { includePast?: boolean } = {}): Promise<EventDto[]> {
    const query = options.includePast ? '?includePast=true' : '';
    return request<EventDto[]>(`/events${query}`);
  },

  searchEvents(params: EventSearchParams): Promise<EventDto[]> {
    const search = new URLSearchParams();
    if (params.name) search.set('name', params.name);
    if (params.venue) search.set('venue', params.venue);
    if (params.category) search.set('category', params.category);
    if (params.from) search.set('from', params.from);
    if (params.to) search.set('to', params.to);
    if (params.minPrice !== undefined) search.set('minPrice', String(params.minPrice));
    if (params.maxPrice !== undefined) search.set('maxPrice', String(params.maxPrice));

    const qs = search.toString();
    return request<EventDto[]>(`/events/search${qs ? `?${qs}` : ''}`);
  },

  createEvent(payload: CreateEventPayload): Promise<EventDto> {
    return request<EventDto>('/events', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateEvent(eventId: string, payload: UpdateEventPayload): Promise<EventDto> {
    return request<EventDto>(`/events/${eventId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  deleteEvent(eventId: string): Promise<DeleteEventResponseDto> {
    return request<DeleteEventResponseDto>(`/events/${eventId}`, {
      method: 'DELETE',
    });
  },

  addSeats(eventId: string, seats: number): Promise<EventDto> {
    return request<EventDto>(`/events/${eventId}/add-seats`, {
      method: 'POST',
      body: JSON.stringify({ seats }),
    });
  },

  bookTickets(eventId: string, tickets: number, idempotencyKey?: string): Promise<BookingDto> {
    return request<BookingDto>(`/events/${eventId}/book`, {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify({ tickets }),
    });
  },

  listMyBookings(): Promise<BookingWithEventDto[]> {
    return request<BookingWithEventDto[]>('/bookings/me');
  },

  cancelBooking(bookingId: string): Promise<BookingDto> {
    return request<BookingDto>(`/bookings/${bookingId}/cancel`, {
      method: 'POST',
    });
  },
};
