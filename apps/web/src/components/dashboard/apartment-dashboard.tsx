/**
 * Apartment operational dashboard layout — P2-36
 *
 * Composes the key-figure band, the signatures section, recent announcements
 * and quick action links, inside the page's `PageLayout` (page.tsx owns that).
 * Reuses DashboardAnnouncements without modification.
 */
import { XCircle } from 'lucide-react';
import { Section, SectionHeader } from '@propertypro/ui/components/shared/section';
import type { ApartmentMetrics } from '@/lib/queries/apartment-metrics';
import { directoryHref } from '@/lib/directory/directory-href';
import { operationsHubHref } from '@/lib/operations/routes';
import { ApartmentMetricsCards } from './apartment-metrics';
import { DashboardAnnouncements } from './dashboard-announcements';
import { DashboardEsignPending, type EsignPendingItem } from './dashboard-esign-pending';

interface ApartmentDashboardProps {
  metrics: ApartmentMetrics;
  communityId: number;
  canWriteAnnouncements: boolean;
  /** residents:write. Tenants see the dashboard too and cannot add anyone. */
  canManageResidents: boolean;
  /**
   * Requests waiting on the viewer. Empty or absent when none, or the plan has no
   * e-sign. `null` means the read failed: the section says so rather than vanish.
   */
  pendingSigners?: EsignPendingItem[] | null;
}

interface QuickActionsProps {
  communityId: number;
  canWriteAnnouncements: boolean;
  canManageResidents: boolean;
}

const ACTION_LINK =
  'inline-flex min-h-11 items-center justify-center rounded-md border border-edge-strong bg-surface-card px-4 py-2 text-sm font-medium text-content-secondary hover:bg-surface-hover md:min-h-0';

/**
 * Every href here must reach the page its label promises. "Add Tenant" pointed
 * at /tenants/invite, a route that was never built (a 404). "New Maintenance
 * Request" pointed at /maintenance/new, which the legacy /maintenance/[id] shim
 * read as a request id and sent to the request list with no form open.
 * Raw links below `md` keep the 44px touch floor (`min-h-11 md:min-h-0`).
 */
function QuickActions({ communityId, canWriteAnnouncements, canManageResidents }: QuickActionsProps) {
  return (
    <Section aria-label="Quick actions">
      <SectionHeader title="Quick actions" />
      <div className="flex flex-col gap-2 p-4">
        {canManageResidents ? (
          <a href={directoryHref('residents', { communityId })} className={ACTION_LINK}>
            Add Tenant
          </a>
        ) : null}
        {canWriteAnnouncements ? (
          <a href={`/announcements/new?communityId=${communityId}`} className={ACTION_LINK}>
            Post Announcement
          </a>
        ) : null}
        <a
          // Opens the new-request sheet in Operations directly.
          href={operationsHubHref(communityId, 'requests', { create: 'request' })}
          className={ACTION_LINK}
        >
          New Maintenance Request
        </a>
      </div>
    </Section>
  );
}

/** The signatures read failed. A full-page link, so the retry re-runs the server read. */
function SignaturesUnavailable({ communityId }: { communityId: number }) {
  return (
    <Section aria-label="Signatures waiting">
      <SectionHeader title="Signatures waiting" />
      <div role="alert" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-4">
        <div className="flex min-w-0 flex-1 basis-60 items-start gap-2 text-status-danger">
          <XCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p className="min-w-0 text-sm">
            <strong className="font-semibold">Error:</strong> <span>Couldn&apos;t load signatures</span>
          </p>
        </div>
        <a
          href={`/dashboard/apartment?communityId=${communityId}`}
          className="inline-flex min-h-11 shrink-0 items-center text-sm font-medium text-content-link hover:text-content-link-hover md:min-h-0"
        >
          Try again
        </a>
      </div>
    </Section>
  );
}

export function ApartmentDashboard({
  metrics,
  communityId,
  canWriteAnnouncements,
  canManageResidents,
  pendingSigners = [],
}: ApartmentDashboardProps) {
  return (
    <div className="flex flex-col gap-5">
      <ApartmentMetricsCards metrics={metrics} communityId={communityId} />
      {/* Same place as on the condo dashboard: only when something waits, or the read failed. */}
      {pendingSigners === null ? (
        <SignaturesUnavailable communityId={communityId} />
      ) : pendingSigners.length > 0 ? (
        <DashboardEsignPending items={pendingSigners} />
      ) : null}
      <div className="grid gap-5 cq-lg:grid-cols-2">
        <DashboardAnnouncements
          items={metrics.announcements}
          communityId={communityId}
          canWriteAnnouncements={canWriteAnnouncements}
        />
        <QuickActions
          communityId={communityId}
          canWriteAnnouncements={canWriteAnnouncements}
          canManageResidents={canManageResidents}
        />
      </div>
    </div>
  );
}
