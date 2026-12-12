'use client';

/**
 * PrintRunningHead — the page's title, the community and a printed-at stamp over
 * an ink rule, at the top of the first printed page. It is `data-print-only`
 * (globals.css), so it never shows on screen.
 *
 * Page 1 only, by decision: browsers repeat only a table header reliably, and
 * the shell's content is not a table. (The audit record prints its head inside
 * its `<thead>`, so there it repeats.)
 *
 * The title is read on `beforeprint` (`readPageTitle`, as the breadcrumb trail does), because pages own
 * their titles and the shell does not know them; `document.title` is the
 * fallback. The stamp is taken at the same moment, in the community's zone.
 */
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { readPageTitle } from './shell-breadcrumbs';
import { formatDeadlineStamp } from '@/lib/meetings/meeting-status';

interface PrintRunningHeadProps {
  communityName: string | null;
  /** IANA zone the community's dates are read in; the browser's zone when absent. */
  timeZone: string | null;
}

export function PrintRunningHead({ communityName, timeZone }: PrintRunningHeadProps) {
  const [title, setTitle] = useState('');
  const [stamp, setStamp] = useState('');

  useEffect(() => {
    const onBeforePrint = () => {
      // flushSync: a state update in a native listener otherwise renders in a later
      // task, after the browser has already taken the print layout (blank or stale head).
      const nextTitle = readPageTitle() || document.title;
      const nextStamp = formatDeadlineStamp(new Date(), timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
      flushSync(() => {
        setTitle(nextTitle);
        setStamp(nextStamp);
      });
    };
    window.addEventListener('beforeprint', onBeforePrint);
    return () => window.removeEventListener('beforeprint', onBeforePrint);
  }, [timeZone]);

  return (
    <div data-print-only className="mb-4 border-b border-content pb-2">
      <p className="text-lg font-medium text-content">{title}</p>
      <p className="text-sm text-content-secondary">
        {communityName ? <span>{communityName}</span> : null}
        {communityName && stamp ? ' · ' : null}
        {stamp ? <span>Printed {stamp}</span> : null}
      </p>
    </div>
  );
}
