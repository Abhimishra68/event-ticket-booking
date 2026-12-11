import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../src/errors/app-error';
import { EventService } from '../../src/services/event.service';
import { MAX_PG_INT } from '../../src/validators/zod-utils';
import { InMemoryEventRepository } from '../fakes/in-memory-event.repository';

function createEventService(fixedNow?: Date) {
  const eventRepository = new InMemoryEventRepository();
  const eventService = new EventService(eventRepository, fixedNow ? () => fixedNow : undefined);
  return { eventService, eventRepository };
}

const FUTURE_DATE_ISO = '2027-06-15T18:30:00.000Z';

describe('EventService', () => {
  describe('createEvent', () => {
    it('creates an event with normalized code, trimmed fields, allowed category, UTC date, and integer paise/seats', async () => {
      const { eventService } = createEventService();

      const created = await eventService.createEvent({
        code: '  rock-fest-2027  ',
        name: '  Summer Rock Fest  ',
        venue: '  DY Patil Stadium  ',
        category: 'concert',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 149900,
        seatsAvailable: 250,
      });

      expect(created).toEqual({
        id: expect.any(String),
        code: 'ROCK-FEST-2027',
        name: 'Summer Rock Fest',
        venue: 'DY Patil Stadium',
        category: 'CONCERT',
        startsAt: new Date(FUTURE_DATE_ISO),
        ticketPricePaise: 149900,
        seatsAvailable: 250,
        deletedAt: null,
        createdAt: expect.any(Date),
        updatedAt: expect.any(Date),
      });
    });

    it.each([
      {
        caseName: 'blank code',
        overrides: { code: '   ' },
      },
      {
        caseName: 'blank name',
        overrides: { name: '   ' },
      },
      {
        caseName: 'blank venue',
        overrides: { venue: '' },
      },
      {
        caseName: 'unsupported category WORKSHOP',
        overrides: { category: 'WORKSHOP' },
      },
      {
        caseName: 'unsupported category MUSIC',
        overrides: { category: 'MUSIC' },
      },
      {
        caseName: 'invalid startsAt date',
        overrides: { startsAt: 'not-a-date' },
      },
      {
        caseName: 'numeric string startsAt date',
        overrides: { startsAt: '12345' },
      },
      {
        caseName: 'impossible calendar startsAt date',
        overrides: { startsAt: '2026-02-30T10:00:00.000Z' },
      },
      {
        caseName: 'negative ticketPricePaise',
        overrides: { ticketPricePaise: -100 },
      },
      {
        caseName: 'ticketPricePaise exceeding INT4 max',
        overrides: { ticketPricePaise: 3_000_000_000 },
      },
      {
        caseName: 'decimal ticketPricePaise',
        overrides: { ticketPricePaise: 99.5 },
      },
      {
        caseName: 'negative seatsAvailable',
        overrides: { seatsAvailable: -1 },
      },
      {
        caseName: 'decimal seatsAvailable',
        overrides: { seatsAvailable: 10.5 },
      },
    ])('throws ValidationError (400) for $caseName', async ({ overrides }) => {
      const { eventService } = createEventService();

      const promise = eventService.createEvent({
        code: 'EVT-100',
        name: 'Valid Event',
        venue: 'Valid Venue',
        category: 'SPORTS',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 50000,
        seatsAvailable: 100,
        ...overrides,
      });

      await expect(promise).rejects.toThrow(ValidationError);
      await expect(promise).rejects.toMatchObject({ statusCode: 400 });
    });

    it('throws ConflictError (409) when creating an event with a duplicate normalized code', async () => {
      const { eventService } = createEventService();

      await eventService.createEvent({
        code: 'CONF-2027',
        name: 'Tech Conf',
        venue: 'Bengaluru',
        category: 'CONFERENCE',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 200000,
        seatsAvailable: 100,
      });

      const duplicatePromise = eventService.createEvent({
        code: '  conf-2027 ',
        name: 'Another Tech Conf',
        venue: 'Mumbai',
        category: 'CONFERENCE',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 250000,
        seatsAvailable: 50,
      });

      await expect(duplicatePromise).rejects.toThrow(ConflictError);
      await expect(duplicatePromise).rejects.toMatchObject({ statusCode: 409 });
    });

    it('throws ConflictError (409) when reusing the code of a soft-deleted event', async () => {
      const { eventService, eventRepository } = createEventService();

      const created = await eventService.createEvent({
        code: 'OLD-SHOW',
        name: 'Old Show',
        venue: 'Delhi',
        category: 'THEATRE',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 80000,
        seatsAvailable: 40,
      });

      await eventRepository.softDeleteWithBookings(created.id, new Date());

      const reusePromise = eventService.createEvent({
        code: 'old-show',
        name: 'New Show',
        venue: 'Delhi',
        category: 'THEATRE',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 90000,
        seatsAvailable: 60,
      });

      await expect(reusePromise).rejects.toThrow(ConflictError);
      await expect(reusePromise).rejects.toMatchObject({ statusCode: 409 });
    });
  });

  describe('updateEvent', () => {
    it('updates event metadata while keeping its own normalized code and preserves seatsAvailable', async () => {
      const { eventService } = createEventService();
      const created = await eventService.createEvent({
        code: 'EVT-UPD-1',
        name: 'Initial Name',
        venue: 'Old Venue',
        category: 'CONCERT',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 50000,
        seatsAvailable: 120,
      });

      const updated = await eventService.updateEvent(created.id, {
        code: '  evt-upd-1 ',
        name: 'Updated Name',
        venue: 'New Arena',
        category: 'theatre',
        startsAt: '2027-07-20T19:00:00.000Z',
        ticketPricePaise: 75000,
      });

      expect(updated.id).toBe(created.id);
      expect(updated.code).toBe('EVT-UPD-1');
      expect(updated.name).toBe('Updated Name');
      expect(updated.venue).toBe('New Arena');
      expect(updated.category).toBe('THEATRE');
      expect(updated.startsAt).toEqual(new Date('2027-07-20T19:00:00.000Z'));
      expect(updated.ticketPricePaise).toBe(75000);
      expect(updated.seatsAvailable).toBe(120);
    });

    it('allows admin to update metadata of a past event (ADR-004)', async () => {
      const { eventService } = createEventService();
      const pastEvent = await eventService.createEvent({
        code: 'PAST-EVT-1',
        name: 'Past Event',
        venue: 'Old Hall',
        category: 'CONFERENCE',
        startsAt: '2020-01-10T10:00:00.000Z',
        ticketPricePaise: 10000,
        seatsAvailable: 15,
      });

      const updated = await eventService.updateEvent(pastEvent.id, {
        code: 'PAST-EVT-1',
        name: 'Past Event Corrected',
        venue: 'Updated Hall',
        category: 'CONFERENCE',
        startsAt: '2020-01-10T10:00:00.000Z',
        ticketPricePaise: 12000,
      });

      expect(updated.name).toBe('Past Event Corrected');
      expect(updated.venue).toBe('Updated Hall');
    });

    it('throws ConflictError (409) when updating code to collide with another event', async () => {
      const { eventService } = createEventService();
      await eventService.createEvent({
        code: 'EVT-A',
        name: 'Event A',
        venue: 'Venue A',
        category: 'SPORTS',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 30000,
        seatsAvailable: 50,
      });
      const eventB = await eventService.createEvent({
        code: 'EVT-B',
        name: 'Event B',
        venue: 'Venue B',
        category: 'SPORTS',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 40000,
        seatsAvailable: 60,
      });

      const promise = eventService.updateEvent(eventB.id, {
        code: ' evt-a ',
        name: 'Event B',
        venue: 'Venue B',
        category: 'SPORTS',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 40000,
      });

      await expect(promise).rejects.toThrow(ConflictError);
      await expect(promise).rejects.toMatchObject({ statusCode: 409 });
    });

    it('throws ValidationError (400) if payload attempts to change seatsAvailable (ADR-003)', async () => {
      const { eventService } = createEventService();
      const created = await eventService.createEvent({
        code: 'EVT-SEATS',
        name: 'Seats Immutable',
        venue: 'Arena',
        category: 'CONCERT',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 50000,
        seatsAvailable: 100,
      });

      const payloadWithSeats = {
        code: 'EVT-SEATS',
        name: 'Seats Immutable',
        venue: 'Arena',
        category: 'CONCERT',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 50000,
        seatsAvailable: 999,
      };

      const promise = eventService.updateEvent(created.id, payloadWithSeats);

      await expect(promise).rejects.toThrow(ValidationError);
      await expect(promise).rejects.toMatchObject({ statusCode: 400 });
    });

    it('throws NotFoundError (404) when updating a non-existent or soft-deleted event', async () => {
      const { eventService, eventRepository } = createEventService();
      const missingId = '11111111-1111-4111-8111-111111111111';

      const missingPromise = eventService.updateEvent(missingId, {
        code: 'NONE',
        name: 'None',
        venue: 'Nowhere',
        category: 'CONCERT',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 1000,
      });

      await expect(missingPromise).rejects.toThrow(NotFoundError);
      await expect(missingPromise).rejects.toMatchObject({ statusCode: 404 });

      const created = await eventService.createEvent({
        code: 'EVT-DEL-UPD',
        name: 'Soon Deleted',
        venue: 'Hall',
        category: 'THEATRE',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 25000,
        seatsAvailable: 30,
      });
      await eventRepository.softDeleteWithBookings(created.id, new Date());

      const deletedPromise = eventService.updateEvent(created.id, {
        code: 'EVT-DEL-UPD',
        name: 'Still Editing',
        venue: 'Hall',
        category: 'THEATRE',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 25000,
      });

      await expect(deletedPromise).rejects.toThrow(NotFoundError);
    });
  });

  describe('deleteEvent', () => {
    it('soft-deletes an active event and cancels all confirmed bookings while preserving history', async () => {
      const fixedNow = new Date('2026-06-01T12:00:00.000Z');
      const { eventService, eventRepository } = createEventService(fixedNow);
      const created = await eventService.createEvent({
        code: 'EVT-DEL-1',
        name: 'Delete Me',
        venue: 'Arena',
        category: 'CONCERT',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 50000,
        seatsAvailable: 100,
      });

      eventRepository.seedConfirmedBooking(created.id);
      eventRepository.seedConfirmedBooking(created.id);

      const result = await eventService.deleteEvent(created.id);

      expect(result.eventId).toBe(created.id);
      expect(result.deletedAt).toEqual(fixedNow);
      expect(result.cancelledBookingsCount).toBe(2);

      const storedEvent = await eventRepository.findById(created.id);
      expect(storedEvent?.deletedAt).toEqual(fixedNow);

      const bookings = eventRepository.getBookingsForEvent(created.id);
      expect(bookings).toHaveLength(2);
      expect(
        bookings.every(
          (b) => b.status === 'CANCELLED' && b.cancelledAt?.getTime() === fixedNow.getTime(),
        ),
      ).toBe(true);
    });

    it('throws NotFoundError (404) when deleting a non-existent or already soft-deleted event', async () => {
      const { eventService } = createEventService();
      const missingId = '22222222-2222-4222-8222-222222222222';

      await expect(eventService.deleteEvent(missingId)).rejects.toThrow(NotFoundError);

      const created = await eventService.createEvent({
        code: 'EVT-DEL-2',
        name: 'Delete Twice',
        venue: 'Arena',
        category: 'SPORTS',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 40000,
        seatsAvailable: 80,
      });

      await eventService.deleteEvent(created.id);

      const secondDelete = eventService.deleteEvent(created.id);
      await expect(secondDelete).rejects.toThrow(NotFoundError);
      await expect(secondDelete).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('listEvents', () => {
    const FIXED_NOW = new Date('2026-06-01T12:00:00.000Z');

    it('returns only upcoming (startsAt > server UTC now), non-deleted events sorted by startsAt ASC', async () => {
      const { eventService, eventRepository } = createEventService(FIXED_NOW);

      await eventService.createEvent({
        code: 'PAST-1',
        name: 'Yesterday Show',
        venue: 'Hall A',
        category: 'CONCERT',
        startsAt: '2026-05-31T23:59:59.000Z',
        ticketPricePaise: 50000,
        seatsAvailable: 50,
      });
      await eventService.createEvent({
        code: 'EXACT-NOW',
        name: 'Starting Exactly Now',
        venue: 'Hall B',
        category: 'CONFERENCE',
        startsAt: FIXED_NOW.toISOString(),
        ticketPricePaise: 60000,
        seatsAvailable: 50,
      });
      const laterEvent = await eventService.createEvent({
        code: 'UP-LATER',
        name: 'Later Event',
        venue: 'Hall C',
        category: 'SPORTS',
        startsAt: '2026-06-10T18:00:00.000Z',
        ticketPricePaise: 70000,
        seatsAvailable: 100,
      });
      const soonerEvent = await eventService.createEvent({
        code: 'UP-SOONER',
        name: 'Sooner Event',
        venue: 'Hall D',
        category: 'THEATRE',
        startsAt: '2026-06-01T12:00:00.001Z',
        ticketPricePaise: 40000,
        seatsAvailable: 80,
      });
      const deletedUpcoming = await eventService.createEvent({
        code: 'UP-DELETED',
        name: 'Cancelled Show',
        venue: 'Hall E',
        category: 'CONCERT',
        startsAt: '2026-06-05T18:00:00.000Z',
        ticketPricePaise: 30000,
        seatsAvailable: 20,
      });
      await eventRepository.softDeleteWithBookings(deletedUpcoming.id, FIXED_NOW);

      const events = await eventService.listEvents({}, 'USER');

      expect(events.map((e) => e.id)).toEqual([soonerEvent.id, laterEvent.id]);
    });

    it('rejects includePast=true for USER (403) and allows it for ADMIN (ADR-004)', async () => {
      const { eventService } = createEventService(FIXED_NOW);

      const past = await eventService.createEvent({
        code: 'PAST-ADMIN',
        name: 'Past Event',
        venue: 'Hall A',
        category: 'CONFERENCE',
        startsAt: '2026-05-01T10:00:00.000Z',
        ticketPricePaise: 25000,
        seatsAvailable: 10,
      });
      const future = await eventService.createEvent({
        code: 'FUT-ADMIN',
        name: 'Future Event',
        venue: 'Hall B',
        category: 'CONCERT',
        startsAt: '2026-06-02T10:00:00.000Z',
        ticketPricePaise: 50000,
        seatsAvailable: 20,
      });

      await expect(eventService.listEvents({ includePast: 'true' }, 'USER')).rejects.toThrow(
        ForbiddenError,
      );

      const adminEvents = await eventService.listEvents({ includePast: 'true' }, 'ADMIN');
      expect(adminEvents.map((e) => e.id)).toEqual([past.id, future.id]);
    });
  });

  describe('searchEvents', () => {
    const FIXED_NOW = new Date('2026-06-01T12:00:00.000Z');

    async function seedSearchCatalog() {
      const ctx = createEventService(FIXED_NOW);
      const { eventService, eventRepository } = ctx;

      const pastRock = await eventService.createEvent({
        code: 'SRCH-PAST',
        name: 'Rock Legends Past',
        venue: 'Mumbai Arena',
        category: 'CONCERT',
        startsAt: '2026-05-20T18:00:00.000Z',
        ticketPricePaise: 50000,
        seatsAvailable: 100,
      });
      const deletedRock = await eventService.createEvent({
        code: 'SRCH-DEL',
        name: 'Rock Legends Deleted',
        venue: 'Mumbai Arena',
        category: 'CONCERT',
        startsAt: '2026-06-12T18:00:00.000Z',
        ticketPricePaise: 50000,
        seatsAvailable: 100,
      });
      await eventRepository.softDeleteWithBookings(deletedRock.id, FIXED_NOW);

      const indieRockMumbai = await eventService.createEvent({
        code: 'SRCH-1',
        name: 'Indie Rock Night',
        venue: 'Mumbai Dome',
        category: 'CONCERT',
        startsAt: '2026-06-10T18:00:00.000Z',
        ticketPricePaise: 100000,
        seatsAvailable: 100,
      });
      const techConfBengaluru = await eventService.createEvent({
        code: 'SRCH-2',
        name: 'Cloud Tech Summit',
        venue: 'Bengaluru Convention Center',
        category: 'CONFERENCE',
        startsAt: '2026-06-15T09:00:00.000Z',
        ticketPricePaise: 250000,
        seatsAvailable: 200,
      });
      const cricketMumbai = await eventService.createEvent({
        code: 'SRCH-3',
        name: 'Premier Cricket Final',
        venue: 'Wankhede Stadium Mumbai',
        category: 'SPORTS',
        startsAt: '2026-06-20T14:30:00.000Z',
        ticketPricePaise: 150000,
        seatsAvailable: 500,
      });
      const theatreDelhi = await eventService.createEvent({
        code: 'SRCH-4',
        name: 'Rocking Shakespeare',
        venue: 'Kamani Auditorium Delhi',
        category: 'THEATRE',
        startsAt: '2026-06-25T20:00:00.000Z',
        ticketPricePaise: 75000,
        seatsAvailable: 120,
      });

      return {
        ...ctx,
        pastRock,
        deletedRock,
        indieRockMumbai,
        techConfBengaluru,
        cricketMumbai,
        theatreDelhi,
      };
    }

    it('filters by name (case-insensitive partial) and excludes past and deleted events', async () => {
      const { eventService, indieRockMumbai, theatreDelhi } = await seedSearchCatalog();

      const results = await eventService.searchEvents({ name: '  rOcK ' });

      expect(results.map((e) => e.id)).toEqual([indieRockMumbai.id, theatreDelhi.id]);
    });

    it('filters by venue (case-insensitive partial)', async () => {
      const { eventService, indieRockMumbai, cricketMumbai } = await seedSearchCatalog();

      const results = await eventService.searchEvents({ venue: 'mUmBaI' });

      expect(results.map((e) => e.id)).toEqual([indieRockMumbai.id, cricketMumbai.id]);
    });

    it('filters by category (case-insensitive exact match)', async () => {
      const { eventService, techConfBengaluru } = await seedSearchCatalog();

      const results = await eventService.searchEvents({ category: '  conference ' });

      expect(results.map((e) => e.id)).toEqual([techConfBengaluru.id]);
    });

    it('filters by inclusive UTC date range (normalizing date-only to end-of-day) and keeps past events excluded', async () => {
      const { eventService, indieRockMumbai, techConfBengaluru } = await seedSearchCatalog();

      const results = await eventService.searchEvents({
        from: '2026-05-01',
        to: '2026-06-15',
      });

      expect(results.map((e) => e.id)).toEqual([indieRockMumbai.id, techConfBengaluru.id]);
    });

    it('filters by inclusive price range in paise', async () => {
      const { eventService, indieRockMumbai, cricketMumbai } = await seedSearchCatalog();

      const results = await eventService.searchEvents({
        minPrice: '100000',
        maxPrice: '150000',
      });

      expect(results.map((e) => e.id)).toEqual([indieRockMumbai.id, cricketMumbai.id]);
    });

    it('combines multiple filters with logical AND', async () => {
      const { eventService, indieRockMumbai, cricketMumbai } = await seedSearchCatalog();

      const byVenueAndPrice = await eventService.searchEvents({
        venue: 'mumbai',
        minPrice: '120000',
        maxPrice: '200000',
      });
      expect(byVenueAndPrice.map((e) => e.id)).toEqual([cricketMumbai.id]);

      const byNameCategoryAndDate = await eventService.searchEvents({
        name: 'rock',
        category: 'concert',
        from: '2026-06-01',
        to: '2026-06-15',
      });
      expect(byNameCategoryAndDate.map((e) => e.id)).toEqual([indieRockMumbai.id]);
    });

    it.each([
      {
        caseName: 'minPrice greater than maxPrice',
        query: { minPrice: '200000', maxPrice: '100000' },
      },
      {
        caseName: 'from date after to date',
        query: { from: '2026-06-20', to: '2026-06-10' },
      },
      {
        caseName: 'malformed from date',
        query: { from: 'not-a-date' },
      },
      {
        caseName: 'numeric string from date',
        query: { from: '12345' },
      },
      {
        caseName: 'impossible calendar date',
        query: { to: '2026-02-30' },
      },
      {
        caseName: 'negative minPrice',
        query: { minPrice: '-50' },
      },
      {
        caseName: 'minPrice exceeding INT4 max',
        query: { minPrice: '3000000000' },
      },
      {
        caseName: 'decimal maxPrice',
        query: { maxPrice: '99.5' },
      },
      {
        caseName: 'non-numeric minPrice',
        query: { minPrice: 'abc' },
      },
      {
        caseName: 'unsupported category',
        query: { category: 'WORKSHOP' },
      },
    ])('throws ValidationError (400) for $caseName', async ({ query }) => {
      const { eventService } = await seedSearchCatalog();

      const promise = eventService.searchEvents(query);

      await expect(promise).rejects.toThrow(ValidationError);
      await expect(promise).rejects.toMatchObject({ statusCode: 400 });
    });
  });

  describe('addSeats', () => {
    it.each([
      { caseName: '0 seats', body: { seats: 0 } },
      { caseName: 'negative seats (-5)', body: { seats: -5 } },
      { caseName: 'decimal seats (2.5)', body: { seats: 2.5 } },
      { caseName: 'string seats ("5")', body: { seats: '5' } },
      { caseName: 'null seats', body: { seats: null } },
      { caseName: 'missing seats field', body: {} },
    ])(
      'rejects $caseName with ValidationError (400) and leaves seatsAvailable unchanged',
      async ({ body }) => {
        const { eventService, eventRepository } = createEventService();
        const created = await eventService.createEvent({
          code: 'ADD-SEATS-VAL',
          name: 'Seats Validation Show',
          venue: 'Main Hall',
          category: 'CONCERT',
          startsAt: FUTURE_DATE_ISO,
          ticketPricePaise: 50000,
          seatsAvailable: 20,
        });

        const promise = eventService.addSeats(created.id, body);
        await expect(promise).rejects.toThrow(ValidationError);
        await expect(promise).rejects.toMatchObject({ statusCode: 400 });

        const after = await eventRepository.findById(created.id);
        expect(after?.seatsAvailable).toBe(20);
      },
    );

    it('rejects invalid event UUID with ValidationError (400)', async () => {
      const { eventService } = createEventService();
      const promise = eventService.addSeats('not-a-uuid', { seats: 10 });
      await expect(promise).rejects.toThrow(ValidationError);
      await expect(promise).rejects.toMatchObject({ statusCode: 400 });
    });

    it('rejects missing or soft-deleted event with NotFoundError (404)', async () => {
      const { eventService } = createEventService();
      await expect(
        eventService.addSeats('99999999-9999-4999-8999-999999999999', { seats: 5 }),
      ).rejects.toThrow(NotFoundError);

      const created = await eventService.createEvent({
        code: 'ADD-SEATS-DEL',
        name: 'Deleted Show',
        venue: 'Hall',
        category: 'THEATRE',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 40000,
        seatsAvailable: 10,
      });
      await eventService.deleteEvent(created.id);

      await expect(eventService.addSeats(created.id, { seats: 5 })).rejects.toThrow(NotFoundError);
    });

    it('rejects integer overflow when seatsAvailable + seats exceeds MAX_PG_INT', async () => {
      const { eventService, eventRepository } = createEventService();
      const created = await eventService.createEvent({
        code: 'ADD-SEATS-MAX',
        name: 'Capacity Overflow Check',
        venue: 'Mega Dome',
        category: 'SPORTS',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 80000,
        seatsAvailable: MAX_PG_INT - 5,
      });

      const promise = eventService.addSeats(created.id, { seats: 10 });
      await expect(promise).rejects.toThrow(ValidationError);
      await expect(promise).rejects.toMatchObject({ statusCode: 400 });

      const after = await eventRepository.findById(created.id);
      expect(after?.seatsAvailable).toBe(MAX_PG_INT - 5);
    });

    it('increases seatsAvailable by n and returns the updated event', async () => {
      const { eventService } = createEventService();
      const created = await eventService.createEvent({
        code: 'ADD-SEATS-OK',
        name: 'Expanding Concert',
        venue: 'Arena',
        category: 'CONCERT',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 60000,
        seatsAvailable: 0,
      });

      const firstAdd = await eventService.addSeats(created.id, { seats: 25 });
      expect(firstAdd.seatsAvailable).toBe(25);

      const secondAdd = await eventService.addSeats(created.id, { seats: 10 });
      expect(secondAdd.seatsAvailable).toBe(35);
    });
  });

  describe('boundary and ADR-004 rescheduling rules', () => {
    it('enforces exact max character bounds for code (64/65), name (200/201), venue (200/201), and permits free 0-paise events', async () => {
      const { eventService } = createEventService();

      const maxOk = await eventService.createEvent({
        code: 'C'.repeat(64),
        name: 'N'.repeat(200),
        venue: 'V'.repeat(200),
        category: 'CONFERENCE',
        startsAt: FUTURE_DATE_ISO,
        ticketPricePaise: 0,
        seatsAvailable: 10,
      });
      expect(maxOk.ticketPricePaise).toBe(0);

      await expect(
        eventService.createEvent({
          code: 'C'.repeat(65),
          name: 'Over Code',
          venue: 'Hall',
          category: 'CONCERT',
          startsAt: FUTURE_DATE_ISO,
          ticketPricePaise: 100,
          seatsAvailable: 5,
        }),
      ).rejects.toThrow(ValidationError);

      await expect(
        eventService.createEvent({
          code: 'OVER-NAME',
          name: 'N'.repeat(201),
          venue: 'Hall',
          category: 'CONCERT',
          startsAt: FUTURE_DATE_ISO,
          ticketPricePaise: 100,
          seatsAvailable: 5,
        }),
      ).rejects.toThrow(ValidationError);

      await expect(
        eventService.createEvent({
          code: 'OVER-VENUE',
          name: 'Valid Name',
          venue: 'V'.repeat(201),
          category: 'CONCERT',
          startsAt: FUTURE_DATE_ISO,
          ticketPricePaise: 100,
          seatsAvailable: 5,
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects strict unknown fields on update and restores rescheduled past events into upcoming listings (ADR-004)', async () => {
      const fixedNow = new Date('2026-06-15T12:00:00.000Z');
      const { eventService } = createEventService(fixedNow);

      const pastEvent = await eventService.createEvent({
        code: 'RESCHED-1',
        name: 'Delayed Show',
        venue: 'City Hall',
        category: 'THEATRE',
        startsAt: '2026-06-14T12:00:00.000Z',
        ticketPricePaise: 50000,
        seatsAvailable: 20,
      });

      expect(await eventService.listEvents({}, 'USER')).toHaveLength(0);

      await expect(
        eventService.updateEvent(pastEvent.id, {
          code: 'RESCHED-1',
          name: 'Delayed Show',
          venue: 'City Hall',
          category: 'THEATRE',
          startsAt: FUTURE_DATE_ISO,
          ticketPricePaise: 50000,
          unexpectedField: 'nope',
        } as unknown as Parameters<typeof eventService.updateEvent>[1]),
      ).rejects.toThrow(ValidationError);

      const updated = await eventService.updateEvent(pastEvent.id, {
        code: 'RESCHED-1',
        name: 'Rescheduled Show',
        venue: 'City Hall',
        category: 'THEATRE',
        startsAt: '2026-06-20T12:00:00.000Z',
        ticketPricePaise: 50000,
      });

      expect(updated.name).toBe('Rescheduled Show');
      const upcoming = await eventService.listEvents({}, 'USER');
      expect(upcoming).toHaveLength(1);
      expect(upcoming[0]?.id).toBe(pastEvent.id);
    });
  });
});
