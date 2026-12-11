import { z } from 'zod';

export const registerBodySchema = z.object({
  name: z
    .string({ required_error: 'Name is required' })
    .trim()
    .min(1, 'Name must be between 1 and 120 characters')
    .max(120, 'Name must be between 1 and 120 characters'),
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .email('A valid email address is required')
    .max(255, 'Email is too long'),
  password: z
    .string({ required_error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Za-z]/, 'Password must include at least one letter')
    .regex(/\d/, 'Password must include at least one number'),
});

export const loginBodySchema = z.object({
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .email('A valid email address is required'),
  password: z.string({ required_error: 'Password is required' }).min(1, 'Password is required'),
});
