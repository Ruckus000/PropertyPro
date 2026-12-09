'use client';

import { useState } from 'react';
import { AlertBanner } from '@propertypro/ui/components/shared/alert-banner';
import {
  Section,
  SectionError,
  SectionFooter,
  SectionHeader,
  SectionRow,
} from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  isExportJobInFlight,
  useCancelExportJob,
  useDownloadExportPart,
  useExportJob,
  useExportJobs,
  useRequestExportJob,
  type ExportJob,
} from '@/hooks/use-export-job';
import { ReauthModal } from '@/components/auth/reauth-modal';
import { failureMessage } from '@/lib/api/failure-message';
import { ApiRequestError } from '@/lib/api/request-json';
import { useReauth } from '@/hooks/use-reauth';
import { formatBytes } from '@/lib/utils/format-bytes';

interface ExportJobCardProps {
  communityId: number;
}

/**
 * Full-archive export: request, watch, download.
 *
 * The section deliberately shows warnings as prominently as the download button.
 * An export that looks complete but silently dropped a document file is worse
 * than one that failed, because the gap is only discovered when the record is
 * needed — so the manifest's warnings are surfaced here, in the poll response,
 * and in the completion email. They are a row with a warning glyph and word
 * (not a banner), so the list of what was left out reads as part of the job.
 *
 * Its worker resumes across invocations — see export-worker.ts for how the
 * volume cursor and the within-table cursor each avoid re-writing work already
 * done.
 *
 * See docs/audits/2026-08-09-legal-risk-audit.md F-07.
 */
export function ExportJobCard({ communityId }: ExportJobCardProps) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const { triggerReauth, isOpen, onCancel, verify } = useReauth();
  const jobsQuery = useExportJobs(communityId);
  const requestJob = useRequestExportJob(communityId);
  const cancelJob = useCancelExportJob(communityId);

  // Newest job only — older ones have expired archives and nothing to offer.
  const latest: ExportJob | undefined = jobsQuery.data?.[0];
  const detail = useExportJob(communityId, latest?.id ?? null);
  const job = detail.data?.job ?? latest;
  const parts = detail.data?.parts ?? [];

  const inFlight = job ? isExportJobInFlight(job.status) : false;
  const warnings = job?.manifest?.warnings ?? [];

  async function handleRequest() {
    setError(null);
    setNotice(null);
    try {
      const result = await requestJob.mutateAsync({ includeDocumentFiles: true });
      setNotice(
        result.deduplicated
          ? 'An export is already being prepared for this community.'
          : 'Export started. This can take several minutes — we’ll email you when it’s ready.',
      );
    } catch (err) {
      setError(failureMessage(err, 'Could not start the export.'));
    }
  }

  async function handleCancel() {
    if (!job) return;
    setError(null);
    try {
      await cancelJob.mutateAsync(job.id);
      setNotice('Export canceled.');
    } catch (err) {
      setError(failureMessage(err, 'Could not cancel the export.'));
    }
  }

  const header = (
    <SectionHeader
      id="full-archive"
      title="Full archive"
      description="Every record we hold for this community, including the uploaded document files themselves. Prepared in the background; you can close this page."
    />
  );

  // A failed read is not "no export yet": drawing the Request button as if no
  // job existed could start a second copy of the whole association. A failed
  // background refetch with the list in hand is not a failed read.
  if (jobsQuery.isError && !jobsQuery.data) {
    // The archives are behind the same re-verification as the CSV export. Nothing
    // is wrong; "Try again" could never succeed, so ask for the password instead.
    if (jobsQuery.error instanceof ApiRequestError && jobsQuery.error.code === 'REAUTH_REQUIRED') {
      return (
        <Section aria-labelledby="full-archive">
          {header}
          <SectionRow
            label="Verify it’s you"
            description="Archives hold every record, so we check it’s you before showing or preparing one."
          />
          <SectionFooter>
            <Button
              type="button"
              size="sm"
              onClick={async () => {
                if (await triggerReauth()) void jobsQuery.refetch();
              }}
            >
              Verify
            </Button>
          </SectionFooter>
          <ReauthModal isOpen={isOpen} onCancel={onCancel} verify={verify} />
        </Section>
      );
    }
    return (
      <Section aria-labelledby="full-archive">
        {header}
        <SectionError
          message="We couldn’t load your exports."
          onRetry={() => void jobsQuery.refetch()}
        />
      </Section>
    );
  }

  if (jobsQuery.isLoading) {
    return (
      <Section aria-labelledby="full-archive" aria-busy="true">
        {header}
        <div className="space-y-3 px-4 py-3">
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </Section>
    );
  }

  return (
    <Section aria-labelledby="full-archive">
      {header}

      {notice && (
        <p role="status" className="border-b border-edge px-4 py-3 text-sm text-content-secondary">
          {notice}
        </p>
      )}
      {error && (
        <div className="border-b border-edge px-4 py-3">
          <AlertBanner status="danger" title={error} />
        </div>
      )}

      {/* One box for the rows, so the last row's hairline gives way to the footer's. */}
      <div>
        {job && <JobStatus job={job} />}

        {warnings.length > 0 && (
          <SectionRow
            label={
              <StatusGlyph
                kind="attention"
                label={
                  warnings.length === 1
                    ? '1 item could not be included'
                    : `${warnings.length} items could not be included`
                }
              />
            }
          >
            <ul className="space-y-1 text-sm text-content-secondary">
              {warnings.slice(0, 10).map((warning, index) => (
                <li key={`${warning.code}-${warning.documentId ?? index}`}>{warning.detail}</li>
              ))}
            </ul>
            {warnings.length > 10 && (
              <p className="text-sm text-content-secondary">
                The complete list is in <code>manifest.json</code> inside the archive.
              </p>
            )}
          </SectionRow>
        )}

        {job?.status === 'ready' && parts.length > 0 && (
          <PartDownloads communityId={communityId} jobId={job.id} parts={parts} />
        )}
      </div>

      <SectionFooter>
        {inFlight && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleCancel}
            disabled={cancelJob.isPending}
          >
            Cancel
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant={inFlight ? 'outline' : 'default'}
          onClick={handleRequest}
          disabled={requestJob.isPending || inFlight}
          aria-busy={requestJob.isPending}
        >
          {inFlight ? 'Preparing…' : 'Prepare full archive'}
        </Button>
      </SectionFooter>
    </Section>
  );
}

