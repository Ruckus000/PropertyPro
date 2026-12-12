import { Section, SectionGroup, SectionHeader } from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import type { TransparencyDocumentGroup, TransparencyDocumentStatus } from '@/lib/services/transparency-service';

const STATUS: Record<TransparencyDocumentStatus, { kind: StatusGlyphKind; label: string }> = {
  posted: { kind: 'done', label: 'Posted' },
  not_posted: { kind: 'not-started', label: 'Not yet posted' },
  not_required: { kind: 'not-started', label: 'Not required' },
};

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

interface Props {
  groups: TransparencyDocumentGroup[];
}

export function DocumentChecklistSection({ groups }: Props) {
  return (
    <Section aria-labelledby="transparency-documents">
      <SectionHeader id="transparency-documents" title="Document Posting Status" />
      {groups.length === 0 ? (
        <p className="px-4 py-3 text-sm text-content-secondary">
          No compliance checklist data has been generated yet for this community.
        </p>
      ) : (
        groups.map((group) => (
          <SectionGroup
            key={group.category}
            title={group.label}
            description={`${group.items.length} tracked item${group.items.length === 1 ? '' : 's'}`}
          >
            <ul className="divide-y divide-edge">
              {group.items.map((item) => {
                const status = STATUS[item.status];
                return (
                  <li key={item.templateKey} className="px-4 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <h4 className="text-sm font-semibold text-content">{item.title}</h4>
                        <p className="text-xs text-content-tertiary">Statute: {item.statuteReference}</p>
                      </div>
                      <StatusGlyph kind={status.kind} label={status.label} />
                    </div>
                    <p className="mt-2 text-xs text-content-tertiary">Last posted: {formatDate(item.postedAt)}</p>
                  </li>
                );
              })}
            </ul>
          </SectionGroup>
        ))
      )}
    </Section>
  );
}
