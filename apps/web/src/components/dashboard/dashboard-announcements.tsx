import type { DashboardAnnouncement } from '@/lib/dashboard/dashboard-selectors';
import Link from 'next/link';
import { EmptyState } from '@/components/shared/empty-state';
import { PropScene } from '@propertypro/ui';
import { Section, SectionHeader } from '@propertypro/ui/components/shared/section';
import { Button } from '@/components/ui/button';
import { formatShortDate } from '@/lib/utils/format-date';

interface DashboardAnnouncementsProps {
  items: DashboardAnnouncement[];
  communityId?: number;
  canWriteAnnouncements?: boolean;
}

export function DashboardAnnouncements({
  items,
  communityId,
  canWriteAnnouncements = false,
}: DashboardAnnouncementsProps) {
  const createHref =
    canWriteAnnouncements && communityId
      ? `/announcements/new?communityId=${communityId}`
      : null;

  return (
    <Section aria-label="Recent Announcements">
      <SectionHeader
        title="Recent Announcements"
        action={
          createHref ? (
            <Button asChild variant="outline" size="sm">
              <Link href={createHref}>New announcement</Link>
            </Button>
          ) : undefined
        }
      />
      {items.length === 0 ? (
        <div className="cq px-4 py-2">
          <EmptyState
            size="compact"
            className="flex-col items-start cq-sm:flex-row cq-sm:items-center"
            illustration={<PropScene size="compact" prop="bell" />}
            preset={canWriteAnnouncements ? 'no_announcements' : 'no_announcements_yet'}
            action={
              createHref ? (
                <Button asChild size="sm">
                  <Link href={createHref}>Create announcement</Link>
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="divide-y divide-edge">
          {items.map((item) => (
            <article key={item.id} className="px-4 py-3">
              <div className="flex items-center gap-2">
                <h3 className="font-medium text-content">{item.title}</h3>
                {item.isPinned ? (
                  <span className="rounded-full bg-status-info-subtle px-2 py-0.5 text-xs font-semibold text-content-link">
                    Pinned
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-sm text-content-secondary">{formatShortDate(item.publishedAt)}</p>
            </article>
          ))}
        </div>
      )}
    </Section>
  );
}
