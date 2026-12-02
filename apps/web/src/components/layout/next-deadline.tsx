'use client';

/**
 * "Next deadline" (shell design 9): one statutory deadline as a link, in the top
 * bar from `md` up and at the top of the drawer below it. Standing information,
 * not an alert: no live region. Red is for overdue and owed now, amber for due,
 * always beside the words; the pips are decoration.
 *
 * `now` is read at render and can be injected; there are no timers, so the words
 * are as fresh as the last render.
 */
import Link from 'next/link';
import { formatTimeLeft } from '@propertypro/shared';
import { useNextDeadline } from '@/hooks/use-next-deadline';
import { cn } from '@/lib/utils';

interface NextDeadlineProps {
  variant: 'bar' | 'drawer';
  communityId: number;
  now?: Date;
  /** The drawer passes its close, so a tap on the chip does not leave the drawer over the page. */
  onNavigate?: () => void;
}

const PIP = 'h-3 w-1 rounded-[0.125rem]';

function Pips({ tone }: { tone: 'danger' | 'warning' }) {
  const on = tone === 'danger' ? 'bg-status-danger' : 'bg-status-warning';
  return (
    <span data-pips aria-hidden="true" className="inline-flex shrink-0 gap-0.5">
      <i className={cn(PIP, on)} />
      <i className={cn(PIP, on)} />
      <i className={cn(PIP, on)} />
      <i className={cn(PIP, tone === 'danger' ? on : 'bg-edge-strong')} />
    </span>
  );
}

export function NextDeadline({ variant, communityId, now, onNavigate }: NextDeadlineProps) {
  const query = useNextDeadline(communityId);
  const drawer = variant === 'drawer';
  // The drawer's copy exists only below md: the bar carries the chip from there.
  const root = cn(
    'min-w-0 items-center gap-2 rounded-sm text-sm text-content-secondary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
    drawer ? 'flex min-h-11 px-3.5 md:hidden' : 'flex h-8 px-2 whitespace-nowrap',
  );
  const compliance = `/communities/${communityId}/compliance`;

  // An error wins over any cached answer: a deadline we could not re-check is not stated as current.
  if (query.isError) {
    return (
      <Link data-next-deadline href={compliance} className={root} onClick={onNavigate}>
        Deadlines unavailable
      </Link>
    );
  }
  const data = query.data;
  if (!data) {
    return <span data-next-deadline aria-hidden="true" className={cn('h-8 w-72 max-w-full lg:w-96', drawer ? 'block md:hidden' : 'block')} />;
  }
  if (!data.applies || data.state === 'quiet') return null;
  if (data.state === 'nothing_due' || !data.item) {
    return (
      <Link data-next-deadline href={compliance} className={root} onClick={onNavigate}>
        Nothing due this week
      </Link>
    );
  }

  const { item, more } = data;
  const clock = now ?? new Date();
  let words: string;
  if (item.state === 'owed_now') words = 'Owed now';
  else if (item.state === 'overdue') {
    words = item.dueAt ? formatTimeLeft(item.dueAt, clock, { overdue: true }) : 'Overdue';
  } else {
    words = item.dueAt ? formatTimeLeft(item.dueAt, clock, { overdue: false }) : 'Due soon';
  }
  const red = item.state !== 'due';
  // WCAG 2.5.3: the name holds the visible text in the order it is drawn (words, then title, then +N).
  const name = `Next deadline: ${words}, ${item.title}${more > 0 ? ` and ${more} more` : ''}`;

  return (
    <Link data-next-deadline href={item.href} aria-label={name} className={root} onClick={onNavigate}>
      <span className="hidden shrink-0 lg:inline">Next deadline</span>
      <Pips tone={red ? 'danger' : 'warning'} />
      <span className={cn('shrink-0 font-semibold', red ? 'text-status-danger' : 'text-status-warning')}>{words}</span>
      <span
        className={cn('min-w-0 text-content', drawer ? 'line-clamp-2 break-words' : 'truncate')}
        title={item.title}
      >
        {item.title}
      </span>
      {more > 0 ? <span className="hidden shrink-0 xl:inline">{`+${more}`}</span> : null}
    </Link>
  );
}
