'use client';

/**
 * SubmissionDetail — one e-sign request on the page kit: the PDF preview on
 * the left, signers and the activity timeline on the right (split at `xl`).
 * The status word sits beside the title; Download and Cancel are header actions.
 */

import { useCallback, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import { failureMessage } from '@/lib/api/failure-message';
import { declineReason, describeEvent, invitationFailed } from '@/lib/esign/event-labels';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section } from '@propertypro/ui/components/shared/section';
import { PageHeader } from '@/components/shared/page-header';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { EVENT_ICONS, esignStatusGlyph } from './esign-status-config';
import { FinalizeBanner } from './finalize-banner';
import { finalizeReason, isStuckRequest } from '@/lib/esign/finalize-reason';
import { ESIGN_MAX_REMINDERS } from '@propertypro/shared';
import {
  useEsignSubmission,
  useCancelEsignSubmission,
  useSendEsignReminder,
} from '@/hooks/use-esign-submissions';

// pdfjs is the heaviest module on this route and the preview is only one half
// of the page, so it loads on demand and never in the initial bundle.
const PdfViewer = dynamic(() => import('@/components/pdf/pdf-viewer').then((m) => m.PdfViewer), {
  ssr: false,
  loading: () => (
    <div className="space-y-3" role="status" aria-label="Loading PDF preview">
      <Skeleton className="h-[500px] w-full" />
    </div>
  ),
});
import type {
  EsignSignerRecord,
  EsignEventRecord,
} from '@/lib/services/esign-service';
import {
  AlertTriangle,
  Send,
  Ban,
  Download,
  FileSignature,
  User,
  Copy,
  ExternalLink,
  Clock,
} from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard';
// The one rule, shared. It was written privately here, again in `sendReminder`
// (which ENFORCES it with a 422), and a third time as `getSignerContext`'s
// `isWaiting` — so a screen computing it differently offers a button the API
// then refuses.
import { findBlockingPriorSigner } from '@/lib/esign/submission-status';

interface SubmissionDetailProps {
  communityId: number;
  submissionId: number;
}

