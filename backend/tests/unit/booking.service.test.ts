import { ConflictError, ValidationError } from '../../src/errors/app-error';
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
  });
});
