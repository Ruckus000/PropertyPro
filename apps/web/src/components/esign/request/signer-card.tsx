'use client';

/**
 * One signer on the request page, with what the sender can do for them.
 *
 * One or two buttons are in view; the rest sit in a menu so a request with
 * several signers stays calm. Every write needs `canManage`: once the plan has
 * lost E-Sign the card only reads.
 */

import { useRef, useState } from 'react';
import { AlertTriangle, Copy, MoreHorizontal, Send, User } from 'lucide-react';
import { toast } from 'sonner';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import { ESIGN_COPY_LINK_DAYS, ESIGN_MAX_REMINDERS } from '@propertypro/shared';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { failureMessage } from '@/lib/api/failure-message';
import { invitationFailed } from '@/lib/esign/event-labels';
import { signerRoleLabel } from '@/lib/esign/signer-role';
import { findBlockingPriorSigner } from '@/lib/esign/submission-status';
import {
  useEsignSignerCode,
  useResendEsignInvitation,
  useSendEsignReminder,
  type EsignDetailEvent,
  type EsignDetailSigner,
  type EsignDetailSubmission,
} from '@/hooks/use-esign-submissions';
import { esignSignerGlyph } from '../esign-status-config';
import { CorrectDetailsDialog } from './correct-details-dialog';
import { GetLinkDialog } from './get-link-dialog';
import { WaiveCodeDialog } from './waive-code-dialog';

export interface RequestSignerCardProps {
  communityId: number;
  submission: EsignDetailSubmission;
  signers: EsignDetailSigner[];
  signer: EsignDetailSigner;
  events: EsignDetailEvent[];
  canManage: boolean;
}

type OpenDialog = 'link' | 'correct' | 'waive' | null;

