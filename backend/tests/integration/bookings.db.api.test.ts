import 'dotenv/config';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app';
import { disconnectPrisma, getPrismaClient } from '../../src/lib/prisma';

const TEST_CODE_PREFIX = 'BKGTEST-';
const TEST_EMAIL_DOMAIN = '@bkgtest.local';
const HOUR_MS = 60 * 60 * 1000;

jest.setTimeout(20000);

describe('Bookings Real PostgreSQL Integration API', () => {
  const prisma = getPrismaClient();
  const jwtSecret = process.env.JWT_SECRET ?? 'dev-only-fallback-secret';
  const app = createApp({
    jwtSecret,
    bcryptSaltRounds: 4,
    enableRateLimit: false,
  });

  function signToken(id: string, email: string, role: 'USER' | 'ADMIN'): string {
    return jwt.sign({ sub: id, email, role }, jwtSecret, { expiresIn: '1h' });
  }

  async function cleanupTestData() {
    await prisma.booking.deleteMany({
      where: {
        OR: [
          { event: { code: { startsWith: TEST_CODE_PREFIX } } },
          { user: { email: { endsWith: TEST_EMAIL_DOMAIN } } },
        ],
      },
    });
    await prisma.event.deleteMany({
      where: { code: { startsWith: TEST_CODE_PREFIX } },
    });
    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
  }

  async function createTestUser(prefix: string, role: 'USER' | 'ADMIN' = 'USER') {
    const email = `${prefix}${TEST_EMAIL_DOMAIN}`;
    const user = await prisma.user.create({
      data: {
        name: `${prefix} Name`,
        email,
        passwordHash: 'hashed-for-integration-test',
        role,
      },
    });
    const token = signToken(user.id, user.email, role);
    return { user, token };
  }

  beforeEach(async () => {
    await cleanupTestData();
  });

  afterAll(async () => {
    await cleanupTestData();
    await disconnectPrisma();
  });

  it('returns 401 when unauthenticated', async () => {
    const res = await request(app)
      .post('/api/events/11111111-1111-4111-8111-111111111111/book')
      .send({ tickets: 1 });

    expect(res.status).toBe(401);
  });

  it.each([
    { caseName: '0 tickets', body: { tickets: 0 } },
    { caseName: 'negative tickets (-1)', body: { tickets: -1 } },
    { caseName: 'decimal tickets (2.5)', body: { tickets: 2.5 } },
    { caseName: 'string tickets ("abc")', body: { tickets: 'abc' } },
    { caseName: 'null tickets', body: { tickets: null } },
    { caseName: 'missing tickets field', body: {} },
  ])(
    'returns 400 for $caseName and leaves PostgreSQL seatsAvailable EXACTLY unchanged',
    async ({ body }) => {
      const { token } = await createTestUser('invalid-input');
      const event = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}VAL`,
          name: 'Validation Check',
          venue: 'Arena',
          category: 'CONCERT',
          startsAt: new Date(Date.now() + 24 * HOUR_MS),
          ticketPricePaise: 50000,
          seatsAvailable: 10,
        },
      });

      const res = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${token}`)
        .send(body);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');

      const reloaded = await prisma.event.findUnique({ where: { id: event.id } });
      expect(reloaded?.seatsAvailable).toBe(10);

      const bookingCount = await prisma.booking.count({ where: { eventId: event.id } });
      expect(bookingCount).toBe(0);
    },
  );

  it('returns 409 when tickets exceed seatsAvailable and leaves seats unchanged in PostgreSQL', async () => {
    const { token } = await createTestUser('overbook');
    const event = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}OVER`,
        name: 'Small Venue Show',
        venue: 'Club',
        category: 'THEATRE',
        startsAt: new Date(Date.now() + 24 * HOUR_MS),
        ticketPricePaise: 30000,
        seatsAvailable: 4,
      },
    });

    const res = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 5 });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');

    const reloaded = await prisma.event.findUnique({ where: { id: event.id } });
    expect(reloaded?.seatsAvailable).toBe(4);

    const bookingCount = await prisma.booking.count({ where: { eventId: event.id } });
    expect(bookingCount).toBe(0);
  });

  it('returns 409 for past events, 404 for soft-deleted or missing events, and 400 for invalid UUID', async () => {
    const { token } = await createTestUser('past-deleted');

    const pastEvent = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}PAST`,
        name: 'Already Started',
        venue: 'Hall',
        category: 'CONFERENCE',
        startsAt: new Date(Date.now() - HOUR_MS),
        ticketPricePaise: 25000,
        seatsAvailable: 15,
      },
    });

    const deletedEvent = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}DEL`,
        name: 'Deleted Show',
        venue: 'Hall',
        category: 'SPORTS',
        startsAt: new Date(Date.now() + 48 * HOUR_MS),
        ticketPricePaise: 25000,
        seatsAvailable: 15,
        deletedAt: new Date(),
      },
    });

    const pastRes = await request(app)
      .post(`/api/events/${pastEvent.id}/book`)
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 2 });
    expect(pastRes.status).toBe(409);
    expect((await prisma.event.findUnique({ where: { id: pastEvent.id } }))?.seatsAvailable).toBe(
      15,
    );

    const deletedRes = await request(app)
      .post(`/api/events/${deletedEvent.id}/book`)
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 2 });
    expect(deletedRes.status).toBe(404);

    const missingRes = await request(app)
      .post('/api/events/99999999-9999-4999-8999-999999999999/book')
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 1 });
    expect(missingRes.status).toBe(404);

    const badUuidRes = await request(app)
      .post('/api/events/not-a-uuid/book')
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 1 });
    expect(badUuidRes.status).toBe(400);
  });

  it('persists booking record with price snapshot, deducts seats, and preserves historical totals across later price edits', async () => {
    const { user, token: userToken } = await createTestUser('buyer', 'USER');
    const { token: adminToken } = await createTestUser('admin', 'ADMIN');

    const startsAt = new Date(Date.now() + 72 * HOUR_MS);
    const event = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}SNAP`,
        name: 'Price Snapshot Tour',
        venue: 'Stadium',
        category: 'CONCERT',
        startsAt,
        ticketPricePaise: 50000,
        seatsAvailable: 20,
      },
    });

    const bookRes = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ tickets: 3 });

    expect(bookRes.status).toBe(201);
    expect(bookRes.body).toEqual({
      id: expect.any(String),
      userId: user.id,
      eventId: event.id,
      tickets: 3,
      unitPricePaise: 50000,
      totalPricePaise: 150000,
      status: 'CONFIRMED',
      bookedAt: expect.any(String),
      cancelledAt: null,
    });

    const afterFirstBook = await prisma.event.findUnique({ where: { id: event.id } });
    expect(afterFirstBook?.seatsAvailable).toBe(17);

    const updatePriceRes = await request(app)
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: event.code,
        name: event.name,
        venue: event.venue,
        category: event.category,
        startsAt: startsAt.toISOString(),
        ticketPricePaise: 85000,
      });
    expect(updatePriceRes.status).toBe(200);

    const oldBookingInDb = await prisma.booking.findUnique({ where: { id: bookRes.body.id } });
    expect(oldBookingInDb?.unitPricePaise).toBe(50000);
    expect(oldBookingInDb?.totalPricePaise).toBe(150000);

    const secondBookRes = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ tickets: 2 });

    expect(secondBookRes.status).toBe(201);
    expect(secondBookRes.body.unitPricePaise).toBe(85000);
    expect(secondBookRes.body.totalPricePaise).toBe(170000);

    const afterSecondBook = await prisma.event.findUnique({ where: { id: event.id } });
    expect(afterSecondBook?.seatsAvailable).toBe(15);
  });
});
