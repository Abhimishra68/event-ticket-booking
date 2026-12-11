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

const listEventsQuerySchema = z.object({
  includePast: z
    .union([z.boolean(), z.literal('true'), z.literal('false'), z.literal('')], {
      errorMap: () => ({ message: 'includePast must be "true" or "false"' }),
    })
    .optional()
    .transform((val) => val === true || val === 'true'),
});

export function validateListEventsQuery(query: unknown): { includePast: boolean } {
  const normalized = query && typeof query === 'object' ? query : {};
  const result = listEventsQuerySchema.safeParse(normalized);
  if (!result.success) {
    throw new ValidationError('Invalid list events query', mapZodDetails(result.error));
  }
  return result.data;
}

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const NON_NEGATIVE_INT_REGEX = /^\d+$/;

function parseSearchDate(raw: string | undefined, field: 'from' | 'to', ctx: z.RefinementCtx) {
  if (raw === undefined) {
    return undefined;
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
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message: `${field} is not a valid calendar date`,
      });
      return z.NEVER;
    }
    return parsed;
  }

  const parsed = parseStrictIsoDateTime(trimmed);
  if (!parsed) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [field],
      message: `${field} must be a valid ISO-8601 date`,
    });
    return z.NEVER;
  }
  return parsed;
}

function parseNonNegativeInt(
  raw: string | number | undefined,
  field: 'minPrice' | 'maxPrice',
  ctx: z.RefinementCtx,
): number | undefined {
  if (raw === undefined) {
    return undefined;
  }

  if (typeof raw === 'number') {
    if (!Number.isInteger(raw) || raw < 0 || raw > MAX_PG_INT) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message: `${field} must be a non-negative 32-bit integer (paise)`,
      });
      return z.NEVER;
    }
    return raw;
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (!NON_NEGATIVE_INT_REGEX.test(trimmed)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [field],
      message: `${field} must be a non-negative whole integer (paise)`,
    });
    return z.NEVER;
  }

  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value > MAX_PG_INT) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [field],
      message: `${field} exceeds maximum supported integer range`,
    });
    return z.NEVER;
  }
  return value;
}

const optionalTrimmedTextSchema = z
  .string()
  .trim()
  .max(200, 'Search query must be at most 200 characters')
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined));

const searchEventsQuerySchema = z
  .object({
    name: optionalTrimmedTextSchema,
    venue: optionalTrimmedTextSchema,
    category: optionalTrimmedTextSchema,
    from: z.string().optional(),
    to: z.string().optional(),
    minPrice: z.union([z.string(), z.number()]).optional(),
    maxPrice: z.union([z.string(), z.number()]).optional(),
  })
  .transform((raw, ctx): EventSearchFilter => {
    let category: AllowedEventCategory | undefined;
    if (raw.category !== undefined) {
      const upper = raw.category.toUpperCase();
      if (!(ALLOWED_EVENT_CATEGORIES as readonly string[]).includes(upper)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['category'],
          message: `category must be one of: ${ALLOWED_EVENT_CATEGORIES.join(', ')}`,
        });
        return z.NEVER;
      }
      category = upper as AllowedEventCategory;
    }

    const from = parseSearchDate(raw.from, 'from', ctx);
    const to = parseSearchDate(raw.to, 'to', ctx);
    const minPricePaise = parseNonNegativeInt(raw.minPrice, 'minPrice', ctx);
    const maxPricePaise = parseNonNegativeInt(raw.maxPrice, 'maxPrice', ctx);

    return {
      name: raw.name,
      venue: raw.venue,
      category,
      from,
      to,
      minPricePaise,
      maxPricePaise,
    };
  })
  .superRefine((filter, ctx) => {
    if (filter.from && filter.to && filter.from.getTime() > filter.to.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['from'],
        message: 'from date must not be after to date',
      });
    }
    if (
      filter.minPricePaise !== undefined &&
      filter.maxPricePaise !== undefined &&
      filter.minPricePaise > filter.maxPricePaise
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['minPrice'],
        message: 'minPrice must not exceed maxPrice',
      });
    }
  });

export function validateEventSearchQuery(query: unknown): EventSearchFilter {
  const normalized = query && typeof query === 'object' ? query : {};
  const result = searchEventsQuerySchema.safeParse(normalized);
  if (!result.success) {
    throw new ValidationError('Invalid search query', mapZodDetails(result.error));
  }
  return result.data;
}
