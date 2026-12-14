/** Pure lease-date helper for the apartment seed (no database import, so it can be unit-tested). */

const DAY_MS = 86_400_000;

/**
 * The end date for a seeded lease that starts on the 1st (the app requires it:
 * apps/web/src/lib/leases/lease-rules.ts), so its term is whole months and
 * the lease panel names it ("6 months") rather than "Custom term". A term from
 * the 1st ends on a month's last day, so this is the month end nearest
 * `today + endDays`, within `endDays + 15` days of today.
 *
 * The seed spreads expiries over the renewal windows on purpose, so the window
 * never reaches back past today. On the rare day no month end falls inside it
 * (the 15-day lease on July 31 or December 31), the exact `today + endDays` is
 * kept: a "Custom term" then, but still inside its renewal window.
 */
export function wholeMonthLeaseEnd(today: Date, endDays: number): Date {
  const target = today.getTime() + endDays * DAY_MS;
  const latest = today.getTime() + (endDays + 15) * DAY_MS;
  let best: Date | null = null;
  for (let months = 0; months <= Math.ceil(endDays / 28) + 1; months += 1) {
    const monthEnd = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + months + 1, 0));
    const at = monthEnd.getTime();
    if (at <= today.getTime() || at > latest) continue;
    if (!best || Math.abs(at - target) < Math.abs(best.getTime() - target)) best = monthEnd;
  }
  return best ?? new Date(target);
}
