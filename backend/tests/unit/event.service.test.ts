import { ConflictError, NotFoundError, ValidationError } from '../../src/errors/app-error';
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
      const { eventService, eventRepository } = createEventService();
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
      expect(result.deletedAt).toBeInstanceOf(Date);
      expect(result.cancelledBookingsCount).toBe(2);

      const storedEvent = await eventRepository.findById(created.id);
      expect(storedEvent?.deletedAt).toEqual(result.deletedAt);

      const bookings = eventRepository.getBookingsForEvent(created.id);
      expect(bookings).toHaveLength(2);
      expect(bookings.every((b) => b.status === 'CANCELLED' && b.cancelledAt !== null)).toBe(true);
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
});
