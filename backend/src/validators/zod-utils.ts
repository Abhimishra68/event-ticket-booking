import { z } from 'zod';
import type { ErrorDetail } from '../errors/app-error';

/**
 * Maximum signed 32-bit PostgreSQL INTEGER value (`INT4`).
 */
export const MAX_PG_INT = 2_147_483_647;

const STRICT_ISO_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|([+-])(\d{2}):(\d{2}))$/;

/**
 * Converts a ZodError into the standard API field-level error detail array.
 */
export function mapZodDetails(error: z.ZodError): ErrorDetail[] {
  return error.issues.map((issue) => ({
    field: issue.path.join('.') || undefined,
    message: issue.message,
  }));
}

/**
 * Parses a strict ISO-8601 date-time string with explicit timezone (`Z` or `±HH:MM`)
 * and rejects permissive V8 rollover dates such as `2026-02-30` or numeric strings like `12345`.
 */
export function parseStrictIsoDateTime(raw: string): Date | null {
  const trimmed = raw.trim();
  const match = STRICT_ISO_DATETIME_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  if (match[7] !== 'Z') {
    const tzHour = Number(match[9]);
    const tzMinute = Number(match[10]);
    if (tzHour > 23 || tzMinute > 59) {
      return null;
    }
  }

  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
