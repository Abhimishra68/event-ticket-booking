import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app';
import { InMemoryBookingRepository } from '../fakes/in-memory-booking.repository';
import { InMemoryEventRepository } from '../fakes/in-memory-event.repository';
import { InMemoryUserRepository } from '../fakes/in-memory-user.repository';

function createSecurityTestApp(
  enableRateLimit: boolean,
  overrides: { eventRepository?: InMemoryEventRepository } = {},
) {
  const userRepository = new InMemoryUserRepository();
  const eventRepository = overrides.eventRepository ?? new InMemoryEventRepository();
  const bookingRepository = new InMemoryBookingRepository(eventRepository);

  return createApp({
    userRepository,
    eventRepository,
    bookingRepository,
    jwtSecret: 'security-test-jwt-secret',
    bcryptSaltRounds: 4,
    enableRateLimit,
  });
}

describe('Security, Headers, CORS, and Rate Limiting API', () => {
  it('sets helmet security headers and hides x-powered-by', async () => {
    const app = createSecurityTestApp(false);
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('enforces strict CORS allow-list for allowed and disallowed origins', async () => {
    const app = createSecurityTestApp(false);
    const allowedOrigin =
      (process.env.CORS_ORIGIN ?? 'http://localhost:5173').split(',')[0]?.trim() ||
      'http://localhost:5173';

    const allowedRes = await request(app).get('/api/health').set('Origin', allowedOrigin);
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers['access-control-allow-origin']).toBe(allowedOrigin);
    expect(allowedRes.headers['access-control-allow-credentials']).toBe('true');

    const disallowedRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    expect(disallowedRes.status).toBe(200);
    expect(disallowedRes.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('returns consistent 400 JSON error envelope on malformed JSON without stack trace', async () => {
    const app = createSecurityTestApp(false);
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{bad json');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Malformed JSON request body',
      },
    });
    expect((res.body as { error?: { stack?: unknown } }).error?.stack).toBeUndefined();
  });

  it('enforces auth rate limiting with 429 on the 31st request while leaving non-auth routes open', async () => {
    const app = createSecurityTestApp(true);

    for (let i = 0; i < 30; i += 1) {
      const res = await request(app).post('/api/auth/login').send({});
      expect(res.status).toBeLessThan(429);
    }

    const limitedRes = await request(app).post('/api/auth/login').send({});
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.body).toEqual({
      error: {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many authentication attempts, please try again later',
      },
    });

    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
  });

  it('returns consistent 404 JSON error envelope for unknown routes instead of HTML', async () => {
    const app = createSecurityTestApp(false);
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
      },
    });
  });

  it('returns consistent 413 JSON error envelope when JSON payload exceeds limit', async () => {
    const app = createSecurityTestApp(false);
    const oversizedPayload = {
      name: 'Oversized User',
      email: 'large@example.com',
      password: 'Password123',
      padding: 'x'.repeat(150 * 1024),
    };

    const res = await request(app).post('/api/auth/register').send(oversizedPayload);

    expect(res.status).toBe(413);
    expect(res.body).toEqual({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds size limit',
      },
    });
    expect(JSON.stringify(res.body)).not.toContain('stack');
  });

  it('TC83 – enforces 100kb JSON payload limit on event/booking endpoints and field max-length limits', async () => {
    const app = createSecurityTestApp(false);
    const adminToken = jwt.sign(
      { sub: '22222222-2222-4222-8222-222222222222', email: 'admin@example.com', role: 'ADMIN' },
      'security-test-jwt-secret',
      { expiresIn: '1h' },
    );

    const hugeEventBody = {
      code: 'HUGE-01',
      name: 'Oversized Event',
      venue: 'Big Hall',
      category: 'CONCERT',
      startsAt: '2027-08-01T18:00:00.000Z',
      ticketPricePaise: 50000,
      seatsAvailable: 50,
      extra: 'z'.repeat(150 * 1024),
    };
    const hugeEventRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(hugeEventBody);
    expect(hugeEventRes.status).toBe(413);
    expect(hugeEventRes.body.error.code).toBe('PAYLOAD_TOO_LARGE');

    const longNameRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'A'.repeat(65),
        name: 'B'.repeat(201),
        venue: 'C'.repeat(201),
        category: 'CONCERT',
        startsAt: '2027-08-01T18:00:00.000Z',
        ticketPricePaise: 50000,
        seatsAvailable: 50,
      });
    expect(longNameRes.status).toBe(400);
    expect(longNameRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('redacts internal details and stack traces on unhandled 500 errors even in production', async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const failingEventRepo = new InMemoryEventRepository();
      jest
        .spyOn(failingEventRepo, 'findUpcoming')
        .mockRejectedValueOnce(new Error('postgresql://admin:supersecret@db.internal/prod failed'));

      const app = createSecurityTestApp(false, { eventRepository: failingEventRepo });
      const token = jwt.sign(
        { sub: '11111111-1111-4111-8111-111111111111', email: 'user@example.com', role: 'USER' },
        'security-test-jwt-secret',
        { expiresIn: '1h' },
      );

      const res = await request(app).get('/api/events').set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred',
        },
      });
      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain('supersecret');
      expect(serialized).not.toContain('stack');
    } finally {
      consoleErrorSpy.mockRestore();
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  it('requires JWT_SECRET in production and filters empty entries in CORS_ORIGIN', async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalSecret = process.env.JWT_SECRET;
    const originalCors = process.env.CORS_ORIGIN;

    try {
      process.env.NODE_ENV = 'production';
      delete process.env.JWT_SECRET;
      expect(() => createApp()).toThrow(/JWT_SECRET/i);

      process.env.JWT_SECRET = 'prod-test-secret-minimum-32-characters-long';
      process.env.CORS_ORIGIN = 'https://app.example.com, , ';
      const prodApp = createApp({ enableRateLimit: false });

      const allowed = await request(prodApp)
        .get('/api/health')
        .set('Origin', 'https://app.example.com');
      expect(allowed.headers['access-control-allow-origin']).toBe('https://app.example.com');

      const disallowed = await request(prodApp)
        .get('/api/health')
        .set('Origin', 'https://attacker.example.com');
      expect(disallowed.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.JWT_SECRET = originalSecret;
      process.env.CORS_ORIGIN = originalCors;
    }
  });

  it('TC84 – returns 405 Method Not Allowed with Allow header for unsupported HTTP methods on known endpoints', async () => {
    const app = createSecurityTestApp(false);
    const token = jwt.sign(
      { sub: '11111111-1111-4111-8111-111111111111', email: 'user@example.com', role: 'USER' },
      'security-test-jwt-secret',
      { expiresIn: '1h' },
    );

    const authGet = await request(app).get('/api/auth/login');
    expect(authGet.status).toBe(405);
    expect(authGet.headers.allow).toContain('POST');
    expect(authGet.body.error.code).toBe('METHOD_NOT_ALLOWED');

    const eventsPatch = await request(app)
      .patch('/api/events')
      .set('Authorization', `Bearer ${token}`);
    expect(eventsPatch.status).toBe(405);
    expect(eventsPatch.headers.allow).toContain('GET');
    expect(eventsPatch.headers.allow).toContain('POST');
    expect(eventsPatch.body.error.code).toBe('METHOD_NOT_ALLOWED');

    const bookGet = await request(app)
      .get('/api/events/11111111-1111-4111-8111-111111111111/book')
      .set('Authorization', `Bearer ${token}`);
    expect(bookGet.status).toBe(405);
    expect(bookGet.body.error.code).toBe('METHOD_NOT_ALLOWED');

    const bookingsDel = await request(app)
      .delete('/api/bookings/me')
      .set('Authorization', `Bearer ${token}`);
    expect(bookingsDel.status).toBe(405);
    expect(bookingsDel.headers.allow).toContain('GET');

    const cancelGet = await request(app)
      .get('/api/bookings/11111111-1111-4111-8111-111111111111/cancel')
      .set('Authorization', `Bearer ${token}`);
    expect(cancelGet.status).toBe(405);
    expect(cancelGet.body.error.code).toBe('METHOD_NOT_ALLOWED');
  });

  it('normalizes trailing slashes on configured CORS_ORIGIN entries for production deployments', async () => {
    const originalCors = process.env.CORS_ORIGIN;
    process.env.CORS_ORIGIN = 'https://stagepass.vercel.app/, http://localhost:5173/';
    try {
      const app = createSecurityTestApp(false);
      const res = await request(app)
        .get('/api/health')
        .set('Origin', 'https://stagepass.vercel.app');
      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBe('https://stagepass.vercel.app');
    } finally {
      process.env.CORS_ORIGIN = originalCors;
    }
  });
});
