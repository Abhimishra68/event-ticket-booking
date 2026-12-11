import { describe, expect, it } from 'vitest';
import {
  canCancelBooking,
  dateTimeLocalToUtcIso,
  formatEventDateTime,
  formatInr,
  isEventStarted,
  paiseToRupeesInput,
  rupeesToPaise,
} from './format';

describe('format utilities', () => {
  it('formats paise into Indian Rupee currency strings', () => {
    expect(formatInr(150000)).toContain('1,500');
    expect(formatInr(150050)).toContain('1,500.50');
    expect(formatInr(0)).toContain('0');
  });

  it('converts valid rupee strings to integer paise and rejects invalid inputs', () => {
    expect(rupeesToPaise('1499')).toBe(149900);
    expect(rupeesToPaise(' 499.50 ')).toBe(49950);
    expect(rupeesToPaise('0')).toBe(0);
    expect(rupeesToPaise('')).toBeNull();
    expect(rupeesToPaise('-10')).toBeNull();
    expect(rupeesToPaise('10.123')).toBeNull();
    expect(rupeesToPaise('abc')).toBeNull();
  });

  it('formats paise back to rupee form input values', () => {
    expect(paiseToRupeesInput(150000)).toBe('1500');
    expect(paiseToRupeesInput(150025)).toBe('1500.25');
  });

  it('formats ISO timestamps and converts local datetime strings to UTC ISO', () => {
    expect(formatEventDateTime('2027-06-15T18:30:00.000Z')).not.toBe('Invalid date');
    expect(formatEventDateTime('bad')).toBe('Invalid date');

    const utcIso = dateTimeLocalToUtcIso('2027-06-15T18:30');
    expect(utcIso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(dateTimeLocalToUtcIso('')).toBeNull();
  });

  it('checks whether an event has started relative to server/current clock', () => {
    const nowMs = new Date('2026-06-01T12:00:00.000Z').getTime();
    expect(isEventStarted('2026-06-01T11:59:59.000Z', nowMs)).toBe(true);
    expect(isEventStarted('2026-06-01T12:00:00.000Z', nowMs)).toBe(true);
    expect(isEventStarted('2026-06-01T12:00:01.000Z', nowMs)).toBe(false);
  });

  it('determines booking cancellability from status, deletedAt, and startsAt', () => {
    const nowMs = new Date('2026-06-01T12:00:00.000Z').getTime();
    const futureEvent = {
      id: 'e1',
      code: 'E1',
      name: 'Show',
      venue: 'Hall',
      category: 'CONCERT',
      startsAt: '2026-06-10T18:00:00.000Z',
      deletedAt: null,
    };

    expect(canCancelBooking({ status: 'CONFIRMED', event: futureEvent }, nowMs)).toBe(true);
    expect(canCancelBooking({ status: 'CANCELLED', event: futureEvent }, nowMs)).toBe(false);
    expect(
      canCancelBooking(
        { status: 'CONFIRMED', event: { ...futureEvent, deletedAt: '2026-06-01T10:00:00.000Z' } },
        nowMs,
      ),
    ).toBe(false);
    expect(
      canCancelBooking(
        { status: 'CONFIRMED', event: { ...futureEvent, startsAt: '2026-05-30T18:00:00.000Z' } },
        nowMs,
      ),
    ).toBe(false);
  });
});
