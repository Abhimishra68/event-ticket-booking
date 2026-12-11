import type { RequestHandler } from 'express';

export function createAuthenticateMiddleware(_jwtSecret: string): RequestHandler {
  void _jwtSecret;
  return (_req, _res, next) => {
    next(new Error('Not implemented'));
  };
}
