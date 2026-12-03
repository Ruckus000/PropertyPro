import Link from 'next/link';
import { Section, SectionHeader } from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { AlertBanner } from '@/components/shared/alert-banner';
import { EmptyState } from '@/components/shared/empty-state';
import { TimeLeft } from '@/components/shared/time-left';
import { PropScene } from '@propertypro/ui';
import { Button } from '@/components/ui/button';
import { countByTier, type AttentionItem } from '@/lib/dashboard/attention-queue';
import { deadlineLevel } from '@/lib/meetings/meeting-status';
import { noticeShortfall } from '@/lib/compliance/notice-window';

const MAX_ROWS = 6;

type Tier = AttentionItem['tier'];

const TIER_GLYPH: Record<Tier, StatusGlyphKind> = { critical: 'overdue', urgent: 'attention', aware: 'not-started' };
const TIER_ROW_LABEL: Record<Tier, string> = { critical: 'Overdue', urgent: 'Due this week', aware: 'Coming up' };
const TIER_CHIP_SUFFIX: Record<Tier, string> = { critical: 'overdue', urgent: 'due this week', aware: 'coming up' };
const TIERS: Tier[] = ['critical', 'urgent', 'aware'];

interface AttentionQueueListProps {
  /** Null: the viewer has no queue (residents). */
  items: AttentionItem[] | null;
  communityId: number;
  error: boolean;
  now: Date;
  timeZone: string;
  /** The status sentence's second line, shown under the title when it adds to the header's. */
  description?: string;
}

/**
 * Whether the chip will draw anything for this row, decided from the clock the
 * way `TimeLeft` decides it, so a row never loses its words to a chip that
 * renders null.
 */
function chipRenders(clock: NonNullable<AttentionItem['clock']>): boolean {
  if (clock.state === 'out_of_window') return true;
  if (clock.state === 'met_late') {
    return (
      clock.deadline !== null &&
      clock.postedAt !== null &&
      noticeShortfall(new Date(clock.deadline), new Date(clock.postedAt)) !== null
    );
  }
  // An open or overdue clock with a deadline always has a level.
  return (clock.state === 'open' || clock.state === 'overdue') && clock.deadline !== null;
}

/**
 * The row's time-left chip, or null when the row has none to show. A record
 * posted late has no level of its own (nothing is owed), but its clock still
 * says how late, so it is drawn at the top level.
 */
function chipFor(item: AttentionItem, now: Date, timeZone: string): React.ReactNode {
  if (item.clock === null || !chipRenders(item.clock)) return null;
  const level = item.clock.state === 'met_late' ? 'critical' : deadlineLevel(item.clock, now);
  if (level === null) return null;
  return <TimeLeft clock={item.clock} level={level} basis={item.basis} now={now} timeZone={timeZone} />;
}

export function AttentionQueueList({
  items,
  communityId,
  error,
  now,
  timeZone,
  description,
}: AttentionQueueListProps) {
  if (items === null && !error) return null;

  const complianceHref = `/communities/${communityId}/compliance`;
  // A record posted late is no longer overdue: its row says how late, so the header does not count it.
  const counts = items
    ? countByTier(items.filter((i) => !(i.clock?.state === 'met_late' && chipRenders(i.clock))))
    : null;

  return (
    <Section aria-label="Needs attention">
      <SectionHeader
        title="Needs attention"
        description={description}
        action={
          counts ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {TIERS.filter((tier) => counts[tier] > 0).map((tier) => (
                <StatusGlyph key={tier} kind={TIER_GLYPH[tier]} label={`${counts[tier]} ${TIER_CHIP_SUFFIX[tier]}`} />
              ))}
            </div>
          ) : undefined
        }
      />

      {/* A failed source never blanks the rows that did load (D21); it also rules out "all clear". */}
      {error ? (
        <div className="p-4">
          <AlertBanner status="danger" title="We couldn't load your to-do list. Please refresh the page." />
        </div>
      ) : null}
      {items && items.length === 0 && !error ? (
        <div className="px-4 py-2">
          <EmptyState preset="action_required_clear" size="compact" illustration={<PropScene size="compact" prop="shield" />} />
        </div>
      ) : null}
      {items && items.length > 0 ? (
        <>
          <ul className="cq divide-y divide-edge">
            {items.slice(0, MAX_ROWS).map((item) => {
              const chip = chipFor(item, now, timeZone);
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-3 px-4 py-3 cq-sm:flex-row cq-sm:items-center cq-sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-base font-medium text-content">{item.title}</p>
                    {/* The chip says how long is left; without one, the tier says it. */}
                    {chip ?? <StatusGlyph kind={TIER_GLYPH[item.tier]} label={TIER_ROW_LABEL[item.tier]} />}
                    {item.detail ? <p className="text-sm text-content-secondary">{item.detail}</p> : null}
                  </div>
                  <Button asChild variant="outline">
                    <Link href={item.action.href}>{item.action.label}</Link>
                  </Button>
                </li>
              );
            })}
          </ul>
          {items.length > MAX_ROWS ? (
            <div className="border-t border-edge px-4 py-1">
              <Link href={complianceHref} className="inline-flex min-h-11 items-center text-sm font-medium text-content-link hover:underline md:min-h-9">
                View all in Compliance
              </Link>
            </div>
          ) : null}
        </>
      ) : null}
    </Section>
  );
}
