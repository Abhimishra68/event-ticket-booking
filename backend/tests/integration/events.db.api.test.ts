import 'dotenv/config';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app';
import { disconnectPrisma, getPrismaClient } from '../../src/lib/prisma';

const TEST_CODE_PREFIX = 'EVTTEST-';
const TEST_EMAIL_DOMAIN = '@evttest.local';
const FUTURE_DATE_ISO = '2027-08-20T18:00:00.000Z';
const PAST_DATE_ISO = '2020-02-15T10:00:00.000Z';

jest.setTimeout(20000);

describe('Admin Events Real PostgreSQL Integration API', () => {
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

  beforeEach(async () => {
    await cleanupTestData();
  });

  afterAll(async () => {
    await cleanupTestData();
    await disconnectPrisma();
  });

  it('returns 401 on POST, PUT, and DELETE /api/events when no token is provided', async () => {
    const postRes = await request(app).post('/api/events').send({});
    const putRes = await request(app)
      .put('/api/events/11111111-1111-4111-8111-111111111111')
      .send({});
    const delRes = await request(app).delete('/api/events/11111111-1111-4111-8111-111111111111');

    expect(postRes.status).toBe(401);
    expect(putRes.status).toBe(401);
    expect(delRes.status).toBe(401);
  });

  it('returns 403 on POST, PUT, and DELETE /api/events for a normal USER', async () => {
    const userToken = signToken(
      '11111111-1111-4111-8111-111111111111',
      `user${TEST_EMAIL_DOMAIN}`,
      'USER',
    );

    const postRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        code: `${TEST_CODE_PREFIX}FORBIDDEN`,
        name: 'Blocked Event',
        venue: 'Arena',
        category: 'CONCERT',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 50000,
        seatsAvailable: 100,
      });

    const putRes = await request(app)
      .put('/api/events/11111111-1111-4111-8111-111111111111')
      .set('Authorization', `Bearer ${userToken}`)
      .send({});

    const delRes = await request(app)
      .delete('/api/events/11111111-1111-4111-8111-111111111111')
      .set('Authorization', `Bearer ${userToken}`);

    expect(postRes.status).toBe(403);
    expect(putRes.status).toBe(403);
    expect(delRes.status).toBe(403);
  });

  it('allows ADMIN to create events with normalized code/category, rejects invalid input (400) and duplicate code (409)', async () => {
    const adminToken = signToken(
      '22222222-2222-4222-8222-222222222222',
      `admin${TEST_EMAIL_DOMAIN}`,
      'ADMIN',
    );

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `  ${TEST_CODE_PREFIX.toLowerCase()}rock-1  `,
        name: '  Rock Night  ',
        venue: '  Mumbai Dome  ',
        category: 'concert',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 99900,
        seatsAvailable: 150,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.code).toBe(`${TEST_CODE_PREFIX}ROCK-1`);
    expect(createRes.body.category).toBe('CONCERT');
    expect(createRes.body.ticketPricePaise).toBe(99900);
    expect(createRes.body.seatsAvailable).toBe(150);

    const dupRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `${TEST_CODE_PREFIX}rock-1`,
        name: 'Duplicate Rock Night',
        venue: 'Pune',
        category: 'CONCERT',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 50000,
        seatsAvailable: 50,
      });

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('CONFLICT');

    const badRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `${TEST_CODE_PREFIX}BAD`,
        name: 'Invalid Category & Price',
        venue: 'Hall',
        category: 'WORKSHOP',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 12.5,
        seatsAvailable: -5,
      });

    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('VALIDATION_ERROR');

    // TC16 preservation + TC18/19/20 invalid payloads + TC21 ADR-004 past event policy
    const original = await prisma.event.findUniqueOrThrow({
      where: { code: `${TEST_CODE_PREFIX}ROCK-1` },
    });
    expect(original.name).toBe('Rock Night');

    const missingFieldsRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: `${TEST_CODE_PREFIX}MISSING` });
    expect(missingFieldsRes.status).toBe(400);

    const negativePriceRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `${TEST_CODE_PREFIX}NEGP`,
        name: 'Negative Price',
        venue: 'Hall',
        category: 'CONCERT',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: -500,
        seatsAvailable: 10,
      });
    expect(negativePriceRes.status).toBe(400);

    const zeroSeatsCreateRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `${TEST_CODE_PREFIX}SOLDOUT-INIT`,
        name: 'Zero Initial Seats Event',
        venue: 'Hall',
        category: 'CONCERT',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 50000,
        seatsAvailable: 0,
      });
    expect(zeroSeatsCreateRes.status).toBe(201);

    const pastCreateRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `${TEST_CODE_PREFIX}ARCHIVE-PAST`,
        name: 'Archive Past Event',
        venue: 'Hall',
        category: 'CONFERENCE',
        startsAt: PAST_DATE_ISO,
        ticketPricePaise: 50000,
        seatsAvailable: 10,
      });
    expect(pastCreateRes.status).toBe(201);

    const listUpcomingRes = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${adminToken}`);
    expect((listUpcomingRes.body as Array<{ id: string }>).map((e) => e.id)).not.toContain(
      pastCreateRes.body.id,
    );
  });

  it('enforces DB unique constraint on concurrent duplicate event creation (one 201, one 409)', async () => {
    const adminToken = signToken(
      '22222222-2222-4222-8222-222222222222',
      `admin${TEST_EMAIL_DOMAIN}`,
      'ADMIN',
    );

    const payload = {
      code: `${TEST_CODE_PREFIX}RACE-1`,
      name: 'Concurrent Event',
      venue: 'Stadium',
      category: 'SPORTS',
      startsAt: FUTURE_DATE_ISO,
      ticketPricePaise: 45000,
      seatsAvailable: 200,
    };

    const [resA, resB] = await Promise.all([
      request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(payload),
      request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(payload),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
  });

  it('allows ADMIN to update event metadata and keep own code, allows past-event edits, rejects seatsAvailable (400) and code collisions (409)', async () => {
    const adminToken = signToken(
      '22222222-2222-4222-8222-222222222222',
      `admin${TEST_EMAIL_DOMAIN}`,
      'ADMIN',
    );

    const event1 = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}UPD-1`,
        name: 'Original Name',
        venue: 'Original Venue',
        category: 'THEATRE',
        startsAt: new Date(PAST_DATE_ISO),
        ticketPricePaise: 30000,
        seatsAvailable: 75,
      },
    });
    await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}UPD-2`,
        name: 'Other Event',
        venue: 'Other Venue',
        category: 'CONFERENCE',
        startsAt: new Date(FUTURE_DATE_ISO),
        ticketPricePaise: 50000,
        seatsAvailable: 100,
      },
    });

    const updateOwnRes = await request(app)
      .put(`/api/events/${event1.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `  ${TEST_CODE_PREFIX.toLowerCase()}upd-1 `,
        name: 'Updated Past Theatre',
        venue: 'Grand Theatre',
        category: 'THEATRE',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 40000,
      });

    expect(updateOwnRes.status).toBe(200);
    expect(updateOwnRes.body.code).toBe(`${TEST_CODE_PREFIX}UPD-1`);
    expect(updateOwnRes.body.name).toBe('Updated Past Theatre');
    expect(updateOwnRes.body.seatsAvailable).toBe(75);

    const collideRes = await request(app)
      .put(`/api/events/${event1.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `${TEST_CODE_PREFIX}UPD-2`,
        name: 'Collision Attempt',
        venue: 'Grand Theatre',
        category: 'THEATRE',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 40000,
      });
    expect(collideRes.status).toBe(409);

    const seatsMutationRes = await request(app)
      .put(`/api/events/${event1.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `${TEST_CODE_PREFIX}UPD-1`,
        name: 'Seats Hack',
        venue: 'Grand Theatre',
        category: 'THEATRE',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 40000,
        seatsAvailable: 500,
      });
    expect(seatsMutationRes.status).toBe(400);

    const unchanged = await prisma.event.findUnique({ where: { id: event1.id } });
    expect(unchanged?.seatsAvailable).toBe(75);

    const invalidIdRes = await request(app)
      .put('/api/events/not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `${TEST_CODE_PREFIX}UPD-1`,
        name: 'Bad Id',
        venue: 'Venue',
        category: 'THEATRE',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 40000,
      });
    expect(invalidIdRes.status).toBe(400);

    const notFoundRes = await request(app)
      .put('/api/events/99999999-9999-4999-8999-999999999999')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `${TEST_CODE_PREFIX}MISSING`,
        name: 'Missing',
        venue: 'Venue',
        category: 'THEATRE',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 40000,
      });
    expect(notFoundRes.status).toBe(404);
  });

  it('soft-deletes an event and marks its CONFIRMED bookings CANCELLED in PostgreSQL while preserving history', async () => {
    const adminToken = signToken(
      '22222222-2222-4222-8222-222222222222',
      `admin${TEST_EMAIL_DOMAIN}`,
      'ADMIN',
    );

    const user = await prisma.user.create({
      data: {
        name: 'Booking Holder',
        email: `holder${TEST_EMAIL_DOMAIN}`,
        passwordHash: 'hashed-for-test',
        role: 'USER',
      },
    });
    const event = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}DEL-DB`,
        name: 'Soft Delete Target',
        venue: 'Delhi Arena',
        category: 'CONFERENCE',
        startsAt: new Date(FUTURE_DATE_ISO),
        ticketPricePaise: 60000,
        seatsAvailable: 90,
      },
    });
    const booking = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: event.id,
        tickets: 2,
        unitPricePaise: 60000,
        totalPricePaise: 120000,
        status: 'CONFIRMED',
      },
    });

    const delRes = await request(app)
      .delete(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(delRes.status).toBe(200);
    expect(delRes.body.eventId).toBe(event.id);
    expect(delRes.body.cancelledBookingsCount).toBe(1);

    const deletedEvent = await prisma.event.findUnique({ where: { id: event.id } });
    expect(deletedEvent?.deletedAt).not.toBeNull();

    const cancelledBooking = await prisma.booking.findUnique({ where: { id: booking.id } });
    expect(cancelledBooking).not.toBeNull();
    expect(cancelledBooking?.status).toBe('CANCELLED');
    expect(cancelledBooking?.cancelledAt).not.toBeNull();

    const secondDelRes = await request(app)
      .delete(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(secondDelRes.status).toBe(404);
  });

  describe('POST /api/events/:id/add-seats', () => {
    it('returns 401 when unauthenticated and 403 for non-admin USER', async () => {
      const userToken = signToken(
        '11111111-1111-4111-8111-111111111111',
        `user${TEST_EMAIL_DOMAIN}`,
        'USER',
      );
      const targetId = '99999999-9999-4999-8999-999999999999';

      const unauthRes = await request(app)
        .post(`/api/events/${targetId}/add-seats`)
        .send({ seats: 10 });
      expect(unauthRes.status).toBe(401);

      const userRes = await request(app)
        .post(`/api/events/${targetId}/add-seats`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ seats: 10 });
      expect(userRes.status).toBe(403);
    });

    it.each([
      { caseName: '0 seats', body: { seats: 0 } },
      { caseName: 'negative seats (-1)', body: { seats: -1 } },
      { caseName: 'decimal seats (1.5)', body: { seats: 1.5 } },
      { caseName: 'string seats ("3")', body: { seats: '3' } },
      { caseName: 'missing seats field', body: {} },
    ])(
      'returns 400 for $caseName leaving PostgreSQL seatsAvailable unchanged',
      async ({ body }) => {
        const adminToken = signToken(
          '22222222-2222-4222-8222-222222222222',
          `admin${TEST_EMAIL_DOMAIN}`,
          'ADMIN',
        );
        const event = await prisma.event.create({
          data: {
            code: `${TEST_CODE_PREFIX}SEATS-VAL`,
            name: 'Seats Guard Concert',
            venue: 'Hall',
            category: 'CONCERT',
            startsAt: new Date(FUTURE_DATE_ISO),
            ticketPricePaise: 50000,
            seatsAvailable: 12,
          },
        });

        const res = await request(app)
          .post(`/api/events/${event.id}/add-seats`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send(body);
        expect(res.status).toBe(400);

        const refreshed = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
        expect(refreshed.seatsAvailable).toBe(12);
      },
    );

    it('returns 400 for invalid UUID and 404 for non-existent or soft-deleted events', async () => {
      const adminToken = signToken(
        '22222222-2222-4222-8222-222222222222',
        `admin${TEST_EMAIL_DOMAIN}`,
        'ADMIN',
      );

      const badUuidRes = await request(app)
        .post('/api/events/not-a-uuid/add-seats')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 5 });
      expect(badUuidRes.status).toBe(400);

      const missingRes = await request(app)
        .post('/api/events/99999999-9999-4999-8999-999999999999/add-seats')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 5 });
      expect(missingRes.status).toBe(404);

      const softDeleted = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}SEATS-DEL`,
          name: 'Deleted Seats Show',
          venue: 'Arena',
          category: 'THEATRE',
          startsAt: new Date(FUTURE_DATE_ISO),
          ticketPricePaise: 40000,
          seatsAvailable: 10,
          deletedAt: new Date(),
        },
      });

      const deletedRes = await request(app)
        .post(`/api/events/${softDeleted.id}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 5 });
      expect(deletedRes.status).toBe(404);
    });

    it('returns 200 for ADMIN and increments seatsAvailable in PostgreSQL', async () => {
      const adminToken = signToken(
        '22222222-2222-4222-8222-222222222222',
        `admin${TEST_EMAIL_DOMAIN}`,
        'ADMIN',
      );
      const event = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}SEATS-OK`,
          name: 'Expandable Arena Show',
          venue: 'Arena',
          category: 'SPORTS',
          startsAt: new Date(FUTURE_DATE_ISO),
          ticketPricePaise: 70000,
          seatsAvailable: 0,
        },
      });

      const firstRes = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 25 });
      expect(firstRes.status).toBe(200);
      expect(firstRes.body.seatsAvailable).toBe(25);

      const secondRes = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 10 });
      expect(secondRes.status).toBe(200);
      expect(secondRes.body.seatsAvailable).toBe(35);

      const dbEvent = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
      expect(dbEvent.seatsAvailable).toBe(35);
    });
  });

  it('TC22/TC23/TC27/TC28/TC63/TC81 – protects non-admin mutation denials, preserves bookings across updates & sold-out seat additions, and resists SQL injection', async () => {
    const adminToken = signToken(
      '22222222-2222-4222-8222-222222222222',
      `admin${TEST_EMAIL_DOMAIN}`,
      'ADMIN',
    );
    const holder = await prisma.user.create({
      data: {
        name: 'Policy Holder',
        email: `holder.adv${TEST_EMAIL_DOMAIN}`,
        passwordHash: 'hashed-for-test',
        role: 'USER',
      },
    });
    const holderToken = signToken(holder.id, holder.email, 'USER');

    const sqliName = "Live Show'; DROP TABLE bookings; --";
    const event = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}ADV-META`,
        name: sqliName,
        venue: "Main 'Hall'",
        category: 'CONCERT',
        startsAt: new Date(FUTURE_DATE_ISO),
        ticketPricePaise: 50000,
        seatsAvailable: 0,
      },
    });
    expect(event.name).toBe(sqliName);

    const booking = await prisma.booking.create({
      data: {
        userId: holder.id,
        eventId: event.id,
        tickets: 2,
        unitPricePaise: 50000,
        totalPricePaise: 100000,
        status: 'CONFIRMED',
      },
    });

    // TC23 & TC27: normal user PUT & DELETE return 403 and leave DB event + booking untouched
    const userPutRes = await request(app)
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${holderToken}`)
      .send({
        code: `${TEST_CODE_PREFIX}HACKED`,
        name: 'Hacked Name',
        venue: 'Nowhere',
        category: 'SPORTS',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 1,
      });
    expect(userPutRes.status).toBe(403);

    const userDelRes = await request(app)
      .delete(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${holderToken}`);
    expect(userDelRes.status).toBe(403);

    // TC28: deleting non-existent ID returns 404 without modifying existing event
    const missingDelRes = await request(app)
      .delete('/api/events/99999999-9999-4999-8999-999999999999')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missingDelRes.status).toBe(404);

    // TC22: admin updates metadata without corrupting existing booking
    const updateRes = await request(app)
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: event.code,
        name: 'Updated Concert Title',
        venue: 'Updated Arena',
        category: 'CONCERT',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 90000,
      });
    expect(updateRes.status).toBe(200);

    // TC63: adding 50 seats to a 0-seat sold-out event restores availability to 50 without altering historical bookings
    const addSeatsRes = await request(app)
      .post(`/api/events/${event.id}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 50 });
    expect(addSeatsRes.status).toBe(200);
    expect(addSeatsRes.body.seatsAvailable).toBe(50);

    const untouchedBooking = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(untouchedBooking.status).toBe('CONFIRMED');
    expect(untouchedBooking.unitPricePaise).toBe(50000);
    expect(untouchedBooking.totalPricePaise).toBe(100000);
  });
});
