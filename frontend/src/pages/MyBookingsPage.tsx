import { AlertTriangle, Calendar, MapPin, RotateCw, Ticket, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiClient } from '../api/client';
import { useToast } from '../context/toast-context';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { useEscapeKey } from '../hooks/useEscapeKey';
import type { BookingWithEventDto } from '../types/api';
import { canCancelBooking, formatEventDateTime, formatInr } from '../utils/format';

export function MyBookingsPage() {
  const toast = useToast();
  const [bookings, setBookings] = useState<BookingWithEventDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [confirmingBooking, setConfirmingBooking] = useState<BookingWithEventDto | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const cancellingRef = useRef(false);
  const cancelDialogRef = useRef<HTMLDivElement>(null);

  const closeConfirmDialog = useCallback(() => setConfirmingBooking(null), []);
  useEscapeKey(confirmingBooking !== null && !isCancelling, closeConfirmDialog);
  useDialogFocus(confirmingBooking !== null, cancelDialogRef);

  const loadBookings = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await apiClient.listMyBookings();
      if (Array.isArray(data)) {
        setBookings(data);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Failed to load your bookings');
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  const handleConfirmCancel = async () => {
    if (!confirmingBooking || cancellingRef.current) {
      return;
    }

    const bookingId = confirmingBooking.id;
    cancellingRef.current = true;
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsCancelling(true);

    try {
      const cancelled = await apiClient.cancelBooking(bookingId);
      setBookings((prev) =>
        prev.map((item) =>
          item.id === bookingId
            ? { ...item, status: cancelled.status, cancelledAt: cancelled.cancelledAt }
            : item,
        ),
      );
      setConfirmingBooking(null);
      const okMessage = 'Booking cancelled and tickets returned to availability.';
      setSuccessMessage(okMessage);
      toast.success(okMessage);
      window.dispatchEvent(new CustomEvent('stagepass:seats-updated'));

      try {
        const refreshed = await apiClient.listMyBookings();
        if (Array.isArray(refreshed)) {
          setBookings(refreshed);
        }
      } catch {
        // Keep locally updated cancelled state if background sync fails transiently
      }
    } catch (err) {
      setConfirmingBooking(null);
      const message =
        err instanceof ApiError ? err.message : 'Could not cancel this booking. Please try again.';
      setErrorMessage(message);
      toast.error(message);
    } finally {
      cancellingRef.current = false;
      setIsCancelling(false);
    }
  };

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-8"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">My Bookings</h1>
          <p className="mt-1 text-sm text-slate-600">
            Review your booked tickets and cancel upcoming reservations before the event starts
          </p>
        </div>
        <Link
          to="/"
          className="inline-flex shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Browse Events
        </Link>
      </div>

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
          <button
            type="button"
            onClick={() => void loadBookings()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {isLoading ? (
        <div role="status" aria-label="Loading your bookings" className="space-y-4">
          {Array.from({ length: 2 }, (_, idx) => (
            <div
              key={idx}
              className="animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex-1 space-y-3">
                  <div className="flex gap-2">
                    <div className="h-5 w-24 rounded-full bg-slate-200" />
                    <div className="h-5 w-20 rounded bg-slate-200" />
                  </div>
                  <div className="h-6 w-2/3 rounded bg-slate-200" />
                  <div className="h-4 w-3/4 rounded bg-slate-100" />
                </div>
                <div className="h-10 w-28 rounded-lg bg-slate-200" />
              </div>
            </div>
          ))}
        </div>
      ) : !errorMessage && bookings.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="text-base font-medium text-slate-800">
            You have not booked any tickets yet.
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Explore upcoming concerts, conferences, sports, and theatre shows to book tickets.
          </p>
          <Link
            to="/"
            className="mt-4 inline-flex items-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Explore Upcoming Events
          </Link>
        </div>
      ) : bookings.length > 0 ? (
        <div className="space-y-4">
          {bookings.map((booking) => {
            const cancellable = canCancelBooking(booking);
            const isConfirmed = booking.status === 'CONFIRMED';

            return (
              <article
                key={booking.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          isConfirmed
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {booking.status}
                      </span>
                      <span className="break-all font-mono text-xs text-slate-600">
                        {booking.event.code}
                      </span>
                      {booking.event.deletedAt && (
                        <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
                          Event cancelled by organizer
                        </span>
                      )}
                    </div>

                    <h2 className="break-words text-lg font-bold text-slate-900">
                      {booking.event.name}
                    </h2>

                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-700">
                      <span className="inline-flex min-w-0 items-center gap-1.5 break-words">
                        <MapPin className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                        {booking.event.venue}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                        {formatEventDateTime(booking.event.startsAt)}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Ticket className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                        {booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'} ·{' '}
                        {formatInr(booking.unitPricePaise)} each
                      </span>
                    </div>

                    <p className="text-xs text-slate-600">
                      Booked on {formatEventDateTime(booking.bookedAt)}
                      {booking.cancelledAt
                        ? ` · Cancelled on ${formatEventDateTime(booking.cancelledAt)}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-row items-center justify-between gap-4 border-t border-slate-100 pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                    <div className="text-left sm:text-right">
                      <p className="text-xs font-medium uppercase tracking-wide text-slate-600">
                        Total Paid
                      </p>
                      <p className="text-lg font-bold text-slate-900">
                        {formatInr(booking.totalPricePaise)}
                      </p>
                    </div>

                    {cancellable && (
                      <button
                        type="button"
                        disabled={isCancelling && confirmingBooking?.id === booking.id}
                        onClick={() => setConfirmingBooking(booking)}
                        className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-60"
                      >
                        Cancel Booking
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {confirmingBooking && (
        <div
          ref={cancelDialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-dialog-title"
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
                  <h2 id="cancel-dialog-title" className="text-lg font-bold text-slate-900">
                    Cancel Booking?
                  </h2>
                  <p className="mt-1 break-words text-sm text-slate-600">
                    Cancel {confirmingBooking.tickets}{' '}
                    {confirmingBooking.tickets === 1 ? 'ticket' : 'tickets'} for{' '}
                    <span className="font-medium text-slate-900">
                      {confirmingBooking.event.name}
                    </span>
                    ? Those seats will be returned to event availability immediately.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isCancelling}
                onClick={closeConfirmDialog}
                aria-label="Close cancel confirmation"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={isCancelling}
                onClick={closeConfirmDialog}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Keep Booking
              </button>
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => void handleConfirmCancel()}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-rose-700 disabled:opacity-60"
              >
                {isCancelling ? 'Cancelling...' : 'Confirm Cancellation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
