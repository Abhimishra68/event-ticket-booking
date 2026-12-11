import { Calendar, MapPin, Pencil, Plus, Ticket, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError, apiClient } from '../api/client';
import { ALLOWED_CATEGORIES, type EventCategory, type EventDto } from '../types/api';
import {
  dateTimeLocalToUtcIso,
  formatEventDateTime,
  formatInr,
  isEventStarted,
  paiseToRupeesInput,
  rupeesToPaise,
  toDateTimeLocalValue,
} from '../utils/format';

const MAX_PG_INT = 2_147_483_647;

interface EventFormState {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAtLocal: string;
  priceRupees: string;
  seatsAvailable: string;
}

function emptyEventForm(): EventFormState {
  return {
    code: '',
    name: '',
    venue: '',
    category: 'CONCERT',
    startsAtLocal: '',
    priceRupees: '',
    seatsAvailable: '',
  };
}

function sortByStartsAtAsc(list: EventDto[]): EventDto[] {
  return [...list].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
}

export function AdminDashboardPage() {
  const [events, setEvents] = useState<EventDto[]>([]);
  const [includePast, setIncludePast] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventDto | null>(null);
  const [formState, setFormState] = useState<EventFormState>(emptyEventForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSavingForm, setIsSavingForm] = useState(false);

  const [addSeatsEvent, setAddSeatsEvent] = useState<EventDto | null>(null);
  const [addSeatsText, setAddSeatsText] = useState('10');
  const [addSeatsError, setAddSeatsError] = useState<string | null>(null);
  const [isAddingSeats, setIsAddingSeats] = useState(false);

  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadEvents = useCallback(async (withPast: boolean) => {
    setIsLoading(true);
    setPageError(null);
    try {
      const data = await apiClient.listEvents({ includePast: withPast });
      setEvents(sortByStartsAtAsc(data));
    } catch (err) {
      if (err instanceof ApiError) {
        setPageError(err.message);
      } else {
        setPageError('Failed to load events for administration');
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadEvents(includePast);
  }, [includePast, loadEvents]);

  const openCreateModal = () => {
    setEditingEvent(null);
    setFormState(emptyEventForm());
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditModal = (event: EventDto) => {
    const normalizedCategory = ALLOWED_CATEGORIES.includes(event.category as EventCategory)
      ? (event.category as EventCategory)
      : 'CONCERT';

    setEditingEvent(event);
    setFormState({
      code: event.code,
      name: event.name,
      venue: event.venue,
      category: normalizedCategory,
      startsAtLocal: toDateTimeLocalValue(event.startsAt),
      priceRupees: paiseToRupeesInput(event.ticketPricePaise),
      seatsAvailable: String(event.seatsAvailable),
    });
    setFormError(null);
    setIsFormOpen(true);
  };

  const closeFormModal = () => {
    setIsFormOpen(false);
    setEditingEvent(null);
    setFormError(null);
  };

  const handleSaveEvent = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    setStatusMessage(null);

    const code = formState.code.trim().toUpperCase();
    const name = formState.name.trim();
    const venue = formState.venue.trim();
    const startsAtIso = dateTimeLocalToUtcIso(formState.startsAtLocal);
    const ticketPricePaise = rupeesToPaise(formState.priceRupees);

    if (!code || code.length > 64) {
      setFormError('Event code is required (max 64 characters)');
      return;
    }
    if (!name || name.length > 200) {
      setFormError('Event name is required (max 200 characters)');
      return;
    }
    if (!venue || venue.length > 200) {
      setFormError('Venue is required (max 200 characters)');
      return;
    }
    if (!startsAtIso) {
      setFormError('Please provide a valid date and time');
      return;
    }
    if (ticketPricePaise === null) {
      setFormError('Please enter a valid ticket price in rupees (e.g. 499 or 499.50)');
      return;
    }

    if (editingEvent) {
      setIsSavingForm(true);
      try {
        const updated = await apiClient.updateEvent(editingEvent.id, {
          code,
          name,
          venue,
          category: formState.category,
          startsAt: startsAtIso,
          ticketPricePaise,
        });
        setEvents((prev) =>
          sortByStartsAtAsc(prev.map((item) => (item.id === updated.id ? updated : item))),
        );
        setStatusMessage(`Updated "${updated.name}".`);
        closeFormModal();
      } catch (err) {
        if (err instanceof ApiError) {
          setFormError(err.message);
        } else {
          setFormError('Could not update event. Please try again.');
        }
      } finally {
        setIsSavingForm(false);
      }
      return;
    }

    const trimmedSeats = formState.seatsAvailable.trim();
    const parsedSeats = /^\d+$/.test(trimmedSeats) ? Number(trimmedSeats) : NaN;
    if (!Number.isInteger(parsedSeats) || parsedSeats < 0 || parsedSeats > MAX_PG_INT) {
      setFormError('Seats available must be a whole number 0 or greater');
      return;
    }

    setIsSavingForm(true);
    try {
      const created = await apiClient.createEvent({
        code,
        name,
        venue,
        category: formState.category,
        startsAt: startsAtIso,
        ticketPricePaise,
        seatsAvailable: parsedSeats,
      });
      setEvents((prev) => sortByStartsAtAsc([...prev, created]));
      setStatusMessage(`Created "${created.name}".`);
      closeFormModal();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError('Could not create event. Please try again.');
      }
    } finally {
      setIsSavingForm(false);
    }
  };

  const openAddSeatsModal = (event: EventDto) => {
    setAddSeatsEvent(event);
    setAddSeatsText('10');
    setAddSeatsError(null);
  };

  const handleConfirmAddSeats = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!addSeatsEvent) {
      return;
    }

    setAddSeatsError(null);
    setStatusMessage(null);

    const trimmed = addSeatsText.trim();
    const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_PG_INT) {
      setAddSeatsError('Seats to add must be a whole number at least 1');
      return;
    }

    setIsAddingSeats(true);
    try {
      const updated = await apiClient.addSeats(addSeatsEvent.id, parsed);
      setEvents((prev) =>
        sortByStartsAtAsc(prev.map((item) => (item.id === updated.id ? updated : item))),
      );
      setStatusMessage(`Added ${parsed} seat${parsed === 1 ? '' : 's'} to "${updated.name}".`);
      setAddSeatsEvent(null);
    } catch (err) {
      if (err instanceof ApiError) {
        setAddSeatsError(err.message);
      } else {
        setAddSeatsError('Could not add seats. Please try again.');
      }
    } finally {
      setIsAddingSeats(false);
    }
  };

  const handleDeleteEvent = async (event: EventDto) => {
    setPageError(null);
    setStatusMessage(null);
    setDeletingId(event.id);

    try {
      const res = await apiClient.deleteEvent(event.id);
      setEvents((prev) => prev.filter((item) => item.id !== event.id));
      const count = res.cancelledBookingsCount;
      setStatusMessage(
        `Deleted "${event.name}" and cancelled ${count} confirmed booking${count === 1 ? '' : 's'}.`,
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setPageError(err.message);
      } else {
        setPageError('Could not delete event. Please try again.');
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Admin Event Management</h1>
          <p className="mt-1 text-sm text-slate-600">
            Create events, update pricing or schedules, replenish seats, or cancel listings
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
            <input
              type="checkbox"
              checked={includePast}
              onChange={(e) => setIncludePast(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Include Past Events
          </label>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create Event
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
        >
          {statusMessage}
        </div>
      )}

      {pageError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {pageError}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }, (_, idx) => (
            <div
              key={idx}
              className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            />
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="text-base font-medium text-slate-700">No events found for this view.</p>
          <p className="mt-1 text-sm text-slate-500">
            Create a new event or toggle &ldquo;Include Past Events&rdquo; to inspect older events.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {events.map((event) => {
            const past = isEventStarted(event.startsAt);
            const soldOut = event.seatsAvailable <= 0;

            return (
              <article
                key={event.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                        {event.category}
                      </span>
                      <span className="font-mono text-xs font-medium text-slate-500">
                        {event.code}
                      </span>
                      {past && (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                          Past
                        </span>
                      )}
                      {soldOut && (
                        <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
                          Sold Out
                        </span>
                      )}
                    </div>

                    <h2 className="text-lg font-bold text-slate-900">{event.name}</h2>

                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        {event.venue}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        {formatEventDateTime(event.startsAt)}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Ticket className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        <span className="font-medium text-slate-800">
                          {event.seatsAvailable}
                        </span>{' '}
                        seats available
                      </span>
                      <span className="font-semibold text-slate-900">
                        {formatInr(event.ticketPricePaise)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 lg:border-t-0 lg:pt-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(event)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => openAddSeatsModal(event)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-100"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Add Seats
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === event.id}
                      onClick={() => void handleDeleteEvent(event)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      {deletingId === event.id ? 'Deleting...' : 'Delete'}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {isFormOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-event-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="admin-event-modal-title" className="text-xl font-bold text-slate-900">
                  {editingEvent ? 'Edit Event' : 'Create Event'}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {editingEvent
                    ? 'Update metadata, date, or ticket price (existing bookings keep original totals)'
                    : 'Fill in all required details to publish a new event'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeFormModal}
                aria-label="Close event form"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700"
              >
                {formError}
              </div>
            )}

            <form noValidate onSubmit={handleSaveEvent} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="admin-code" className="block text-sm font-medium text-slate-700">
                    Event Code
                  </label>
                  <input
                    id="admin-code"
                    type="text"
                    value={formState.code}
                    onChange={(e) => setFormState((prev) => ({ ...prev, code: e.target.value }))}
                    placeholder="CONCERT-2027"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-category"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Category
                  </label>
                  <select
                    id="admin-category"
                    value={formState.category}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        category: e.target.value as EventCategory,
                      }))
                    }
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {ALLOWED_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="admin-name" className="block text-sm font-medium text-slate-700">
                  Event Name
                </label>
                <input
                  id="admin-name"
                  type="text"
                  value={formState.name}
                  onChange={(e) => setFormState((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="Indie Music Festival"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="admin-venue" className="block text-sm font-medium text-slate-700">
                  Venue
                </label>
                <input
                  id="admin-venue"
                  type="text"
                  value={formState.venue}
                  onChange={(e) => setFormState((prev) => ({ ...prev, venue: e.target.value }))}
                  placeholder="Mumbai Dome"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-starts-at"
                  className="block text-sm font-medium text-slate-700"
                >
                  Date & Time
                </label>
                <input
                  id="admin-starts-at"
                  type="datetime-local"
                  value={formState.startsAtLocal}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, startsAtLocal: e.target.value }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="admin-price" className="block text-sm font-medium text-slate-700">
                    Ticket Price (₹)
                  </label>
                  <input
                    id="admin-price"
                    type="text"
                    inputMode="decimal"
                    value={formState.priceRupees}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, priceRupees: e.target.value }))
                    }
                    placeholder="1200"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label htmlFor="admin-seats" className="block text-sm font-medium text-slate-700">
                    Seats Available
                  </label>
                  <input
                    id="admin-seats"
                    type="number"
                    min={0}
                    step={1}
                    disabled={editingEvent !== null}
                    value={formState.seatsAvailable}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, seatsAvailable: e.target.value }))
                    }
                    placeholder="100"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                  />
                  {editingEvent && (
                    <p className="mt-1 text-xs text-slate-500">
                      Read-only on edit. Use &ldquo;Add Seats&rdquo; to increase capacity.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeFormModal}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingForm}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
                >
                  {isSavingForm ? 'Saving...' : 'Save Event'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {addSeatsEvent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-seats-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="add-seats-modal-title" className="text-xl font-bold text-slate-900">
                  Add Seats
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {addSeatsEvent.name} ({addSeatsEvent.seatsAvailable} available)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddSeatsEvent(null)}
                aria-label="Close add seats dialog"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {addSeatsError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700"
              >
                {addSeatsError}
              </div>
            )}

            <form noValidate onSubmit={handleConfirmAddSeats} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="add-seats-count"
                  className="block text-sm font-medium text-slate-700"
                >
                  Seats to Add
                </label>
                <input
                  id="add-seats-count"
                  type="number"
                  min={1}
                  step={1}
                  value={addSeatsText}
                  onChange={(e) => setAddSeatsText(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAddSeatsEvent(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAddingSeats}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
                >
                  {isAddingSeats ? 'Adding...' : 'Confirm Add Seats'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
