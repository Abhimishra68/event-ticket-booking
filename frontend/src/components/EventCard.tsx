import { Calendar, MapPin, Ticket } from 'lucide-react';
import type { EventDto } from '../types/api';
import { formatEventDateTime, formatInr, isEventStarted } from '../utils/format';

interface EventCardProps {
  event: EventDto;
  nowMs?: number;
  onBookClick: (event: EventDto) => void;
}

const CATEGORY_BADGE_CLASS: Record<string, string> = {
  CONCERT: 'bg-purple-50 text-purple-700 border-purple-200',
  CONFERENCE: 'bg-sky-50 text-sky-700 border-sky-200',
  SPORTS: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  THEATRE: 'bg-amber-50 text-amber-700 border-amber-200',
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
    <article className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badgeStyle}`}>
            {event.category}
          </span>
          <span className="font-mono text-xs font-medium text-slate-500">{event.code}</span>
        </div>

        <h2 className="text-lg font-bold text-slate-900">{event.name}</h2>

        <dl className="mt-3 space-y-2 text-sm text-slate-600">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <dd>{event.venue}</dd>
          </div>
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <dd>{formatEventDateTime(event.startsAt)}</dd>
          </div>
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <dd className={soldOut ? 'font-medium text-rose-600' : 'text-slate-700'}>
              {event.seatsAvailable} seats left
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-5 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-slate-500">Ticket price</p>
          <p className="text-lg font-bold text-slate-900">{formatInr(event.ticketPricePaise)}</p>
        </div>

        <div className="flex flex-col items-end">
          <button
            type="button"
            disabled={isDisabled}
            aria-describedby={reasonId}
            onClick={() => onBookClick(event)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              isDisabled
                ? 'cursor-not-allowed bg-slate-200 text-slate-500'
                : 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-700'
            }`}
          >
            Book
          </button>
          {disabledReason && (
            <p
              id={reasonId}
              className={`mt-1 text-right text-xs font-medium ${
                started ? 'text-amber-700' : 'text-rose-600'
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
