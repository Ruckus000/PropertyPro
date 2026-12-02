'use client';

import * as React from 'react';
import { CloudRain, Plus } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section } from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AlertBanner } from '@/components/shared/alert-banner';
import { PageAsOf, useReadAt } from '@/components/layout/page-as-of';
import { PageHeader } from '@/components/shared/page-header';
import {
  useStormDamageReports,
  useUpdateStormDamageStatus,
} from '@/hooks/use-storm-damage';
import {
  STORM_DAMAGE_CARD_DISCLAIMER,
  STORM_DAMAGE_DISCLAIMER,
  STORM_DAMAGE_STATUS_NOTE,
} from '@/lib/constants/storm-disclaimers';
import {
  STORM_DAMAGE_CATEGORY_LABELS,
  STORM_DAMAGE_SEVERITY_LABELS,
  STORM_DAMAGE_STATUS_LABELS,
  type StormDamageReportRecord,
  type StormDamageStatus,
} from './types';
import { StormDamageFormDialog } from './storm-damage-form-dialog';
import { StormDamageEmpty } from './storm-damage-empty';

interface Props {
  communityId: number;
  /** Admin-tier controls (status transitions). */
  canManage: boolean;
}

const STATUS_OPTIONS = Object.keys(STORM_DAMAGE_STATUS_LABELS) as StormDamageStatus[];

// Map each report status to a StatusGlyph mark. Labels come from the
// single-source-of-truth STORM_DAMAGE_STATUS_LABELS so the resident-visible
// status can never drift from the attorney-reviewed neutral vocabulary. The
// marks only show progress through the log; none says a claim was decided.
const STATUS_GLYPH_KIND: Record<StormDamageStatus, StatusGlyphKind> = {
  submitted: 'not-started',
  acknowledged: 'in-progress',
  closed: 'done',
};

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function ReportCard({
  report,
  communityId,
  canManage,
}: {
  report: StormDamageReportRecord;
  communityId: number;
  canManage: boolean;
}) {
  const updateStatus = useUpdateStormDamageStatus(communityId);

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 space-y-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 space-y-1">
          <CardTitle className="text-base">
            {STORM_DAMAGE_CATEGORY_LABELS[report.category]} — {report.locationLabel}
          </CardTitle>
          <p className="text-sm text-content-tertiary">
            {STORM_DAMAGE_SEVERITY_LABELS[report.severity]} · Reported {formatDateTime(report.createdAt)}
            {report.occurredAt ? ` · Occurred ${formatDateTime(report.occurredAt)}` : ''}
          </p>
        </div>
        <StatusGlyph
          kind={STATUS_GLYPH_KIND[report.status]}
          label={STORM_DAMAGE_STATUS_LABELS[report.status]}
          className="shrink-0 whitespace-nowrap"
        />
      </CardHeader>

      <CardContent className="space-y-4">
        <p className="whitespace-pre-wrap text-sm text-content">{report.description}</p>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-content-tertiary">Status</span>
            <Select
              value={report.status}
              onValueChange={(v) => updateStatus.mutate({ id: report.id, status: v as StormDamageStatus })}
              disabled={updateStatus.isPending}
            >
              <SelectTrigger
                className="w-[180px]"
                aria-label={`Status of ${STORM_DAMAGE_CATEGORY_LABELS[report.category]} — ${report.locationLabel}`}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((s) => (
                  <SelectItem key={s} value={s}>
                    {STORM_DAMAGE_STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <p className="text-xs text-content-tertiary">{STORM_DAMAGE_CARD_DISCLAIMER}</p>
      </CardContent>
    </Card>
  );
}

export function StormDamageSection({ communityId, canManage }: Props) {
  const { data: reports, dataUpdatedAt, isLoading, isError, refetch } = useStormDamageReports({ communityId });
  const readAt = useReadAt({ data: reports, dataUpdatedAt, isError });
  const [dialogOpen, setDialogOpen] = React.useState(false);
  // The first report replaces the empty state, and with it the button that
  // opened the dialog: on close, send focus to the header's Report Damage.
  const openerRef = React.useRef<HTMLElement | null>(null);
  const reportButtonRef = React.useRef<HTMLButtonElement>(null);
  // The clicked control, not document.activeElement: Safari and macOS Firefox
  // do not focus a button on mouse click, so activeElement would be <body>.
  const openDialog = (event: React.MouseEvent<HTMLElement>) => {
    openerRef.current = event.currentTarget;
    setDialogOpen(true);
  };

  const isEmpty = !isLoading && !isError && reports !== undefined && reports.length === 0;

  return (
    <PageLayout
      template="list"
      records="cards"
      header={
        <PageHeader
          title="Storm Damage"
          icon={<CloudRain />}
          description="Record post-storm damage to your building and common areas so your association has it on file. These are records for the association's reference — submitting one does not start an insurance claim."
          actions={
            // While empty, the setup or waiting hero owns the one Report damage.
            isEmpty ? undefined : (
              <Button ref={reportButtonRef} onClick={openDialog}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Report Damage
              </Button>
            )
          }
        />
      }
    >
      <PageAsOf at={readAt} />
      {/* Cards carry their own borders, so the section draws none. While empty,
          the hero owns the page and the notice moves under it (StormDamageEmpty). */}
      <Section bare className="space-y-4" aria-label="Storm Damage" aria-busy={isLoading}>
        {isEmpty ? null : (
          <div className="space-y-1">
            <p className="max-w-2xl text-sm text-content-tertiary">{STORM_DAMAGE_DISCLAIMER}</p>
            <p className="max-w-2xl text-xs text-content-tertiary">{STORM_DAMAGE_STATUS_NOTE}</p>
          </div>
        )}

        {isLoading && (
          <div role="status" aria-label="Loading storm-damage reports">
            <Skeleton className="h-40 w-full" />
          </div>
        )}

        {isError && (
          <AlertBanner
            status="danger"
            title="We couldn't load storm-damage reports"
            description="Please try again."
            action={
              <Button variant="outline" size="sm" onClick={() => void refetch()}>
                Retry
              </Button>
            }
          />
        )}

        {isEmpty && (
          <StormDamageEmpty communityId={communityId} canManage={canManage} onReport={openDialog} />
        )}

        {!isLoading && !isError && reports && reports.length > 0 && (
          <div className="space-y-3">
            {reports.map((report) => (
              <ReportCard
                key={report.id}
                report={report}
                communityId={communityId}
                canManage={canManage}
              />
            ))}
          </div>
        )}
      </Section>

      <StormDamageFormDialog
        communityId={communityId}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onCloseAutoFocus={(event) => {
          // The dialog has no Radix trigger, so Radix would drop focus on close:
          // send it to whatever opened the dialog, or to the header's Report
          // Damage when that control is gone (the first report replaces the hero).
          event.preventDefault();
          const opener = openerRef.current;
          (opener?.isConnected && opener !== document.body ? opener : reportButtonRef.current)?.focus();
        }}
      />
    </PageLayout>
  );
}
