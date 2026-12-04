'use client';

/**
 * Portfolio overview on the page kit: one row per community, then recent
 * activity and what is coming up. A failed load keeps the page title and says
 * so inside the frame, with a retry; it is never drawn as an empty list.
 */
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { RECORD_TITLE_LINK, RecordList, RecordRow } from '@propertypro/ui/components/shared/record-row';
import {
  Section,
  SectionError,
  SectionFirstRun,
  SectionHeader,
} from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { PageHeader } from '@/components/shared/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { useOverview } from '@/hooks/use-overview';
import { formatDeadlineStamp } from '@/lib/meetings/meeting-status';
import type {
  ActivityType,
  CommunityCard,
  CommunityType,
  UpcomingEventType,
} from '@/lib/queries/cross-community.types';
import { buildCommunityDashboardUrl } from '@/lib/utils/community-url';

const TYPE_LABELS: Record<CommunityType, string> = {
  condo_718: 'Condo (§718)',
  hoa_720: 'HOA (§720)',
  apartment: 'Apartment',
};

const ACTIVITY_LABELS: Record<ActivityType, string> = {
  document: 'Document',
  announcement: 'Announcement',
  meeting_minutes: 'Minutes',
  violation: 'Violation',
};

const EVENT_LABELS: Record<UpcomingEventType, string> = {
  meeting: 'Meeting',
  vote: 'Vote',
  esign_due: 'Signature due',
  inspection: 'Inspection',
};

// Same thresholds the cards always used (90 and 70), mapped onto glyph kinds.
function scoreKind(score: number): StatusGlyphKind {
  if (score >= 90) return 'done';
  if (score >= 70) return 'attention';
  return 'overdue';
}

// ponytail: times show in the viewer's zone, as before this page moved; the
// overview payload (lib/queries/cross-community.ts, frozen for this batch)
// carries no community zone. Trigger: a portfolio holds a community outside
// Eastern time (a Central-time panhandle association), or a manager reports a
// meeting shown at the wrong hour.
function viewerZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function CommunityRow({ card }: { card: CommunityCard }) {
  // No score means no checklist (an apartment) or none this viewer may see. Claim
  // nothing: the type stands in for the word, with a blank where the glyph goes.
  const score = card.complianceScore;
  const type = TYPE_LABELS[card.communityType];
  const word = score != null ? `${score}% compliant` : type;
  const meta = score != null ? [type] : [];
  if (card.criticalItemCount > 0) meta.push(`${card.criticalItemCount} critical`);
  if (card.urgentItemCount > 0) meta.push(`${card.urgentItemCount} urgent`);
  return (
    <RecordRow
      lead={
        score != null ? (
          <StatusGlyph kind={scoreKind(score)} label={word} hideLabel />
        ) : (
          <span className="block size-4" />
        )
      }
      title={
        // Cross-subdomain navigation: a plain <a> gives a clean full-page transition.
        <a href={buildCommunityDashboardUrl(card.communitySlug)} className={RECORD_TITLE_LINK}>
          <span className="truncate">{card.communityName}</span>
        </a>
      }
      statusWord={word}
      meta={meta}
    />
  );
}

export function OverviewClient() {
  const { data, isLoading, isError, refetch } = useOverview();
  const header = <PageHeader title="Overview" />;

  if (isLoading) {
    return (
      <PageLayout template="list" header={header}>
        <div className="flex flex-col gap-5">
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      </PageLayout>
    );
  }

  if (isError || !data) {
    return (
      <PageLayout template="list" header={header}>
        <Section aria-label="Overview">
          <SectionError message="We couldn't load your overview." onRetry={() => void refetch()} />
        </Section>
      </PageLayout>
    );
  }

  const zone = viewerZone();
  return (
    <PageLayout template="list" header={header}>
      <div className="flex flex-col gap-5">
        <Section aria-label="Communities">
          <SectionHeader title="Communities" />
          {data.cards.length === 0 ? (
            <SectionFirstRun
              title="No communities yet"
              description="Communities you belong to appear here."
            />
          ) : (
            <RecordList>
              {data.cards.map((card) => (
                <CommunityRow key={card.communityId} card={card} />
              ))}
            </RecordList>
          )}
        </Section>
        <Section aria-label="Recent activity">
          <SectionHeader title="Recent activity" />
          {data.activity.length === 0 ? (
            <SectionFirstRun
              title="No recent activity"
              description="Your communities are quiet right now. Check back soon."
            />
          ) : (
            <RecordList>
              {data.activity.slice(0, 20).map((item) => (
                <RecordRow
                  key={item.id}
                  lead={null}
                  title={<span className="truncate">{item.title}</span>}
                  statusWord={ACTIVITY_LABELS[item.type]}
                  meta={[item.communityName, formatDeadlineStamp(item.occurredAt, zone)]}
                />
              ))}
            </RecordList>
          )}
        </Section>
        <Section aria-label="Upcoming">
          <SectionHeader title="Upcoming" />
          {data.events.length === 0 ? (
            <SectionFirstRun
              title="No upcoming events"
              description="Nothing scheduled across your communities in the next 30 days."
            />
          ) : (
            <RecordList>
              {data.events.map((event) => (
                <RecordRow
                  key={event.id}
                  lead={null}
                  title={<span className="truncate">{event.title}</span>}
                  statusWord={EVENT_LABELS[event.type]}
                  meta={[event.communityName, formatDeadlineStamp(event.scheduledFor, zone)]}
                />
              ))}
            </RecordList>
          )}
        </Section>
      </div>
    </PageLayout>
  );
}
