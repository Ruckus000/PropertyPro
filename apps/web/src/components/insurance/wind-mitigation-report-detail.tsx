'use client';

import * as React from 'react';
import Link from 'next/link';
import { Umbrella } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section } from '@propertypro/ui/components/shared/section';
import { AlertBanner } from '@/components/shared/alert-banner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { useWindMitigationReports } from '@/hooks/use-wind-mitigation';
import { ReportCard } from './wind-mitigation-section';
import { WindMitigationFormDialog } from './wind-mitigation-form-dialog';
import type { WindMitigationReportRecord } from './types';

interface WindMitigationReportDetailProps {
  communityId: number;
  communityName: string;
  /** Admin-tier viewers get the edit/supersede affordances. */
  canManage: boolean;
  reportId: number;
  /** Insurance hub href, for the "report removed" fallback. */
  hubHref: string;
  /** The page title: form label plus building label, resolved by the route. */
  reportName: string;
}

/**
 * Client detail view for a single wind-mitigation report, on the page kit.
 *
 * Reuses the enriched list query (`useWindMitigationReports`) rather than a
 * bespoke single-report endpoint — the per-community row count is tiny, the
 * data is already cached from the hub, and this reuses the API's server-computed
 * expiry band. It renders the same `ReportCard` as the hub (minus the
 * self-referential detail link) so the download / send-to-agent / edit
 * affordances — and their attorney-reviewed disclaimers — stay single-sourced.
 *
 * The server page has already resolved this report (for the page title), so the
 * not-found branch here only trips in the rare window where it was removed
 * between the server render and this client fetch.
 */
export function WindMitigationReportDetail({
  communityId,
  communityName,
  canManage,
  reportId,
  hubHref,
  reportName,
}: WindMitigationReportDetailProps) {
  const { data: reports, isLoading, isError, refetch } = useWindMitigationReports({ communityId });
  const [editing, setEditing] = React.useState<WindMitigationReportRecord | null>(null);
  const [dialogOpen, setDialogOpen] = React.useState(false);

  const frame = (body: React.ReactNode) => (
    <PageLayout
      template="detail"
      header={
        <PageHeader
          title={reportName}
          icon={<Umbrella />}
          description="Wind-mitigation inspection report — a record for your reference. The insurer's policy and agent-issued documents control."
        />
      }
    >
      {body}
    </PageLayout>
  );

  if (isLoading) {
    return frame(
      <div role="status" aria-label="Loading this report">
        <Skeleton className="h-64 w-full" />
      </div>,
    );
  }

  if (isError) {
    return frame(
      <AlertBanner
        status="danger"
        title="We couldn't load this report"
        description="Please try again."
        action={
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Retry
          </Button>
        }
      />,
    );
  }

  const report = reports?.find((r) => r.id === reportId) ?? null;

  if (!report) {
    return frame(
      <Section>
        <div className="flex flex-col items-start gap-3 px-4 py-4">
          <p className="text-sm text-content-secondary">
            This wind-mitigation report is no longer available — it may have been removed.
          </p>
          <Button asChild variant="outline" size="sm">
            <Link href={hubHref}>Back to Insurance</Link>
          </Button>
        </div>
      </Section>,
    );
  }

  return frame(
    <>
      <ReportCard
        report={report}
        communityId={communityId}
        communityName={communityName}
        canManage={canManage}
        onEdit={(r) => {
          setEditing(r);
          setDialogOpen(true);
        }}
        primaryDownload
        hideTitle
      />
      {canManage && (
        <WindMitigationFormDialog
          communityId={communityId}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          editing={editing}
        />
      )}
    </>,
  );
}
