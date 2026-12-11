'use client';

/**
 * PollingClient — Client component for State 2 (webhook pending).
 *
 * Polls by calling router.refresh() at 5s intervals for up to 60s.
 * When the server re-renders and the demo is no longer is_demo=true,
 * the parent server component will render State 4 (conversion complete)
 * instead of this polling client.
 *
 * The three steps carry a glyph and a word each, so progress is never colour
 * alone; the block is a polite live region.
 */

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';

const POLL_INTERVAL_MS = 5_000;
const MAX_POLL_MS = 60_000;

function Steps({ timedOut }: { timedOut: boolean }) {
  const steps: { label: string; kind: StatusGlyphKind; word: string }[] = [
    { label: 'Payment received', kind: 'done', word: 'Done' },
    timedOut
      ? { label: 'Setting up your community', kind: 'attention', word: 'Taking longer' }
      : { label: 'Setting up your community', kind: 'in-progress', word: 'In progress' },
    { label: 'Welcome email', kind: 'not-started', word: 'Not started' },
  ];
  return (
    <ol className="mt-6 space-y-3 border-t border-edge pt-6">
      {steps.map((step) => (
        <li key={step.label} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <span className="text-sm font-medium text-content">{step.label}</span>
          <StatusGlyph kind={step.kind} label={step.word} />
        </li>
      ))}
    </ol>
  );
}

export function PollingClient() {
  const router = useRouter();
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (timedOut) return;

    const startTime = Date.now();

    const interval = setInterval(() => {
      if (Date.now() - startTime >= MAX_POLL_MS) {
        clearInterval(interval);
        setTimedOut(true);
        return;
      }
      router.refresh();
    }, POLL_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [router, timedOut]);

  return (
    <div role="status" aria-live="polite">
      {timedOut ? (
        <>
          <h1 className="font-display text-2xl font-medium text-content">
            This is taking longer than expected
          </h1>
          <p className="mt-3 text-base text-content-secondary">
            Check your email for login instructions. Your community will be ready shortly.
          </p>
        </>
      ) : (
        <>
          <h1 className="font-display text-2xl font-medium text-content">
            Setting up your community…
          </h1>
          <p className="mt-3 text-base text-content-secondary">
            This usually takes a few seconds. Please don&apos;t close this page.
          </p>
        </>
      )}
      <Steps timedOut={timedOut} />
    </div>
  );
}
