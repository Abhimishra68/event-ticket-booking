import 'dotenv/config';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app';
import { disconnectPrisma, getPrismaClient } from '../../src/lib/prisma';

const TEST_CODE_PREFIX = 'SRCHTEST-';
const DAY_MS = 24 * 60 * 60 * 1000;

jest.setTimeout(20000);

describe('Events Listing & Search Real PostgreSQL Integration API', () => {
  const prisma = getPrismaClient();
  const jwtSecret = process.env.JWT_SECRET ?? 'dev-only-fallback-secret';
  const app = createApp({
    jwtSecret,
    bcryptSaltRounds: 4,
    enableRateLimit: false,
  });

  function signToken(role: 'USER' | 'ADMIN'): string {
    return jwt.sign(
      {
        sub:
          role === 'ADMIN'
            ? '33333333-3333-4333-8333-333333333333'
            : '44444444-4444-4444-8444-444444444444',
        email: `${role.toLowerCase()}@srchtest.local`,
        role,
      },
      jwtSecret,
      { expiresIn: '1h' },
    );
  }

  async function cleanupTestEvents() {
    await prisma.booking.deleteMany({
      where: { event: { code: { startsWith: TEST_CODE_PREFIX } } },
    });
    await prisma.event.deleteMany({
      where: { code: { startsWith: TEST_CODE_PREFIX } },
    });
  }

  async function seedRelativeEvents() {
    const baseMs = Date.now();
    const pastDate = new Date(baseMs - 3 * DAY_MS);
    const day2Date = new Date(baseMs + 2 * DAY_MS);
    const day5Date = new Date(baseMs + 5 * DAY_MS);
    const day10Date = new Date(baseMs + 10 * DAY_MS);
    const day15Date = new Date(baseMs + 15 * DAY_MS);

    const pastEvent = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}PAST`,
        name: 'SRCHTEST Past Rock Night',
        venue: 'Mumbai Dome',
        category: 'CONCERT',
        startsAt: pastDate,
        ticketPricePaise: 50000,
        seatsAvailable: 100,
      },
    });

    await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}DELETED`,
        name: 'SRCHTEST Deleted Rock Show',
        venue: 'Mumbai Dome',
        category: 'CONCERT',
        startsAt: day5Date,
        ticketPricePaise: 50000,
        seatsAvailable: 100,
        deletedAt: new Date(baseMs),
      },
    });

    const concertEarly = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}CONCERT-1`,
        name: 'SRCHTEST Indie Rock Fest',
        venue: 'Mumbai Jio Garden',
        category: 'CONCERT',
        startsAt: day2Date,
        ticketPricePaise: 100000,
        seatsAvailable: 120,
      },
    });

    const confMid = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}CONF-1`,
        name: 'SRCHTEST Cloud Architecture Conf',
        venue: 'Bengaluru Palace',
        category: 'CONFERENCE',
        startsAt: day5Date,
        ticketPricePaise: 250000,
        seatsAvailable: 200,
      },
    });

    const sportsMid = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}SPORTS-1`,
        name: 'SRCHTEST Pro Kabaddi Clash',
        venue: 'Mumbai NSCI Dome',
        category: 'SPORTS',
        startsAt: day10Date,
        ticketPricePaise: 150000,
        seatsAvailable: 300,
      },
    });

    const theatreLate = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}THEATRE-1`,
        name: 'SRCHTEST Rocking Hamlet',
        venue: 'Delhi Kamani Hall',
        category: 'THEATRE',
        startsAt: day15Date,
        ticketPricePaise: 75000,
        seatsAvailable: 90,
      },
    });

    return {
      pastEvent,
      concertEarly,
      confMid,
      sportsMid,
      theatreLate,
      pastDate,
      day2Date,
      day5Date,
      day10Date,
      day15Date,
    };
  }

  beforeEach(async () => {
    await cleanupTestEvents();
  });

  afterAll(async () => {
    await cleanupTestEvents();
    await disconnectPrisma();
  });

  it('returns 401 on GET /api/events and GET /api/events/search when unauthenticated', async () => {
    const listRes = await request(app).get('/api/events');
    const searchRes = await request(app).get('/api/events/search');

    expect(listRes.status).toBe(401);
    expect(searchRes.status).toBe(401);
  });

  it('GET /api/events returns upcoming non-deleted events sorted by startsAt ASC and supports admin-only includePast=true', async () => {
    const seeded = await seedRelativeEvents();
    const userToken = signToken('USER');
    const adminToken = signToken('ADMIN');

    const userRes = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${userToken}`);

    expect(userRes.status).toBe(200);
    const returnedCodes = (userRes.body as Array<{ code: string }>)
      .map((e) => e.code)
      .filter((c) => c.startsWith(TEST_CODE_PREFIX));

    expect(returnedCodes).toEqual([
      seeded.concertEarly.code,
      seeded.confMid.code,
      seeded.sportsMid.code,
      seeded.theatreLate.code,
    ]);

    const userIncludePastRes = await request(app)
      .get('/api/events?includePast=true')
      .set('Authorization', `Bearer ${userToken}`);
    expect(userIncludePastRes.status).toBe(403);

    const adminIncludePastRes = await request(app)
      .get('/api/events?includePast=true')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminIncludePastRes.status).toBe(200);
    const adminCodes = (adminIncludePastRes.body as Array<{ code: string }>)
      .map((e) => e.code)
      .filter((c) => c.startsWith(TEST_CODE_PREFIX));
    expect(adminCodes).toEqual([
      seeded.pastEvent.code,
      seeded.concertEarly.code,
      seeded.confMid.code,
      seeded.sportsMid.code,
      seeded.theatreLate.code,
    ]);
  });

  it('GET /api/events/search filters individually by name, venue, category, inclusive date range, and price range', async () => {
    const seeded = await seedRelativeEvents();
    const userToken = signToken('USER');

    const byName = await request(app)
      .get('/api/events/search')
      .query({ name: 'srchtest', venue: undefined })
      .set('Authorization', `Bearer ${userToken}`);
    expect(byName.status).toBe(200);
    expect((byName.body as Array<{ code: string }>).map((e) => e.code)).toEqual([
      seeded.concertEarly.code,
      seeded.confMid.code,
      seeded.sportsMid.code,
      seeded.theatreLate.code,
    ]);

    const byNameRock = await request(app)
      .get('/api/events/search')
      .query({ name: 'rOcK' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(byNameRock.status).toBe(200);
    expect(
      (byNameRock.body as Array<{ code: string }>)
        .map((e) => e.code)
        .filter((c) => c.startsWith(TEST_CODE_PREFIX)),
    ).toEqual([seeded.concertEarly.code, seeded.theatreLate.code]);

    const byVenue = await request(app)
      .get('/api/events/search')
      .query({ venue: 'mUmBaI' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(byVenue.status).toBe(200);
    expect(
      (byVenue.body as Array<{ code: string }>)
        .map((e) => e.code)
        .filter((c) => c.startsWith(TEST_CODE_PREFIX)),
    ).toEqual([seeded.concertEarly.code, seeded.sportsMid.code]);

    const byCategory = await request(app)
      .get('/api/events/search')
      .query({ category: 'conference' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(byCategory.status).toBe(200);
    expect(
      (byCategory.body as Array<{ code: string }>)
        .map((e) => e.code)
        .filter((c) => c.startsWith(TEST_CODE_PREFIX)),
    ).toEqual([seeded.confMid.code]);

    const fromDateOnly = seeded.pastDate.toISOString().slice(0, 10);
    const toDateOnly = seeded.day5Date.toISOString().slice(0, 10);
    const byDateRange = await request(app)
      .get('/api/events/search')
      .query({ from: fromDateOnly, to: toDateOnly })
      .set('Authorization', `Bearer ${userToken}`);
    expect(byDateRange.status).toBe(200);
    expect(
      (byDateRange.body as Array<{ code: string }>)
        .map((e) => e.code)
        .filter((c) => c.startsWith(TEST_CODE_PREFIX)),
    ).toEqual([seeded.concertEarly.code, seeded.confMid.code]);

    const byPriceRange = await request(app)
      .get('/api/events/search')
      .query({ minPrice: '100000', maxPrice: '150000' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(byPriceRange.status).toBe(200);
    expect(
      (byPriceRange.body as Array<{ code: string }>)
        .map((e) => e.code)
        .filter((c) => c.startsWith(TEST_CODE_PREFIX)),
    ).toEqual([seeded.concertEarly.code, seeded.sportsMid.code]);
  });

  it('GET /api/events/search combines multiple filters with AND and rejects invalid query params with 400', async () => {
    const seeded = await seedRelativeEvents();
    const userToken = signToken('USER');

    const combinedRes = await request(app)
      .get('/api/events/search')
      .query({
        name: 'srchtest',
        venue: 'mumbai',
        category: 'sports',
        minPrice: '100000',
        maxPrice: '200000',
      })
      .set('Authorization', `Bearer ${userToken}`);
    expect(combinedRes.status).toBe(200);
    expect((combinedRes.body as Array<{ code: string }>).map((e) => e.code)).toEqual([
      seeded.sportsMid.code,
    ]);

    const invalidQueries = [
      { minPrice: '200000', maxPrice: '100000' },
      { from: '2027-06-20', to: '2027-06-10' },
      { from: 'invalid-date' },
      { to: '2027-02-30' },
      { minPrice: '-10' },
      { maxPrice: '12.5' },
      { minPrice: 'free' },
      { category: 'WORKSHOP' },
    ];

    for (const query of invalidQueries) {
      const res = await request(app)
        .get('/api/events/search')
        .query(query)
        .set('Authorization', `Bearer ${userToken}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('TC39/TC40/TC81 – returns empty 200 for unmatched searches, excludes soft-deleted events even on exact match, and resists SQL injection', async () => {
    await seedRelativeEvents();
    const userToken = signToken('USER');

    const emptyRes = await request(app)
      .get('/api/events/search')
      .query({ name: 'NONEXISTENT_EVENT_XYZ_999' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body).toEqual([]);

    const deletedSearchRes = await request(app)
      .get('/api/events/search')
      .query({ name: 'SRCHTEST Deleted Rock Show' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(deletedSearchRes.status).toBe(200);
    expect(deletedSearchRes.body).toEqual([]);

    const sqliRes = await request(app)
      .get('/api/events/search')
      .query({ name: "' OR '1'='1", venue: "'; DROP TABLE events; --" })
      .set('Authorization', `Bearer ${userToken}`);
    expect(sqliRes.status).toBe(200);
    expect(sqliRes.body).toEqual([]);

    const countRemaining = await prisma.event.count({
      where: { code: { startsWith: TEST_CODE_PREFIX } },
    });
    expect(countRemaining).toBe(6);
  });

  it('treats SQL LIKE wildcards (% and _) in name and venue search as literal characters', async () => {
    const seeded = await seedRelativeEvents();
    const literalEvent = await prisma.event.create({
      data: {
        code: `${TEST_CODE_PREFIX}LITERAL-1`,
        name: 'SRCHTEST 100% Unplugged _Night_',
        venue: 'Hall_B 50% Lounge',
        category: 'CONCERT',
        startsAt: seeded.day5Date,
        ticketPricePaise: 90000,
        seatsAvailable: 25,
      },
    });
    const userToken = signToken('USER');

    // Wildcard-only queries must not match seeded events lacking literal % or _
    const wildcardOnlyRes = await request(app)
      .get('/api/events/search')
      .query({ name: '%%%___' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(wildcardOnlyRes.status).toBe(200);
    expect(wildcardOnlyRes.body).toEqual([]);

    const underscoreVenueRes = await request(app)
      .get('/api/events/search')
      .query({ venue: '___' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(underscoreVenueRes.status).toBe(200);
    expect(underscoreVenueRes.body).toEqual([]);

    // Searches containing literal % or _ should match only the event with those literal characters
    const literalRes = await request(app)
      .get('/api/events/search')
      .query({ name: '100%', venue: 'Hall_B' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(literalRes.status).toBe(200);
    expect((literalRes.body as Array<{ code: string }>).map((e) => e.code)).toEqual([
      literalEvent.code,
    ]);
  });
});
