import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { disconnectPrisma, getPrismaClient } from '../../src/lib/prisma';

const TEST_CODE_PREFIX = 'TXINT-';
const TEST_EMAIL_DOMAIN = '@txint.local';
const FUTURE_DATE = new Date('2027-09-15T18:00:00.000Z');

describe('Database Constraints & Transaction Integrity (Neon PostgreSQL)', () => {
  const prisma = getPrismaClient();

  async function cleanupFixtures(): Promise<void> {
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

      // Duplicate event code rejected directly by PostgreSQL unique index
      await expect(
        prisma.$executeRaw`
          INSERT INTO events (id, code, name, venue, category, starts_at, ticket_price_paise, seats_available, created_at, updated_at)
          VALUES (${randomUUID()}::uuid, ${`${TEST_CODE_PREFIX}BASE`}, 'Dup Event', 'Main Hall', 'CONCERT'::"EventCategory", ${FUTURE_DATE}, 50000, 10, ${now}, ${now})
        `,
      ).rejects.toThrow(/23505|events_code_key/);

      // Negative seats_available rejected by CHECK constraint
      await expect(
        prisma.$executeRaw`
          INSERT INTO events (id, code, name, venue, category, starts_at, ticket_price_paise, seats_available, created_at, updated_at)
          VALUES (${randomUUID()}::uuid, ${`${TEST_CODE_PREFIX}NEG-SEAT`}, 'Bad Seats', 'Hall', 'CONCERT'::"EventCategory", ${FUTURE_DATE}, 50000, -1, ${now}, ${now})
        `,
      ).rejects.toThrow(/23514|events_seats_available_check/);

      // Negative ticket_price_paise rejected by CHECK constraint
      await expect(
        prisma.$executeRaw`
          INSERT INTO events (id, code, name, venue, category, starts_at, ticket_price_paise, seats_available, created_at, updated_at)
          VALUES (${randomUUID()}::uuid, ${`${TEST_CODE_PREFIX}NEG-PRICE`}, 'Bad Price', 'Hall', 'CONCERT'::"EventCategory", ${FUTURE_DATE}, -100, 10, ${now}, ${now})
        `,
      ).rejects.toThrow(/23514|events_ticket_price_paise_check/);

      // Zero tickets booking rejected by CHECK constraint
      await expect(
        prisma.$executeRaw`
          INSERT INTO bookings (id, user_id, event_id, tickets, unit_price_paise, total_price_paise, status, booked_at)
          VALUES (${randomUUID()}::uuid, ${userId}::uuid, ${eventId}::uuid, 0, 50000, 0, 'CONFIRMED'::"BookingStatus", ${now})
        `,
      ).rejects.toThrow(/23514|bookings_tickets_check/);

      // Negative unit_price_paise or total_price_paise rejected by CHECK constraints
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
});
