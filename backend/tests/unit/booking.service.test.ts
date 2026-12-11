import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../src/errors/app-error';
import { BookingService } from '../../src/services/booking.service';
import { EventService } from '../../src/services/event.service';
import { InMemoryBookingRepository } from '../fakes/in-memory-booking.repository';
import { InMemoryEventRepository } from '../fakes/in-memory-event.repository';

const FIXED_NOW = new Date('2026-06-01T12:00:00.000Z');
const USER_ID = '11111111-1111-4111-8111-111111111111';

function createBookingTestContext(now: Date = FIXED_NOW) {
  const eventRepository = new InMemoryEventRepository();
  const bookingRepository = new InMemoryBookingRepository(eventRepository);
  const eventService = new EventService(eventRepository, () => now);
  const bookingService = new BookingService(bookingRepository, () => now);
  return { eventRepository, bookingRepository, eventService, bookingService };
}

describe('BookingService', () => {
  describe('bookTickets', () => {
    it.each([
      { caseName: '0 tickets', body: { tickets: 0 } },
      { caseName: 'negative tickets (-1)', body: { tickets: -1 } },
      { caseName: 'decimal tickets (2.5)', body: { tickets: 2.5 } },
      { caseName: 'string tickets ("abc")', body: { tickets: 'abc' } },
      { caseName: 'null tickets', body: { tickets: null } },
      { caseName: 'missing tickets field', body: {} },
    ])(
      'rejects $caseName with ValidationError (400) and leaves seatsAvailable unchanged',
      async ({ body }) => {
        const { bookingService, eventService, eventRepository } = createBookingTestContext();
        const event = await eventService.createEvent({
          code: 'BKG-EVT-1',
          name: 'Concert Night',
          venue: 'Arena',
          category: 'CONCERT',
          startsAt: '2026-06-10T18:00:00.000Z',
          ticketPricePaise: 50000,
          seatsAvailable: 10,
        });

        const promise = bookingService.bookTickets(USER_ID, event.id, body);

        await expect(promise).rejects.toThrow(ValidationError);
        await expect(promise).rejects.toMatchObject({ statusCode: 400 });

        const after = await eventRepository.findById(event.id);
        expect(after?.seatsAvailable).toBe(10);
      },
    );

    it('creates a CONFIRMED booking with unitPrice, totalPrice, bookedAt and deducts seats by n', async () => {
      const { bookingService, eventService, eventRepository } = createBookingTestContext();
      const event = await eventService.createEvent({
        code: 'BKG-EVT-OK',
        name: 'Summer Jazz',
        venue: 'Jazz Hall',
        category: 'CONCERT',
        startsAt: '2026-06-10T18:00:00.000Z',
        ticketPricePaise: 50000,
        seatsAvailable: 10,
      });

      const booking = await bookingService.bookTickets(USER_ID, event.id, { tickets: 3 });

      expect(booking).toEqual({
        id: expect.any(String),
        userId: USER_ID,
        eventId: event.id,
        tickets: 3,
        unitPricePaise: 50000,
        totalPricePaise: 150000,
        status: 'CONFIRMED',
        bookedAt: FIXED_NOW,
        cancelledAt: null,
      });

      const updatedEvent = await eventRepository.findById(event.id);
      expect(updatedEvent?.seatsAvailable).toBe(7);
    });

    it('TC56/TC57 – ignores client-supplied booking price overrides and safely rejects extreme quantities', async () => {
      const { bookingService, eventService, eventRepository } = createBookingTestContext();
      const event = await eventService.createEvent({
        code: 'BKG-TRUST-PRICE',
        name: 'Trusted Price Concert',
        venue: 'Arena',
        category: 'CONCERT',
        startsAt: '2026-06-10T18:00:00.000Z',
        ticketPricePaise: 50000,
        seatsAvailable: 10,
      });

      const booking = await bookingService.bookTickets(USER_ID, event.id, {
        tickets: 2,
        unitPricePaise: 100,
        totalPricePaise: 200,
        ticketPricePaise: 100,
      });

      expect(booking.unitPricePaise).toBe(50000);
      expect(booking.totalPricePaise).toBe(100000);

      await expect(
        bookingService.bookTickets(USER_ID, event.id, { tickets: 999999999999 }),
      ).rejects.toThrow(ValidationError);

      expect((await eventRepository.findById(event.id))?.seatsAvailable).toBe(8);
    });

    it('rejects with ConflictError (409) when tickets exceed seatsAvailable and leaves seats unchanged', async () => {
      const { bookingService, eventService, eventRepository } = createBookingTestContext();
      const event = await eventService.createEvent({
        code: 'BKG-EVT-LOW',
        name: 'Limited Show',
        venue: 'Club',
        category: 'THEATRE',
        startsAt: '2026-06-10T18:00:00.000Z',
        ticketPricePaise: 30000,
        seatsAvailable: 5,
      });

      const overPromise = bookingService.bookTickets(USER_ID, event.id, { tickets: 6 });

      await expect(overPromise).rejects.toThrow(ConflictError);
      await expect(overPromise).rejects.toMatchObject({ statusCode: 409 });

      const afterOver = await eventRepository.findById(event.id);
      expect(afterOver?.seatsAvailable).toBe(5);

      const soldOutEvent = await eventService.createEvent({
        code: 'BKG-EVT-ZERO',
        name: 'Sold Out Show',
        venue: 'Club',
        category: 'THEATRE',
        startsAt: '2026-06-10T18:00:00.000Z',
        ticketPricePaise: 30000,
        seatsAvailable: 0,
      });

      const soldOutPromise = bookingService.bookTickets(USER_ID, soldOutEvent.id, { tickets: 1 });
      await expect(soldOutPromise).rejects.toThrow(ConflictError);

      const afterZero = await eventRepository.findById(soldOutEvent.id);
      expect(afterZero?.seatsAvailable).toBe(0);
    });

    it('rejects booking an event in the past or starting at exact server UTC now with 409 and leaves seats unchanged', async () => {
      const { bookingService, eventService, eventRepository } = createBookingTestContext();

      const pastEvent = await eventService.createEvent({
        code: 'BKG-PAST',
        name: 'Past Event',
        venue: 'Hall',
        category: 'CONFERENCE',
        startsAt: '2026-06-01T11:59:59.000Z',
        ticketPricePaise: 25000,
        seatsAvailable: 20,
      });

      const boundaryEvent = await eventService.createEvent({
        code: 'BKG-BOUNDARY',
        name: 'Starting Now',
        venue: 'Hall',
        category: 'CONFERENCE',
        startsAt: FIXED_NOW.toISOString(),
        ticketPricePaise: 25000,
        seatsAvailable: 20,
      });

      await expect(
        bookingService.bookTickets(USER_ID, pastEvent.id, { tickets: 2 }),
      ).rejects.toThrow(ConflictError);
      await expect(
        bookingService.bookTickets(USER_ID, boundaryEvent.id, { tickets: 2 }),
      ).rejects.toThrow(ConflictError);

      expect((await eventRepository.findById(pastEvent.id))?.seatsAvailable).toBe(20);
      expect((await eventRepository.findById(boundaryEvent.id))?.seatsAvailable).toBe(20);
    });

    it('rejects booking a soft-deleted or non-existent event with NotFoundError (404)', async () => {
      const { bookingService, eventService, eventRepository } = createBookingTestContext();

      const deletedEvent = await eventService.createEvent({
        code: 'BKG-DELETED',
        name: 'Deleted Event',
        venue: 'Hall',
        category: 'SPORTS',
        startsAt: '2026-06-10T18:00:00.000Z',
        ticketPricePaise: 40000,
        seatsAvailable: 15,
      });
      await eventService.deleteEvent(deletedEvent.id);

      await expect(
        bookingService.bookTickets(USER_ID, deletedEvent.id, { tickets: 1 }),
      ).rejects.toThrow(NotFoundError);
      expect((await eventRepository.findById(deletedEvent.id))?.seatsAvailable).toBe(15);

      await expect(
        bookingService.bookTickets(USER_ID, '99999999-9999-4999-8999-999999999999', {
          tickets: 1,
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it('keeps original unitPrice and totalPrice on historical bookings when event price is updated later', async () => {
      const { bookingService, bookingRepository, eventService } = createBookingTestContext();
      const event = await eventService.createEvent({
        code: 'BKG-PRICE-SNAP',
        name: 'Dynamic Price Concert',
        venue: 'Arena',
        category: 'CONCERT',
        startsAt: '2026-06-15T18:00:00.000Z',
        ticketPricePaise: 40000,
        seatsAvailable: 50,
      });

      const firstBooking = await bookingService.bookTickets(USER_ID, event.id, { tickets: 2 });
      expect(firstBooking.unitPricePaise).toBe(40000);
      expect(firstBooking.totalPricePaise).toBe(80000);

      await eventService.updateEvent(event.id, {
        code: 'BKG-PRICE-SNAP',
        name: 'Dynamic Price Concert',
        venue: 'Arena',
        category: 'CONCERT',
        startsAt: '2026-06-15T18:00:00.000Z',
        ticketPricePaise: 90000,
      });

      const historical = await bookingRepository.findById(firstBooking.id);
      expect(historical?.unitPricePaise).toBe(40000);
      expect(historical?.totalPricePaise).toBe(80000);

      const secondBooking = await bookingService.bookTickets(USER_ID, event.id, { tickets: 1 });
      expect(secondBooking.unitPricePaise).toBe(90000);
      expect(secondBooking.totalPricePaise).toBe(90000);
    });

    it('TC53/TC59 – deduplicates retries with identical Idempotency-Key and rejects reused key for different payload', async () => {
      const { bookingService, eventService, eventRepository } = createBookingTestContext();
      const event = await eventService.createEvent({
        code: 'BKG-IDEMP-UNIT',
        name: 'Idempotent Concert',
        venue: 'Arena',
        category: 'CONCERT',
        startsAt: '2026-06-15T18:00:00.000Z',
        ticketPricePaise: 50000,
        seatsAvailable: 10,
      });

      const first = await bookingService.bookTickets(
        USER_ID,
        event.id,
        { tickets: 2 },
        'idem-unit-key-1',
      );
      const retry = await bookingService.bookTickets(
        USER_ID,
        event.id,
        { tickets: 2 },
        '  idem-unit-key-1 ',
      );

      expect(retry.id).toBe(first.id);
      expect(retry.totalPricePaise).toBe(100000);
      expect((await eventRepository.findById(event.id))?.seatsAvailable).toBe(8);

      await expect(
        bookingService.bookTickets(USER_ID, event.id, { tickets: 3 }, 'idem-unit-key-1'),
      ).rejects.toThrow(ConflictError);
      expect((await eventRepository.findById(event.id))?.seatsAvailable).toBe(8);

      await expect(
        bookingService.bookTickets(USER_ID, event.id, { tickets: 1 }, '   '),
      ).rejects.toThrow(ValidationError);
    });
  });

  describe('listMyBookings', () => {
    it('returns only the logged-in user bookings with event details ordered newest bookedAt first', async () => {
      let currentNow = new Date('2026-06-01T12:00:00.000Z');
      const eventRepository = new InMemoryEventRepository();
      const bookingRepository = new InMemoryBookingRepository(eventRepository);
      const eventService = new EventService(eventRepository, () => currentNow);
      const bookingService = new BookingService(bookingRepository, () => currentNow);

      const otherUserId = '22222222-2222-4222-8222-222222222222';

      const eventOne = await eventService.createEvent({
        code: 'MY-EVT-1',
        name: 'First Concert',
        venue: 'Hall A',
        category: 'CONCERT',
        startsAt: '2026-06-20T18:00:00.000Z',
        ticketPricePaise: 50000,
        seatsAvailable: 20,
      });

      const eventTwo = await eventService.createEvent({
        code: 'MY-EVT-2',
        name: 'Second Conference',
        venue: 'Hall B',
        category: 'CONFERENCE',
        startsAt: '2026-06-22T10:00:00.000Z',
        ticketPricePaise: 75000,
        seatsAvailable: 30,
      });

      const firstBooking = await bookingService.bookTickets(USER_ID, eventOne.id, { tickets: 2 });

      currentNow = new Date('2026-06-01T13:00:00.000Z');
      await bookingService.bookTickets(otherUserId, eventTwo.id, { tickets: 1 });

      currentNow = new Date('2026-06-01T14:00:00.000Z');
      const secondBooking = await bookingService.bookTickets(USER_ID, eventTwo.id, { tickets: 3 });

      const mine = await bookingService.listMyBookings(USER_ID);

      expect(mine).toHaveLength(2);
      expect(mine[0]).toMatchObject({
        id: secondBooking.id,
        userId: USER_ID,
        eventId: eventTwo.id,
        tickets: 3,
        event: {
          id: eventTwo.id,
          code: 'MY-EVT-2',
          name: 'Second Conference',
          venue: 'Hall B',
          category: 'CONFERENCE',
          startsAt: eventTwo.startsAt,
          deletedAt: null,
        },
      });
      expect(mine[1]).toMatchObject({
        id: firstBooking.id,
        userId: USER_ID,
        eventId: eventOne.id,
        tickets: 2,
        event: {
          id: eventOne.id,
          code: 'MY-EVT-1',
          name: 'First Concert',
          venue: 'Hall A',
          category: 'CONCERT',
          startsAt: eventOne.startsAt,
          deletedAt: null,
        },
      });
    });

    it('returns an empty array when the user has no bookings', async () => {
      const { bookingService } = createBookingTestContext();
      const mine = await bookingService.listMyBookings(USER_ID);
      expect(mine).toEqual([]);
    });
  });

  describe('cancelBooking', () => {
    it('rejects an invalid booking UUID with ValidationError (400)', async () => {
      const { bookingService } = createBookingTestContext();
      const promise = bookingService.cancelBooking(USER_ID, 'not-a-uuid');
      await expect(promise).rejects.toThrow(ValidationError);
      await expect(promise).rejects.toMatchObject({ statusCode: 400 });
    });

    it('rejects an unknown booking UUID with NotFoundError (404)', async () => {
      const { bookingService } = createBookingTestContext();
      const promise = bookingService.cancelBooking(USER_ID, '99999999-9999-4999-8999-999999999999');
      await expect(promise).rejects.toThrow(NotFoundError);
      await expect(promise).rejects.toMatchObject({ statusCode: 404 });
    });

    it('rejects non-owner cancellation with ForbiddenError (403) leaving booking and seats unchanged', async () => {
      const { bookingService, bookingRepository, eventService, eventRepository } =
        createBookingTestContext();
      const otherUserId = '22222222-2222-4222-8222-222222222222';
      const event = await eventService.createEvent({
        code: 'CANCEL-OWNER',
        name: 'Owner Check Concert',
        venue: 'Arena',
        category: 'CONCERT',
        startsAt: '2026-06-15T18:00:00.000Z',
        ticketPricePaise: 50000,
        seatsAvailable: 10,
      });

      const booking = await bookingService.bookTickets(USER_ID, event.id, { tickets: 3 });

      const promise = bookingService.cancelBooking(otherUserId, booking.id);
      await expect(promise).rejects.toThrow(ForbiddenError);
      await expect(promise).rejects.toMatchObject({ statusCode: 403 });

      expect((await bookingRepository.findById(booking.id))?.status).toBe('CONFIRMED');
      expect((await eventRepository.findById(event.id))?.seatsAvailable).toBe(7);
    });

    it('rejects cancellation after event has started (409) leaving booking CONFIRMED and seats unchanged', async () => {
      let currentNow = new Date('2026-06-01T12:00:00.000Z');
      const eventRepository = new InMemoryEventRepository();
      const bookingRepository = new InMemoryBookingRepository(eventRepository);
      const eventService = new EventService(eventRepository, () => currentNow);
      const bookingService = new BookingService(bookingRepository, () => currentNow);

      const event = await eventService.createEvent({
        code: 'CANCEL-PAST',
        name: 'Started Event',
        venue: 'Club',
        category: 'CONFERENCE',
        startsAt: '2026-06-02T12:00:00.000Z',
        ticketPricePaise: 40000,
        seatsAvailable: 10,
      });

      const booking = await bookingService.bookTickets(USER_ID, event.id, { tickets: 2 });

      currentNow = new Date('2026-06-02T12:00:00.000Z');
      const promise = bookingService.cancelBooking(USER_ID, booking.id);
      await expect(promise).rejects.toThrow(ConflictError);
      await expect(promise).rejects.toMatchObject({ statusCode: 409 });

      expect((await bookingRepository.findById(booking.id))?.status).toBe('CONFIRMED');
      expect((await eventRepository.findById(event.id))?.seatsAvailable).toBe(8);
    });

    it('cancels booking for owner before start, returns tickets, and rejects double cancel (409)', async () => {
      let currentNow = new Date('2026-06-01T12:00:00.000Z');
      const eventRepository = new InMemoryEventRepository();
      const bookingRepository = new InMemoryBookingRepository(eventRepository);
      const eventService = new EventService(eventRepository, () => currentNow);
      const bookingService = new BookingService(bookingRepository, () => currentNow);

      const event = await eventService.createEvent({
        code: 'CANCEL-OK',
        name: 'Cancellable Concert',
        venue: 'Symphony Hall',
        category: 'THEATRE',
        startsAt: '2026-06-15T18:00:00.000Z',
        ticketPricePaise: 60000,
        seatsAvailable: 10,
      });

      const booking = await bookingService.bookTickets(USER_ID, event.id, { tickets: 4 });
      expect((await eventRepository.findById(event.id))?.seatsAvailable).toBe(6);

      const cancelTime = new Date('2026-06-05T09:00:00.000Z');
      currentNow = cancelTime;

      const cancelled = await bookingService.cancelBooking(USER_ID, booking.id);
      expect(cancelled).toMatchObject({
        id: booking.id,
        status: 'CANCELLED',
        cancelledAt: cancelTime,
        tickets: 4,
      });
      expect((await eventRepository.findById(event.id))?.seatsAvailable).toBe(10);

      const secondPromise = bookingService.cancelBooking(USER_ID, booking.id);
      await expect(secondPromise).rejects.toThrow(ConflictError);
      await expect(secondPromise).rejects.toMatchObject({ statusCode: 409 });
      expect((await eventRepository.findById(event.id))?.seatsAvailable).toBe(10);
    });
  });
});
