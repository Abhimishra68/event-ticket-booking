import { z } from 'zod';
import { ValidationError, type ErrorDetail } from '../errors/app-error';

export const registerBodySchema = z.object({
  name: z
    .string({ required_error: 'Name is required' })
    .trim()
    .min(1, 'Name must be between 1 and 120 characters')
    .max(120, 'Name must be between 1 and 120 characters'),
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .toLowerCase()
    .email('A valid email address is required')
    .max(255, 'Email is too long'),
  password: z
    .string({ required_error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters and include a letter and a number')
    .regex(/[A-Za-z]/, 'Password must include at least one letter')
    .regex(/\d/, 'Password must include at least one number'),
});

export const loginBodySchema = z.object({
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .toLowerCase()
    .email('A valid email address is required'),
  password: z.string({ required_error: 'Password is required' }).min(1, 'Password is required'),
});

export type ValidatedRegisterInput = z.infer<typeof registerBodySchema>;
export type ValidatedLoginInput = z.infer<typeof loginBodySchema>;

function mapZodDetails(error: z.ZodError): ErrorDetail[] {
  return error.issues.map((issue) => ({
    field: issue.path.join('.') || undefined,
    message: issue.message,
  }));
}

export function validateRegisterInput(input: unknown): ValidatedRegisterInput {
  const result = registerBodySchema.safeParse(input);
  if (!result.success) {
    throw new ValidationError('Invalid registration data', mapZodDetails(result.error));
  }
  return result.data;
}

export function validateLoginInput(input: unknown): ValidatedLoginInput {
  const result = loginBodySchema.safeParse(input);
  if (!result.success) {
    throw new ValidationError('Invalid login credentials format', mapZodDetails(result.error));
  }
  return result.data;
}
