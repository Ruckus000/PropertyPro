'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { AuthError, AuthFrame } from '@/components/auth/auth-frame';
import { Button } from '@/components/ui/button';
import { portalHost, portalUrl } from './front-porch/front-porch-data';
import { clearSignupDraft, readSignupDraft, type SignupDraft } from './front-porch/draft-storage';

interface ProvisioningStatusResponse {
  status: 'pending' | 'provisioning' | 'completed' | 'failed';
  step: string;
  communityId?: number;
}

function stageLabels(isApartment: boolean): string[] {
  return [
    'Creating your portal',
    isApartment ? 'Setting up resident tools' : 'Setting up compliance tools',
    'Finalizing your account',
  ];
}

const MAX_POLLS = 180; // 6 minutes before showing delayed/retry messaging
const POLL_INTERVAL_MS = 2000;
/*
 * Consecutive non-OK responses tolerated before surfacing the delayed state.
 *
 * `if (!res.ok) return;` treated a 429 and a 500 exactly like "still
 * provisioning", so a persistent fault span looked identical to slow work and
 * the user watched a progress bar that could never advance. The sibling signup
 * poll had the same line and its own version of this incident on 2026-09-11.
 *
 * Provisioning is genuinely async and a single blip should not derail it, so
 * this tolerates two and surfaces on the third — about 6 seconds. `handleDelayed`
 * already renders "Check again", which resets `pollCount` and restarts.
 */
const MAX_CONSECUTIVE_FAILURES = 3;

function mapProvisioningStep(step: string): number {
  if (['community_created', 'user_linked'].includes(step)) return 0;
  if (['checklist_generated', 'categories_created', 'preferences_set'].includes(step)) return 1;
  if (['email_sent', 'completed'].includes(step)) return 2;
  return 0;
}

interface ProvisioningProgressProps {
  signupRequestId: string;
}

