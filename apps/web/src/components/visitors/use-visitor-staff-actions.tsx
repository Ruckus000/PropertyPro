'use client';

import { useState, useMemo, useCallback, useRef } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import {
  useCheckinVisitor,
  useCheckoutVisitor,
  useRevokeVisitor,
  type VisitorListItem,
} from '@/hooks/use-visitors';
import { fetchDeniedMatches, type DeniedMatchItem } from '@/hooks/use-denied-visitors';
import { failureMessage } from '@/lib/api/failure-message';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import type { VisitorColumnActions } from './visitor-columns';
import { DeniedMatchWarning } from './DeniedMatchWarning';

/** A refused check-in (expired, not yet valid, wrong day) must say why at the gate. */
function showMutationError(error: unknown) {
  toast.error(failureMessage(error, "We couldn't update this visitor. Please try again."));
}

/** A request that hangs must not leave the attendant with a button that does nothing. */
const LOOKUP_TIMEOUT_MS = 10_000;

/** A check-in waiting on the attendant: the denied list matched, or (`null`) could not be read. */
export interface PendingCheckIn {
  visitor: VisitorListItem;
  matches: DeniedMatchItem[] | null;
  opener: Element | null;
}

/**
 * The gate actions both staff views share: check in (pausing when the
 * denied list matches or cannot be read), check out, and revoke (with its reason dialog). `dialogs`
 * must be rendered once by the view.
 */
export function useVisitorStaffActions(communityId: number): {
  actions: VisitorColumnActions;
  dialogs: ReactNode;
} {
  // A queue, because two checks can be in flight at once and neither may replace the
  // other's question. The ref is what an answer that arrives late is compared with.
  const [pending, setPending] = useState<PendingCheckIn[]>([]);
  const pendingRef = useRef<PendingCheckIn[]>([]);
  const checking = useRef(new Set<number>());
  const confirming = useRef(false);
  // The last one closed: what the dialog still says while it animates out, and where focus goes.
  const closed = useRef<PendingCheckIn | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);
  const [retryState, setRetryState] = useState<'idle' | 'running' | 'failed'>('idle');
  const [revokeTarget, setRevokeTarget] = useState<VisitorListItem | null>(null);
  const [revokeReason, setRevokeReason] = useState('');

  const checkinMutation = useCheckinVisitor(communityId);
  const checkoutMutation = useCheckoutVisitor(communityId);
  const revokeMutation = useRevokeVisitor(communityId);

  const updatePending = useCallback((next: PendingCheckIn[]) => {
    pendingRef.current = next;
    setPending(next);
  }, []);

  // null means "could not be read": refused, garbled, or no answer in time. Never [].
  const lookUp = useCallback(
    async (visitor: VisitorListItem): Promise<DeniedMatchItem[] | null> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const tooSlow = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), LOOKUP_TIMEOUT_MS);
      });
      const answer = fetchDeniedMatches(communityId, visitor.visitorName, visitor.vehiclePlate);
      return Promise.race([answer.catch(() => null), tooSlow]).finally(() => clearTimeout(timer));
    },
    [communityId],
  );

  const handleCheckIn = useCallback(
    async (visitor: VisitorListItem) => {
      const asking = pendingRef.current.some((p) => p.visitor.id === visitor.id);
      if (asking || checking.current.has(visitor.id)) return;
      checking.current.add(visitor.id);
      const pressed = document.activeElement;
      try {
        const matches = await lookUp(visitor);
        if (matches === null || matches.length > 0) {
          updatePending([...pendingRef.current, { visitor, matches, opener: pressed }]);
          return;
        }
        await checkinMutation.mutateAsync(visitor.id).catch(showMutationError);
      } finally {
        checking.current.delete(visitor.id);
      }
    },
    [checkinMutation, lookUp, updatePending],
  );

  const handleCheckOut = useCallback(
    async (visitor: VisitorListItem) => {
      await checkoutMutation.mutateAsync(visitor.id).catch(showMutationError);
    },
    [checkoutMutation],
  );

  const closeCurrent = useCallback(() => {
    const [current, ...rest] = pendingRef.current;
    if (current) closed.current = current;
    setRetryState('idle');
    updatePending(rest);
  }, [updatePending]);

  // `asked` is the question the button was drawn for. The queue moves on before the screen
  // does, so a held Enter or a late tap must not answer a question nobody has seen yet.
  const checkInCurrent = useCallback(async (asked: PendingCheckIn) => {
    const current = pendingRef.current[0];
    if (current !== asked || confirming.current) return;
    confirming.current = true;
    setCheckingIn(true);
    try {
      await checkinMutation.mutateAsync(current.visitor.id).catch(showMutationError);
    } finally {
      confirming.current = false;
      setCheckingIn(false);
    }
    closeCurrent();
  }, [checkinMutation, closeCurrent]);

  const retryCurrent = useCallback(async (asked: PendingCheckIn) => {
    const current = pendingRef.current[0];
    if (current !== asked || confirming.current || retryState === 'running') return;
    setRetryState('running');
    const matches = await lookUp(current.visitor);
    // Cancelled, or already being checked in, while this ran: its answer decides nothing.
    if (pendingRef.current[0] !== current || confirming.current) return;
    if (matches === null) {
      setRetryState('failed');
    } else if (matches.length > 0) {
      setRetryState('idle');
      updatePending([{ ...current, matches }, ...pendingRef.current.slice(1)]);
    } else {
      await checkInCurrent(current);
    }
  }, [checkInCurrent, lookUp, retryState, updatePending]);

  const handleRevoke = useCallback((visitor: VisitorListItem) => {
    setRevokeTarget(visitor);
    setRevokeReason('');
  }, []);

  const actions: VisitorColumnActions = useMemo(
    () => ({
      onCheckIn: handleCheckIn,
      onCheckOut: handleCheckOut,
      onRevoke: handleRevoke,
    }),
    [handleCheckIn, handleCheckOut, handleRevoke],
  );

  const shown = pending[0] ?? closed.current;
  const dialogs = (
    <>
      <DeniedMatchWarning
        open={pending.length > 0}
        question={shown}
        onOpenChange={(open) => {
          if (!open && !confirming.current) closeCurrent();
        }}
        checkingIn={checkingIn}
        retryState={retryState}
        onRetry={retryCurrent}
        onConfirm={checkInCurrent}
        onCloseAutoFocus={(event) => {
          // The dialog has no trigger, so Radix would drop focus on the page body.
          event.preventDefault();
          const pressed = closed.current?.opener;
          if (pressed instanceof HTMLElement) pressed.focus();
        }}
      />

      <Dialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setRevokeTarget(null);
            setRevokeReason('');
          }
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Revoke Visitor Pass</DialogTitle>
            <DialogDescription>
              Add a reason for revoking {revokeTarget?.visitorName}&apos;s pass.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={revokeReason}
            onChange={(event) => setRevokeReason(event.target.value)}
            placeholder="Required reason"
            rows={4}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setRevokeTarget(null);
                setRevokeReason('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!revokeReason.trim() || revokeMutation.isPending}
              onClick={async () => {
                if (!revokeTarget) return;
                try {
                  await revokeMutation.mutateAsync({
                    visitorId: revokeTarget.id,
                    reason: revokeReason.trim(),
                  });
                } catch (error) {
                  // The pass is still valid: keep the dialog and its reason.
                  showMutationError(error);
                  return;
                }
                setRevokeTarget(null);
                setRevokeReason('');
              }}
            >
              {revokeMutation.isPending ? 'Revoking...' : 'Revoke Pass'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );

  return { actions, dialogs };
}
