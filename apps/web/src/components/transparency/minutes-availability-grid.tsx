import { Section, SectionHeader } from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import type { TransparencyMinutesMonth } from '@/lib/services/transparency-service';

interface Props {
  months: TransparencyMinutesMonth[];
  monthsWithMinutes: number;
}

const STATUS: Record<TransparencyMinutesMonth['status'], { kind: StatusGlyphKind; label: string }> = {
  minutes_posted: { kind: 'done', label: 'Posted' },
  minutes_missing: { kind: 'overdue', label: 'Missing' },
  not_expected: { kind: 'not-started', label: 'N/A' },
};

export function MinutesAvailabilityGrid({ months, monthsWithMinutes }: Props) {
  return (
    <Section aria-labelledby="transparency-minutes">
      <SectionHeader
        id="transparency-minutes"
        title="Minutes Tracking"
        description="Rolling 12-month view"
      />
      <div className="px-4 py-3">
        <p className="mb-4 text-sm text-content-secondary">
          {monthsWithMinutes} of {months.length} months have posted minutes.
        </p>
        <ul className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4 lg:grid-cols-6">
          {months.map((month) => {
            const status = STATUS[month.status];
            return (
              <li key={month.month} className="space-y-1 border-t border-edge pt-2">
                <p className="text-xs text-content-tertiary">{month.label}</p>
                <StatusGlyph kind={status.kind} label={status.label} />
              </li>
            );
          })}
        </ul>
      </div>
    </Section>
  );
}
