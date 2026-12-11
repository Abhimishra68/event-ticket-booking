import { z } from 'zod';
import { ValidationError, type ErrorDetail } from '../errors/app-error';
import type {
  AllowedEventCategory,
  CreateEventRecordInput,
  UpdateEventRecordInput,
} from '../repositories/event.repository';

export const ALLOWED_EVENT_CATEGORIES = [
  'CONCERT',
  'CONFERENCE',
  'SPORTS',
  'THEATRE',
] as const satisfies readonly AllowedEventCategory[];

function mapZodDetails(error: z.ZodError): ErrorDetail[] {
  return error.issues.map((issue) => ({
    field: issue.path.join('.') || undefined,
    message: issue.message,
  }));
}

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
    const parsed = val instanceof Date ? val : new Date(val);
    if (Number.isNaN(parsed.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'startsAt must be a valid ISO-8601 date-time',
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
    .min(0, 'Ticket price must be 0 or greater'),
});

export const createEventSchema = eventBaseSchema.extend({
  seatsAvailable: z
    .number({ required_error: 'Seats available is required' })
    .int('Seats available must be a whole integer')
    .min(0, 'Seats available must be 0 or greater'),
});

export const updateEventSchema = eventBaseSchema.strict(
  'Unknown or disallowed fields in update payload',
);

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
