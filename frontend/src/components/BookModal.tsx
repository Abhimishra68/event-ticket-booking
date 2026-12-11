import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ApiError, apiClient } from '../api/client';
import type { EventDto } from '../types/api';
import { formatEventDateTime, formatInr } from '../utils/format';

interface BookModalProps {
  event: EventDto;
  onClose: () => void;
  onBooked: (eventId: string, tickets: number) => void;
}

export function BookModal({ event, onClose, onBooked }: BookModalProps) {
  const [ticketsText, setTicketsText] = useState('1');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const parsedTickets = /^\d+$/.test(ticketsText.trim()) ? Number(ticketsText.trim()) : NaN;
  const isQuantityValid =
    Number.isInteger(parsedTickets) && parsedTickets >= 1 && parsedTickets <= event.seatsAvailable;
  const liveTotalPaise = isQuantityValid ? parsedTickets * event.ticketPricePaise : 0;

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!isQuantityValid) {
      setErrorMessage(`Please enter a whole number between 1 and ${event.seatsAvailable}`);
      return;
    }

    setIsSubmitting(true);
    try {
      await apiClient.bookTickets(event.id, parsedTickets);
      onBooked(event.id, parsedTickets);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Could not complete booking. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="book-modal-title" className="text-xl font-bold text-slate-900">
              Book Tickets
            </h2>
            <p className="mt-1 text-sm text-slate-600">{event.name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 rounded-xl bg-slate-50 p-3.5 text-sm text-slate-600">
          <p>
            <span className="font-medium text-slate-800">Venue:</span> {event.venue}
          </p>
          <p className="mt-1">
            <span className="font-medium text-slate-800">When:</span>{' '}
            {formatEventDateTime(event.startsAt)}
          </p>
          <p className="mt-1">
            <span className="font-medium text-slate-800">Unit price:</span>{' '}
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

        <form noValidate onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="book-tickets-qty" className="block text-sm font-medium text-slate-700">
              Number of Tickets
            </label>
            <input
              id="book-tickets-qty"
              type="number"
              min={1}
              max={event.seatsAvailable}
              step={1}
              value={ticketsText}
              onChange={(e) => setTicketsText(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3">
            <span className="text-sm font-medium text-indigo-900">Total Amount</span>
            <span className="text-lg font-bold text-indigo-700">{formatInr(liveTotalPaise)}</span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
            >
              {isSubmitting ? 'Confirming...' : 'Confirm Booking'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
