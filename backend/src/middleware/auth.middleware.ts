import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { UnauthorizedError } from '../errors/app-error';
import type { UserRole } from '../repositories/user.repository';

interface JwtTokenPayload extends jwt.JwtPayload {
  sub?: string;
  email?: string;
  role?: UserRole;
}

function isValidRole(role: unknown): role is UserRole {
  return role === 'USER' || role === 'ADMIN';
}

/**
 * Verifies a Bearer JWT and attaches the authenticated user identity to `req.user`.
 */
export function createAuthenticateMiddleware(jwtSecret: string): RequestHandler {
  return (req, _res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      next(new UnauthorizedError('Authentication token is required'));
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      next(new UnauthorizedError('Authentication token is required'));
      return;
    }

    try {
      const decoded = jwt.verify(token, jwtSecret, {
        algorithms: ['HS256'],
      }) as JwtTokenPayload;
      if (
        typeof decoded !== 'object' ||
        typeof decoded.sub !== 'string' ||
        typeof decoded.email !== 'string' ||
        !isValidRole(decoded.role)
      ) {
        next(new UnauthorizedError('Invalid or expired authentication token'));
        return;
      }

      req.user = {
        id: decoded.sub,
        email: decoded.email,
        role: decoded.role,
      };
      next();
    } catch {
      next(new UnauthorizedError('Invalid or expired authentication token'));
    }
  };
}
