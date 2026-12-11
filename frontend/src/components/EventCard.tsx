import { Calendar, MapPin, Ticket } from 'lucide-react';
import type { EventDto } from '../types/api';
import { formatEventDateTime, formatInr, isEventStarted } from '../utils/format';

interface EventCardProps {
  event: EventDto;
  nowMs?: number;
  onBookClick: (event: EventDto) => void;
}

const CATEGORY_BADGE_CLASS: Record<string, string> = {
  CONCERT: 'bg-purple-50 text-purple-800 border-purple-200',
  CONFERENCE: 'bg-sky-50 text-sky-800 border-sky-200',
  SPORTS: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  THEATRE: 'bg-amber-50 text-amber-800 border-amber-200',
};

export function EventCard({ event, nowMs, onBookClick }: EventCardProps) {
  const started = isEventStarted(event.startsAt, nowMs);
  const soldOut = event.seatsAvailable <= 0;
  const isDisabled = started || soldOut;

  const disabledReason = started
    ? 'Event has already started'
    : soldOut
      ? 'Sold out — no seats left'
      : null;
  const reasonId = disabledReason ? `book-disabled-reason-${event.id}` : undefined;
  const badgeStyle =
    CATEGORY_BADGE_CLASS[event.category] ?? 'bg-slate-100 text-slate-700 border-slate-200';

  return (
    <article className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badgeStyle}`}>
            {event.category}
          </span>
          <span className="break-all font-mono text-xs font-medium text-slate-600">
            {event.code}
          </span>
        </div>

        <h2 className="break-words text-lg font-bold text-slate-900">{event.name}</h2>

        <dl className="mt-3 space-y-2 text-sm text-slate-700">
          <div className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <dd className="min-w-0 break-words">{event.venue}</dd>
          </div>
          <div className="flex items-start gap-2">
            <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <dd className="min-w-0 break-words">{formatEventDateTime(event.startsAt)}</dd>
          </div>
          <div className="flex items-start gap-2">
            <Ticket className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <dd className={soldOut ? 'font-semibold text-rose-700' : 'text-slate-700'}>
              {event.seatsAvailable} seats left
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-5 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-600">Ticket price</p>
          <p className="text-lg font-bold text-slate-900">{formatInr(event.ticketPricePaise)}</p>
        </div>

        <div className="flex shrink-0 flex-col items-end">
          <button
            type="button"
            disabled={isDisabled}
            aria-describedby={reasonId}
            onClick={() => onBookClick(event)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              isDisabled
                ? 'cursor-not-allowed border border-slate-300 bg-slate-200 text-slate-600'
                : 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-700'
            }`}
          >
            Book
          </button>
          {disabledReason && (
            <p
              id={reasonId}
              className={`mt-1 text-right text-xs font-medium ${
                started ? 'text-amber-800' : 'text-rose-700'
              }`}
            >
              {disabledReason}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}