const STATUS_VIEW: Record<
  ExportJob['status'],
  { kind: StatusGlyphKind; word: string; sentence: string }
> = {
  queued: {
    kind: 'not-started',
    word: 'Queued',
    sentence: 'Preparation starts within a few minutes.',
  },
  running: { kind: 'in-progress', word: 'Preparing', sentence: 'Preparing your archive…' },
  ready: { kind: 'done', word: 'Ready', sentence: 'Ready to download.' },
  failed: { kind: 'overdue', word: 'Failed', sentence: 'Preparation failed.' },
  expired: {
    kind: 'not-started',
    word: 'Deleted',
    sentence: 'This archive has been deleted. Request a new one — there is no charge.',
  },
  cancelled: { kind: 'not-started', word: 'Canceled', sentence: 'Canceled.' },
};

function JobStatus({ job }: { job: ExportJob }) {
  const view = STATUS_VIEW[job.status];

  return (
    <SectionRow
      label={<StatusGlyph kind={view.kind} label={view.word} />}
      description={
        <>
          <span className="block">{view.sentence}</span>
          {job.status === 'failed' && job.errorMessage && (
            <span role="alert" className="mt-1 block text-status-danger">
              {job.errorMessage}
            </span>
          )}
          {job.status === 'ready' && job.expiresAt && (
            <span className="mt-1 block">
              These files are deleted on{' '}
              {new Date(job.expiresAt).toLocaleDateString('en-US', {
                month: 'long',
                day: 'numeric',
                year: 'numeric',
              })}
              .
            </span>
          )}
        </>
      }
    />
  );
}

function PartDownloads({
  communityId,
  jobId,
  parts,
}: {
  communityId: number;
  jobId: number;
  parts: Array<{ id: number; partIndex: number; byteSize: number }>;
}) {
  const [error, setError] = useState<string | null>(null);
  const download = useDownloadExportPart(communityId);

  async function handleDownload(partIndex: number) {
    setError(null);
    try {
      // The signed URL is minted per click and audit-logged; it is never
      // prefetched or cached, so this cannot happen at render time.
      const { url } = await download.mutateAsync({ jobId, partIndex });
      window.location.assign(url);
    } catch (err) {
      setError(failureMessage(err, 'Could not start the download.'));
    }
  }

  return (
    <>
      {parts.length > 1 && (
        <p className="border-b border-edge px-4 py-3 text-sm text-content-secondary">
          The archive was split into {parts.length} files by size. Download each one.
        </p>
      )}
      {parts.map((part) => (
        <SectionRow
          key={part.id}
          label={`Part ${part.partIndex + 1}`}
          description={formatBytes(part.byteSize)}
          control={
            <Button
              type="button"
              variant="outline"
              onClick={() => handleDownload(part.partIndex)}
              disabled={download.isPending}
            >
              Download part {part.partIndex + 1}
            </Button>
          }
        />
      ))}
      {error && (
        <div className="border-b border-edge px-4 py-3 last:border-b-0">
          <AlertBanner status="danger" title={error} />
        </div>
      )}
    </>
  );
}
