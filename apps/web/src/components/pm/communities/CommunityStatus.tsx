/**
 * How a community's measured status reads on the Communities page: a
 * `StatusGlyph` with its word, then what was measured. Never colour alone —
 * the word always carries the meaning. `TONE` is this page's one status map:
 * the glyph, the panel and the group count all read from it.
 */
import { AlertCircle, CheckCircle2, MinusCircle, type LucideIcon } from 'lucide-react';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { cn } from '@/lib/utils';
import type { PortfolioCommunity } from '@/hooks/use-portfolio-dashboard';
import { STATUS_LABELS, statusDetails, type CommunityStatus } from '@/lib/pm/communities-page';

// The glyph kinds follow DESIGN.md's table: `attention` is "someone needs to
// act", `done` is "finished well", `not-started` is "nothing to do". The colours
// match each glyph's, so a row, its group count and the chooser's panel agree.
const TONE: Record<
  CommunityStatus,
  { glyph: StatusGlyphKind; text: string; box: string; icon: LucideIcon; count: string }
> = {
  needs_attention: {
    glyph: 'attention',
    text: 'text-status-warning',
    box: 'border-status-warning-border bg-status-warning-bg',
    icon: AlertCircle,
    count: 'bg-status-warning-bg text-status-warning',
  },
  on_track: {
    glyph: 'done',
    text: 'text-status-success',
    box: 'border-status-success-border bg-status-success-bg',
    icon: CheckCircle2,
    count: 'bg-status-success-bg text-status-success',
  },
  not_tracked: {
    glyph: 'not-started',
    text: 'text-content',
    box: 'border-edge bg-surface-muted',
    icon: MinusCircle,
    count: 'bg-surface-muted text-content-secondary',
  },
};

export function statusCountClass(status: CommunityStatus): string {
  return TONE[status].count;
}

/** The glyph and its word, for the dense table's Status column. */
export function StatusLabel({ status, className }: { status: CommunityStatus; className?: string }) {
  return <StatusGlyph kind={TONE[status].glyph} label={STATUS_LABELS[status]} className={className} />;
}

interface StatusLineProps {
  community: PortfolioCommunity;
  requests?: boolean;
  duesAmount?: boolean;
  className?: string;
}

/** "(!) Needs attention · 3 documents past deadline". */
export function StatusLine({ community, requests, duesAmount, className }: StatusLineProps) {
  const details = statusDetails(community, { requests, duesAmount });
  return (
    <p className={cn('text-sm text-content-secondary', className)}>
      <StatusGlyph
        kind={TONE[community.status].glyph}
        label={STATUS_LABELS[community.status]}
        className="align-middle"
      />
      {details.map((part) => (
        <span key={part}> · {part}</span>
      ))}
    </p>
  );
}

/** The chooser's status panel: icon, label, and the long wording. */
export function StatusPanel({ community }: { community: PortfolioCommunity }) {
  const tone = TONE[community.status];
  const Icon = tone.icon;
  const details = statusDetails(community, { requests: true, long: true });
  return (
    <div className={cn('flex gap-3 rounded-md border p-4', tone.box)}>
      <Icon aria-hidden="true" className={cn('mt-0.5 size-5 shrink-0', tone.text)} />
      <div className="min-w-0">
        <p className={cn('text-sm font-semibold', tone.text)}>{STATUS_LABELS[community.status]}</p>
        {details.length > 0 && <p className="mt-0.5 text-sm text-content-secondary">{details.join(' · ')}</p>}
      </div>
    </div>
  );
}

/** Shown only when the site has edits nobody has published. */
export function UnpublishedEditsTag({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-edge bg-surface-card px-2 py-0.5 text-xs font-medium text-content',
        className,
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-status-warning" />
      Unpublished edits
    </span>
  );
}
