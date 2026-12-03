/**
 * The time-left chip: four pips, the time left in words, then the date, for a
 * statutory deadline. It reads a clock (`state`, `deadline`, `postedAt`), never
 * a row's status, and takes its level from the caller (`deadlineLevel`).
 *
 * `now` is a prop and there are no timers: the words are as fresh as the last
 * render. A page left open past a deadline whose clock still says `open` reads
 * "overdue" because `isPastDue` looks at the instant too.
 */
import { formatTimeLeft } from '@propertypro/shared';
import type { EscalationTier } from '@propertypro/ui/tokens';
import { noticeShortfall } from '@/lib/compliance/notice-window';
import {
  formatDeadlineStamp,
  isPastDue,
  timeLeftShows,
  type TimeLeftBasis,
  type TimeLeftClock,
} from '@/lib/meetings/meeting-status';
import { cn } from '@/lib/utils';

const PIP = 'h-3 w-1 rounded-[0.125rem]';

const FILLED: Record<EscalationTier, { count: number; fill: string }> = {
  calm: { count: 1, fill: 'bg-content-secondary' },
  aware: { count: 2, fill: 'bg-status-info' },
  urgent: { count: 3, fill: 'bg-status-warning' },
  critical: { count: 4, fill: 'bg-status-danger' },
};

export function Pips({ level }: { level: EscalationTier }) {
  const { count, fill } = FILLED[level];
  return (
    <span data-pips aria-hidden="true" className="inline-flex shrink-0 gap-0.5">
      {[1, 2, 3, 4].map((n) => (
        <i key={n} className={cn(PIP, n <= count ? fill : 'bg-edge-strong')} />
      ))}
    </span>
  );
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** "9d", "5h", "<1h", with " over" when past due. Same elapsed-ms floor as `formatTimeLeft`. */
function shortWords(deadlineIso: string, now: Date, overdue: boolean): string {
  const raw = overdue ? now.getTime() - Date.parse(deadlineIso) : Date.parse(deadlineIso) - now.getTime();
  const ms = Math.max(0, raw);
  const hours = Math.floor(ms / HOUR_MS);
  const body = hours < 1 ? '<1h' : hours < 48 ? `${hours}h` : `${Math.floor(ms / DAY_MS)}d`;
  return overdue ? `${body} over` : body;
}

interface TimeLeftProps {
  clock: TimeLeftClock;
  level: EscalationTier | null;
  basis: TimeLeftBasis;
  now: Date;
  timeZone: string;
  short?: boolean;
}

const ROOT = 'inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-content-secondary';

export function TimeLeft({ clock, level, basis, now, timeZone, short = false }: TimeLeftProps) {
  if (!timeLeftShows(clock)) return null;
  // A record posted late owes nothing, so it has no level; its clock still says how late.
  if (level === null && clock.state !== 'met_late') return null;

  if (clock.state === 'met_late') {
    const late = noticeShortfall(new Date(clock.deadline as string), new Date(clock.postedAt as string));
    if (!late) return null;
    return (
      <span data-basis={basis} className={ROOT}>
        <span className="font-semibold text-status-danger">{`Posted ${late.shortfallLabel} late`}</span>
      </span>
    );
  }

  if (clock.state === 'out_of_window') {
    return (
      <span data-basis={basis} className={ROOT}>
        <Pips level="critical" />
        <span className="font-semibold text-status-danger">Owed now</span>
      </span>
    );
  }

  if (!clock.deadline || level === null) return null;
  const overdue = isPastDue(clock, now);
  const words = formatTimeLeft(clock.deadline, now, { overdue });
  const stamp = formatDeadlineStamp(clock.deadline, timeZone);
  const sentence = `${overdue ? words : `Due in ${words.replace(/ left$/, '')}`}, ${stamp}, ${level}`;

  if (short) {
    return (
      <span data-basis={basis} className={ROOT}>
        <span aria-hidden="true" className="inline-flex min-w-0 items-center gap-2">
          <Pips level={level} />
          <span className={cn('shrink-0 font-semibold', overdue ? 'text-status-danger' : 'text-content')}>
            {shortWords(clock.deadline, now, overdue)}
          </span>
        </span>
        <span className="sr-only">{sentence}</span>
      </span>
    );
  }

  return (
    <span data-basis={basis} className={ROOT}>
      <span className="inline-flex items-center gap-2">
        <Pips level={level} />
        <span className={cn('shrink-0 font-semibold', overdue ? 'text-status-danger' : 'text-content')}>{words}</span>
      </span>
      <span className="whitespace-nowrap">{stamp}</span>
    </span>
  );
}