export function ProvisioningProgress({ signupRequestId }: ProvisioningProgressProps) {
  const router = useRouter();
  const [activeStage, setActiveStage] = useState(0);
  const [completedStages, setCompletedStages] = useState<Set<number>>(new Set());
  const [failed, setFailed] = useState(false);
  const [delayed, setDelayed] = useState(false);
  const [live, setLive] = useState<{ communityId?: number } | null>(null);
  const [draft, setDraft] = useState<Partial<SignupDraft> | null>(null);

  useEffect(() => {
    // Only the draft of THIS signup: on a shared device another person's
    // answers must not decorate this page.
    const saved = readSignupDraft();
    setDraft(saved?.signupRequestId === signupRequestId ? saved : null);
  }, [signupRequestId]);
  const pollCount = useRef(0);
  const consecutiveFailures = useRef(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  // The founder is already signed in: email-first signup signs them in before
  // they pay, and provisioning makes that same account the root manager. So
  // "completed" needs no login step. Show "live" before the dashboard: it is
  // the moment the design celebrates, and the user chooses when to leave it.
  const handleComplete = useCallback(
    (communityId?: number) => {
      stopPolling();
      setLive({ communityId });
    },
    [stopPolling],
  );

  // The poll answers only the signed-in founder; a 401 means the session ended
  // mid-flow. The community is still being set up, so send them to sign in.
  const handleSignedOut = useCallback(() => {
    stopPolling();
    router.push('/auth/login?message=portal-ready');
  }, [router, stopPolling]);

  useEffect(() => {
    if (!live) return;
    clearSignupDraft();
  }, [live]);

  const handleFailure = useCallback(() => {
    stopPolling();
    setFailed(true);
  }, [stopPolling]);

  const handleDelayed = useCallback(() => {
    stopPolling();
    setDelayed(true);
  }, [stopPolling]);

  const poll = useCallback(async () => {
    pollCount.current += 1;

    if (pollCount.current > MAX_POLLS) {
      handleDelayed();
      return;
    }

    try {
      const res = await fetch(
        `/api/v1/auth/provisioning-status?signupRequestId=${encodeURIComponent(signupRequestId)}`,
      );
      if (res.status === 401) {
        handleSignedOut();
        return;
      }
      if (!res.ok) {
        consecutiveFailures.current += 1;
        if (consecutiveFailures.current >= MAX_CONSECUTIVE_FAILURES) {
          handleDelayed();
        }
        return;
      }
      consecutiveFailures.current = 0;
      const json = (await res.json()) as { data?: ProvisioningStatusResponse };
      const data = json.data;
      if (!data) return;

      if (data.status === 'pending') {
        // Webhook hasn't fired yet — show first stage as active, keep polling
        setActiveStage(0);
        return;
      }

      if (data.status === 'provisioning') {
        const stage = mapProvisioningStep(data.step);
        setActiveStage(stage);
        setCompletedStages(new Set(Array.from({ length: stage }, (_, i) => i)));
        return;
      }

      if (data.status === 'completed') {
        setCompletedStages(new Set([0, 1, 2]));
        handleComplete(data.communityId);
        return;
      }

      if (data.status === 'failed') {
        handleFailure();
      }
    } catch {
      // A fetch rejection is the same class of fault as a 5xx — offline, DNS,
      // an aborted request. Counted the same way so it cannot spin silently.
      consecutiveFailures.current += 1;
      if (consecutiveFailures.current >= MAX_CONSECUTIVE_FAILURES) {
        handleDelayed();
      }
    }
  }, [signupRequestId, handleComplete, handleSignedOut, handleFailure, handleDelayed]);

  const startPolling = useCallback(() => {
    stopPolling();
    consecutiveFailures.current = 0;
    void poll();
    intervalRef.current = setInterval(() => void poll(), POLL_INTERVAL_MS);
  }, [poll, stopPolling]);

  useEffect(() => {
    startPolling();
    return () => stopPolling();
  }, [startPolling, stopPolling]);

  const isApartment = draft?.communityType === 'apartment';
  const name = draft?.communityName?.trim() || 'your community';
  const stages = useMemo(() => stageLabels(isApartment), [isApartment]);
  const dashboardHref = live?.communityId ? `/dashboard?communityId=${live.communityId}` : '/select-community';
  const host = draft?.submittedSlug ? portalHost(draft.submittedSlug) : null;

  function retry() {
    pollCount.current = 0;
    setFailed(false);
    setDelayed(false);
    startPolling();
  }

  // One live region, always mounted so a change in its text is announced. Empty
  // when failed or delayed: the AuthError already announces.
  const activeIndex = failed || delayed ? -1 : stages.findIndex((_, i) => !completedStages.has(i) && activeStage === i);
  const statusLine =
    failed || delayed
      ? ''
      : activeIndex >= 0
        ? `${stages[activeIndex]}: in progress.`
        : 'All steps done.';

  if (live) {
    return (
      <AuthFrame
        title={`${draft?.communityName?.trim() || 'Your community'} is live.`}
        description={
          host ? (
            <>
              Your portal is at <span className="font-mono break-words text-content">{host}</span>. Next, post your first
              document — your dashboard walks you through it.
            </>
          ) : (
            'Next, post your first document — your dashboard walks you through it.'
          )
        }
      >
        <div className="flex flex-col gap-3">
          <Button type="button" onClick={() => router.push(dashboardHref)} className="w-full md:w-full">
            Go to your dashboard
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
          {host && draft?.submittedSlug ? (
            <Button asChild variant="outline" className="w-full md:w-full">
              <a href={portalUrl(draft.submittedSlug)}>Visit your portal</a>
            </Button>
          ) : null}
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      title={failed ? 'Setup did not finish' : `Setting up ${name}`}
      description={
        failed
          ? `Something went wrong on our end while setting up ${name}.`
          : delayed
            ? undefined
            : 'This usually takes just a few seconds.'
      }
    >
      <ol className="divide-y divide-edge border-y border-edge">
        {stages.map((label, index) => {
          const isCompleted = completedStages.has(index);
          // Delayed means polling has stopped: nothing on screen may claim activity.
          const isActive = !isCompleted && activeStage === index && !failed && !delayed;
          const isFailed = failed && !isCompleted && activeStage === index;
          const glyph: { kind: StatusGlyphKind; label: string } = isCompleted
            ? { kind: 'done', label: 'Done' }
            : isActive
              ? { kind: 'in-progress', label: 'In progress' }
              : isFailed
                ? { kind: 'overdue', label: 'Failed' }
                : delayed && activeStage === index
                  ? { kind: 'attention', label: 'Waiting' }
                  : { kind: 'not-started', label: 'Not started' };

          return (
            <li key={label} className="flex items-center justify-between gap-3 py-3">
              <span className="text-sm text-content">{label}</span>
              <StatusGlyph kind={glyph.kind} label={glyph.label} />
            </li>
          );
        })}
      </ol>
      <p role="status" className="sr-only">
        {statusLine}
      </p>

      {failed ? (
        <>
          <AuthError word="Setup failed">
            Nothing was charged, and your answers are saved. Our team has been notified and will finish setting up
            your portal — we&apos;ll email you when it&apos;s ready. You can check again, or contact support if you
            need it sooner.
          </AuthError>
          <div className="flex flex-col gap-3">
            <Button type="button" onClick={retry} className="w-full md:w-full">
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Check again
            </Button>
            <Button asChild variant="outline" className="w-full md:w-full">
              <Link href="/contact?from=signup-setup">Contact support</Link>
            </Button>
          </div>
          <p className="text-sm text-content-secondary">
            <Link href="/auth/login" className="text-content-link underline underline-offset-2">
              Go to login
            </Link>
          </p>
        </>
      ) : null}

      {delayed ? (
        <>
          <AuthError tone="warning" word="Taking longer than usual">
            Your portal is still being set up. You don&apos;t need to start over or create another account.
          </AuthError>
          <Button type="button" onClick={retry} className="w-full md:w-full">
            Check again
          </Button>
          <p className="text-sm text-content-secondary">
            <Link href="/auth/login" className="text-content-link underline underline-offset-2">
              Or log in manually
            </Link>
          </p>
        </>
      ) : null}
    </AuthFrame>
  );
}
