import 'dotenv/config';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app';
import { disconnectPrisma, getPrismaClient } from '../../src/lib/prisma';

jest.setTimeout(45000);

const CODE_PREFIX = 'CONCTEST-';
const EMAIL_DOMAIN = '@conctest.local';
const JWT_SECRET = process.env.JWT_SECRET ?? 'dev-only-fallback-secret';

async function cleanupConcurrencyFixtures(): Promise<void> {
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

async function createUsersWithTokens(count: number, runTag: string): Promise<string[]> {
  const prisma = getPrismaClient();
  const emails = Array.from({ length: count }, (_, idx) => `${runTag}-${idx}${EMAIL_DOMAIN}`);

  await prisma.user.createMany({
    data: emails.map((email, idx) => ({
      name: `Concurrency User ${idx}`,
      email,
      passwordHash: '$2b$04$dummyhashforconcurrencytokentests000000000000000000000',
      role: 'USER',
    })),
  });

  const users = await prisma.user.findMany({
    where: { email: { in: emails } },
    select: { id: true, email: true, role: true },
  });

  return users.map((user) =>
    jwt.sign({ sub: user.id, email: user.email, role: user.role }, JWT_SECRET, {
      expiresIn: '15m',
    }),
  );
}

describe('Booking concurrency safety (Neon PostgreSQL integration)', () => {
  const app = createApp({
    jwtSecret: JWT_SECRET,
    bcryptSaltRounds: 4,
    enableRateLimit: false,
  });

  beforeEach(async () => {
    await cleanupConcurrencyFixtures();
  });

  afterAll(async () => {
    await cleanupConcurrencyFixtures();
    await disconnectPrisma();
  });

  it('prevents overselling when 20 parallel requests book 1 ticket for 5 available seats', async () => {
    const prisma = getPrismaClient();
    const tokens = await createUsersWithTokens(20, 'single');
    const event = await prisma.event.create({
      data: {
        code: `${CODE_PREFIX}SINGLE-5`,
        name: 'High Demand Concert',
        venue: 'Arena One',
        category: 'CONCERT',
        startsAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        ticketPricePaise: 150000,
        seatsAvailable: 5,
      },
    });

    const responses = await Promise.all(
      tokens.map((token) =>
        request(app)
          .post(`/api/events/${event.id}/book`)
          .set('Authorization', `Bearer ${token}`)
          .send({ tickets: 1 }),
      ),
    );

    const statuses = responses.map((res) => res.status);
    expect(statuses.every((status) => status === 201 || status === 409)).toBe(true);
    expect(statuses.filter((status) => status === 201)).toHaveLength(5);
    expect(statuses.filter((status) => status === 409)).toHaveLength(15);

    const refreshedEvent = await prisma.event.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(refreshedEvent.seatsAvailable).toBe(0);
    expect(refreshedEvent.seatsAvailable).toBeGreaterThanOrEqual(0);

    const confirmedBookings = await prisma.booking.findMany({
      where: { eventId: event.id, status: 'CONFIRMED' },
    });
    const totalTicketsConfirmed = confirmedBookings.reduce((sum, row) => sum + row.tickets, 0);
    expect(confirmedBookings).toHaveLength(5);
    expect(totalTicketsConfirmed).toBe(5);
  });

  it('keeps seats non-negative when 15 parallel requests book 2 tickets for 5 available seats', async () => {
    const prisma = getPrismaClient();
    const tokens = await createUsersWithTokens(15, 'pair');
    const event = await prisma.event.create({
      data: {
        code: `${CODE_PREFIX}PAIR-5`,
        name: 'Limited Pair Theatre',
        venue: 'Grand Theatre',
        category: 'THEATRE',
        startsAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        ticketPricePaise: 250000,
        seatsAvailable: 5,
      },
    });

    const responses = await Promise.all(
      tokens.map((token) =>
        request(app)
          .post(`/api/events/${event.id}/book`)
          .set('Authorization', `Bearer ${token}`)
          .send({ tickets: 2 }),
      ),
    );

    const statuses = responses.map((res) => res.status);
    expect(statuses.every((status) => status === 201 || status === 409)).toBe(true);
    expect(statuses.filter((status) => status === 201)).toHaveLength(2);
    expect(statuses.filter((status) => status === 409)).toHaveLength(13);

    const refreshedEvent = await prisma.event.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(refreshedEvent.seatsAvailable).toBe(1);
    expect(refreshedEvent.seatsAvailable).toBeGreaterThanOrEqual(0);

    const confirmedBookings = await prisma.booking.findMany({
      where: { eventId: event.id, status: 'CONFIRMED' },
    });
    const totalTicketsConfirmed = confirmedBookings.reduce((sum, row) => sum + row.tickets, 0);
    expect(confirmedBookings).toHaveLength(2);
    expect(totalTicketsConfirmed).toBe(4);
  });

  it('refunds seats strictly once when 10 parallel requests cancel the same booking', async () => {
    const prisma = getPrismaClient();
    const [token] = await createUsersWithTokens(1, 'cancel-race');
    if (!token) {
      throw new Error('Expected test user token to be generated');
    }

    const event = await prisma.event.create({
      data: {
        code: `${CODE_PREFIX}CANCEL-10`,
        name: 'Parallel Cancel Check',
        venue: 'Arena',
        category: 'CONFERENCE',
        startsAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        ticketPricePaise: 100000,
        seatsAvailable: 10,
      },
    });

    const bookRes = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 3 });
    expect(bookRes.status).toBe(201);

    const afterBook = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
    expect(afterBook.seatsAvailable).toBe(7);

    const bookingId = (bookRes.body as { id: string }).id;

    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app)
          .post(`/api/bookings/${bookingId}/cancel`)
          .set('Authorization', `Bearer ${token}`),
      ),
    );

    const statuses = responses.map((res) => res.status);
    expect(statuses.every((status) => status === 200 || status === 409)).toBe(true);
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(9);

    const bookingInDb = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(bookingInDb.status).toBe('CANCELLED');
    expect(bookingInDb.cancelledAt).not.toBeNull();

    const refreshedEvent = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
    expect(refreshedEvent.seatsAvailable).toBe(10);
  });
});
