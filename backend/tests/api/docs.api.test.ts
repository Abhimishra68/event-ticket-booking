import request from 'supertest';
import { createApp } from '../../src/app';
import { InMemoryBookingRepository } from '../fakes/in-memory-booking.repository';
import { InMemoryEventRepository } from '../fakes/in-memory-event.repository';
import { InMemoryUserRepository } from '../fakes/in-memory-user.repository';

function createDocsTestApp() {
  const userRepository = new InMemoryUserRepository();
  const eventRepository = new InMemoryEventRepository();
  const bookingRepository = new InMemoryBookingRepository(eventRepository);

  return createApp({
    userRepository,
    eventRepository,
    bookingRepository,
    jwtSecret: 'docs-test-jwt-secret',
    bcryptSaltRounds: 4,
    enableRateLimit: false,
  });
}

describe('OpenAPI / Swagger Documentation (/api/docs)', () => {
  it('serves Swagger UI HTML and init bundle at GET /api/docs/', async () => {
    const app = createDocsTestApp();
    const res = await request(app).get('/api/docs/');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('id="swagger-ui"');
    expect(res.text).toContain('swagger-ui-bundle.js');

    const initScriptRes = await request(app).get('/api/docs/swagger-ui-init.js');
    expect(initScriptRes.status).toBe(200);
    expect(initScriptRes.text).toContain('/api/auth/login');
  });

  it('serves complete OpenAPI 3.0 spec JSON at GET /api/docs.json covering every endpoint', async () => {
    const app = createDocsTestApp();
    const res = await request(app).get('/api/docs.json');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.openapi).toMatch(/^3\.0\./);
    expect(res.body.components?.securitySchemes?.bearerAuth).toEqual(
      expect.objectContaining({
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      }),
    );

    const paths = res.body.paths as Record<string, Record<string, unknown>>;
    expect(Object.keys(paths['/api/health'] ?? {})).toEqual(expect.arrayContaining(['get']));
    expect(Object.keys(paths['/api/auth/register'] ?? {})).toEqual(
      expect.arrayContaining(['post']),
    );
    expect(Object.keys(paths['/api/auth/login'] ?? {})).toEqual(expect.arrayContaining(['post']));
    expect(Object.keys(paths['/api/events'] ?? {})).toEqual(
      expect.arrayContaining(['get', 'post']),
    );
    expect(Object.keys(paths['/api/events/search'] ?? {})).toEqual(expect.arrayContaining(['get']));
    expect(Object.keys(paths['/api/events/{id}'] ?? {})).toEqual(
      expect.arrayContaining(['put', 'delete']),
    );
    expect(Object.keys(paths['/api/events/{id}/add-seats'] ?? {})).toEqual(
      expect.arrayContaining(['post']),
    );
    expect(Object.keys(paths['/api/events/{id}/book'] ?? {})).toEqual(
      expect.arrayContaining(['post']),
    );
    expect(Object.keys(paths['/api/bookings/me'] ?? {})).toEqual(expect.arrayContaining(['get']));
    expect(Object.keys(paths['/api/bookings/{id}/cancel'] ?? {})).toEqual(
      expect.arrayContaining(['post']),
    );
  });
});
