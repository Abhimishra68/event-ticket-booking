import { z } from 'zod';
import { ValidationError } from '../errors/app-error';
import type {
  AllowedEventCategory,
  CreateEventRecordInput,
  EventSearchFilter,
  UpdateEventRecordInput,
} from '../repositories/event.repository';
import { MAX_PG_INT, mapZodDetails, parseStrictIsoDateTime } from './zod-utils';

export const ALLOWED_EVENT_CATEGORIES = [
  'CONCERT',
  'CONFERENCE',
  'SPORTS',
  'THEATRE',
] as const satisfies readonly AllowedEventCategory[];

const categorySchema = z
  .string({ required_error: 'Category is required' })
  .trim()
  .toUpperCase()
  .refine(
    (val): val is AllowedEventCategory =>
      (ALLOWED_EVENT_CATEGORIES as readonly string[]).includes(val),
    {
      message: `Category must be one of: ${ALLOWED_EVENT_CATEGORIES.join(', ')}`,
    },
  );

const startsAtSchema = z
  .union([z.string({ required_error: 'Start date-time is required' }), z.date()])
  .transform((val, ctx): Date => {
    const parsed = val instanceof Date ? val : parseStrictIsoDateTime(val);
    if (!parsed || Number.isNaN(parsed.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'startsAt must be a valid ISO-8601 date-time with timezone (e.g. Z)',
      });
      return z.NEVER;
    }
    return parsed;
  });

const eventBaseSchema = z.object({
  code: z
    .string({ required_error: 'Event code is required' })
    .trim()
    .toUpperCase()
    .min(1, 'Event code is required')
    .max(64, 'Event code must be at most 64 characters'),
  name: z
    .string({ required_error: 'Event name is required' })
    .trim()
    .min(1, 'Event name is required')
    .max(200, 'Event name must be at most 200 characters'),
  venue: z
    .string({ required_error: 'Venue is required' })
    .trim()
    .min(1, 'Venue is required')
    .max(200, 'Venue must be at most 200 characters'),
  category: categorySchema,
  startsAt: startsAtSchema,
  ticketPricePaise: z
    .number({ required_error: 'Ticket price is required' })
    .int('Ticket price must be a whole integer in paise')
    .min(0, 'Ticket price must be 0 or greater')
    .max(MAX_PG_INT, `Ticket price must not exceed ${MAX_PG_INT}`),
});

export const createEventSchema = eventBaseSchema.extend({
  seatsAvailable: z
    .number({ required_error: 'Seats available is required' })
    .int('Seats available must be a whole integer')
    .min(0, 'Seats available must be 0 or greater')
    .max(MAX_PG_INT, `Seats available must not exceed ${MAX_PG_INT}`),
});

export const updateEventSchema = eventBaseSchema.strict(
  'Unknown or disallowed fields in update payload',
);

const addSeatsSchema = z.object({
  seats: z
    .number({
      required_error: 'seats is required',
      invalid_type_error: 'seats must be a whole number >= 1',
    })
    .int('seats must be a whole number >= 1')
    .min(1, 'seats must be at least 1')
    .max(MAX_PG_INT, `seats must not exceed ${MAX_PG_INT}`),
});

export function validateAddSeatsInput(input: unknown): { seats: number } {
  const result = addSeatsSchema.safeParse(input);
  if (!result.success) {
    throw new ValidationError('Invalid add-seats request', mapZodDetails(result.error));
  }
  return result.data;
}

const uuidParamSchema = z.string().uuid('Invalid event ID format');

export function validateEventIdParam(id: unknown): string {
  const result = uuidParamSchema.safeParse(id);
  if (!result.success) {
    throw new ValidationError('Invalid event ID', mapZodDetails(result.error));
  }
  return result.data;
}

export function validateCreateEventInput(input: unknown): CreateEventRecordInput {
  const result = createEventSchema.safeParse(input);
  if (!result.success) {
    throw new ValidationError('Invalid event data', mapZodDetails(result.error));
  }
  return result.data;
}

export function validateUpdateEventInput(input: unknown): UpdateEventRecordInput {
  if (input && typeof input === 'object') {
    const raw = input as Record<string, unknown>;
    if ('seatsAvailable' in raw || 'seats' in raw) {
      throw new ValidationError('Seats cannot be modified via PUT; use add-seats or bookings', [
        {
          field: 'seatsAvailable' in raw ? 'seatsAvailable' : 'seats',
          message: 'Seats cannot be updated via PUT /api/events/:id',
        },
      ]);
    }
  }

  const result = updateEventSchema.safeParse(input);
  if (!result.success) {
    throw new ValidationError('Invalid event update data', mapZodDetails(result.error));
  }
  return result.data;
}