function formatDateTime(date: Date | string | null): string {
  if (!date) return '\u2014';
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function SubmissionDetail({
  communityId,
  submissionId,
}: SubmissionDetailProps) {
  const { data, isLoading, error } = useEsignSubmission(
    communityId,
    submissionId,
  );

  const cancelMutation = useCancelEsignSubmission(communityId);
  const remindMutation = useSendEsignReminder(communityId);
  const [currentPage, setCurrentPage] = useState(0);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);

  const handleCancel = useCallback(async () => {
    try {
      await cancelMutation.mutateAsync(submissionId);
    } catch (cancelError) {
      // The confirm dialog closes on click, so without this a refused cancel
      // looks like a successful one while signers can still sign.
      toast.error(
        failureMessage(
          cancelError,
          "We couldn't cancel this request. Signers can still sign it. Please try again.",
        ),
      );
      return;
    }
    setCancelDialogOpen(false);
  }, [submissionId, cancelMutation]);

  // Was a silent copy: it wrote to the clipboard and said nothing at all, which
  // is indistinguishable from a broken button. The hook toasts, and says nothing
  // on the prompt fallback rather than claiming a copy the user may have
  // cancelled.
  const { copy } = useCopyToClipboard();
  const copySigningUrl = useCallback(
    async (submissionExternalId: string, slug: string) => {
      await copy(
        `${window.location.origin}/sign/${submissionExternalId}/${slug}`,
        'Signing link copied.',
      );
    },
    [copy],
  );

  const openDownload = useCallback((downloadUrl: string) => {
    window.open(downloadUrl, '_blank', 'noopener,noreferrer');
  }, []);

  const handleRemind = useCallback(
    (signerId: number, recipient: string) => {
      remindMutation.mutate(
        { submissionId, signerId },
        {
          onSuccess: () => toast.success(`Reminder sent to ${recipient}.`),
          onError: (remindError) =>
            toast.error(
              failureMessage(remindError, "We couldn't send that reminder. Please try again."),
            ),
        },
      );
    },
    [remindMutation, submissionId],
  );

  // The header is the same in every state, so the page never loses its <h1>
  // (and the breadcrumb its leaf) while the request loads or fails.
  const fallbackTitle = `Submission #${submissionId}`;

  if (isLoading) {
    return (
      <PageLayout
        template="detail"
        header={<PageHeader title={fallbackTitle} icon={<FileSignature />} />}
      >
        <div className="space-y-6" role="status" aria-label="Loading signing request">
          <div className="rounded-md border border-edge p-6 space-y-4">
            <Skeleton className="h-6 w-[250px]" />
            <Skeleton className="h-4 w-[180px]" />
            <div className="flex gap-3">
              <Skeleton className="h-6 w-[80px] rounded-full" />
              <Skeleton className="h-6 w-[100px] rounded-full" />
            </div>
          </div>
          <div className="rounded-md border border-edge p-6 space-y-3">
            <Skeleton className="h-5 w-[120px]" />
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="h-8 w-8 rounded-full" />
                <Skeleton className="h-4 w-[180px]" />
                <Skeleton className="h-6 w-[70px] rounded-full ml-auto" />
              </div>
            ))}
          </div>
        </div>
      </PageLayout>
    );
  }

  if (error || !data) {
    return (
      <PageLayout
        template="detail"
        header={<PageHeader title={fallbackTitle} icon={<FileSignature />} />}
      >
        <Section className="p-8 text-center">
          <AlertTriangle aria-hidden="true" className="h-8 w-8 mx-auto text-status-warning mb-2" />
          <p className="text-sm text-content-secondary">
            {error
              ? (error as Error).message
              : 'Submission not found.'}
          </p>
          <Link
            href={`/esign?communityId=${communityId}`}
            className="text-sm text-content-link hover:underline mt-4 inline-flex min-h-11 items-center md:min-h-0"
          >
            Back to E-Sign
          </Link>
        </Section>
      </PageLayout>
    );
  }

  const { submission, signers, events } = data;
  const effectiveStatus = submission.effectiveStatus ?? submission.status;
  const submissionGlyph = esignStatusGlyph(effectiveStatus);
  const isPending = effectiveStatus === 'pending';
  // A request that failed or hung while finishing can never complete on its
  // own, so it keeps the one exit a pending request has.
  const canCancel = effectiveStatus === 'pending' || isStuckRequest(submission);

  const title = submission.messageSubject ?? fallbackTitle;
  const finishReason = finalizeReason(submission, signers);
  const downloadUrl = data.downloadUrl;

  return (
    <PageLayout
      template="detail"
      header={
        <PageHeader
          title={title}
          icon={<FileSignature />}
          status={
            <StatusGlyph kind={submissionGlyph.kind} label={submissionGlyph.label} />
          }
          actions={
            downloadUrl || canCancel ? (
              <>
                {downloadUrl ? (
                  <Button variant="outline" onClick={() => openDownload(downloadUrl)}>
                    <Download className="h-4 w-4 mr-2" aria-hidden="true" />
                    Download Signed Document
                  </Button>
                ) : null}
                {canCancel ? (
                  <Button
                    variant="outline"
                    className="border-status-danger-border text-status-danger hover:text-status-danger hover:bg-status-danger-bg"
                    onClick={() => setCancelDialogOpen(true)}
                    disabled={cancelMutation.isPending}
                  >
                    <Ban className="h-4 w-4 mr-1" aria-hidden="true" />
                    Cancel Request
                  </Button>
                ) : null}
              </>
            ) : undefined
          }
        />
      }
    >
      {/* Two-column layout — split at `xl`, not `lg`.
          Measured against the older 260px sidebar that appeared at 1024: the
          content column was 684px (viewport less that sidebar and the page
          gutter; the rail is now 3.5rem from 768 and the full sidebar 14.25rem
          from 1280), so a 5-track grid with
          `gap-6` gives this `col-span-2` rail 259px. Card padding, the `gap-3`
          row and the leading icon take 68 of that, leaving a 157px button row
          against a 175px "Open signing page" button — `flex-wrap` cannot help
          when one item alone exceeds the line. At `xl` the rail is 362px and
          everything fits; below it the page is a single 684px column. */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        {/* Left: PDF preview */}
        <div className="xl:col-span-3">
          <Card className="overflow-hidden">
            {data.previewPdfUrl ? (
              <div className="p-4">
                <PdfViewer
                  pdfUrl={data.previewPdfUrl}
                  currentPage={currentPage}
                  onPageChange={setCurrentPage}
                  onDocumentLoad={({ totalPages }) => {
                    setCurrentPage((page) => Math.min(page, Math.max(totalPages - 1, 0)));
                  }}
                  scale={1}
                  fitToWidth
                />
              </div>
            ) : (
              <div className="relative min-h-[500px] bg-surface-muted flex items-center justify-center">
                <div className="text-center">
                  <FileSignature aria-hidden="true" className="h-12 w-12 mx-auto text-content-disabled mb-3" />
                  <p className="text-sm text-content-secondary">
                    PDF preview unavailable
                  </p>
                </div>
              </div>
            )}
          </Card>
        </div>

        {/* Right: Status + signers + timeline */}
        <div className="xl:col-span-2 space-y-4">
          {finishReason && (
            <FinalizeBanner
              communityId={communityId}
              submissionId={submissionId}
              reason={finishReason}
            />
          )}

          {/* Status header */}
          <Card className="p-4">
            <h2 className="text-sm font-medium text-content mb-3">Details</h2>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <dt className="text-content-tertiary">Created</dt>
                <dd className="text-content">
                  {formatDateTime(submission.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-content-tertiary">Expires</dt>
                <dd className="text-content">
                  {formatDateTime(submission.expiresAt)}
                </dd>
              </div>
              <div>
                <dt className="text-content-tertiary">Signing order</dt>
                <dd className="text-content capitalize">
                  {submission.signingOrder}
                </dd>
              </div>
              {submission.completedAt && (
                <div>
                  <dt className="text-content-tertiary">Completed</dt>
                  <dd className="text-content">
                    {formatDateTime(submission.completedAt)}
                  </dd>
                </div>
              )}
            </dl>
          </Card>

          {/* Signer cards */}
          <Card className="p-4">
            <h3 className="text-sm font-medium text-content mb-3">
              Signers
            </h3>
            <div className="space-y-3">
              {signers.map((signer: EsignSignerRecord) => {
                const signerGlyph = esignStatusGlyph(signer.status, 'signer');
                const blockedBySequence =
                  findBlockingPriorSigner(submission.signingOrder, signers, signer) !== null;
                const showSigningLink =
                  Boolean(signer.slug) &&
                  isPending &&
                  !blockedBySequence &&
                  (signer.status === 'pending' || signer.status === 'opened');
                const emailFailed =
                  isPending &&
                  (signer.status === 'pending' || signer.status === 'opened') &&
                  invitationFailed(signer.id, events);
                const canRemind =
                  isPending &&
                  !blockedBySequence &&
                  (signer.status === 'pending' || signer.status === 'opened') &&
                  signer.reminderCount < ESIGN_MAX_REMINDERS;

                return (
                  <div
                    key={signer.id}
                    className="flex items-start gap-3 p-3 bg-surface-hover rounded-md"
                  >
                    <div className="h-8 w-8 rounded-full bg-surface-muted flex items-center justify-center shrink-0">
                      <User className="h-4 w-4 text-content-tertiary" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-content truncate">
                          {signer.name ?? 'Unnamed'}
                        </span>
                        <StatusGlyph kind={signerGlyph.kind} label={signerGlyph.label} />
                      </div>
                      <p className="text-xs text-content-tertiary truncate">
                        {signer.email}
                      </p>
                      <p className="text-xs text-content-secondary mt-0.5">
                        Role: {signer.role}
                        {signer.completedAt &&
                          ` \u00B7 Signed ${formatDateTime(signer.completedAt)}`}
                      </p>
                      {emailFailed && (
                        <p className="mt-1 flex items-start gap-1.5 text-sm text-content">
                          <AlertTriangle
                            aria-hidden="true"
                            className="mt-0.5 h-4 w-4 shrink-0 text-status-warning"
                          />
                          {signer.name ?? signer.email} may not have received their link. Copy the link or
                          send a reminder.
                        </p>
                      )}
                      {(signer.reminderCount > 0 || signer.lastReminderAt) && (
                        <p className="text-xs text-content-secondary mt-1">
                          {`Reminders sent: ${signer.reminderCount}`}
                          {signer.lastReminderAt &&
                            ` \u00B7 Last reminder ${formatDateTime(signer.lastReminderAt)}`}
                        </p>
                      )}
                      {showSigningLink && signer.slug && (
                        <div className="flex flex-wrap gap-2 mt-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            data-testid={`esign-copy-signing-link-${signer.id}`}
                            onClick={() =>
                              copySigningUrl(submission.externalId, signer.slug!)
                            }
                          >
                            <Copy className="h-3.5 w-3.5 mr-1" />
                            Copy signing link
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid={`esign-open-signing-link-${signer.id}`}
                            onClick={() =>
                              window.open(
                                `/sign/${submission.externalId}/${signer.slug}`,
                                '_blank',
                                'noopener,noreferrer',
                              )
                            }
                          >
                            <ExternalLink className="h-3.5 w-3.5 mr-1" />
                            Open signing page
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            data-testid={`esign-send-reminder-${signer.id}`}
                            onClick={() => handleRemind(signer.id, signer.name ?? signer.email ?? 'the signer')}
                            disabled={remindMutation.isPending || !canRemind}
                          >
                            <Send className="h-3.5 w-3.5 mr-1" />
                            Send reminder
                          </Button>
                        </div>
                      )}
                      {showSigningLink && (
                        <p className="text-xs text-content-secondary mt-2">
                          Share the signing link above if this signer needs a nudge.
                        </p>
                      )}
                      {!showSigningLink && blockedBySequence && isPending && (
                        <p className="text-xs text-content-secondary mt-2">
                          Signing link unlocks after earlier signers complete the document.
                        </p>
                      )}
                      {!showSigningLink && !blockedBySequence && signer.reminderCount >= ESIGN_MAX_REMINDERS && (
                        <p className="text-xs text-content-secondary mt-2">
                          Maximum reminders sent for this signer.
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <AlertDialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Cancel signing request?</AlertDialogTitle>
                <AlertDialogDescription>
                  All pending signatures will be voided. This action cannot be undone.{' '}
                  {submission.sendEmail === false
                    ? 'Nobody will be emailed, because this request does not send email.'
                    : 'Signers whose turn has come will be emailed that it was canceled.'}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Go back</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-status-danger hover:bg-[var(--red-900)]"
                  onClick={handleCancel}
                  disabled={cancelMutation.isPending}
                >
                  {cancelMutation.isPending ? 'Canceling...' : 'Cancel Request'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          {/* Event timeline */}
          <Card className="p-4">
            <h3 className="text-sm font-medium text-content mb-3">
              Activity Timeline
            </h3>
            {events.length === 0 && (
              <p className="text-sm text-content-secondary">No events recorded.</p>
            )}
            <div className="relative">
              {events.map((event: EsignEventRecord, idx: number) => {
                const Icon = EVENT_ICONS[event.eventType] ?? Clock;
                const isLast = idx === events.length - 1;

                return (
                  <div key={event.id} className="flex gap-3 pb-4 last:pb-0">
                    <div className="relative flex flex-col items-center">
                      <div className="h-6 w-6 rounded-full bg-surface-muted flex items-center justify-center shrink-0 z-10">
                        <Icon className="h-3 w-3 text-content-tertiary" />
                      </div>
                      {!isLast && (
                        <div className="w-px flex-1 bg-edge mt-1" />
                      )}
                    </div>
                    <div className="min-w-0 pt-0.5">
                      <p className="text-sm text-content">
                        {describeEvent(event, signers)}
                      </p>
                      {declineReason(event) && (
                        <p className="text-xs text-content-secondary">
                          &ldquo;{declineReason(event)}&rdquo;
                        </p>
                      )}
                      <p className="text-xs text-content-secondary">
                        {formatDateTime(event.createdAt)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </div>
    </PageLayout>
  );
}

export default SubmissionDetail;
