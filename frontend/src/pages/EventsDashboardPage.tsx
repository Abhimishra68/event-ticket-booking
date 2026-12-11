import { RotateCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError, apiClient } from '../api/client';
import { BookModal } from '../components/BookModal';
import { EventCard } from '../components/EventCard';
import { EventSearchFilters, type FilterFormValues } from '../components/EventSearchFilters';
import {
  ALLOWED_CATEGORIES,
  type EventCategory,
  type EventDto,
  type EventSearchParams,
} from '../types/api';
import { rupeesToPaise } from '../utils/format';

function parseFilterFormFromUrl(searchParams: URLSearchParams): FilterFormValues {
  const rawCategory = (searchParams.get('category') ?? '').trim().toUpperCase();
  const category = (ALLOWED_CATEGORIES as readonly string[]).includes(rawCategory)
    ? (rawCategory as EventCategory)
    : '';

  return {
    name: (searchParams.get('name') ?? '').trim(),
    venue: (searchParams.get('venue') ?? '').trim(),
    category,
    from: (searchParams.get('from') ?? '').trim(),
    to: (searchParams.get('to') ?? '').trim(),
    minPriceText: (searchParams.get('minPrice') ?? '').trim(),
    maxPriceText: (searchParams.get('maxPrice') ?? '').trim(),
  };
}

function buildSearchRequestFromUrl(searchParams: URLSearchParams): {
  hasAnyFilter: boolean;
  apiParams: EventSearchParams;
  validationError: string | null;
} {
  const values = parseFilterFormFromUrl(searchParams);
  const rawCategory = (searchParams.get('category') ?? '').trim();

  if (rawCategory && !values.category) {
    return {
      hasAnyFilter: true,
      apiParams: {},
      validationError: `Category must be one of: ${ALLOWED_CATEGORIES.join(', ')}`,
    };
  }
  if (values.from && values.to && values.from > values.to) {
    return {
      hasAnyFilter: true,
      apiParams: {},
      validationError: 'From date cannot be after To date',
    };
  }

  const apiParams: EventSearchParams = {};
  if (values.name) apiParams.name = values.name;
  if (values.venue) apiParams.venue = values.venue;
  if (values.category) apiParams.category = values.category;
  if (values.from) apiParams.from = values.from;
  if (values.to) apiParams.to = values.to;

  if (values.minPriceText) {
    const minPaise = rupeesToPaise(values.minPriceText);
    if (minPaise === null) {
      return {
        hasAnyFilter: true,
        apiParams: {},
        validationError: 'Minimum price must be a valid non-negative rupee amount',
      };
    }
    apiParams.minPrice = minPaise;
  }

  if (values.maxPriceText) {
    const maxPaise = rupeesToPaise(values.maxPriceText);
    if (maxPaise === null) {
      return {
        hasAnyFilter: true,
        apiParams: {},
        validationError: 'Maximum price must be a valid non-negative rupee amount',
      };
    }
    apiParams.maxPrice = maxPaise;
  }

  if (
    apiParams.minPrice !== undefined &&
    apiParams.maxPrice !== undefined &&
    apiParams.minPrice > apiParams.maxPrice
  ) {
    return {
      hasAnyFilter: true,
      apiParams: {},
      validationError: 'Minimum price cannot exceed maximum price',
    };
  }

  const hasAnyFilter = Object.keys(apiParams).length > 0;
  return { hasAnyFilter, apiParams, validationError: null };
}

function buildUrlSearchParams(values: FilterFormValues): URLSearchParams {
  const next = new URLSearchParams();
  if (values.name) next.set('name', values.name);
  if (values.venue) next.set('venue', values.venue);
  if (values.category) next.set('category', values.category);
  if (values.from) next.set('from', values.from);
  if (values.to) next.set('to', values.to);
  if (values.minPriceText) next.set('minPrice', values.minPriceText);
  if (values.maxPriceText) next.set('maxPrice', values.maxPriceText);
  return next;
}

