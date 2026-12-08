import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Skeleton } from '@/components/ui/skeleton';
import { headers } from 'next/headers';
import Link from 'next/link';
import { LayoutDashboard } from 'lucide-react';
import { redirect } from 'next/navigation';
import {
  getEffectiveFeatures,
  getFeaturesForCommunity,
  resolvePlanId,
  type CommunityFeatures,
} from '@propertypro/shared';
import { WebsiteLiveCard } from '@/components/website-home/website-live-card';
import { loadWebsiteLiveCard } from '@/lib/dashboard/load-website-live-card';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { checkPermissionV2 } from '@/lib/db/access-control';
import { loadDashboardData } from '@/lib/dashboard/load-dashboard-data';
import { resolvePageCommunityContext } from '@/lib/tenant/resolve-community-context';
import { toUrlSearchParams } from '@/lib/tenant/community-resolution';
import { getAuthorizedCommunityIds } from '@/lib/queries/cross-community';
import { getSupportScope } from '@/lib/support/support-scope';
import { OnboardingChecklist } from '@/components/onboarding/onboarding-checklist';
import {
  celebrationNextStepFor,
  type CelebrationNextStep,
} from '@/lib/onboarding/celebration-next-step';
import { DashboardAnnouncements } from '@/components/dashboard/dashboard-announcements';
import { DashboardEsignPending } from '@/components/dashboard/dashboard-esign-pending';
import { ClaimRootBanner } from '@/components/dashboard/ClaimRootBanner';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { KeyFigureBand, type KeyFigure } from '@propertypro/ui/components/shared/key-figure-band';
import { Section, SectionHeader } from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { AttentionQueueList } from '@/components/dashboard/overview/attention-queue-list';
import { WeekAgendaList } from '@/components/dashboard/overview/week-agenda-list';
import { QuickActions } from '@/components/dashboard/overview/quick-actions';
import { loadDashboardOverview } from '@/lib/dashboard/load-dashboard-overview';
import { buildAttentionQueue, countByTier } from '@/lib/dashboard/attention-queue';
import { buildStatusSentence, resolveDashboardAudience, type StatusSentence } from '@/lib/dashboard/status-sentence';
import { buildWeekAgenda } from '@/lib/dashboard/week-agenda';
import { buildMetricTiles, buildQuickActions } from '@/lib/dashboard/quick-actions';
import { buildComplianceSummary } from '@/lib/utils/compliance-calculator';
import { formatDeadlineStamp } from '@/lib/meetings/meeting-status';
import { resolveTimezone } from '@/lib/utils/timezone';

// Managers only: the feed's code ships only when one renders it.
const ComplianceActivityFeed = dynamic(() =>
  import('@/components/compliance/compliance-activity-feed').then((m) => m.ComplianceActivityFeed),
);

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <Skeleton className="h-16 w-full rounded-md" />
      <div className="grid gap-5 cq-lg:grid-cols-2">
        <Skeleton className="h-80 w-full rounded-md" />
        <Skeleton className="h-80 w-full rounded-md" />
      </div>
      <Skeleton className="h-24 w-full rounded-md" />
    </div>
  );
}

const TONE_GLYPH: Record<StatusSentence['tone'], StatusGlyphKind> = {
  critical: 'overdue',
  attention: 'attention',
  good: 'done',
};

/** Statuses the old violations card counted as open. */
const OPEN_VIOLATION_STATUSES = ['reported', 'noticed', 'hearing_scheduled', 'fined'] as const;

