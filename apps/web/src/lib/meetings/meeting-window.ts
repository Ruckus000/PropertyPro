import { dateOnlyInTimeZone, dateOnlyRangeToUtcBounds } from '@/lib/utils/zoned-datetime';

const MEETING_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;

/** `date` ('YYYY-MM-DD') plus whole days, by UTC calendar arithmetic (no DST). */
function addDateOnlyDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The dashboard's meeting window: [today 00:00 in the community timezone, +30
 * days). Single-sourced so the top bar's "Next deadline" reads the same
 * meetings. Pure: no db import, so either reader can load it cheaply.
 */
export function dashboardMeetingBounds(
  now: Date,
  timeZone: string,
): { startUtc: Date; endUtcExclusive: Date } {
  const today = dateOnlyInTimeZone(now, timeZone);
  // The bounds helper treats `end` as inclusive: 30 days from today is today + 29.
  return dateOnlyRangeToUtcBounds(today, addDateOnlyDays(today, MEETING_WINDOW_DAYS - 1), timeZone);
}
