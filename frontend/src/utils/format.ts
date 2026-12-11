import type { BookingWithEventDto } from '../types/api';

const MAX_PG_INT = 2_147_483_647;
const RUPEES_INPUT_REGEX = /^\d+(\.\d{1,2})?$/;

export function formatInr(paise: number): string {
  const hasFraction = paise % 100 !== 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

export function rupeesToPaise(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed || !RUPEES_INPUT_REGEX.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }

  const paise = Math.round(parsed * 100);
  if (!Number.isSafeInteger(paise) || paise > MAX_PG_INT) {
    return null;
  }

  return paise;
}

export function paiseToRupeesInput(paise: number): string {
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}

export function formatEventDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return 'Invalid date';
  }

  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toDateTimeLocalValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function dateTimeLocalToUtcIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date.toISOString();
}

export function isEventStarted(startsAtIso: string, nowMs: number = Date.now()): boolean {
  const startsAtMs = new Date(startsAtIso).getTime();
  return Number.isNaN(startsAtMs) || startsAtMs <= nowMs;
}

export function canCancelBooking(
  booking: Pick<BookingWithEventDto, 'status' | 'event'>,
  nowMs: number = Date.now(),
): boolean {
  return (
    booking.status === 'CONFIRMED' &&
    booking.event.deletedAt === null &&
    !isEventStarted(booking.event.startsAt, nowMs)
  );
}
