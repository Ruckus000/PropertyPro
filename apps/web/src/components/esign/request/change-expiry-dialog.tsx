'use client';

/**
 * Move a request's expiration, or remove it. On an expired request this is how
 * it comes back: the sender picks a new day and signers can sign again.
 */

import { useState, type RefObject } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { failureMessage } from '@/lib/api/failure-message';
import { useUpdateEsignSubmission } from '@/hooks/use-esign-submissions';

const DAY_MS = 24 * 60 * 60 * 1000;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** `YYYY-MM-DD` in the browser's own zone, which is what a date input speaks. */
export function toDateInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The last moment of that day in the browser's zone, as an ISO instant. */
export function endOfLocalDay(value: string): string {
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 23, 59, 59, 999).toISOString();
}

/** The browser's zone, which is the one the day is counted in. */
function zoneName(): string {
  const part = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' })
    .formatToParts(new Date())
    .find((candidate) => candidate.type === 'timeZoneName');
  return part?.value ?? 'your time';
}

export interface ChangeExpiryDialogProps {
  communityId: number;
  submission: { id: number; expiresAt: string | null; sendEmail: boolean };
  /** The request has already expired. */
  expired: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef: RefObject<HTMLElement | null>;
}

function Form({
  update,
  submission,
  expired,
  onDone,
}: Pick<ChangeExpiryDialogProps, 'submission' | 'expired'> & {
  update: ReturnType<typeof useUpdateEsignSubmission>;
  onDone: () => void;
}) {
  const current = submission.expiresAt ? toDateInput(new Date(submission.expiresAt)) : null;
  const tomorrow = toDateInput(new Date(Date.now() + DAY_MS));
  // The server allows up to 365 days from now; the end of day 364 is the last whole day inside that.
  const latest = toDateInput(new Date(Date.now() + 364 * DAY_MS));
  const [date, setDate] = useState(current && current >= tomorrow ? current : '');
  const [never, setNever] = useState(submission.expiresAt === null);
  const [error, setError] = useState<string | null>(null);

  const valid = never || (date !== '' && date >= tomorrow && date <= latest);
  const changed = never ? current !== null : date !== current;
  const canSave = valid && (changed || expired) && !update.isPending;

  const save = () => {
    setError(null);
    update.mutate(
      { submissionId: submission.id, expiresAt: never ? null : endOfLocalDay(date) },
      {
        onSuccess: () => {
          toast.success(never ? 'This request no longer expires.' : 'Expiration changed.');
          onDone();
        },
        onError: (err) =>
          setError(failureMessage(err, "We couldn't change the expiration. Please try again.")),
      },
    );
  };

  return (
    <>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="esign-expiry-date">Expires at the end of</Label>
          <Input
            id="esign-expiry-date"
            type="date"
            min={tomorrow}
            max={latest}
            value={date}
            disabled={never}
            onChange={(event) => setDate(event.target.value)}
          />
        </div>
        <p className="text-sm text-content-secondary">
          The day ends at midnight {zoneName()}. Tomorrow is the earliest you can pick.
        </p>
        <label className="flex min-h-11 items-center gap-2 text-sm text-content md:min-h-0">
          <input
            type="checkbox"
            checked={never}
            onChange={(event) => setNever(event.target.checked)}
            className="size-4 rounded border-edge-control"
          />
          Does not expire
        </label>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-status-danger">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={update.isPending}>
          Go Back
        </Button>
        <Button type="button" onClick={save} disabled={!canSave}>
          {update.isPending ? 'Saving…' : 'Save'}
        </Button>
      </DialogFooter>
    </>
  );
}

export function ChangeExpiryDialog({
  open,
  onOpenChange,
  returnFocusRef,
  expired,
  submission,
  communityId,
}: ChangeExpiryDialogProps) {
  const update = useUpdateEsignSubmission(communityId);
  return (
    <Dialog open={open} onOpenChange={(next) => !update.isPending && onOpenChange(next)}>
      <DialogContent
        size="sm"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Change expiration</DialogTitle>
          <DialogDescription>
            {expired
              ? 'Pick a new day and signers can sign this request again.'
              : 'Signers can sign until the end of the day you pick.'}
            {expired && submission.sendEmail ? ' Signers whose turn it is will be emailed.' : ''}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <Form
            update={update}
            submission={submission}
            expired={expired}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
