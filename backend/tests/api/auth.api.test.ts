import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app';
import { createAuthenticateMiddleware } from '../../src/middleware/auth.middleware';
import { errorHandler } from '../../src/middleware/error-handler';
import { requireRole } from '../../src/middleware/role.middleware';
import { InMemoryUserRepository } from '../fakes/in-memory-user.repository';

const TEST_JWT_SECRET = 'test-jwt-secret-at-least-32-characters-long';

function createTestApp() {
  const userRepository = new InMemoryUserRepository();
  const app = createApp({
    userRepository,
    jwtSecret: TEST_JWT_SECRET,
    jwtExpiresIn: '1h',
    bcryptSaltRounds: 4,
    enableRateLimit: false,
  });
  return { app, userRepository };
}

describe('Auth HTTP API', () => {
  describe('POST /api/auth/register', () => {
    it('returns 201 and creates a USER without returning passwordHash', async () => {
      const { app } = createTestApp();

      const res = await request(app).post('/api/auth/register').send({
        name: 'Alice Johnson',
        email: 'Alice@Example.com',
        password: 'Password123',
      });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.any(String),
        name: 'Alice Johnson',
        email: 'alice@example.com',
        role: 'USER',
        createdAt: expect.any(String),
      });
      expect(res.body.passwordHash).toBeUndefined();
      expect(res.body.password).toBeUndefined();
    });

    it('ignores role in body and never allows self-registering as ADMIN', async () => {
      const { app } = createTestApp();

      const res = await request(app).post('/api/auth/register').send({
        name: 'Bob',
        email: 'bob@example.com',
        password: 'Password123',
        role: 'ADMIN',
      });

      expect(res.status).toBe(201);
      expect(res.body.role).toBe('USER');
    });

    it('returns 409 for duplicate email (case-insensitive)', async () => {
      const { app } = createTestApp();

      await request(app).post('/api/auth/register').send({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Password123',
      });

      const res = await request(app).post('/api/auth/register').send({
        name: 'Alice 2',
        email: '  ALICE@Example.COM ',
        password: 'Password123',
      });

      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        error: {
          code: 'CONFLICT',
          message: expect.any(String),
        },
      });
    });

    it('returns 400 with clear validation details for weak or missing fields', async () => {
      const { app } = createTestApp();

      const res = await request(app).post('/api/auth/register').send({
        name: '',
        email: 'invalid-email',
        password: 'weak',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(typeof res.body.error.message).toBe('string');
      expect(Array.isArray(res.body.error.details)).toBe(true);
      expect(res.body.error.details.length).toBeGreaterThan(0);
    });
  });

  describe('POST /api/auth/login', () => {
    it('returns 200 with JWT and public user DTO on valid credentials', async () => {
      const { app } = createTestApp();

      await request(app).post('/api/auth/register').send({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Password123',
      });

      const res = await request(app).post('/api/auth/login').send({
        email: 'alice@example.com',
        password: 'Password123',
      });

      expect(res.status).toBe(200);
      expect(typeof res.body.token).toBe('string');
      expect(res.body.expiresIn).toBe('1h');
      expect(res.body.user.email).toBe('alice@example.com');
      expect(res.body.user.passwordHash).toBeUndefined();
    });

    it('returns identical 401 message for wrong email and wrong password', async () => {
      const { app } = createTestApp();

      await request(app).post('/api/auth/register').send({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Password123',
      });

      const badEmailRes = await request(app).post('/api/auth/login').send({
        email: 'unknown@example.com',
        password: 'Password123',
      });

      const badPasswordRes = await request(app).post('/api/auth/login').send({
        email: 'alice@example.com',
        password: 'WrongPassword1',
      });

      expect(badEmailRes.status).toBe(401);
      expect(badPasswordRes.status).toBe(401);
      expect(badEmailRes.body.error.code).toBe('UNAUTHORIZED');
      expect(badEmailRes.body.error.message).toBe(badPasswordRes.body.error.message);
    });
  });

  describe('Protected routes & role middleware over HTTP', () => {
    function createProtectedRouteTestApp() {
      const app = express();
      app.use(express.json());
      const authenticate = createAuthenticateMiddleware(TEST_JWT_SECRET);

      app.get('/api/test-admin', authenticate, requireRole('ADMIN'), (_req, res) => {
        res.status(200).json({ ok: true });
      });

      app.use(errorHandler);
      return app;
    }

    it('returns 401 when token is missing, invalid, or expired', async () => {
      const app = createProtectedRouteTestApp();

      const missingRes = await request(app).get('/api/test-admin');
      expect(missingRes.status).toBe(401);
      expect(missingRes.body.error.code).toBe('UNAUTHORIZED');

      const invalidRes = await request(app)
        .get('/api/test-admin')
        .set('Authorization', 'Bearer invalid.jwt.token');
      expect(invalidRes.status).toBe(401);

      const expiredToken = jwt.sign(
        { sub: 'u1', email: 'a@b.com', role: 'ADMIN' },
        TEST_JWT_SECRET,
        { expiresIn: -5 },
      );
      const expiredRes = await request(app)
        .get('/api/test-admin')
        .set('Authorization', `Bearer ${expiredToken}`);
      expect(expiredRes.status).toBe(401);
    });

    it('returns 403 when USER accesses an ADMIN route and 200 for ADMIN', async () => {
      const app = createProtectedRouteTestApp();

      const userToken = jwt.sign(
        { sub: 'u1', email: 'user@example.com', role: 'USER' },
        TEST_JWT_SECRET,
        { expiresIn: '1h' },
      );
      const userRes = await request(app)
        .get('/api/test-admin')
        .set('Authorization', `Bearer ${userToken}`);
      expect(userRes.status).toBe(403);
      expect(userRes.body.error.code).toBe('FORBIDDEN');

      const adminToken = jwt.sign(
        { sub: 'a1', email: 'admin@example.com', role: 'ADMIN' },
        TEST_JWT_SECRET,
        { expiresIn: '1h' },
      );
      const adminRes = await request(app)
        .get('/api/test-admin')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminRes.status).toBe(200);
      expect(adminRes.body).toEqual({ ok: true });
    });
  });

  describe('createApp configuration safety', () => {
    it('throws on startup if NODE_ENV is production and JWT_SECRET is missing', () => {
      const prevEnv = process.env.NODE_ENV;
      const prevSecret = process.env.JWT_SECRET;

      try {
        process.env.NODE_ENV = 'production';
        delete process.env.JWT_SECRET;

        expect(() => createApp({ userRepository: new InMemoryUserRepository() })).toThrow(
          'JWT_SECRET environment variable must be set in production',
        );
      } finally {
        process.env.NODE_ENV = prevEnv;
        if (prevSecret === undefined) {
          delete process.env.JWT_SECRET;
        } else {
          process.env.JWT_SECRET = prevSecret;
        }
      }
    });
  });
});
