import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError, MethodNotAllowedError } from '../errors/app-error';
import { mapZodDetails } from '../validators/zod-utils';

interface ErrorPayload {
  error: {
    code: string;
    message: string;
    details?: Array<{ field?: string; message: string }>;
  };
}

/**
 * Global Express error-handling middleware returning a uniform JSON error contract
 * without leaking internal stack traces.
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  void _next;

  if (err instanceof AppError) {
    if (err instanceof MethodNotAllowedError) {
      res.set('Allow', err.allowedMethods.join(', '));
    }
    const payload: ErrorPayload = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    };
    res.status(err.statusCode).json(payload);
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request payload',
        details: mapZodDetails(err),
      },
    });
    return;
  }

  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Malformed JSON request body',
      },
    });
    return;
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    (('type' in err && err.type === 'entity.too.large') || ('status' in err && err.status === 413))
  ) {
    res.status(413).json({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds size limit',
      },
    });
    return;
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error('Unhandled error:', err);
  }

  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
    },
  });
};
