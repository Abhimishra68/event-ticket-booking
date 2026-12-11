import { CheckCircle2, Minus, Plus, X } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiClient } from '../api/client';
import { useToast } from '../context/toast-context';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { useEscapeKey } from '../hooks/useEscapeKey';
import type { BookingDto, EventDto } from '../types/api';
import { formatEventDateTime, formatInr } from '../utils/format';

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `bkg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface BookModalProps {
  event: EventDto;
  onClose: () => void;
  onBooked: (eventId: string, tickets: number) => void;
}

export function BookModal({ event, onClose, onBooked }: BookModalProps) {
  const toast = useToast();
  const [ticketsText, setTicketsText] = useState('1');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState<BookingDto | null>(null);
  const idempotencyRef = useRef<{ eventId: string; tickets: number; key: string } | null>(null);
  const submittingRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEscapeKey(!isSubmitting, onClose);
  useDialogFocus(true, dialogRef);

  const isSoldOut = event.seatsAvailable <= 0;
  const parsedTickets = /^\d+$/.test(ticketsText.trim()) ? Number(ticketsText.trim()) : NaN;
  const isQuantityValid =
    !isSoldOut &&
    Number.isInteger(parsedTickets) &&
    parsedTickets >= 1 &&
    parsedTickets <= event.seatsAvailable;
  const liveTotalPaise = isQuantityValid ? parsedTickets * event.ticketPricePaise : 0;

  const canDecrement = Number.isInteger(parsedTickets) && parsedTickets > 1;
  const canIncrement =
    event.seatsAvailable >= 1 &&
    (!Number.isInteger(parsedTickets) || parsedTickets < event.seatsAvailable);

  const handleStep = (delta: number) => {
    setErrorMessage(null);
    const current = Number.isInteger(parsedTickets) ? parsedTickets : 1;
    const next = Math.max(1, Math.min(event.seatsAvailable, current + delta));
    setTicketsText(String(next));
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submittingRef.current || isSoldOut) {
      return;
    }
    setErrorMessage(null);

    if (!isQuantityValid) {
      setErrorMessage(`Please enter a whole number between 1 and ${event.seatsAvailable}`);
      return;
    }

    if (
      !idempotencyRef.current ||
      idempotencyRef.current.eventId !== event.id ||
      idempotencyRef.current.tickets !== parsedTickets
    ) {
      idempotencyRef.current = {
        eventId: event.id,
        tickets: parsedTickets,
        key: generateIdempotencyKey(),
      };
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const booking = await apiClient.bookTickets(
        event.id,
        parsedTickets,
        idempotencyRef.current.key,
      );
      setConfirmedBooking(booking);
      onBooked(event.id, parsedTickets);
      toast.success(
        `Confirmed ${booking.tickets} ${booking.tickets === 1 ? 'ticket' : 'tickets'} for ${event.name}.`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        window.dispatchEvent(new CustomEvent('stagepass:seats-updated'));
      }
      const message =
        err instanceof ApiError ? err.message : 'Could not complete booking. Please try again.';
      setErrorMessage(message);
      toast.error(message);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-modal-title"
      tabIndex={-1}
      className="fixed inset-0 z-50 !mt-0 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="book-modal-title" className="text-xl font-bold text-slate-900">
              {confirmedBooking ? 'Booking Confirmed' : 'Book Tickets'}
            </h2>
            <p className="mt-1 break-words text-sm text-slate-600">{event.name}</p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close booking dialog"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {confirmedBooking ? (
          <div className="mt-5 space-y-4">
            <div
              role="status"
              className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
            >
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="font-semibold">Booking Confirmed!</p>
                <p className="mt-1 break-words text-emerald-800">
                  Reserved {confirmedBooking.tickets}{' '}
                  {confirmedBooking.tickets === 1 ? 'ticket' : 'tickets'} for {event.name} (Total:{' '}
                  {formatInr(confirmedBooking.totalPricePaise)}).
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 p-3.5 text-sm text-slate-700">
              <p className="break-words">
                <span className="font-medium text-slate-900">Venue:</span> {event.venue}
              </p>
              <p className="mt-1">
                <span className="font-medium text-slate-900">When:</span>{' '}
                {formatEventDateTime(event.startsAt)}
              </p>
              <p className="mt-1">
                <span className="font-medium text-slate-900">Status:</span>{' '}
                {confirmedBooking.status}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <Link
                to="/bookings"
                onClick={onClose}
                className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                View My Bookings
              </Link>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-4 rounded-xl bg-slate-50 p-3.5 text-sm text-slate-700">
              <p className="break-words">
                <span className="font-medium text-slate-900">Venue:</span> {event.venue}
              </p>
              <p className="mt-1">
                <span className="font-medium text-slate-900">When:</span>{' '}
                {formatEventDateTime(event.startsAt)}
              </p>
              <p className="mt-1">
                <span className="font-medium text-slate-900">Unit price:</span>{' '}
                {formatInr(event.ticketPricePaise)} · {event.seatsAvailable} seats available
              </p>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700"
              >
                {errorMessage}
              </div>
            )}

            <form
              noValidate
              onSubmit={handleSubmit}
              aria-busy={isSubmitting}
              className="mt-5 space-y-4"
            >
              <div>
                <label
                  htmlFor="book-tickets-qty"
                  className="block text-sm font-medium text-slate-700"
                >
                  Number of Tickets
                </label>
                <div className="mt-1 flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease tickets"
                    disabled={!canDecrement || isSubmitting}
                    onClick={() => handleStep(-1)}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <input
                    id="book-tickets-qty"
                    type="number"
                    min={1}
                    max={Math.max(1, event.seatsAvailable)}
                    step={1}
                    disabled={isSubmitting || isSoldOut}
                    value={ticketsText}
                    onChange={(e) => setTicketsText(e.target.value)}
                    className="block min-w-0 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-center text-sm font-semibold text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                  />
                  <button
                    type="button"
                    aria-label="Increase tickets"
                    disabled={!canIncrement || isSubmitting}
                    onClick={() => handleStep(1)}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {isSoldOut ? (
                    'No seats remaining for this event.'
                  ) : (
                    <>
                      Choose 1 to {event.seatsAvailable} available{' '}
                      {event.seatsAvailable === 1 ? 'seat' : 'seats'}
                    </>
                  )}
                </p>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3">
                <span className="text-sm font-medium text-indigo-900">Total Amount</span>
                <span className="text-lg font-bold text-indigo-700">
                  {formatInr(liveTotalPaise)}
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || isSoldOut}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSubmitting ? 'Confirming...' : isSoldOut ? 'Sold Out' : 'Confirm Booking'}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