export function validateListEventsQuery(query: unknown): { includePast: boolean } {
  if (!query || typeof query !== 'object') {
    return { includePast: false };
  }

  const raw = (query as Record<string, unknown>).includePast;
  if (raw === undefined || raw === '') {
    return { includePast: false };
  }

  if (raw === true || raw === 'true') {
    return { includePast: true };
  }

  if (raw === false || raw === 'false') {
    return { includePast: false };
  }

  throw new ValidationError('Invalid list events query', [
    { field: 'includePast', message: 'includePast must be "true" or "false"' },
  ]);
}

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const NON_NEGATIVE_INT_REGEX = /^\d+$/;

function parseSearchDate(raw: unknown, field: 'from' | 'to'): Date | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw new ValidationError('Invalid search query', [
      { field, message: `${field} must be a valid ISO-8601 date or YYYY-MM-DD string` },
    ]);
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  const dateOnlyMatch = DATE_ONLY_REGEX.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const parsed =
      field === 'from'
        ? new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0))
        : new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));

    if (
      parsed.getUTCFullYear() !== year ||
      parsed.getUTCMonth() !== month - 1 ||
      parsed.getUTCDate() !== day
    ) {
      throw new ValidationError('Invalid search query', [
        { field, message: `${field} is not a valid calendar date` },
      ]);
    }
    return parsed;
  }

  const parsed = parseStrictIsoDateTime(trimmed);
  if (!parsed) {
    throw new ValidationError('Invalid search query', [
      { field, message: `${field} must be a valid ISO-8601 date` },
    ]);
  }
  return parsed;
}

function parseNonNegativeInt(raw: unknown, field: 'minPrice' | 'maxPrice'): number | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw) || raw < 0 || raw > MAX_PG_INT) {
      throw new ValidationError('Invalid search query', [
        { field, message: `${field} must be a non-negative 32-bit integer (paise)` },
      ]);
    }
    return raw;
  }
  if (typeof raw !== 'string') {
    throw new ValidationError('Invalid search query', [
      { field, message: `${field} must be a non-negative whole integer (paise)` },
    ]);
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (!NON_NEGATIVE_INT_REGEX.test(trimmed)) {
    throw new ValidationError('Invalid search query', [
      { field, message: `${field} must be a non-negative whole integer (paise)` },
    ]);
  }

  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value > MAX_PG_INT) {
    throw new ValidationError('Invalid search query', [
      { field, message: `${field} exceeds maximum supported integer range` },
    ]);
  }
  return value;
}

function parseOptionalTrimmedText(raw: unknown, field: string): string | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw new ValidationError('Invalid search query', [
      { field, message: `${field} must be a string` },
    ]);
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function validateEventSearchQuery(query: unknown): EventSearchFilter {
  if (!query || typeof query !== 'object') {
    return {};
  }

  const raw = query as Record<string, unknown>;
  const name = parseOptionalTrimmedText(raw.name, 'name');
  const venue = parseOptionalTrimmedText(raw.venue, 'venue');

  let category: AllowedEventCategory | undefined;
  const rawCategory = parseOptionalTrimmedText(raw.category, 'category');
  if (rawCategory !== undefined) {
    const upper = rawCategory.toUpperCase();
    if (!(ALLOWED_EVENT_CATEGORIES as readonly string[]).includes(upper)) {
      throw new ValidationError('Invalid search query', [
        {
          field: 'category',
          message: `category must be one of: ${ALLOWED_EVENT_CATEGORIES.join(', ')}`,
        },
      ]);
    }
    category = upper as AllowedEventCategory;
  }

  const from = parseSearchDate(raw.from, 'from');
  const to = parseSearchDate(raw.to, 'to');
  if (from && to && from.getTime() > to.getTime()) {
    throw new ValidationError('Invalid search query', [
      { field: 'from', message: 'from date must not be after to date' },
    ]);
  }

  const minPricePaise = parseNonNegativeInt(raw.minPrice, 'minPrice');
  const maxPricePaise = parseNonNegativeInt(raw.maxPrice, 'maxPrice');
  if (minPricePaise !== undefined && maxPricePaise !== undefined && minPricePaise > maxPricePaise) {
    throw new ValidationError('Invalid search query', [
      { field: 'minPrice', message: 'minPrice must not exceed maxPrice' },
    ]);
  }

  return {
    name,
    venue,
    category,
    from,
    to,
    minPricePaise,
    maxPricePaise,
  };
}
