import { describe, expect, it } from 'vitest';
import { wholeMonthLeaseEnd } from '../../src/seed/community/lease-term';

/**
 * Oracle: termEndDate from apps/web/src/lib/leases/lease-state.ts, copied
 * because packages/db cannot import the web app. The lease panel calls a term
 * "Custom term" unless some k in 1..36 gives termEndDate(start, k) === end.
 */
function appTermEndDate(startDate: string, termMonths: number): string {
  const y = Number(startDate.slice(0, 4));
  const m0 = Number(startDate.slice(5, 7)) - 1 + termMonths;
  const day = Number(startDate.slice(8, 10));
  const targetYear = y + Math.floor(m0 / 12);
  const targetMonth = ((m0 % 12) + 12) % 12;
  const lastDayOfTarget = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  if (day > lastDayOfTarget) {
    return new Date(Date.UTC(targetYear, targetMonth, lastDayOfTarget)).toISOString().slice(0, 10);
  }
  return new Date(Date.UTC(targetYear, targetMonth, day - 1)).toISOString().slice(0, 10);
}

function appTermMonths(start: string, end: string): number | null {
  for (let k = 1; k <= 36; k += 1) if (appTermEndDate(start, k) === end) return k;
  return null;
}

const DAY_MS = 86_400_000;
const iso = (date: Date) => date.toISOString().slice(0, 10);
/** The seed's start: the 1st of the month `startDays` away (apartment.ts). */
const seedStart = (today: Date, startDays: number) => {
  const day = new Date(today.getTime() + startDays * DAY_MS);
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
};

// The apartment seed's blueprints (packages/db/src/seed/community/apartment.ts).
const BLUEPRINTS: Array<[startDays: number, endDays: number]> = [
  [-365, 15], [-200, 25], [-180, 45], [-150, 50], [-120, 70], [-90, 75], [-60, 90], [-45, 105],
  [-30, 120], [-15, 135], [-300, 150], [-250, 160], [-220, 165], [-190, 170], [-160, 180],
];

describe('wholeMonthLeaseEnd', () => {
  it('gives seeded leases whole-month terms and keeps every renewal window filled, every day of three years', () => {
    const problems: string[] = [];
    for (let t = Date.UTC(2026, 0, 1); t <= Date.UTC(2028, 11, 31); t += DAY_MS) {
      const today = new Date(t);
      // As seed-demo.integration.test.ts measures it: an end date's UTC midnight against "now".
      const now = t + 12 * 60 * 60 * 1000;
      const ends: number[] = [];
      for (const [startDays, endDays] of BLUEPRINTS) {
        const start = iso(seedStart(today, startDays));
        const end = wholeMonthLeaseEnd(today, endDays);
        ends.push(end.getTime());
        if (end.getTime() <= t) problems.push(`${iso(today)} ${endDays}: ends ${iso(end)}, not after today`);
        // Only the 15-day lease may fall back to an exact date (no month end in reach).
        if (appTermMonths(start, iso(end)) === null && endDays !== 15) {
          problems.push(`${iso(today)} ${endDays}: ${start}..${iso(end)} is a custom term`);
        }
      }
      for (const days of [30, 60, 90]) {
        if (!ends.some((end) => end >= now && end <= now + days * DAY_MS)) {
          problems.push(`${iso(today)}: no lease ends within ${days} days`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('picks the month end nearest the planned date', () => {
    // 2026-12-14 + 45 days = 2027-01-28: the nearest month end is 2027-01-31.
    expect(iso(wholeMonthLeaseEnd(new Date(Date.UTC(2026, 11, 14)), 45))).toBe('2027-01-31');
  });

  it('keeps the exact date when no month end is in reach', () => {
    // On July 31 the next month end is 31 days away, past the 15-day lease's window.
    expect(iso(wholeMonthLeaseEnd(new Date(Date.UTC(2027, 6, 31)), 15))).toBe('2027-08-15');
  });
});
