import 'dotenv/config';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app';
import { disconnectPrisma, getPrismaClient } from '../../src/lib/prisma';
import { MAX_PG_INT } from '../../src/validators/zod-utils';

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

  it('TC47/TC48/TC56/TC57 – books exact remaining seats to zero, blocks sold-out follow-up, ignores client prices, and rejects overflow quantities', async () => {
    const { token } = await createTestUser('boundary-buyer', 'USER');
    const event = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}EXACT-5`,
        name: 'Final Five Seats Concert',
        venue: 'Arena',
        category: 'CONCERT',
        startsAt: new Date(Date.now() + 48 * HOUR_MS),
        ticketPricePaise: 50000,
        seatsAvailable: 5,
      },
    });

    // TC57: huge quantity 999999999999 safely rejected 400
    const hugeRes = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 999999999999 });
    expect(hugeRes.status).toBe(400);

    // TC47 + TC56: book exact 5 seats while sending spoofed lower price fields
    const exactRes = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 5, unitPricePaise: 100, totalPricePaise: 500, ticketPricePaise: 100 });
    expect(exactRes.status).toBe(201);
    expect(exactRes.body.unitPricePaise).toBe(50000);
    expect(exactRes.body.totalPricePaise).toBe(250000);

    const afterExact = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
    expect(afterExact.seatsAvailable).toBe(0);

    // TC48: booking a sold-out event returns 409 with zero new bookings
    const soldOutRes = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 1 });
    expect(soldOutRes.status).toBe(409);

    const highPriceEvent = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}INT4-OVERFLOW`,
        name: 'High Price Overflow Event',
        venue: 'Vault',
        category: 'CONFERENCE',
        startsAt: new Date(Date.now() + 48 * HOUR_MS),
        ticketPricePaise: 2_000_000_000,
        seatsAvailable: 5,
      },
    });
    const overflowRes = await request(app)
      .post(`/api/events/${highPriceEvent.id}/book`)
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 2 });
    expect(overflowRes.status).toBe(400);
    expect(
      (await prisma.event.findUniqueOrThrow({ where: { id: highPriceEvent.id } })).seatsAvailable,
    ).toBe(5);
  });

  it('TC50/TC69 – rejects booking and cancellation at exact startsAt === now timestamp boundary', async () => {
    const { user, token } = await createTestUser('exact-start', 'USER');
    const boundaryIso = '2026-06-15T12:00:00.000Z';
    const boundaryDate = new Date(boundaryIso);
    const { BookingService } = await import('../../src/services/booking.service');
    const { PrismaBookingRepository } =
      await import('../../src/repositories/prisma-booking.repository');
    const fixedClockBookingService = new BookingService(
      new PrismaBookingRepository(),
      () => boundaryDate,
    );

    const event = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}EXACT-BOUND`,
        name: 'Exact Boundary Event',
        venue: 'Hall',
        category: 'THEATRE',
        startsAt: boundaryDate,
        ticketPricePaise: 30000,
        seatsAvailable: 10,
      },
    });
    const booking = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: event.id,
        tickets: 2,
        unitPricePaise: 30000,
        totalPricePaise: 60000,
        status: 'CONFIRMED',
      },
    });

    await expect(
      fixedClockBookingService.bookTickets(user.id, event.id, { tickets: 1 }),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(fixedClockBookingService.cancelBooking(user.id, booking.id)).rejects.toMatchObject(
      { statusCode: 409 },
    );
    expect(token).toBeTruthy();
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).seatsAvailable).toBe(
      10,
    );
  });

  it('TC53/TC59 – deduplicates parallel double-clicks and sequential retries using Idempotency-Key in PostgreSQL', async () => {
    const { token } = await createTestUser('idemp-user', 'USER');
    const event = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}IDEMP`,
        name: 'Network Retry Concert',
        venue: 'Arena',
        category: 'CONCERT',
        startsAt: new Date(Date.now() + 48 * HOUR_MS),
        ticketPricePaise: 50000,
        seatsAvailable: 10,
      },
    });

    const idempotencyKey = 'retry-key-double-click-001';

    // Concurrent double-click burst (TC53)
    const [resA, resB] = await Promise.all([
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${token}`)
        .set('Idempotency-Key', idempotencyKey)
        .send({ tickets: 2 }),
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${token}`)
        .set('Idempotency-Key', idempotencyKey)
        .send({ tickets: 2 }),
    ]);

    expect([resA.status, resB.status].every((s) => s === 200 || s === 201)).toBe(true);
    expect(resA.body.id).toBe(resB.body.id);
    expect(resA.body.totalPricePaise).toBe(100000);

    // Subsequent sequential retry (TC59)
    const retryRes = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({ tickets: 2 });

    expect([200, 201]).toContain(retryRes.status);
    expect(retryRes.body.id).toBe(resA.body.id);

    // Mismatched ticket count with same Idempotency-Key must be rejected (409)
    const mismatchRes = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({ tickets: 4 });
    expect(mismatchRes.status).toBe(409);

    const dbEvent = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
    expect(dbEvent.seatsAvailable).toBe(8);

    const dbBookings = await prisma.booking.findMany({ where: { eventId: event.id } });
    expect(dbBookings).toHaveLength(1);
  });

  it('returns 401 UNAUTHORIZED (not 500) and leaves seatsAvailable unchanged when authenticated user no longer exists', async () => {
    const missingUserId = '99999999-9999-4999-8999-999999999999';
    const staleToken = signToken(missingUserId, `ghost${TEST_EMAIL_DOMAIN}`, 'USER');

    const event = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}GHOST-USER`,
        name: 'Stale Session Show',
        venue: 'City Theater',
        category: 'THEATRE',
        startsAt: new Date(Date.now() + 24 * HOUR_MS),
        ticketPricePaise: 45000,
        seatsAvailable: 12,
      },
    });

    const res = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${staleToken}`)
      .send({ tickets: 2 });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');

    const dbEvent = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
    expect(dbEvent.seatsAvailable).toBe(12);
  });

  describe('GET /api/bookings/me', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/bookings/me');
      expect(res.status).toBe(401);
    });

    it('returns 200 with only the logged-in user bookings and event details', async () => {
      const { user: alice, token: aliceToken } = await createTestUser('alice-me', 'USER');
      const { token: bobToken } = await createTestUser('bob-me', 'USER');

      const eventOne = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}ME-1`,
          name: 'Alpha Jazz Night',
          venue: 'Blue Note',
          category: 'CONCERT',
          startsAt: new Date(Date.now() + 24 * HOUR_MS),
          ticketPricePaise: 40000,
          seatsAvailable: 20,
        },
      });
      const eventTwo = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}ME-2`,
          name: 'Beta Tech Summit',
          venue: 'Convention Center',
          category: 'CONFERENCE',
          startsAt: new Date(Date.now() + 48 * HOUR_MS),
          ticketPricePaise: 90000,
          seatsAvailable: 50,
        },
      });

      const aliceBook1 = await request(app)
        .post(`/api/events/${eventOne.id}/book`)
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ tickets: 2 });
      expect(aliceBook1.status).toBe(201);

      const bobBook = await request(app)
        .post(`/api/events/${eventTwo.id}/book`)
        .set('Authorization', `Bearer ${bobToken}`)
        .send({ tickets: 1 });
      expect(bobBook.status).toBe(201);

      const aliceBook2 = await request(app)
        .post(`/api/events/${eventTwo.id}/book`)
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ tickets: 3 });
      expect(aliceBook2.status).toBe(201);

      const meRes = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${aliceToken}`);

      expect(meRes.status).toBe(200);
      expect(Array.isArray(meRes.body)).toBe(true);
      expect(meRes.body).toHaveLength(2);
      const returnedIds = (meRes.body as Array<{ id: string }>).map((b) => b.id);
      expect(returnedIds).toEqual([aliceBook2.body.id, aliceBook1.body.id]);
      expect(returnedIds).not.toContain(bobBook.body.id);

      // TC74: Spoofing ?userId=<bobId> query parameter still returns ONLY authenticated alice's bookings
      const bobId = (bobBook.body as { userId: string }).userId;
      const spoofedMeRes = await request(app)
        .get(`/api/bookings/me?userId=${bobId}`)
        .set('Authorization', `Bearer ${aliceToken}`);
      expect(spoofedMeRes.status).toBe(200);
      expect((spoofedMeRes.body as Array<{ id: string }>).map((b) => b.id)).toEqual(returnedIds);

      for (const item of meRes.body as Array<Record<string, unknown>>) {
        expect(item.userId).toBe(alice.id);
        expect(item.event).toEqual(
          expect.objectContaining({
            id: expect.any(String),
            code: expect.any(String),
            name: expect.any(String),
            venue: expect.any(String),
            category: expect.any(String),
            startsAt: expect.any(String),
            deletedAt: null,
          }),
        );
      }
    });

    it('preserves and returns CANCELLED booking history after an admin soft-deletes the event (ADR-002)', async () => {
      const { user, token: userToken } = await createTestUser('history-user', 'USER');
      const { token: adminToken } = await createTestUser('history-admin', 'ADMIN');

      const event = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}ME-DEL`,
          name: 'Cancelled Show History',
          venue: 'City Arena',
          category: 'THEATRE',
          startsAt: new Date(Date.now() + 36 * HOUR_MS),
          ticketPricePaise: 60000,
          seatsAvailable: 15,
        },
      });

      const bookRes = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 2 });
      expect(bookRes.status).toBe(201);

      const deleteRes = await request(app)
        .delete(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(deleteRes.status).toBe(200);

      const meRes = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${userToken}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body).toHaveLength(1);
      expect(meRes.body[0]).toMatchObject({
        id: bookRes.body.id,
        userId: user.id,
        eventId: event.id,
        tickets: 2,
        status: 'CANCELLED',
        event: {
          id: event.id,
          code: event.code,
          name: 'Cancelled Show History',
          deletedAt: expect.any(String),
        },
      });
    });
  });

  describe('POST /api/bookings/:id/cancel', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).post(
        '/api/bookings/11111111-1111-4111-8111-111111111111/cancel',
      );
      expect(res.status).toBe(401);
    });

    it('returns 400 for an invalid booking UUID', async () => {
      const { token } = await createTestUser('cancel-bad-uuid', 'USER');
      const res = await request(app)
        .post('/api/bookings/not-a-uuid/cancel')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(400);
    });

    it('returns 404 for a non-existent booking UUID', async () => {
      const { token } = await createTestUser('cancel-missing', 'USER');
      const res = await request(app)
        .post('/api/bookings/99999999-9999-4999-8999-999999999999/cancel')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(404);
    });

    it('returns 403 when a different USER or non-owner ADMIN attempts to cancel, leaving booking and seats unchanged', async () => {
      const { token: ownerToken } = await createTestUser('cancel-owner', 'USER');
      const { token: otherUserToken } = await createTestUser('cancel-other', 'USER');
      const { token: adminToken } = await createTestUser('cancel-admin', 'ADMIN');

      const event = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}CANCEL-403`,
          name: 'Ownership Concert',
          venue: 'Arena',
          category: 'CONCERT',
          startsAt: new Date(Date.now() + 48 * HOUR_MS),
          ticketPricePaise: 50000,
          seatsAvailable: 10,
        },
      });

      const bookRes = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ tickets: 3 });
      expect(bookRes.status).toBe(201);

      const otherRes = await request(app)
        .post(`/api/bookings/${bookRes.body.id}/cancel`)
        .set('Authorization', `Bearer ${otherUserToken}`);
      expect(otherRes.status).toBe(403);

      const adminRes = await request(app)
        .post(`/api/bookings/${bookRes.body.id}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminRes.status).toBe(403);

      const bookingInDb = await prisma.booking.findUniqueOrThrow({
        where: { id: bookRes.body.id },
      });
      expect(bookingInDb.status).toBe('CONFIRMED');

      const eventInDb = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
      expect(eventInDb.seatsAvailable).toBe(7);
    });

    it('returns 409 when the event has already started and leaves booking CONFIRMED and seats unchanged', async () => {
      const { user, token } = await createTestUser('cancel-past', 'USER');

      const event = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}CANCEL-PAST`,
          name: 'Already Started Show',
          venue: 'Club',
          category: 'THEATRE',
          startsAt: new Date(Date.now() - 1 * HOUR_MS),
          ticketPricePaise: 30000,
          seatsAvailable: 8,
        },
      });

      const booking = await prisma.booking.create({
        data: {
          userId: user.id,
          eventId: event.id,
          tickets: 2,
          unitPricePaise: 30000,
          totalPricePaise: 60000,
          status: 'CONFIRMED',
        },
      });

      const res = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(409);

      const bookingInDb = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
      expect(bookingInDb.status).toBe('CONFIRMED');

      const eventInDb = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
      expect(eventInDb.seatsAvailable).toBe(8);
    });

    it('returns 200 for owner before start, restores seats once, and returns 409 on double cancel', async () => {
      const { token } = await createTestUser('cancel-ok', 'USER');

      const event = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}CANCEL-OK`,
          name: 'Refundable Event',
          venue: 'Auditorium',
          category: 'SPORTS',
          startsAt: new Date(Date.now() + 48 * HOUR_MS),
          ticketPricePaise: 75000,
          seatsAvailable: 12,
        },
      });

      const bookRes = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${token}`)
        .send({ tickets: 4 });
      expect(bookRes.status).toBe(201);

      const cancelRes = await request(app)
        .post(`/api/bookings/${bookRes.body.id}/cancel`)
        .set('Authorization', `Bearer ${token}`);
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body).toMatchObject({
        id: bookRes.body.id,
        status: 'CANCELLED',
        cancelledAt: expect.any(String),
        tickets: 4,
      });

      const eventAfterFirst = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
      expect(eventAfterFirst.seatsAvailable).toBe(12);

      const secondCancelRes = await request(app)
        .post(`/api/bookings/${bookRes.body.id}/cancel`)
        .set('Authorization', `Bearer ${token}`);
      expect(secondCancelRes.status).toBe(409);

      const eventAfterSecond = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
      expect(eventAfterSecond.seatsAvailable).toBe(12);

      // TC75: Cancelled booking remains visible in GET /api/bookings/me with status CANCELLED
      const historyAfterCancel = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${token}`);
      expect(historyAfterCancel.status).toBe(200);
      expect(historyAfterCancel.body).toHaveLength(1);
      expect(historyAfterCancel.body[0]).toMatchObject({
        id: bookRes.body.id,
        status: 'CANCELLED',
        tickets: 4,
      });
    });

    it('TC72 – rejects cancellation after event soft-delete with 409 and does not inflate seats or drop history', async () => {
      const { token: userToken } = await createTestUser('cancel-softdel-user', 'USER');
      const { token: adminToken } = await createTestUser('cancel-softdel-admin', 'ADMIN');

      const event = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}SOFTDEL-CANCEL`,
          name: 'Soft Delete Policy Check',
          venue: 'Main Arena',
          category: 'CONCERT',
          startsAt: new Date(Date.now() + 48 * HOUR_MS),
          ticketPricePaise: 50000,
          seatsAvailable: 10,
        },
      });

      const bookRes = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 3 });
      expect(bookRes.status).toBe(201);

      const deleteRes = await request(app)
        .delete(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(deleteRes.status).toBe(200);

      const cancelAfterDelete = await request(app)
        .post(`/api/bookings/${bookRes.body.id}/cancel`)
        .set('Authorization', `Bearer ${userToken}`);
      expect(cancelAfterDelete.status).toBe(409);

      const eventAfter = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
      expect(eventAfter.seatsAvailable).toBe(7);

      const historyRes = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${userToken}`);
      expect(historyRes.status).toBe(200);
      expect(historyRes.body[0]).toMatchObject({
        id: bookRes.body.id,
        status: 'CANCELLED',
        totalPricePaise: 150000,
      });
    });

    it('supports free 0-paise bookings while preserving price snapshot and enforces Idempotency-Key header bounds', async () => {
      const { token: adminToken } = await createTestUser('free-admin', 'ADMIN');
      const { token: userToken } = await createTestUser('free-user', 'USER');

      const event = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}FREE`,
          name: 'Community Free Meetup',
          venue: 'Open Auditorium',
          category: 'CONFERENCE',
          startsAt: new Date(Date.now() + 24 * HOUR_MS),
          ticketPricePaise: 0,
          seatsAvailable: 10,
        },
      });

      for (const badKey of ['', '   ', 'k'.repeat(129)]) {
        const invalidRes = await request(app)
          .post(`/api/events/${event.id}/book`)
          .set('Authorization', `Bearer ${userToken}`)
          .set('Idempotency-Key', badKey)
          .send({ tickets: 1 });
        expect(invalidRes.status).toBe(400);
      }

      const maxKey = 'k'.repeat(128);
      const bookRes = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .set('Idempotency-Key', maxKey)
        .send({ tickets: 2 });

      expect(bookRes.status).toBe(201);
      expect(bookRes.body.unitPricePaise).toBe(0);
      expect(bookRes.body.totalPricePaise).toBe(0);

      const replayRes = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .set('Idempotency-Key', maxKey)
        .send({ tickets: 2 });
      expect(replayRes.status).toBe(201);
      expect(replayRes.body.id).toBe(bookRes.body.id);

      const editRes = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          code: event.code,
          name: event.name,
          venue: event.venue,
          category: event.category,
          startsAt: event.startsAt.toISOString(),
          ticketPricePaise: 99900,
        });
      expect(editRes.status).toBe(200);

      const historyRes = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${userToken}`);
      expect(historyRes.status).toBe(200);
      expect(historyRes.body[0]).toMatchObject({
        id: bookRes.body.id,
        unitPricePaise: 0,
        totalPricePaise: 0,
      });
    });

    it('rejects cancellation with 400 VALIDATION_ERROR and rolls back transaction cleanly when restoring seats would overflow INT4', async () => {
      const { token: adminToken } = await createTestUser('ovf-admin', 'ADMIN');
      const { token: userToken } = await createTestUser('ovf-user', 'USER');

      const event = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}OVF`,
          name: 'Near Int Max Event',
          venue: 'Mega Stadium',
          category: 'SPORTS',
          startsAt: new Date(Date.now() + 24 * HOUR_MS),
          ticketPricePaise: 100,
          seatsAvailable: MAX_PG_INT - 10,
        },
      });

      const bookRes = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 10 });
      expect(bookRes.status).toBe(201);

      const addSeatsRes = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 15 });
      expect(addSeatsRes.status).toBe(200);
      expect(addSeatsRes.body.seatsAvailable).toBe(MAX_PG_INT - 5);

      const cancelRes = await request(app)
        .post(`/api/bookings/${bookRes.body.id}/cancel`)
        .set('Authorization', `Bearer ${userToken}`);

      expect(cancelRes.status).toBe(400);
      expect(cancelRes.body.error.code).toBe('VALIDATION_ERROR');

      const persistedEvent = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
      expect(persistedEvent.seatsAvailable).toBe(MAX_PG_INT - 5);

      const persistedBooking = await prisma.booking.findUniqueOrThrow({
        where: { id: bookRes.body.id },
      });
      expect(persistedBooking.status).toBe('CONFIRMED');
      expect(persistedBooking.cancelledAt).toBeNull();
    });
  });
});