function formatDateTime(value: string | null): string {
  if (!value) return 'Never';
  return new Date(value).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Where this signer stands on the emailed code, in words. */
export function describeCodeState(signer: EsignDetailSigner): string {
  if (signer.codeWaived) return 'Let through without a code';
  switch (signer.codeState) {
    case 'sent':
      return 'Code sent';
    case 'verified':
      return 'Code entered';
    case 'locked_out':
      return 'Locked after too many tries';
    default:
      return 'Needs to enter a code';
  }
}

export function RequestSignerCard({
  communityId,
  submission,
  signers,
  signer,
  events,
  canManage,
}: RequestSignerCardProps) {
  const remind = useSendEsignReminder(communityId);
  const resend = useResendEsignInvitation(communityId);
  const code = useEsignSignerCode(communityId);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const linkButtonRef = useRef<HTMLButtonElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  const effective = submission.effectiveStatus ?? submission.status;
  const name = signer.name ?? signer.email;
  const glyph = esignSignerGlyph(effective, signer.status);
  const unsigned = signer.status === 'pending' || signer.status === 'opened';
  const open = effective === 'pending' && unsigned;
  const blocked = findBlockingPriorSigner(submission.signingOrder, signers, signer) !== null;
  const itsTurn = open && !blocked;
  const emailFailed = open && invitationFailed(signer.id, events);

  const canGetLink = canManage && itsTurn;
  const canResend = canManage && itsTurn && emailFailed;
  const canRemind =
    canManage && itsTurn && !emailFailed && signer.reminderCount < ESIGN_MAX_REMINDERS;

  const codeApplies = submission.requireCode;
  // The code guards a signer's own copy too, so someone who signed may still be stuck behind it.
  // Only while their copy can still be downloaded: after that the server refuses either action.
  const copyUntil = submission.completedAt
    ? new Date(submission.completedAt).getTime() + ESIGN_COPY_LINK_DAYS * 24 * 60 * 60 * 1000
    : 0;
  const copyOut = effective === 'completed' && signer.status === 'completed' && Date.now() < copyUntil;
  const codeAsked = codeApplies && !signer.codeWaived && (open || copyOut);
  const showCodeState = codeApplies && (itsTurn || (copyOut && signer.codeState === 'locked_out'));
  const canSendCode = canManage && codeAsked && (itsTurn || copyOut);
  const canWaive = canManage && codeAsked;
  const canRequireAgain = canManage && codeApplies && open && signer.codeWaived;
  const canCorrect = canManage && open;
  const hasMenu = canCorrect || canSendCode || canWaive || canRequireAgain;

  const sendReminder = () =>
    remind.mutate(
      { submissionId: submission.id, signerId: signer.id },
      {
        onSuccess: () => toast.success(`Reminder sent to ${name}.`),
        onError: (err) =>
          toast.error(failureMessage(err, "We couldn't send that reminder. Please try again.")),
      },
    );

  const resendInvitation = () =>
    resend.mutate(
      { submissionId: submission.id, signerId: signer.id },
      {
        onSuccess: () => toast.success(`Invitation sent to ${name}.`),
        onError: (err) =>
          toast.error(failureMessage(err, "We couldn't send that invitation. Please try again.")),
      },
    );

  const runCode = (action: 'resend' | 'require') =>
    code.mutate(
      { submissionId: submission.id, signerId: signer.id, action },
      {
        onSuccess: (result) =>
          toast.success(
            action === 'resend'
              ? result.sentTo
                ? `A new code was sent to ${result.sentTo}.`
                : 'A new code was sent.'
              : `${name} will be asked for a code again.`,
          ),
        onError: (err) =>
          toast.error(
            failureMessage(
              err,
              action === 'resend'
                ? "We couldn't send a new code. Please try again."
                : "We couldn't change that. Please try again.",
            ),
          ),
      },
    );

  return (
    <div className="flex items-start gap-3 rounded-md bg-surface-hover p-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-muted">
        <User aria-hidden="true" className="h-4 w-4 text-content-tertiary" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium text-content">
            {signer.name ?? 'Unnamed'}
          </span>
          <StatusGlyph kind={glyph.kind} label={glyph.label} />
        </div>
        <p className="truncate text-xs text-content-tertiary">{signer.email}</p>
        <p className="mt-0.5 text-xs text-content-secondary">
          Role: {signerRoleLabel(signer.role)}
          {signer.completedAt && ` · Signed ${formatDateTime(signer.completedAt)}`}
        </p>
        {showCodeState ? (
          <p className="mt-0.5 text-xs text-content-secondary">{describeCodeState(signer)}</p>
        ) : null}
        {emailFailed ? (
          <p className="mt-1 flex items-start gap-1.5 text-sm text-content">
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-status-warning"
            />
            {name} may not have received their link.{' '}
            {canManage ? 'Resend the invitation or copy the link.' : null}
          </p>
        ) : null}
        {(signer.reminderCount > 0 || signer.lastReminderAt) && (
          <p className="mt-1 text-xs text-content-secondary">
            {`Reminders sent: ${signer.reminderCount}`}
            {signer.lastReminderAt && ` · Last reminder ${formatDateTime(signer.lastReminderAt)}`}
          </p>
        )}

        {canGetLink || canResend || canRemind || hasMenu ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {canGetLink ? (
              <Button
                ref={linkButtonRef}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDialog('link')}
              >
                <Copy aria-hidden="true" className="size-3.5" />
                Copy Link
              </Button>
            ) : null}
            {canRemind ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={remind.isPending}
                onClick={sendReminder}
              >
                <Send aria-hidden="true" className="size-3.5" />
                Send Reminder
              </Button>
            ) : null}
            {canResend ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={resend.isPending}
                onClick={resendInvitation}
              >
                <Send aria-hidden="true" className="size-3.5" />
                Resend Invitation
              </Button>
            ) : null}
            {hasMenu ? (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button
                    ref={menuButtonRef}
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`More actions for ${name}`}
                  >
                    <MoreHorizontal aria-hidden="true" className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {canCorrect ? (
                    <DropdownMenuItem onSelect={() => setDialog('correct')}>
                      Correct Details
                    </DropdownMenuItem>
                  ) : null}
                  {canSendCode ? (
                    <DropdownMenuItem disabled={code.isPending} onSelect={() => runCode('resend')}>
                      Send New Code
                    </DropdownMenuItem>
                  ) : null}
                  {canWaive ? (
                    <DropdownMenuItem onSelect={() => setDialog('waive')}>
                      Let Through Without Code
                    </DropdownMenuItem>
                  ) : null}
                  {canRequireAgain ? (
                    <DropdownMenuItem disabled={code.isPending} onSelect={() => runCode('require')}>
                      Ask for Code Again
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        ) : null}

        {blocked && effective === 'pending' && unsigned ? (
          <p className="mt-2 text-xs text-content-secondary">
            Signing link unlocks after earlier signers complete the document.
          </p>
        ) : null}
        {itsTurn && signer.reminderCount >= ESIGN_MAX_REMINDERS && !emailFailed ? (
          <p className="mt-2 text-xs text-content-secondary">
            Maximum reminders sent for this signer.
          </p>
        ) : null}
      </div>

      {canManage ? (
        <>
          <GetLinkDialog
            communityId={communityId}
            submissionId={submission.id}
            signer={signer}
            codeRequired={codeApplies && !signer.codeWaived}
            open={dialog === 'link'}
            onOpenChange={(next) => setDialog(next ? 'link' : null)}
            returnFocusRef={linkButtonRef}
          />
          <CorrectDetailsDialog
            communityId={communityId}
            submissionId={submission.id}
            signer={signer}
            sendEmail={submission.sendEmail}
            itsTurn={itsTurn}
            open={dialog === 'correct'}
            onOpenChange={(next) => setDialog(next ? 'correct' : null)}
            returnFocusRef={menuButtonRef}
          />
          <WaiveCodeDialog
            communityId={communityId}
            submissionId={submission.id}
            signer={signer}
            open={dialog === 'waive'}
            onOpenChange={(next) => setDialog(next ? 'waive' : null)}
            returnFocusRef={menuButtonRef}
          />
        </>
      ) : null}
    </div>
  );
}
