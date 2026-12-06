'use client';

/**
 * SubmissionDetail — one e-sign request on the page kit: the PDF preview on
 * the left, signers and the activity timeline on the right (split at `xl`).
 * The status word sits beside the title; Download and Cancel are header actions.
 */

import { useCallback, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import { failureMessage } from '@/lib/api/failure-message';
import { declineReason, describeEvent } from '@/lib/esign/event-labels';
import { describeExpiry } from '@/lib/esign/submission-status';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section } from '@propertypro/ui/components/shared/section';
import { PageHeader } from '@/components/shared/page-header';
import { EVENT_ICONS, esignStatusGlyph } from './esign-status-config';
import { FinalizeBanner } from './finalize-banner';
import { filingReason, finalizeReason, isStuckRequest } from '@/lib/esign/finalize-reason';
import { useEsignSubmission, type EsignDetailEvent } from '@/hooks/use-esign-submissions';
import { CancelRequestDialog } from './request/cancel-request-dialog';
import { ChangeExpiryDialog } from './request/change-expiry-dialog';
import { RequireCodeSwitch } from './request/code-switch';
import { PlanLostBanner } from './request/plan-lost-banner';
import { RequestSignerCard } from './request/signer-card';
import { CheckCopy } from './request/check-copy';
import { describeDevice } from '@/lib/esign/device';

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
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  Clock,
  Download,
  FileSignature,
  Repeat,
} from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';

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
  const { data, isLoading, error, refetch } = useEsignSubmission(communityId, submissionId);

  const [currentPage, setCurrentPage] = useState(0);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [expiryOpen, setExpiryOpen] = useState(false);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const expiryButtonRef = useRef<HTMLButtonElement | null>(null);

  const openDownload = useCallback((downloadUrl: string) => {
    window.open(downloadUrl, '_blank', 'noopener,noreferrer');
  }, []);

  // The header is the same in every state, so the page never loses its <h1>
  // (and the breadcrumb its leaf) while the request loads or fails.
  const fallbackTitle = `Request #${submissionId}`;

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
              ? failureMessage(error, "We couldn't load this request. Please try again.")
              : 'We could not find this request.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            {error ? (
              <Button type="button" variant="outline" onClick={() => void refetch?.()}>
                Try Again
              </Button>
            ) : null}
            <Link
              href={`/esign?communityId=${communityId}`}
              className="text-sm text-content-link hover:underline inline-flex min-h-11 items-center md:min-h-0"
            >
              Back to E-Sign
            </Link>
          </div>
        </Section>
      </PageLayout>
    );
  }

  const { submission, signers, events, canManage } = data;
  const effectiveStatus = submission.effectiveStatus ?? submission.status;
  const submissionGlyph = esignStatusGlyph(effectiveStatus);
  const isPending = effectiveStatus === 'pending';
  const isExpired = effectiveStatus === 'expired';
  // A request that failed or hung while finishing can never complete on its
  // own, so it keeps the one exit a pending request has. An expired one can
  // still be canceled: it is the only way to put it on the record.
  const canCancel = isPending || isExpired || isStuckRequest(submission);
  const canSendAgain =
    canManage && (effectiveStatus === 'declined' || effectiveStatus === 'cancelled' || isExpired);
  // A starter form is drawn anew for the resident, never sent again from its old PDF.
  const starterKey = starterKeyOf(events);
  const sendAgainHref = starterKey
    ? `/esign/templates/starter/${encodeURIComponent(starterKey)}?communityId=${communityId}&fromRequestId=${submissionId}`
    : `/esign/submissions/new?communityId=${communityId}&fromRequestId=${submissionId}`;

  const title = submission.messageSubject?.trim() || data.templateName?.trim() || fallbackTitle;
  const finishReason = finalizeReason(submission, signers);
  const fileReason = finishReason ? null : filingReason(submission);
  const downloadUrl = data.downloadUrl;
  const timeLeft = isPending || isExpired ? describeExpiry(submission.expiresAt) : null;
  const hasActions = Boolean(downloadUrl) || canCancel || canSendAgain || (canManage && isExpired);

  return (
    <PageLayout
      template="detail"
      banner={canManage ? undefined : <PlanLostBanner />}
      header={
        <PageHeader
          title={title}
          icon={<FileSignature />}
          status={
            <StatusGlyph kind={submissionGlyph.kind} label={submissionGlyph.label} />
          }
          actions={
            hasActions ? (
              <>
                {canManage && isExpired ? (
                  // The way back from expired is the one thing worth doing here.
                  <Button ref={expiryButtonRef} onClick={() => setExpiryOpen(true)}>
                    <CalendarClock className="h-4 w-4 mr-2" aria-hidden="true" />
                    Change Expiration
                  </Button>
                ) : null}
                {canSendAgain ? (
                  <Button asChild variant="outline">
                    <Link href={sendAgainHref}>
                      <Repeat className="h-4 w-4 mr-2" aria-hidden="true" />
                      Send Again
                    </Link>
                  </Button>
                ) : null}
                {downloadUrl ? (
                  <Button variant="outline" onClick={() => openDownload(downloadUrl)}>
                    <Download className="h-4 w-4 mr-2" aria-hidden="true" />
                    Download Signed Document
                  </Button>
                ) : null}
                {canCancel ? (
                  <Button
                    ref={cancelButtonRef}
                    variant="outline"
                    className="border-status-danger-border text-status-danger hover:text-status-danger hover:bg-status-danger-bg"
                    onClick={() => setCancelOpen(true)}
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
          against a 175px button — `flex-wrap` cannot help when one item alone
          exceeds the line. At `xl` the rail is 362px and everything fits; below
          it the page is a single 684px column. */}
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
          {fileReason && (
            <FinalizeBanner
              communityId={communityId}
              submissionId={submissionId}
              reason={fileReason}
              step="file"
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
                  {submission.expiresAt ? formatDateTime(submission.expiresAt) : 'Does not expire'}
                  {timeLeft ? <span className="block text-content-secondary">{timeLeft.label}</span> : null}
                  {canManage && isPending ? (
                    <Button
                      ref={expiryButtonRef}
                      type="button"
                      variant="link"
                      size="sm"
                      className="flex px-0"
                      onClick={() => setExpiryOpen(true)}
                    >
                      Change Expiration
                    </Button>
                  ) : null}
                </dd>
              </div>
              <div>
                <dt className="text-content-tertiary">Signing order</dt>
                <dd className="text-content">
                  {submission.signingOrder === 'sequential' ? 'One after another' : 'Everyone at once'}
                </dd>
              </div>
              <div>
                <dt className="text-content-tertiary">Emailed code</dt>
                <dd className="flex items-center gap-2 text-content">
                  {submission.requireCode ? 'On' : 'Off'}
                  {canManage && isPending ? (
                    <span className="inline-flex min-h-11 items-center md:min-h-0">
                      <RequireCodeSwitch
                        communityId={communityId}
                        submissionId={submission.id}
                        requireCode={submission.requireCode}
                      />
                    </span>
                  ) : null}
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

          {submission.documentHash ? <CheckCopy documentHash={submission.documentHash} /> : null}

          {/* Signer cards */}
          <Card className="p-4">
            <h2 className="text-sm font-medium text-content mb-3">
              Signers
            </h2>
            <div className="space-y-3">
              {signers.map((signer) => (
                <RequestSignerCard
                  key={signer.id}
                  communityId={communityId}
                  submission={submission}
                  signers={signers}
                  signer={signer}
                  events={events}
                  canManage={canManage}
                />
              ))}
            </div>
          </Card>

          <CancelRequestDialog
            communityId={communityId}
            submissionId={submissionId}
            sendEmail={submission.sendEmail !== false}
            open={cancelOpen}
            onOpenChange={setCancelOpen}
            returnFocusRef={cancelButtonRef}
          />
          {canManage ? (
            <ChangeExpiryDialog
              communityId={communityId}
              submission={submission}
              expired={isExpired}
              open={expiryOpen}
              onOpenChange={setExpiryOpen}
              returnFocusRef={expiryButtonRef}
            />
          ) : null}

          {/* Event timeline */}
          <Card className="p-4">
            <h2 className="text-sm font-medium text-content mb-3">
              Activity Timeline
            </h2>
            {events.length === 0 && (
              <p className="text-sm text-content-secondary">No events recorded.</p>
            )}
            <div className="relative">
              {events.map((event: EsignDetailEvent, idx: number) => {
                const Icon = EVENT_ICONS[event.eventType] ?? Clock;
                const isLast = idx === events.length - 1;
                const reason = declineReason(event);
                // A signer's own act (opening, signing, declining) records where it came from.
                const device = describeDevice(event.userAgent);
                const from =
                  event.signerId !== null && event.eventType !== 'consent_given' && (event.ipAddress || device)
                    ? [event.ipAddress ? `IP ${event.ipAddress}` : null, device].filter(Boolean).join(', ')
                    : null;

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
                      {reason && (
                        <p className="text-xs text-content-secondary">
                          &ldquo;{reason}&rdquo;
                        </p>
                      )}
                      {from && <p className="text-xs text-content-secondary">From {from}</p>}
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

/** The starter form a request sent, from its `created` event, or null. */
function starterKeyOf(events: ReadonlyArray<{ eventType: string; eventData: unknown }>): string | null {
  const created = events.find((event) => event.eventType === 'created');
  const data = created?.eventData;
  if (!data || typeof data !== 'object') return null;
  const starter = (data as Record<string, unknown>).starter;
  if (!starter || typeof starter !== 'object') return null;
  const key = (starter as Record<string, unknown>).key;
  return typeof key === 'string' && key ? key : null;
}
