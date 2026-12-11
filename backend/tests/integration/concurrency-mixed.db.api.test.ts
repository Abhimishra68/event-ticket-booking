import 'dotenv/config';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app';
import { disconnectPrisma, getPrismaClient } from '../../src/lib/prisma';

jest.setTimeout(60000);

const CODE_PREFIX = 'CONCMIX-';
const EMAIL_DOMAIN = '@concmix.local';
const JWT_SECRET = process.env.JWT_SECRET ?? 'dev-only-fallback-secret';
const FUTURE_DATE = new Date('2027-10-20T18:00:00.000Z');

async function cleanupMixedFixtures(): Promise<void> {
  const prisma = getPrismaClient();
  await prisma.booking.deleteMany({
    where: {
      OR: [
        { event: { code: { startsWith: CODE_PREFIX } } },
        { user: { email: { endsWith: EMAIL_DOMAIN } } },
      ],
    },
  });
  await prisma.event.deleteMany({
    where: { code: { startsWith: CODE_PREFIX } },
  });
  await prisma.user.deleteMany({
    where: { email: { endsWith: EMAIL_DOMAIN } },
  });
}

describe('Mixed Admin & Booking Concurrency Scenarios (Neon PostgreSQL)', () => {
  const prisma = getPrismaClient();
  const app = createApp({
    jwtSecret: JWT_SECRET,
    bcryptSaltRounds: 4,
    enableRateLimit: false,
  });

  function signAdminToken(): string {
    return jwt.sign(
      {
        sub: '77777777-7777-4777-8777-777777777777',
        email: `admin${EMAIL_DOMAIN}`,
        role: 'ADMIN',
      },
      JWT_SECRET,
      { expiresIn: '1h' },
    );
  }

  async function createUserTokens(
    count: number,
    tag: string,
  ): Promise<Array<{ id: string; token: string }>> {
    const users = [];
    for (let i = 0; i < count; i += 1) {
      const email = `${tag}-${i}${EMAIL_DOMAIN}`;
      const created = await prisma.user.create({
        data: {
          name: `Mixed User ${i}`,
          email,
          passwordHash: 'hash',
          role: 'USER',
        },
      });
      users.push({
        id: created.id,
        token: jwt.sign({ sub: created.id, email, role: 'USER' }, JWT_SECRET, { expiresIn: '1h' }),
      });
    }
    return users;
  }

  beforeEach(async () => {
    await cleanupMixedFixtures();
  });

  afterAll(async () => {
    await cleanupMixedFixtures();
    await disconnectPrisma();
  });

  it('TC79 – preserves exact seat conservation when add-seats runs concurrently with ticket bookings', async () => {
    const adminToken = signAdminToken();
    const users = await createUserTokens(8, 'addbook');
    const event = await prisma.event.create({
      data: {
        code: `${CODE_PREFIX}ADDBOOK`,
        name: 'Simultaneous Add & Book Event',
        venue: 'Arena',
        category: 'CONCERT',
        startsAt: FUTURE_DATE,
        ticketPricePaise: 50000,
        seatsAvailable: 10,
      },
    });

    const addSeatsPromise = request(app)
      .post(`/api/events/${event.id}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 15 });

    const bookingPromises = users.map((u) =>
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${u.token}`)
        .send({ tickets: 2 }),
    );

    const [addRes, ...bookResponses] = await Promise.all([addSeatsPromise, ...bookingPromises]);
    expect(addRes.status).toBe(200);
    expect(bookResponses.every((r) => r.status === 201 || r.status === 409)).toBe(true);

    const confirmedBookings = await prisma.booking.findMany({
      where: { eventId: event.id, status: 'CONFIRMED' },
    });
    const confirmedTickets = confirmedBookings.reduce((sum, row) => sum + row.tickets, 0);

    const finalEvent = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
    expect(finalEvent.seatsAvailable).toBe(10 + 15 - confirmedTickets);
    expect(finalEvent.seatsAvailable).toBeGreaterThanOrEqual(0);
  });

  it('TC80 – leaves zero orphaned CONFIRMED bookings when event deletion races against ticket booking', async () => {
    const adminToken = signAdminToken();
    const users = await createUserTokens(4, 'delrace');

    for (let round = 0; round < 3; round += 1) {
      const event = await prisma.event.create({
        data: {
          code: `${CODE_PREFIX}DELRACE-${round}`,
          name: `Delete Race ${round}`,
          venue: 'Club',
          category: 'THEATRE',
          startsAt: FUTURE_DATE,
          ticketPricePaise: 40000,
          seatsAvailable: 10,
        },
      });

      const bookPromises = users.map((u) =>
        request(app)
          .post(`/api/events/${event.id}/book`)
          .set('Authorization', `Bearer ${u.token}`)
          .send({ tickets: 1 }),
      );
      const deletePromise = request(app)
        .delete(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      const results = await Promise.all([...bookPromises, deletePromise]);
      const delRes = results[results.length - 1]!;
      expect(delRes.status).toBe(200);

      for (const bookRes of results.slice(0, -1)) {
        expect([201, 404]).toContain(bookRes.status);
      }

      const finalEvent = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
      expect(finalEvent.deletedAt).not.toBeNull();

      // Any booking created before delete finished MUST be cancelled; none left orphaned CONFIRMED
      const remainingConfirmed = await prisma.booking.count({
        where: { eventId: event.id, status: 'CONFIRMED' },
      });
      expect(remainingConfirmed).toBe(0);
    }
  });

  it('TC91 – maintains consistent authoritative price snapshots when admin price update races with booking', async () => {
    const adminToken = signAdminToken();
    const users = await createUserTokens(6, 'pricerace');
    const P1 = 50000;
    const P2 = 80000;

    const event = await prisma.event.create({
      data: {
        code: `${CODE_PREFIX}PRICERACE`,
        name: 'Dynamic Price Race Show',
        venue: 'Main Arena',
        category: 'CONFERENCE',
        startsAt: FUTURE_DATE,
        ticketPricePaise: P1,
        seatsAvailable: 20,
      },
    });

    const updatePromise = request(app)
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: event.code,
        name: event.name,
        venue: event.venue,
        category: event.category,
        startsAt: FUTURE_DATE.toISOString(),
        ticketPricePaise: P2,
      });

    const bookPromises = users.map((u) =>
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${u.token}`)
        .send({ tickets: 2 }),
    );

    const [updateRes, ...bookResponses] = await Promise.all([updatePromise, ...bookPromises]);
    expect(updateRes.status).toBe(200);
    expect(bookResponses.every((r) => r.status === 201)).toBe(true);

    const bookings = await prisma.booking.findMany({ where: { eventId: event.id } });
    expect(bookings).toHaveLength(6);
    for (const row of bookings) {
      expect([P1, P2]).toContain(row.unitPricePaise);
      expect(row.totalPricePaise).toBe(row.unitPricePaise * row.tickets);
    }
  });

  it('TC92 – rejects one conflicting update with 409 when two admins concurrently assign the same code', async () => {
    const adminToken = signAdminToken();
    const eventA = await prisma.event.create({
      data: {
        code: `${CODE_PREFIX}UPD-A`,
        name: 'Event A',
        venue: 'Hall A',
        category: 'CONCERT',
        startsAt: FUTURE_DATE,
        ticketPricePaise: 50000,
        seatsAvailable: 50,
      },
    });
    const eventB = await prisma.event.create({
      data: {
        code: `${CODE_PREFIX}UPD-B`,
        name: 'Event B',
        venue: 'Hall B',
        category: 'SPORTS',
        startsAt: FUTURE_DATE,
        ticketPricePaise: 60000,
        seatsAvailable: 50,
      },
    });

    const targetCode = `${CODE_PREFIX}COLLIDE`;
    const [resA, resB] = await Promise.all([
      request(app)
        .put(`/api/events/${eventA.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          code: targetCode,
          name: 'Updated A',
          venue: 'Hall A',
          category: 'CONCERT',
          startsAt: FUTURE_DATE.toISOString(),
          ticketPricePaise: 50000,
        }),
      request(app)
        .put(`/api/events/${eventB.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          code: targetCode,
          name: 'Updated B',
          venue: 'Hall B',
          category: 'SPORTS',
          startsAt: FUTURE_DATE.toISOString(),
          ticketPricePaise: 60000,
        }),
    ]);

    expect([resA.status, resB.status].sort((a, b) => a - b)).toEqual([200, 409]);

    const colliding = await prisma.event.findMany({ where: { code: targetCode } });
    expect(colliding).toHaveLength(1);
  });

  it('TC95 – preserves exact capacity conservation during concurrent cancellation and rebooking', async () => {
    const users = await createUserTokens(6, 'cancelrebook');
    const holder = users[0]!;
    const rebookers = users.slice(1);

    const event = await prisma.event.create({
      data: {
        code: `${CODE_PREFIX}CANCEL-REBOOK`,
        name: 'Cancellation Rebook Race',
        venue: 'Arena',
        category: 'THEATRE',
        startsAt: FUTURE_DATE,
        ticketPricePaise: 50000,
        seatsAvailable: 2,
      },
    });

    // Holder books the only 2 seats -> 0 remaining
    const initialBook = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${holder.token}`)
      .send({ tickets: 2 });
    expect(initialBook.status).toBe(201);
    const holderBookingId = (initialBook.body as { id: string }).id;

    // Concurrently cancel holder's 2-ticket booking while 5 users race to rebook 1 ticket each
    const [cancelRes, ...rebookResponses] = await Promise.all([
      request(app)
        .post(`/api/bookings/${holderBookingId}/cancel`)
        .set('Authorization', `Bearer ${holder.token}`),
      ...rebookers.map((u) =>
        request(app)
          .post(`/api/events/${event.id}/book`)
          .set('Authorization', `Bearer ${u.token}`)
          .send({ tickets: 1 }),
      ),
    ]);

    expect(cancelRes.status).toBe(200);
    expect(rebookResponses.every((r) => r.status === 201 || r.status === 409)).toBe(true);

    const confirmed = await prisma.booking.findMany({
      where: { eventId: event.id, status: 'CONFIRMED' },
    });
    const confirmedTickets = confirmed.reduce((sum, b) => sum + b.tickets, 0);
    const refreshedEvent = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });

    expect(refreshedEvent.seatsAvailable).toBeGreaterThanOrEqual(0);
    expect(confirmedTickets + refreshedEvent.seatsAvailable).toBe(2);
  });
});