interface DashboardPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const [resolvedSearchParams, requestHeaders] = await Promise.all([
    searchParams,
    headers(),
  ]);
  const context = resolvePageCommunityContext({
    searchParams: toUrlSearchParams(resolvedSearchParams),
    headers: requestHeaders,
  });

  const userId = await requireAuthenticatedUserId();

  if (!context.communityId) {
    // Multi-community users see the unified overview; single-community
    // users use the community picker.
    const communityIds = await getAuthorizedCommunityIds(userId, getSupportScope(requestHeaders));
    if (communityIds.length >= 2) {
      redirect('/dashboard/overview');
    }
    redirect('/select-community');
  }
  const membership = await requireCommunityMembership(context.communityId, userId);

  // Redirect apartment communities to specialized dashboard [P2-38]. The one
  // type-based check on this page: every gate below reads effective features (D4).
  if (getFeaturesForCommunity(membership.communityType).hasLeaseTracking) {
    redirect(`/dashboard/apartment?communityId=${context.communityId}`);
  }
  const features = getEffectiveFeatures(
    membership.communityType,
    resolvePlanId(membership.subscriptionPlan),
  );
  const supportSession = getSupportScope(requestHeaders) !== null;

  const canWriteAnnouncements = checkPermissionV2(
    membership.role,
    membership.communityType,
    'announcements',
    'write',
    {
      isUnitOwner: membership.isUnitOwner,
    },
  );

  const celebrationNextStep = celebrationNextStepFor({
    communityId: context.communityId,
    role: membership.role,
    communityType: membership.communityType,
    isUnitOwner: membership.isUnitOwner,
  });

  // Start the heavy loads WITHOUT awaiting — they resolve inside the
  // Suspense boundary below, so the shell + skeleton flush to the browser
  // immediately and the panels stream in when the data arrives.
  const now = new Date();
  const timeZone = resolveTimezone(membership.timezone);
  const dataPromise = loadDashboardData(context.communityId, userId, membership, {
    support: supportSession,
  });
  const overviewPromise = loadDashboardOverview({
    communityId: context.communityId,
    userId,
    membership,
    features,
    timeZone,
    now,
  });
  // Null unless a manager's website setup is not done (D18); resolves with the page.
  const websiteCardPromise = loadWebsiteLiveCard(context.communityId, membership.role, features);

  return (
    <ErrorBoundary>
      <div className="flex flex-col gap-5">
        {/* Outside the Suspense boundary, so the banner shows before the data streams in. */}
        <ClaimRootBanner isAdmin={membership.isAdmin} />
        {/* The fallback names the page for the breadcrumb leaf and assistive tech
            before the panels stream in; the panels bring the real header. */}
        <Suspense
          fallback={
            <PageLayout
              template="canvas"
              header={<PageHeader title="Dashboard" icon={<LayoutDashboard />} />}
            >
              <DashboardSkeleton />
            </PageLayout>
          }
        >
          <DashboardPanels
            dataPromise={dataPromise}
            overviewPromise={overviewPromise}
            websiteCardPromise={websiteCardPromise}
            communityId={context.communityId}
            userId={userId}
            celebrationNextStep={celebrationNextStep}
            membership={membership}
            features={features}
            now={now}
            timeZone={timeZone}
            supportSession={supportSession}
            canWriteAnnouncements={canWriteAnnouncements}
            canReadActivity={checkPermissionV2(
              membership.role,
              membership.communityType,
              'audit',
              'read',
              { isUnitOwner: membership.isUnitOwner },
            )}
          />
        </Suspense>
      </div>
    </ErrorBoundary>
  );
}

interface DashboardPanelsProps {
  dataPromise: ReturnType<typeof loadDashboardData>;
  overviewPromise: ReturnType<typeof loadDashboardOverview>;
  websiteCardPromise: ReturnType<typeof loadWebsiteLiveCard>;
  communityId: number;
  userId: string;
  celebrationNextStep: CelebrationNextStep | null;
  membership: Awaited<ReturnType<typeof requireCommunityMembership>>;
  /** Effective features (D4): the plan, not just the community type. */
  features: CommunityFeatures;
  now: Date;
  timeZone: string;
  /** Support sessions are read-only: write actions are dropped (D17). */
  supportSession: boolean;
  canWriteAnnouncements: boolean;
  canReadActivity: boolean;
}

