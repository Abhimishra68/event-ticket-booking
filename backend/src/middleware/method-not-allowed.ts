import type { RequestHandler } from 'express';
import { MethodNotAllowedError } from '../errors/app-error';

/**
 * Responds with 405 Method Not Allowed and an Allow header on known route paths.
 */
export function methodNotAllowed(allowedMethods: string[]): RequestHandler {
  return (_req, _res, next) => {
    next(new MethodNotAllowedError(allowedMethods));
  };
}
