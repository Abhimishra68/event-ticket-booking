import {
  AlertTriangle,
  Calendar,
  MapPin,
  Pencil,
  Plus,
  RotateCw,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, apiClient } from '../api/client';
import { useToast } from '../context/toast-context';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { useEscapeKey } from '../hooks/useEscapeKey';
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

type AdminEventField = keyof EventFormState;
type EventFieldErrors = Partial<Record<AdminEventField, string>>;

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

function mapApiFieldToFormField(apiField?: string): AdminEventField | null {
  switch (apiField) {
    case 'code':
      return 'code';
    case 'name':
      return 'name';
    case 'venue':
      return 'venue';
    case 'category':
      return 'category';
    case 'startsAt':
      return 'startsAtLocal';
    case 'ticketPricePaise':
      return 'priceRupees';
    case 'seatsAvailable':
      return 'seatsAvailable';
    default:
      return null;
  }
}

export function AdminDashboardPage() {
  const toast = useToast();
  const [events, setEvents] = useState<EventDto[]>([]);
  const [includePast, setIncludePast] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventDto | null>(null);
  const [formState, setFormState] = useState<EventFormState>(emptyEventForm);
  const [fieldErrors, setFieldErrors] = useState<EventFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSavingForm, setIsSavingForm] = useState(false);

  const [addSeatsEvent, setAddSeatsEvent] = useState<EventDto | null>(null);
  const [addSeatsText, setAddSeatsText] = useState('10');
  const [addSeatsError, setAddSeatsError] = useState<string | null>(null);
  const [isAddingSeats, setIsAddingSeats] = useState(false);

  const [deletingEvent, setDeletingEvent] = useState<EventDto | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const savingFormRef = useRef(false);
  const addingSeatsRef = useRef(false);
  const deletingEventRef = useRef(false);

  const formDialogRef = useRef<HTMLDivElement>(null);
  const addSeatsDialogRef = useRef<HTMLDivElement>(null);
  const deleteDialogRef = useRef<HTMLDivElement>(null);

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
    setFieldErrors({});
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
    setFieldErrors({});
    setFormError(null);
    setIsFormOpen(true);
  };

  const closeFormModal = useCallback(() => {
    setIsFormOpen(false);
    setEditingEvent(null);
    setFieldErrors({});
    setFormError(null);
  }, []);

  const closeAddSeatsModal = useCallback(() => setAddSeatsEvent(null), []);
  const closeDeleteModal = useCallback(() => setDeletingEvent(null), []);

  useEscapeKey(isFormOpen && !isSavingForm, closeFormModal);
  useEscapeKey(addSeatsEvent !== null && !isAddingSeats, closeAddSeatsModal);
  useEscapeKey(deletingEvent !== null && !isDeleting, closeDeleteModal);
  useDialogFocus(isFormOpen, formDialogRef);
  useDialogFocus(addSeatsEvent !== null, addSeatsDialogRef);
  useDialogFocus(deletingEvent !== null, deleteDialogRef);

  const updateField = <K extends AdminEventField>(field: K, value: EventFormState[K]) => {
    setFormState((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const applyServerErrorToForm = (err: unknown, fallbackMessage: string) => {
    if (!(err instanceof ApiError)) {
      setFormError(fallbackMessage);
      toast.error(fallbackMessage);
      return;
    }

    if (err.status === 409) {
      setFieldErrors({ code: err.message });
      setFormError(err.message);
      toast.error(err.message);
      return;
    }

    if (err.details && err.details.length > 0) {
      const mapped: EventFieldErrors = {};
      for (const detail of err.details) {
        const mappedField = mapApiFieldToFormField(detail.field);
        if (mappedField && !mapped[mappedField]) {
          mapped[mappedField] = detail.message;
        }
      }
      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
      }
    }
    setFormError(err.message);
    toast.error(err.message);
  };

  const handleSaveEvent = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (savingFormRef.current) {
      return;
    }
    setFormError(null);
    setFieldErrors({});
    setStatusMessage(null);

    const code = formState.code.trim().toUpperCase();
    const name = formState.name.trim();
    const venue = formState.venue.trim();
    const startsAtIso = dateTimeLocalToUtcIso(formState.startsAtLocal);
    const ticketPricePaise = rupeesToPaise(formState.priceRupees);

    const nextErrors: EventFieldErrors = {};
    if (!code) {
      nextErrors.code = 'Event code is required';
    } else if (code.length > 64) {
      nextErrors.code = 'Event code must be at most 64 characters';
    }

    if (!name) {
      nextErrors.name = 'Event name is required';
    } else if (name.length > 200) {
      nextErrors.name = 'Event name must be at most 200 characters';
    }

    if (!venue) {
      nextErrors.venue = 'Venue is required';
    } else if (venue.length > 200) {
      nextErrors.venue = 'Venue must be at most 200 characters';
    }

    if (!ALLOWED_CATEGORIES.includes(formState.category)) {
      nextErrors.category = `Category must be one of: ${ALLOWED_CATEGORIES.join(', ')}`;
    }

    if (!startsAtIso) {
      nextErrors.startsAtLocal = 'Valid event date and time is required';
    }

    if (ticketPricePaise === null) {
      nextErrors.priceRupees =
        'Ticket price must be a non-negative amount in rupees (up to 2 decimals)';
    }

    let parsedSeats: number | null = null;
    if (!editingEvent) {
      const trimmedSeats = formState.seatsAvailable.trim();
      const candidate = /^\d+$/.test(trimmedSeats) ? Number(trimmedSeats) : NaN;
      if (!Number.isInteger(candidate) || candidate < 0 || candidate > MAX_PG_INT) {
        nextErrors.seatsAvailable = `Seats available must be a whole integer between 0 and ${MAX_PG_INT}`;
      } else {
        parsedSeats = candidate;
      }
    }

    if (Object.keys(nextErrors).length > 0 || !startsAtIso || ticketPricePaise === null) {
      setFieldErrors(nextErrors);
      setFormError('Please fix the highlighted event details.');
      return;
    }

    if (editingEvent) {
      savingFormRef.current = true;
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
        const message = `Updated "${updated.name}".`;
        setStatusMessage(message);
        toast.success(message);
        window.dispatchEvent(new CustomEvent('stagepass:seats-updated'));
        closeFormModal();
      } catch (err) {
        applyServerErrorToForm(err, 'Could not update event. Please try again.');
      } finally {
        savingFormRef.current = false;
        setIsSavingForm(false);
      }
      return;
    }

    if (parsedSeats === null) {
      return;
    }

    savingFormRef.current = true;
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
      const message = `Created "${created.name}".`;
      setStatusMessage(message);
      toast.success(message);
      window.dispatchEvent(new CustomEvent('stagepass:seats-updated'));
      closeFormModal();
    } catch (err) {
      applyServerErrorToForm(err, 'Could not create event. Please try again.');
    } finally {
      savingFormRef.current = false;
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
    if (!addSeatsEvent || addingSeatsRef.current) {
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

    addingSeatsRef.current = true;
    setIsAddingSeats(true);
    try {
      const updated = await apiClient.addSeats(addSeatsEvent.id, parsed);
      setEvents((prev) =>
        sortByStartsAtAsc(prev.map((item) => (item.id === updated.id ? updated : item))),
      );
      const message = `Added ${parsed} seat${parsed === 1 ? '' : 's'} to "${updated.name}".`;
      setStatusMessage(message);
      toast.success(message);
      window.dispatchEvent(new CustomEvent('stagepass:seats-updated'));
      setAddSeatsEvent(null);
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'Could not add seats. Please try again.';
      setAddSeatsError(message);
      toast.error(message);
    } finally {
      addingSeatsRef.current = false;
      setIsAddingSeats(false);
    }
  };

  const handleConfirmDeleteEvent = async () => {
    if (!deletingEvent || deletingEventRef.current) {
      return;
    }

    const targetEvent = deletingEvent;
    deletingEventRef.current = true;
    setPageError(null);
    setStatusMessage(null);
    setIsDeleting(true);

    try {
      const res = await apiClient.deleteEvent(targetEvent.id);
      setEvents((prev) => prev.filter((item) => item.id !== targetEvent.id));
      const count = res.cancelledBookingsCount;
      setDeletingEvent(null);
      const message = `Deleted "${targetEvent.name}" and cancelled ${count} confirmed booking${count === 1 ? '' : 's'}.`;
      setStatusMessage(message);
      toast.success(message);
      window.dispatchEvent(new CustomEvent('stagepass:seats-updated'));
    } catch (err) {
      setDeletingEvent(null);
      const message =
        err instanceof ApiError ? err.message : 'Could not delete event. Please try again.';
      setPageError(message);
      toast.error(message);
    } finally {
      deletingEventRef.current = false;
      setIsDeleting(false);
    }
  };

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8"
    >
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
          className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between"
        >
          <span>{pageError}</span>
          <button
            type="button"
            onClick={() => void loadEvents(includePast)}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {isLoading ? (
        <div role="status" aria-label="Loading events" className="space-y-4">
          {Array.from({ length: 3 }, (_, idx) => (
            <div
              key={idx}
              className="animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex-1 space-y-3">
                  <div className="flex gap-2">
                    <div className="h-5 w-24 rounded-full bg-slate-200" />
                    <div className="h-5 w-20 rounded bg-slate-200" />
                  </div>
                  <div className="h-6 w-2/3 rounded bg-slate-200" />
                  <div className="h-4 w-3/4 rounded bg-slate-100" />
                </div>
                <div className="h-9 w-56 rounded-lg bg-slate-200" />
              </div>
            </div>
          ))}
        </div>
      ) : !pageError && events.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="text-base font-medium text-slate-800">No events found for this view.</p>
          <p className="mt-1 text-sm text-slate-600">
            Create a new event or toggle &ldquo;Include Past Events&rdquo; to inspect older events.
          </p>
        </div>
      ) : events.length > 0 ? (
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
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                        {event.category}
                      </span>
                      <span className="break-all font-mono text-xs font-medium text-slate-600">
                        {event.code}
                      </span>
                      {past && (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          Past
                        </span>
                      )}
                      {soldOut && (
                        <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
                          Sold Out
                        </span>
                      )}
                    </div>

                    <h2 className="break-words text-lg font-bold text-slate-900">{event.name}</h2>

                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-700">
                      <span className="inline-flex min-w-0 items-center gap-1.5 break-words">
                        <MapPin className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                        {event.venue}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                        {formatEventDateTime(event.startsAt)}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Ticket className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                        <span className="font-medium text-slate-900">
                          {event.seatsAvailable}
                        </span>{' '}
                        seats available
                      </span>
                      <span className="font-semibold text-slate-900">
                        {formatInr(event.ticketPricePaise)}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-slate-100 pt-3 lg:border-t-0 lg:pt-0">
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
                      disabled={isDeleting && deletingEvent?.id === event.id}
                      onClick={() => setDeletingEvent(event)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {isFormOpen && (
        <div
          ref={formDialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-event-modal-title"
          tabIndex={-1}
          className="fixed inset-0 z-50 !mt-0 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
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
                disabled={isSavingForm}
                onClick={closeFormModal}
                aria-label="Close event form"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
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

            <form
              noValidate
              onSubmit={handleSaveEvent}
              aria-busy={isSavingForm}
              className="mt-5 space-y-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="admin-code" className="block text-sm font-medium text-slate-700">
                    Event Code
                  </label>
                  <input
                    id="admin-code"
                    type="text"
                    value={formState.code}
                    aria-invalid={fieldErrors.code ? 'true' : undefined}
                    aria-describedby={fieldErrors.code ? 'admin-code-error' : undefined}
                    onChange={(e) => updateField('code', e.target.value)}
                    placeholder="CONCERT-2027"
                    className={`mt-1 block w-full rounded-lg border px-3 py-2 text-sm text-slate-900 ${
                      fieldErrors.code ? 'border-rose-400 focus:ring-rose-500' : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.code && (
                    <p id="admin-code-error" className="mt-1 text-xs font-medium text-rose-600">
                      {fieldErrors.code}
                    </p>
                  )}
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
                    aria-invalid={fieldErrors.category ? 'true' : undefined}
                    aria-describedby={fieldErrors.category ? 'admin-category-error' : undefined}
                    onChange={(e) => updateField('category', e.target.value as EventCategory)}
                    className={`mt-1 block w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 ${
                      fieldErrors.category
                        ? 'border-rose-400 focus:ring-rose-500'
                        : 'border-slate-300'
                    }`}
                  >
                    {ALLOWED_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.category && (
                    <p id="admin-category-error" className="mt-1 text-xs font-medium text-rose-600">
                      {fieldErrors.category}
                    </p>
                  )}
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
                  aria-invalid={fieldErrors.name ? 'true' : undefined}
                  aria-describedby={fieldErrors.name ? 'admin-name-error' : undefined}
                  onChange={(e) => updateField('name', e.target.value)}
                  placeholder="Indie Music Festival"
                  className={`mt-1 block w-full rounded-lg border px-3 py-2 text-sm text-slate-900 ${
                    fieldErrors.name ? 'border-rose-400 focus:ring-rose-500' : 'border-slate-300'
                  }`}
                />
                {fieldErrors.name && (
                  <p id="admin-name-error" className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.name}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="admin-venue" className="block text-sm font-medium text-slate-700">
                  Venue
                </label>
                <input
                  id="admin-venue"
                  type="text"
                  value={formState.venue}
                  aria-invalid={fieldErrors.venue ? 'true' : undefined}
                  aria-describedby={fieldErrors.venue ? 'admin-venue-error' : undefined}
                  onChange={(e) => updateField('venue', e.target.value)}
                  placeholder="Mumbai Dome"
                  className={`mt-1 block w-full rounded-lg border px-3 py-2 text-sm text-slate-900 ${
                    fieldErrors.venue ? 'border-rose-400 focus:ring-rose-500' : 'border-slate-300'
                  }`}
                />
                {fieldErrors.venue && (
                  <p id="admin-venue-error" className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.venue}
                  </p>
                )}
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
                  aria-invalid={fieldErrors.startsAtLocal ? 'true' : undefined}
                  aria-describedby={fieldErrors.startsAtLocal ? 'admin-starts-at-error' : undefined}
                  onChange={(e) => updateField('startsAtLocal', e.target.value)}
                  className={`mt-1 block w-full rounded-lg border px-3 py-2 text-sm text-slate-900 ${
                    fieldErrors.startsAtLocal
                      ? 'border-rose-400 focus:ring-rose-500'
                      : 'border-slate-300'
                  }`}
                />
                {fieldErrors.startsAtLocal && (
                  <p id="admin-starts-at-error" className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.startsAtLocal}
                  </p>
                )}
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
                    aria-invalid={fieldErrors.priceRupees ? 'true' : undefined}
                    aria-describedby={fieldErrors.priceRupees ? 'admin-price-error' : undefined}
                    onChange={(e) => updateField('priceRupees', e.target.value)}
                    placeholder="1200"
                    className={`mt-1 block w-full rounded-lg border px-3 py-2 text-sm text-slate-900 ${
                      fieldErrors.priceRupees
                        ? 'border-rose-400 focus:ring-rose-500'
                        : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.priceRupees && (
                    <p id="admin-price-error" className="mt-1 text-xs font-medium text-rose-600">
                      {fieldErrors.priceRupees}
                    </p>
                  )}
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
                    aria-invalid={fieldErrors.seatsAvailable ? 'true' : undefined}
                    aria-describedby={fieldErrors.seatsAvailable ? 'admin-seats-error' : undefined}
                    onChange={(e) => updateField('seatsAvailable', e.target.value)}
                    placeholder="100"
                    className={`mt-1 block w-full rounded-lg border px-3 py-2 text-sm text-slate-900 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600 ${
                      fieldErrors.seatsAvailable
                        ? 'border-rose-400 focus:ring-rose-500'
                        : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.seatsAvailable && (
                    <p id="admin-seats-error" className="mt-1 text-xs font-medium text-rose-600">
                      {fieldErrors.seatsAvailable}
                    </p>
                  )}
                  {editingEvent && (
                    <p className="mt-1 text-xs text-slate-600">
                      Read-only on edit. Use &ldquo;Add Seats&rdquo; to increase capacity.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isSavingForm}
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
          ref={addSeatsDialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-seats-modal-title"
          tabIndex={-1}
          className="fixed inset-0 z-50 !mt-0 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
        >
          <div className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 id="add-seats-modal-title" className="text-xl font-bold text-slate-900">
                  Add Seats
                </h2>
                <p className="mt-1 break-words text-sm text-slate-600">
                  {addSeatsEvent.name} ({addSeatsEvent.seatsAvailable} available)
                </p>
              </div>
              <button
                type="button"
                disabled={isAddingSeats}
                onClick={closeAddSeatsModal}
                aria-label="Close add seats dialog"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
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

            <form
              noValidate
              onSubmit={handleConfirmAddSeats}
              aria-busy={isAddingSeats}
              className="mt-4 space-y-4"
            >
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

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isAddingSeats}
                  onClick={closeAddSeatsModal}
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

      {deletingEvent && (
        <div
          ref={deleteDialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-delete-dialog-title"
          tabIndex={-1}
          className="fixed inset-0 z-50 !mt-0 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
        >
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 id="admin-delete-dialog-title" className="text-lg font-bold text-slate-900">
                    Delete Event?
                  </h2>
                  <p className="mt-1 break-words text-sm text-slate-600">
                    Deleting{' '}
                    <span className="font-semibold text-slate-900">{deletingEvent.name}</span> (
                    {deletingEvent.code}) soft-deletes it from upcoming event listings and
                    automatically marks all existing confirmed bookings as{' '}
                    <span className="font-semibold text-slate-800">CANCELLED</span> while preserving
                    users&apos; booking history (ADR-002).
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeleting}
                onClick={closeDeleteModal}
                aria-label="Close delete confirmation"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={closeDeleteModal}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Keep Event
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleConfirmDeleteEvent()}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-rose-700 disabled:opacity-60"
              >
                {isDeleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
