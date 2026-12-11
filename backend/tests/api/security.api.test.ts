import request from 'supertest';
import { createApp } from '../../src/app';
import { InMemoryBookingRepository } from '../fakes/in-memory-booking.repository';
import { InMemoryEventRepository } from '../fakes/in-memory-event.repository';
import { InMemoryUserRepository } from '../fakes/in-memory-user.repository';

function createSecurityTestApp(enableRateLimit: boolean) {
  const userRepository = new InMemoryUserRepository();
  const eventRepository = new InMemoryEventRepository();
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
});
