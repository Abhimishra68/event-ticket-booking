import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { ForbiddenError, UnauthorizedError } from '../../src/errors/app-error';
import { createAuthenticateMiddleware } from '../../src/middleware/auth.middleware';
import { requireRole } from '../../src/middleware/role.middleware';

const TEST_SECRET = 'test-jwt-secret-at-least-32-characters-long';

function createMockRequest(authorization?: string): Request {
  return {
    headers: authorization !== undefined ? { authorization } : {},
  } as unknown as Request;
}

function getNextError(next: jest.MockedFunction<NextFunction>): unknown {
  return next.mock.calls[0]?.[0];
}

describe('Auth & Role Middleware', () => {
  const authenticate = createAuthenticateMiddleware(TEST_SECRET);
  const res = {} as Response;

  describe('authenticate', () => {
    it('passes UnauthorizedError (401) when Authorization header is missing', () => {
      const req = createMockRequest();
      const next = jest.fn() as jest.MockedFunction<NextFunction>;

      authenticate(req, res, next);

      expect(next).toHaveBeenCalledTimes(1);
      const err = getNextError(next);
      expect(err).toBeInstanceOf(UnauthorizedError);
      expect((err as UnauthorizedError).statusCode).toBe(401);
    });

    it('passes UnauthorizedError (401) for malformed Authorization header', () => {
      const req = createMockRequest('Basic abc123');
      const next = jest.fn() as jest.MockedFunction<NextFunction>;

      authenticate(req, res, next);

      const err = getNextError(next);
      expect(err).toBeInstanceOf(UnauthorizedError);
      expect((err as UnauthorizedError).statusCode).toBe(401);
    });

    it('passes UnauthorizedError (401) for an invalid token signature', () => {
      const badToken = jwt.sign(
        { sub: 'user-1', email: 'a@b.com', role: 'USER' },
        'wrong-secret-key',
      );
      const req = createMockRequest(`Bearer ${badToken}`);
      const next = jest.fn() as jest.MockedFunction<NextFunction>;

      authenticate(req, res, next);

      const err = getNextError(next);
      expect(err).toBeInstanceOf(UnauthorizedError);
      expect((err as UnauthorizedError).statusCode).toBe(401);
    });

    it('passes UnauthorizedError (401) for an expired token', () => {
      const expiredToken = jwt.sign(
        { sub: 'user-1', email: 'a@b.com', role: 'USER' },
        TEST_SECRET,
        { expiresIn: -10 },
      );
      const req = createMockRequest(`Bearer ${expiredToken}`);
      const next = jest.fn() as jest.MockedFunction<NextFunction>;

      authenticate(req, res, next);

      const err = getNextError(next);
      expect(err).toBeInstanceOf(UnauthorizedError);
      expect((err as UnauthorizedError).statusCode).toBe(401);
    });

    it('attaches req.user and calls next() for a valid JWT', () => {
      const token = jwt.sign(
        { sub: 'user-1', email: 'alice@example.com', role: 'USER' },
        TEST_SECRET,
        { expiresIn: '1h' },
      );
      const req = createMockRequest(`Bearer ${token}`);
      const next = jest.fn() as jest.MockedFunction<NextFunction>;

      authenticate(req, res, next);

      expect(next).toHaveBeenCalledWith();
      expect(req.user).toEqual({
        id: 'user-1',
        email: 'alice@example.com',
        role: 'USER',
      });
    });
  });

  describe('requireRole', () => {
    const requireAdmin = requireRole('ADMIN');

    it('passes UnauthorizedError (401) if req.user is missing', () => {
      const req = createMockRequest();
      const next = jest.fn() as jest.MockedFunction<NextFunction>;

      requireAdmin(req, res, next);

      const err = getNextError(next);
      expect(err).toBeInstanceOf(UnauthorizedError);
      expect((err as UnauthorizedError).statusCode).toBe(401);
    });

    it('passes ForbiddenError (403) when a USER accesses an ADMIN-only route', () => {
      const req = createMockRequest();
      req.user = { id: 'user-1', email: 'alice@example.com', role: 'USER' };
      const next = jest.fn() as jest.MockedFunction<NextFunction>;

      requireAdmin(req, res, next);

      const err = getNextError(next);
      expect(err).toBeInstanceOf(ForbiddenError);
      expect((err as ForbiddenError).statusCode).toBe(403);
    });

    it('calls next() with no error when an ADMIN accesses an ADMIN-only route', () => {
      const req = createMockRequest();
      req.user = { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' };
      const next = jest.fn() as jest.MockedFunction<NextFunction>;

      requireAdmin(req, res, next);

      expect(next).toHaveBeenCalledWith();
    });
  });
});
