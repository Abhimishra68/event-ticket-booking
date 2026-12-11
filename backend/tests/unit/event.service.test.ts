import { ConflictError, ValidationError } from '../../src/errors/app-error';
import { EventService } from '../../src/services/event.service';
import { InMemoryEventRepository } from '../fakes/in-memory-event.repository';

function createEventService() {
  const eventRepository = new InMemoryEventRepository();
  const eventService = new EventService(eventRepository);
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
        caseName: 'negative ticketPricePaise',
        overrides: { ticketPricePaise: -100 },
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
});
