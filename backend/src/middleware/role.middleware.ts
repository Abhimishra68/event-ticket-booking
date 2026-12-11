import type { RequestHandler } from 'express';
import type { UserRole } from '../repositories/user.repository';

export function requireRole(..._allowedRoles: UserRole[]): RequestHandler {
  void _allowedRoles;
  return (_req, _res, next) => {
    next(new Error('Not implemented'));
  };
}