export function EventsDashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [events, setEvents] = useState<EventDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isUrlValidationError, setIsUrlValidationError] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<EventDto | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [silentRefreshTick, setSilentRefreshTick] = useState(0);

  const searchParamsKey = searchParams.toString();
  const urlFilterValues = useMemo(
    () => parseFilterFormFromUrl(new URLSearchParams(searchParamsKey)),
    [searchParamsKey],
  );

  useEffect(() => {
    let cancelled = false;
    const currentParams = new URLSearchParams(searchParamsKey);
    const { hasAnyFilter, apiParams, validationError } = buildSearchRequestFromUrl(currentParams);

    if (validationError) {
      setEvents([]);
      setErrorMessage(validationError);
      setIsUrlValidationError(true);
      setIsLoading(false);
      return;
    }

    const fetchEvents = async () => {
      setIsLoading(true);
      setErrorMessage(null);
      setIsUrlValidationError(false);
      try {
        const data = hasAnyFilter
          ? await apiClient.searchEvents(apiParams)
          : await apiClient.listEvents();
        if (!cancelled && Array.isArray(data)) {
          setEvents(data);
        }
      } catch (err) {
        if (!cancelled) {
          if (err instanceof ApiError) {
            setErrorMessage(err.message);
          } else {
            setErrorMessage(
              hasAnyFilter ? 'Failed to search events' : 'Failed to load upcoming events',
            );
          }
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void fetchEvents();
    return () => {
      cancelled = true;
    };
  }, [searchParamsKey, refreshTick]);

  useEffect(() => {
    if (silentRefreshTick === 0) {
      return;
    }

    let cancelled = false;
    const currentParams = new URLSearchParams(searchParamsKey);
    const { hasAnyFilter, apiParams, validationError } = buildSearchRequestFromUrl(currentParams);
    if (validationError) {
      return;
    }

    const refreshQuietly = async () => {
      try {
        const data = hasAnyFilter
          ? await apiClient.searchEvents(apiParams)
          : await apiClient.listEvents();
        if (!cancelled && Array.isArray(data)) {
          setEvents(data);
        }
      } catch {
        // Preserve optimistic seat state if silent background refresh fails transiently
      }
    };

    void refreshQuietly();
    return () => {
      cancelled = true;
    };
  }, [silentRefreshTick, searchParamsKey]);

  useEffect(() => {
    const onSeatsChanged = () => {
      setSilentRefreshTick((prev) => prev + 1);
    };
    window.addEventListener('stagepass:seats-updated', onSeatsChanged);
    return () => {
      window.removeEventListener('stagepass:seats-updated', onSeatsChanged);
    };
  }, []);

  const handleSearch = (_params: EventSearchParams, formValues: FilterFormValues) => {
    setSuccessMessage(null);
    const nextParams = buildUrlSearchParams(formValues);
    const nextKey = nextParams.toString();
    if (nextKey === searchParamsKey) {
      setRefreshTick((prev) => prev + 1);
      return;
    }
    setSearchParams(nextParams);
  };

  const handleReset = () => {
    setSuccessMessage(null);
    if (searchParamsKey === '') {
      setRefreshTick((prev) => prev + 1);
      return;
    }
    setSearchParams({});
  };

  const handleRetry = () => {
    setRefreshTick((prev) => prev + 1);
  };

  const handleBooked = (eventId: string, tickets: number) => {
    setEvents((prev) =>
      prev.map((evt) =>
        evt.id === eventId
          ? { ...evt, seatsAvailable: Math.max(0, evt.seatsAvailable - tickets) }
          : evt,
      ),
    );
    setSuccessMessage(`Confirmed booking for ${tickets} ticket${tickets === 1 ? '' : 's'}.`);
    setSilentRefreshTick((prev) => prev + 1);
  };

  const hasActiveUrlFilters = searchParamsKey.length > 0;

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8"
    >
      <div>
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Upcoming Events</h1>
        <p className="mt-1 text-sm text-slate-600">
          Discover upcoming concerts, conferences, sports, and theatre shows
        </p>
      </div>

      <EventSearchFilters
        initialValues={urlFilterValues}
        onSearch={handleSearch}
        onReset={handleReset}
        isLoading={isLoading}
      />

      {successMessage && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
        >
          {successMessage}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between"
        >
          <span>{errorMessage}</span>
          {isUrlValidationError ? (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex shrink-0 items-center justify-center rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              Clear filters
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          )}
        </div>
      )}

      {isLoading ? (
        <div
          role="status"
          aria-label="Loading upcoming events"
          className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3"
        >
          {Array.from({ length: 6 }, (_, idx) => (
            <div
              key={idx}
              className="flex h-60 animate-pulse flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="h-5 w-24 rounded-full bg-slate-200" />
                  <div className="h-4 w-20 rounded bg-slate-200" />
                </div>
                <div className="h-6 w-3/4 rounded bg-slate-200" />
                <div className="space-y-2 pt-2">
                  <div className="h-4 w-2/3 rounded bg-slate-100" />
                  <div className="h-4 w-1/2 rounded bg-slate-100" />
                  <div className="h-4 w-1/3 rounded bg-slate-100" />
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 pt-4">
                <div className="h-6 w-20 rounded bg-slate-200" />
                <div className="h-9 w-20 rounded-lg bg-slate-200" />
              </div>
            </div>
          ))}
        </div>
      ) : !errorMessage && events.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="text-base font-medium text-slate-800">
            No upcoming events match your search.
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Try clearing some filters or check back later for newly listed shows.
          </p>
          {hasActiveUrlFilters && (
            <button
              type="button"
              onClick={handleReset}
              className="mt-4 inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : events.length > 0 ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {events.map((event) => (
            <EventCard key={event.id} event={event} onBookClick={setSelectedEvent} />
          ))}
        </div>
      ) : null}

      {selectedEvent && (
        <BookModal
          event={events.find((evt) => evt.id === selectedEvent.id) ?? selectedEvent}
          onClose={() => setSelectedEvent(null)}
          onBooked={handleBooked}
        />
      )}
    </main>
  );
}
