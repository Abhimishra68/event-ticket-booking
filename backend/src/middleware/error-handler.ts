import type { ErrorRequestHandler } from 'express';

export const errorHandler: ErrorRequestHandler = (_err, _req, res, _next) => {
  void _err;
  void _next;
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Not implemented',
    },
  });
};
