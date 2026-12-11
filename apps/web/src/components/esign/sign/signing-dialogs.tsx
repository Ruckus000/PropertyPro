'use client';

/** The two confirm dialogs: sign on paper instead, and decline to sign. */

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function PaperDialog({
  open,
  onOpenChange,
  association,
  note,
  onNoteChange,
  error,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  association: string | undefined;
  note: string;
  onNoteChange: (value: string) => void;
  /** The words for a failed request, or null when it has not failed. */
  error: string | null;
  pending: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sign on paper instead?</DialogTitle>
          <DialogDescription>
            We will tell {association ?? 'the association'} that you want to sign on paper. This
            electronic request then ends for everyone on it, and it cannot be signed here.
          </DialogDescription>
        </DialogHeader>
        <label htmlFor="paper-note" className="text-sm font-medium text-content">
          Note for the association (optional)
        </label>
        <textarea
          id="paper-note"
          value={note}
          onChange={(e) => onNoteChange(e.target.value)}
          placeholder="For example, the best way to reach you"
          className="h-24 w-full resize-none rounded-sm border border-edge-control px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        />
        {error !== null && (
          <p role="alert" className="text-sm text-status-danger">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Go back
          </Button>
          <Button onClick={onConfirm} loading={pending}>
            {pending ? 'Sending...' : 'Sign on paper'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeclineDialog({
  open,
  onOpenChange,
  reason,
  onReasonChange,
  error,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason: string;
  onReasonChange: (value: string) => void;
  /** The words for a failed request, or null when it has not failed. */
  error: string | null;
  pending: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Decline to sign?</DialogTitle>
          <DialogDescription>
            Your decision is recorded, and you will not be able to sign this request. Any
            reason you give is shared with the sender and the association's managers.
          </DialogDescription>
        </DialogHeader>
        <label htmlFor="decline-reason" className="text-sm font-medium text-content">
          Reason (optional)
        </label>
        <textarea
          id="decline-reason"
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
          className="h-24 w-full resize-none rounded-sm border border-edge-control px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        />
        {error !== null && (
          <p role="alert" className="text-sm text-status-danger">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Go back
          </Button>
          <Button variant="destructive" onClick={onConfirm} loading={pending}>
            {pending ? 'Declining...' : 'Decline to sign'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