async function DashboardPanels({
  dataPromise,
  overviewPromise,
  websiteCardPromise,
  communityId,
  userId,
  celebrationNextStep,
  membership,
  features,
  now,
  timeZone,
  supportSession,
  canWriteAnnouncements,
  canReadActivity,
}: DashboardPanelsProps) {
  const [data, overview, websiteCard] = await Promise.all([
    dataPromise,
    overviewPromise,
    websiteCardPromise,
  ]);

  const audience = resolveDashboardAudience(membership);
  const checklist = overview.checklist?.ok ? overview.checklist.value : null;
  const meetings30d = overview.meetings30d.ok ? overview.meetings30d.value : [];
  const hearings = overview.hearings?.ok ? overview.hearings.value : null;
  // A failed source renders the queue's banner; the rest still renders (D21).
  const sourceFailed = [overview.checklist, overview.meetings30d, overview.hearings].some(
    (source) => source !== null && !source.ok,
  );

  const attention =
    audience === 'resident'
      ? null
      : buildAttentionQueue({
          audience,
          communityId,
          communityType: membership.communityType,
          designation: membership.designation,
          checklist,
          meetings30d,
          hearings,
          now,
          timeZone,
        });
  // The queue holds only what is owed (a record posted late is not in it), so
  // the headline and the queue header count the same rows.
  const tiers = countByTier(attention ?? []);
  // The e-sign card gates on effective features too: a plan without e-sign shows none.
  const pendingSigners = features.hasEsign ? data.pendingSigners : [];
  // A document someone else must sign first is shown, but is not the viewer's to sign yet.
  const signaturesDue = pendingSigners.filter((item) => item.canSign).length;
  const nextMeeting = meetings30d.find((m) => new Date(m.startsAt).getTime() >= now.getTime());
  const nextMeetingSummary = nextMeeting
    ? { title: nextMeeting.title, startsAt: new Date(nextMeeting.startsAt).toISOString() }
    : null;

  const sentence = buildStatusSentence({
    audience,
    criticalCount: tiers.critical,
    urgentCount: tiers.urgent,
    pendingSignatures: signaturesDue,
    readiness: checklist ? buildComplianceSummary(checklist, now).readiness : null,
    // undefined (read failed) omits the line; null says no meetings are scheduled.
    nextMeeting: overview.meetings30d.ok ? nextMeetingSummary : undefined,
    timeZone,
    incomplete: sourceFailed,
  });
  const violationOpenCount =
    features.hasViolations && data.violationSummary
      ? OPEN_VIOLATION_STATUSES.reduce((sum, status) => sum + (data.violationSummary?.byStatus[status] ?? 0), 0)
      : null;

  const tiles = buildMetricTiles({
    audience,
    features,
    violationOpenCount,
    openMaintenanceCount: data.openMaintenanceCount,
    meetings30d: overview.meetings30d.ok ? meetings30d : null,
    communityId,
    timeZone,
  });
  const figures: KeyFigure[] = tiles.map((tile) => ({
    label: tile.title,
    ...(tile.value !== undefined ? { value: tile.value } : {}),
    ...(tile.state ? { state: tile.state } : {}),
    ...(tile.href ? { href: tile.href } : {}),
    ...(tile.id === 'meetings' && nextMeetingSummary
      ? { meta: `Next: ${nextMeetingSummary.title}, ${formatDeadlineStamp(nextMeetingSummary.startsAt, timeZone)}` }
      : {}),
  }));

  // Residents have no queue: This week takes the row alone. Two full literal class strings.
  const columns = attention === null ? 'grid gap-5' : 'grid gap-5 cq-lg:grid-cols-2';

  return (
    <PageLayout
      template="canvas"
      header={
        <PageHeader
          title="Dashboard"
          icon={<LayoutDashboard />}
          description={sentence.headline}
          status={<StatusGlyph kind={TONE_GLYPH[sentence.tone]} label={sentence.chipLabel} />}
          actions={
            audience === 'manager' && !supportSession ? (
              <Button asChild>
                <Link href={`/documents?communityId=${communityId}`}>Upload document</Link>
              </Button>
            ) : undefined
          }
        />
      }
    >
      <div className="flex flex-col gap-5">
        <KeyFigureBand figures={figures} linkComponent={Link} />
        <div className={columns}>
          <AttentionQueueList
            items={attention}
            communityId={communityId}
            error={audience !== 'resident' && sourceFailed}
            now={now}
            timeZone={timeZone}
            description={audience === 'resident' ? undefined : sentence.body || undefined}
          />
          <WeekAgendaList
            days={buildWeekAgenda({ meetings30d, attention: attention ?? [], hearings, now, timeZone })}
            error={!overview.meetings30d.ok}
          />
        </div>
        <QuickActions
          actions={buildQuickActions({
            audience,
            communityId,
            features,
            canWriteAnnouncements,
            pendingSignatures: signaturesDue,
            supportSession,
          })}
        />
        {pendingSigners.length > 0 ? <DashboardEsignPending items={pendingSigners} /> : null}
        <DashboardAnnouncements
          items={data.announcements}
          communityId={communityId}
          canWriteAnnouncements={canWriteAnnouncements}
        />
        {canReadActivity ? (
          <Section aria-label="Compliance activity">
            <SectionHeader title="Compliance activity" />
            <div className="p-4">
              <ComplianceActivityFeed communityId={communityId} timeZone={timeZone} />
            </div>
          </Section>
        ) : null}
        {/* Both cards render nothing once done, dismissed or still loading, so the
            wrapper collapses (empty:hidden) and leaves no gap. */}
        <Section bare className="empty:hidden">
          {websiteCard ? (
            <WebsiteLiveCard
              communityId={communityId}
              communityName={data.communityName}
              publicUrl={websiteCard.publicUrl}
            />
          ) : null}
        </Section>
        <Section bare className="empty:hidden">
          <OnboardingChecklist
            communityId={communityId}
            communityName={data.communityName}
            userId={userId}
            nextStep={celebrationNextStep}
            variant={websiteCard ? 'secondary' : 'primary'}
          />
        </Section>
      </div>
    </PageLayout>
  );
}
