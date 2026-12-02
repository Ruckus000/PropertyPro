/**
 * One way to say how long is left on a deadline (shell design §9.4).
 *
 * Exact elapsed milliseconds, never rounded up: 4 days and 23 hours is "4 days
 * left". Under 48 hours it speaks in hours. No calendar arithmetic and no time
 * zone, so it agrees with the next-deadline bar wherever it is shown.
 *
 * `overdue` comes from the caller's state, not from the clock, so a record can
 * never be both overdue and "due today". A deadline that has passed while the
 * state says not overdue reads "less than 1 hour left" (never negative), and
 * the reverse reads "less than 1 hour overdue".
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function formatTimeLeft(deadlineIso: string, now: Date, state: { overdue: boolean }): string {
  const deadline = Date.parse(deadlineIso);
  if (Number.isNaN(deadline)) {
    throw new TypeError(`formatTimeLeft: not a parsable ISO date: ${JSON.stringify(deadlineIso)}`);
  }
  const suffix = state.overdue ? 'overdue' : 'left';
  const raw = state.overdue ? now.getTime() - deadline : deadline - now.getTime();
  const ms = Math.max(0, raw);
  const hours = Math.floor(ms / HOUR_MS);
  if (hours < 1) return `less than 1 hour ${suffix}`;
  if (hours < 48) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ${suffix}`;
  const days = Math.floor(ms / DAY_MS);
  return `${days} ${days === 1 ? 'day' : 'days'} ${suffix}`;
}
