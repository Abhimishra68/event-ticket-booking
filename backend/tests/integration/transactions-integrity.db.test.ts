import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app';
import { disconnectPrisma, getPrismaClient } from '../../src/lib/prisma';
import { PrismaBookingRepository } from '../../src/repositories/prisma-booking.repository';

const TEST_CODE_PREFIX = 'TXINT-';
const TEST_EMAIL_DOMAIN = '@txint.local';
const FUTURE_DATE = new Date('2027-09-15T18:00:00.000Z');
const JWT_SECRET = process.env.JWT_SECRET ?? 'dev-only-fallback-secret';

jest.setTimeout(30000);

describe('Database Constraints & Transaction Integrity (Neon PostgreSQL)', () => {
  const prisma = getPrismaClient();
  const app = createApp({
    jwtSecret: JWT_SECRET,
    bcryptSaltRounds: 4,
    enableRateLimit: false,
  });

  function signToken(id: string, email: string, role: 'USER' | 'ADMIN' = 'USER'): string {
    return jwt.sign({ sub: id, email, role }, JWT_SECRET, { expiresIn: '1h' });
  }

  async function cleanupFixtures(): Promise<void> {
    await prisma.$executeRawUnsafe(
      'DROP TRIGGER IF EXISTS txint_abort_booking_insert_trg ON bookings',
    );
    await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS txint_abort_booking_insert()');
    await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS txint_abort_event_update_trg ON events');
    await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS txint_abort_event_update()');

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
    await cleanupFixtures();
  });

  afterAll(async () => {
    await cleanupFixtures();
    await disconnectPrisma();
  });

  describe('TC97 – Direct SQL database CHECK & UNIQUE constraints bypass API', () => {
    it('rejects duplicate event code and invalid direct SQL writes on seats_available, ticket_price_paise, tickets, and prices', async () => {
      const userId = randomUUID();
      const eventId = randomUUID();
      const now = new Date();

      await prisma.$executeRaw`
        INSERT INTO users (id, name, email, password_hash, role, created_at, updated_at)
        VALUES (${userId}::uuid, 'Constraint User', ${`constraint${TEST_EMAIL_DOMAIN}`}, 'hash', 'USER'::"Role", ${now}, ${now})
      `;

      await prisma.$executeRaw`
        INSERT INTO events (id, code, name, venue, category, starts_at, ticket_price_paise, seats_available, created_at, updated_at)
        VALUES (${eventId}::uuid, ${`${TEST_CODE_PREFIX}BASE`}, 'Base Event', 'Main Hall', 'CONCERT'::"EventCategory", ${FUTURE_DATE}, 50000, 10, ${now}, ${now})
      `;

      await expect(
        prisma.$executeRaw`
          INSERT INTO events (id, code, name, venue, category, starts_at, ticket_price_paise, seats_available, created_at, updated_at)
          VALUES (${randomUUID()}::uuid, ${`${TEST_CODE_PREFIX}BASE`}, 'Dup Event', 'Main Hall', 'CONCERT'::"EventCategory", ${FUTURE_DATE}, 50000, 10, ${now}, ${now})
        `,
      ).rejects.toThrow(/23505|events_code_key/);

      await expect(
        prisma.$executeRaw`
          INSERT INTO events (id, code, name, venue, category, starts_at, ticket_price_paise, seats_available, created_at, updated_at)
          VALUES (${randomUUID()}::uuid, ${`${TEST_CODE_PREFIX}NEG-SEAT`}, 'Bad Seats', 'Hall', 'CONCERT'::"EventCategory", ${FUTURE_DATE}, 50000, -1, ${now}, ${now})
        `,
      ).rejects.toThrow(/23514|events_seats_available_check/);

      await expect(
        prisma.$executeRaw`
          INSERT INTO events (id, code, name, venue, category, starts_at, ticket_price_paise, seats_available, created_at, updated_at)
          VALUES (${randomUUID()}::uuid, ${`${TEST_CODE_PREFIX}NEG-PRICE`}, 'Bad Price', 'Hall', 'CONCERT'::"EventCategory", ${FUTURE_DATE}, -100, 10, ${now}, ${now})
        `,
      ).rejects.toThrow(/23514|events_ticket_price_paise_check/);

      await expect(
        prisma.$executeRaw`
          INSERT INTO bookings (id, user_id, event_id, tickets, unit_price_paise, total_price_paise, status, booked_at)
          VALUES (${randomUUID()}::uuid, ${userId}::uuid, ${eventId}::uuid, 0, 50000, 0, 'CONFIRMED'::"BookingStatus", ${now})
        `,
      ).rejects.toThrow(/23514|bookings_tickets_check/);

      await expect(
        prisma.$executeRaw`
          INSERT INTO bookings (id, user_id, event_id, tickets, unit_price_paise, total_price_paise, status, booked_at)
          VALUES (${randomUUID()}::uuid, ${userId}::uuid, ${eventId}::uuid, 1, -1, 50000, 'CONFIRMED'::"BookingStatus", ${now})
        `,
      ).rejects.toThrow(/23514|bookings_unit_price_paise_check/);

      await expect(
        prisma.$executeRaw`
          INSERT INTO bookings (id, user_id, event_id, tickets, unit_price_paise, total_price_paise, status, booked_at)
          VALUES (${randomUUID()}::uuid, ${userId}::uuid, ${eventId}::uuid, 1, 50000, -50, 'CONFIRMED'::"BookingStatus", ${now})
        `,
      ).rejects.toThrow(/23514|bookings_total_price_paise_check/);
    });
  });

  describe('TC77 – Foreign-key integrity in PostgreSQL', () => {
    it('rejects bookings referencing non-existent userId or eventId', async () => {
      const user = await prisma.user.create({
        data: {
          name: 'FK Tester',
          email: `fk${TEST_EMAIL_DOMAIN}`,
          passwordHash: 'hash',
          role: 'USER',
        },
      });
      const event = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}FK`,
          name: 'FK Event',
          venue: 'Arena',
          category: 'SPORTS',
          startsAt: FUTURE_DATE,
          ticketPricePaise: 50000,
          seatsAvailable: 10,
        },
      });
      const missingId = '99999999-9999-4999-8999-999999999999';

      await expect(
        prisma.$executeRaw`
          INSERT INTO bookings (id, user_id, event_id, tickets, unit_price_paise, total_price_paise, status, booked_at)
          VALUES (${randomUUID()}::uuid, ${missingId}::uuid, ${event.id}::uuid, 1, 50000, 50000, 'CONFIRMED'::"BookingStatus", NOW())
        `,
      ).rejects.toThrow(/23503|bookings_user_id_fkey/);

      await expect(
        prisma.$executeRaw`
          INSERT INTO bookings (id, user_id, event_id, tickets, unit_price_paise, total_price_paise, status, booked_at)
          VALUES (${randomUUID()}::uuid, ${user.id}::uuid, ${missingId}::uuid, 1, 50000, 50000, 'CONFIRMED'::"BookingStatus", NOW())
        `,
      ).rejects.toThrow(/23503|bookings_event_id_fkey/);
    });
  });

  describe('TC54 & TC71 – Real PostgreSQL ACID transaction rollbacks', () => {
    it('TC54 – rolls back seat deduction in PostgreSQL if booking insert fails after UPDATE events', async () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const user = await prisma.user.create({
        data: {
          name: 'Rollback Book User',
          email: `rb.book${TEST_EMAIL_DOMAIN}`,
          passwordHash: 'hash',
          role: 'USER',
        },
      });
      const token = signToken(user.id, user.email, 'USER');
      const event = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}RB-BOOK`,
          name: 'Rollback Target Event',
          venue: 'Main Arena',
          category: 'CONCERT',
          startsAt: FUTURE_DATE,
          ticketPricePaise: 50000,
          seatsAvailable: 10,
        },
      });

      try {
        await prisma.$executeRawUnsafe(`
          CREATE OR REPLACE FUNCTION txint_abort_booking_insert() RETURNS trigger AS $$
          BEGIN
            IF NEW.event_id = '${event.id}'::uuid THEN
              RAISE EXCEPTION 'SIMULATED_DB_FAILURE_AFTER_SEAT_UPDATE';
            END IF;
            RETURN NEW;
          END;
          $$ LANGUAGE plpgsql;
        `);
        await prisma.$executeRawUnsafe(`
          CREATE TRIGGER txint_abort_booking_insert_trg
          BEFORE INSERT ON bookings
          FOR EACH ROW EXECUTE FUNCTION txint_abort_booking_insert();
        `);

        const res = await request(app)
          .post(`/api/events/${event.id}/book`)
          .set('Authorization', `Bearer ${token}`)
          .send({ tickets: 3 });

        expect(res.status).toBe(500);
        expect(res.body.error.code).toBe('INTERNAL_ERROR');
        expect(JSON.stringify(res.body)).not.toContain('SIMULATED_DB_FAILURE');

        const reloadedEvent = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
        expect(reloadedEvent.seatsAvailable).toBe(10);

        const bookingsCount = await prisma.booking.count({ where: { eventId: event.id } });
        expect(bookingsCount).toBe(0);
      } finally {
        await prisma.$executeRawUnsafe(
          'DROP TRIGGER IF EXISTS txint_abort_booking_insert_trg ON bookings',
        );
        await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS txint_abort_booking_insert()');
        consoleErrorSpy.mockRestore();
      }
    });

    it('TC71 – rolls back booking CANCELLED status in PostgreSQL if seat restoration fails after UPDATE bookings', async () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const user = await prisma.user.create({
        data: {
          name: 'Rollback Cancel User',
          email: `rb.cancel${TEST_EMAIL_DOMAIN}`,
          passwordHash: 'hash',
          role: 'USER',
        },
      });
      const token = signToken(user.id, user.email, 'USER');
      const event = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}RB-CANCEL`,
          name: 'Cancel Rollback Target Event',
          venue: 'Main Hall',
          category: 'THEATRE',
          startsAt: FUTURE_DATE,
          ticketPricePaise: 40000,
          seatsAvailable: 7,
        },
      });
      const booking = await prisma.booking.create({
        data: {
          userId: user.id,
          eventId: event.id,
          tickets: 3,
          unitPricePaise: 40000,
          totalPricePaise: 120000,
          status: 'CONFIRMED',
        },
      });

      try {
        await prisma.$executeRawUnsafe(`
          CREATE OR REPLACE FUNCTION txint_abort_event_update() RETURNS trigger AS $$
          BEGIN
            IF NEW.id = '${event.id}'::uuid THEN
              RAISE EXCEPTION 'SIMULATED_DB_FAILURE_BEFORE_SEAT_RESTORE';
            END IF;
            RETURN NEW;
          END;
          $$ LANGUAGE plpgsql;
        `);
        await prisma.$executeRawUnsafe(`
          CREATE TRIGGER txint_abort_event_update_trg
          BEFORE UPDATE ON events
          FOR EACH ROW EXECUTE FUNCTION txint_abort_event_update();
        `);

        const cancelRes = await request(app)
          .post(`/api/bookings/${booking.id}/cancel`)
          .set('Authorization', `Bearer ${token}`);

        expect(cancelRes.status).toBe(500);
        expect(cancelRes.body.error.code).toBe('INTERNAL_ERROR');

        const reloadedBooking = await prisma.booking.findUniqueOrThrow({
          where: { id: booking.id },
        });
        expect(reloadedBooking.status).toBe('CONFIRMED');
        expect(reloadedBooking.cancelledAt).toBeNull();

        const reloadedEvent = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
        expect(reloadedEvent.seatsAvailable).toBe(7);
      } finally {
        await prisma.$executeRawUnsafe(
          'DROP TRIGGER IF EXISTS txint_abort_event_update_trg ON events',
        );
        await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS txint_abort_event_update()');
        consoleErrorSpy.mockRestore();
      }
    });
  });

  describe('TC78, TC93 & TC98 – App/DB restart durability and deadlock retry recovery', () => {
    it('TC78/TC98 – persists events and bookings across connection teardown & new createApp() instances with clean rollback recovery', async () => {
      const user = await prisma.user.create({
        data: {
          name: 'Persistence User',
          email: `persist${TEST_EMAIL_DOMAIN}`,
          passwordHash: 'hash',
          role: 'USER',
        },
      });
      const token = signToken(user.id, user.email, 'USER');
      const event = await prisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}PERSIST`,
          name: 'Persistent Show',
          venue: 'Stadium',
          category: 'CONCERT',
          startsAt: FUTURE_DATE,
          ticketPricePaise: 50000,
          seatsAvailable: 10,
        },
      });

      const bookRes = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${token}`)
        .send({ tickets: 2 });
      expect(bookRes.status).toBe(201);

      // Simulate unexpected app & DB pool disconnect/restart
      await disconnectPrisma();

      const freshApp = createApp({
        jwtSecret: JWT_SECRET,
        bcryptSaltRounds: 4,
        enableRateLimit: false,
      });

      const myBookingsAfterRestart = await request(freshApp)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${token}`);
      expect(myBookingsAfterRestart.status).toBe(200);
      expect(myBookingsAfterRestart.body).toHaveLength(1);
      expect(myBookingsAfterRestart.body[0].id).toBe(bookRes.body.id);

      const eventsAfterRestart = await request(freshApp)
        .get('/api/events')
        .set('Authorization', `Bearer ${token}`);
      expect(eventsAfterRestart.status).toBe(200);
      const found = (eventsAfterRestart.body as Array<{ id: string; seatsAvailable: number }>).find(
        (e) => e.id === event.id,
      );
      expect(found?.seatsAvailable).toBe(8);
    });

    it('TC93 – recovers cleanly in PrismaBookingRepository from transient P2034 deadlock without creating duplicate bookings', async () => {
      const repo = new PrismaBookingRepository();
      const activePrisma = getPrismaClient();
      const user = await activePrisma.user.create({
        data: {
          name: 'Deadlock Retry User',
          email: `deadlock${TEST_EMAIL_DOMAIN}`,
          passwordHash: 'hash',
          role: 'USER',
        },
      });
      const event = await activePrisma.event.create({
        data: {
          code: `${TEST_CODE_PREFIX}DEADLOCK`,
          name: 'Deadlock Recovery Show',
          venue: 'Arena',
          category: 'SPORTS',
          startsAt: FUTURE_DATE,
          ticketPricePaise: 50000,
          seatsAvailable: 10,
        },
      });

      const originalQueryRaw = activePrisma.$queryRaw.bind(activePrisma);
      let injectedDeadlock = true;
      const querySpy = jest.spyOn(activePrisma, '$queryRaw').mockImplementation(((
        ...args: unknown[]
      ) => {
        if (injectedDeadlock) {
          injectedDeadlock = false;
          return Promise.reject(
            Object.assign(new Error('deadlock detected during booking CTE'), {
              code: '40P01',
            }),
          );
        }
        return (originalQueryRaw as (...a: unknown[]) => unknown)(...args);
      }) as typeof activePrisma.$queryRaw);

      try {
        const booking = await repo.bookTicketsAtomically({
          userId: user.id,
          eventId: event.id,
          tickets: 2,
          now: new Date(),
        });

        expect(booking.tickets).toBe(2);
        expect(querySpy).toHaveBeenCalledTimes(2);

        const bookings = await activePrisma.booking.findMany({ where: { eventId: event.id } });
        expect(bookings).toHaveLength(1);
        const reloadedEvent = await activePrisma.event.findUniqueOrThrow({
          where: { id: event.id },
        });
        expect(reloadedEvent.seatsAvailable).toBe(8);
      } finally {
        querySpy.mockRestore();
      }
    });
  });
});
