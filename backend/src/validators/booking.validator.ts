import { z } from 'zod';
import { ValidationError } from '../errors/app-error';
import { MAX_PG_INT, mapZodDetails } from './zod-utils';

const bookTicketsSchema = z.object({
  tickets: z
    .number({
      required_error: 'tickets is required',
      invalid_type_error: 'tickets must be a whole number >= 1',
    })
    .int('tickets must be a whole number >= 1')
    .min(1, 'tickets must be at least 1')
    .max(MAX_PG_INT, `tickets must not exceed ${MAX_PG_INT}`),
});

const bookingIdParamSchema = z.string().uuid('Invalid booking ID format');

export function validateBookingIdParam(id: unknown): string {
  const result = bookingIdParamSchema.safeParse(id);
  if (!result.success) {
    throw new ValidationError('Invalid booking ID', mapZodDetails(result.error));
  }
  return result.data;
}

export function validateBookTicketsInput(input: unknown): { tickets: number } {
  const result = bookTicketsSchema.safeParse(input);
  if (!result.success) {
    throw new ValidationError('Invalid ticket booking request', mapZodDetails(result.error));
  }
  return result.data;
}
