'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { PendingCheckIn } from './use-visitor-staff-actions';

interface DeniedMatchWarningProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * What is being asked, or null before anything was. Its identity matters: a new one,
   * while open, moves focus and is announced, and the buttons answer only this one.
   */
  question: PendingCheckIn | null;
  retryState: 'idle' | 'running' | 'failed';
  checkingIn: boolean;
  onRetry: (question: PendingCheckIn) => Promise<void> | void;
  onConfirm: (question: PendingCheckIn) => Promise<void> | void;
  onCloseAutoFocus: (event: Event) => void;
}

/**
 * Asked before a check-in that the denied list did not clear. One dialog for both
 * reasons, so a retry that finds a match changes what it says instead of closing
 * one dialog and opening another.
 */
export function DeniedMatchWarning({
  open,
  onOpenChange,
  question,
  retryState,
  checkingIn,
  onRetry,
  onConfirm,
  onCloseAutoFocus,
}: DeniedMatchWarningProps) {
  const matches = question?.matches ?? null;
  const visitorName = question?.visitor.visitorName ?? 'This visitor';
  const unchecked = matches === null;
  const title = unchecked ? 'Denied list not checked' : 'Denied-list match found';
  const description = unchecked
    ? `We couldn't check ${visitorName} against the denied list, so they aren't checked in yet. Try again, or check the list yourself before letting them in.`
    : `${visitorName} matched one or more denied-entry records. Review the matches before checking this visitor in.`;

  // The question can change while the dialog is open: a retry finds a match, or the next
  // visitor is asked about. Focus goes to the safe button, because it may be resting on
  // "Check In Anyway" and a second press would check in someone nobody was asked about.
  const cancelRef = useRef<HTMLButtonElement>(null);
  const asked = useRef<PendingCheckIn | null>(null);
  const [announcement, setAnnouncement] = useState('');
  useLayoutEffect(() => {
    // Not reset on close: the dialog stays mounted while it animates out, and a question
    // that arrives then reopens it with focus still where the last press left it.
    if (!open || asked.current === question) return;
    const first = asked.current === null;
    asked.current = question;
    cancelRef.current?.focus();
    setAnnouncement(first ? '' : `${title}. ${description}`);
  }, [open, question, title, description]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {description}
          </DialogDescription>
        </DialogHeader>

        <p role="status" className="sr-only">
          {announcement}
        </p>

        {unchecked && retryState === 'failed' ? (
          <p role="alert" className="text-sm text-status-danger">
            <strong className="font-semibold">Error:</strong> We still couldn&apos;t check the denied list.
          </p>
        ) : null}

        {unchecked ? null : (
          <div className="space-y-3">
            {matches.map((match) => (
              <div key={match.id} className="rounded-lg border border-status-warning-bg bg-status-warning-bg p-3">
                <p className="font-medium text-sm">{match.fullName}</p>
                <p className="mt-1 text-sm text-content-secondary">{match.reason}</p>
                {match.vehiclePlate ? (
                  <p className="mt-1 text-xs text-content-tertiary">Plate: {match.vehiclePlate}</p>
                ) : null}
              </div>
            ))}
          </div>
        )}

        {/* The gap is for phones, where the footer stacks: "Check In Anyway" must not touch "Try Again". */}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button ref={cancelRef} type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={unchecked ? 'outline' : 'default'}
            aria-disabled={checkingIn}
            onClick={(event) => {
              // The second click of a double-click may land on the next visitor's question.
              if (question && event.detail <= 1) void onConfirm(question);
            }}
          >
            {checkingIn ? 'Checking In…' : 'Check In Anyway'}
          </Button>
          {unchecked ? (
            // Not `disabled` while it runs: a disabled button drops keyboard focus.
            <Button type="button" aria-disabled={retryState === 'running'} onClick={() => question && void onRetry(question)}>
              {retryState === 'running' ? 'Checking…' : 'Try Again'}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
