import { useCallback, useEffect, useState } from 'react';
import { ApiError, apiClient } from '../api/client';
import { BookModal } from '../components/BookModal';
import { EventCard } from '../components/EventCard';
import { EventSearchFilters } from '../components/EventSearchFilters';
import type { EventDto, EventSearchParams } from '../types/api';

export function EventsDashboardPage() {
  const [events, setEvents] = useState<EventDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<EventDto | null>(null);

  const loadUpcomingEvents = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await apiClient.listEvents();
      setEvents(data);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Failed to load upcoming events');
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUpcomingEvents();
  }, [loadUpcomingEvents]);

  const handleSearch = async (params: EventSearchParams) => {
    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const hasAnyFilter = Object.values(params).some((val) => val !== undefined && val !== '');
      const data = hasAnyFilter
        ? await apiClient.searchEvents(params)
        : await apiClient.listEvents();
      setEvents(data);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Failed to search events');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleBooked = (eventId: string, tickets: number) => {
    setEvents((prev) =>
      prev.map((evt) =>
        evt.id === eventId
          ? { ...evt, seatsAvailable: Math.max(0, evt.seatsAvailable - tickets) }
          : evt,
      ),
    );
    setSelectedEvent(null);
    setSuccessMessage(`Confirmed booking for ${tickets} ticket${tickets === 1 ? '' : 's'}.`);
  };

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Upcoming Events</h1>
        <p className="mt-1 text-sm text-slate-600">
          Discover upcoming concerts, conferences, sports, and theatre shows
        </p>
      </div>

      <EventSearchFilters
        onSearch={(params) => void handleSearch(params)}
        onReset={() => {
          setSuccessMessage(null);
          void loadUpcomingEvents();
        }}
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
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {errorMessage}
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, idx) => (
            <div
              key={idx}
              className="h-56 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            />
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="text-base font-medium text-slate-700">
            No upcoming events match your search.
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Try clearing some filters or check back later for newly listed shows.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {events.map((event) => (
            <EventCard key={event.id} event={event} onBookClick={setSelectedEvent} />
          ))}
        </div>
      )}

      {selectedEvent && (
        <BookModal
          event={selectedEvent}
          onClose={() => setSelectedEvent(null)}
          onBooked={handleBooked}
        />
      )}
    </main>
  );
}
