'use client';

/**
 * The library as one table: the files, and the statutory records that have no
 * file yet.
 *
 * Replaces `document-list.tsx`, which could only show files. A row here is a
 * `LibraryRow` — either a document or a gap — and every claim it makes comes
 * from `lib/documents/document-state.ts` rather than being computed in a cell.
 *
 * The title is a real `<button>`, not a clickable `<tr>`. The list this
 * replaces put an `onClick` on a bare row with no role, no `tabIndex` and no key
 * handler, so no keyboard user could open a document at all.
 *
 * **No pagination, deliberately.** `DataTable` renders `DataTablePagination`
 * only when BOTH `pagination` and `onPaginationChange` are supplied, and it sets
 * `manualPagination` with no `getPaginationRowModel` — so its pagination is
 * server-driven and there is no client-side slicing to opt into. The list this
 * replaces rendered every row too, so this is unchanged behaviour; the real
 * ceiling is `walkPaginated`'s 2000-row cap in `useDocuments`.
 */

import type { ColumnDef } from '@/components/shared/data-table-types';
import { AlertTriangle, FileText } from 'lucide-react';
import { useMemo } from 'react';
import { DataTable } from '@/components/shared/data-table';
import { formatBytes } from '@/lib/utils/format-bytes';
import { formatShortDate } from '@/lib/utils/format-date';
import type { DocumentRow, DocumentState, LibraryRow } from '@/lib/documents/document-state';
import { ExtractionStatusBadge } from './extraction-status-badge';

/**
 * Fully spelled, never assembled. Tailwind's scanner cannot see a class built
 * at runtime (`bg-status-${tone}`), and `guard:class-resolution` fails on it.
 */
const STATE_DISPLAY: Record<DocumentState, { label: string; className: string }> = {
  draft: { label: 'Draft · owners can’t see it', className: 'bg-status-warning-bg text-status-warning' },
  public: { label: 'On the public site', className: 'bg-status-success-bg text-status-success' },
  private: { label: 'On owner portal', className: 'bg-surface-muted text-content-secondary' },
  unlinked: { label: 'Not linked', className: 'bg-surface-muted text-content-secondary' },
};

function StateBadge({ state }: { state: DocumentState }) {
  const display = STATE_DISPLAY[state];
  return (
    <span
      data-testid="document-state"
      data-state={state}
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${display.className}`}
    >
      {display.label}
    </span>
  );
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return formatShortDate(date);
}

export interface DocumentsTableProps {
  rows: LibraryRow[];
  isLoading: boolean;
  selectedId: number | null;
  /**
   * Whether to paint the two statutory columns. False for a tenant (no
   * `compliance:read`) and for an apartment community (no `hasCompliance`) —
   * in both cases the checklist was never fetched, so every row would read
   * "Not linked" and invent a coverage story that does not exist.
   */
  showStatutoryColumns: boolean;
  categoryNameById: Map<number, string>;
  onSelectDocument: (document: DocumentRow) => void;
  emptyAction?: React.ReactNode;
  /**
   * A document is open beside the table, so the table has about half the
   * width: drop the Statutory record and Added columns (the inspector shows
   * both) so Record, Category and State stay readable and nothing clips.
   */
  compact?: boolean;
  /** What the empty table says. Name the filter that hid the rows (spec §2, No results). */
  emptyMessage?: string;
}

export function DocumentsTable({
  rows,
  isLoading,
  selectedId,
  showStatutoryColumns,
  categoryNameById,
  onSelectDocument,
  emptyAction,
  compact = false,
  emptyMessage = 'No documents match these filters.',
}: DocumentsTableProps) {
  const columns = useMemo<ColumnDef<LibraryRow, unknown>[]>(() => {
    const base: ColumnDef<LibraryRow, unknown>[] = [
      {
        id: 'record',
        header: 'Record',
        // The title column absorbs whatever the ladder frees, and truncates
        // rather than widening the table.
        meta: { absorbSlack: true },
        cell: ({ row }) => {
          const item = row.original;

          if (item.kind === 'gap') {
            return (
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 size-4 shrink-0 text-status-warning"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="truncate font-medium text-content">No file on record</p>
                  <p className="truncate text-xs text-content-secondary">
                    {item.requirement.title}
                  </p>
                </div>
              </div>
            );
          }

          const { document } = item;
          return (
            <div className="flex items-start gap-2">
              <FileText
                className="mt-0.5 size-4 shrink-0 text-content-tertiary"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectDocument(document)}
                  aria-pressed={selectedId === document.id}
                  className="block min-h-11 md:min-h-0 max-w-full truncate py-2.5 text-left font-medium md:py-0 text-content underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-interactive"
                >
                  {document.title}
                </button>
                <p className="flex items-center gap-2 text-xs text-content-secondary">
                  <span className="min-w-0 truncate">
                    {document.fileName} · {formatBytes(document.fileSize)}
                  </span>
                  <span className="shrink-0">
                    <ExtractionStatusBadge status={document.extractionStatus} />
                  </span>
                </p>
              </div>
            </div>
          );
        },
      },
      {
        id: 'category',
        header: 'Category',
        // The pills above the table already filter by category, so this is the
        // first column a narrow screen can afford to lose.
        meta: { hideBelow: 'lg' },
        cell: ({ row }) => {
          const item = row.original;
          const name =
            item.kind === 'gap'
              ? item.requirement.category.replace(/_/g, ' ')
              : item.document.categoryId != null
                ? categoryNameById.get(item.document.categoryId)
                : null;
          return <span className="capitalize text-content-secondary">{name ?? '—'}</span>;
        },
      },
    ];

    const statutory: ColumnDef<LibraryRow, unknown>[] = [
      {
        id: 'requirement',
        header: 'Statutory record',
        // Survives one step longer than Category: it is the link that makes a
        // document evidence rather than a file.
        // `truncate` below needs a width floor or it sets the table's width
        // instead of yielding to it — see `clamp` in shared/data-table.tsx.
        meta: { hideBelow: 'sm' },
        cell: ({ row }) => {
          // Both row kinds carry `requirement`; only a document's can be null.
          const { requirement } = row.original;
          if (!requirement) {
            return <span className="text-content-tertiary">—</span>;
          }
          return (
            <div className="min-w-40">
              <p className="text-content">{requirement.title}</p>
              {requirement.statuteReference && (
                <p className="text-xs tabular-nums text-content-tertiary">
                  {requirement.statuteReference}
                </p>
              )}
            </div>
          );
        },
      },
      {
        id: 'state',
        header: 'State',
        cell: ({ row }) => {
          const item = row.original;
          if (item.kind === 'gap') {
            return (
              <span
                data-testid="document-state"
                data-state="gap"
                className="inline-flex items-center rounded-full bg-status-danger-bg px-2 py-0.5 text-xs font-medium text-status-danger"
              >
                Missing
              </span>
            );
          }
          return <StateBadge state={item.state} />;
        },
      },
    ];

    const updated: ColumnDef<LibraryRow, unknown> = {
      id: 'updated',
      header: 'Added',
      meta: { hideBelow: 'lg' },
      cell: ({ row }) => {
        const item = row.original;
        return (
          <span className="whitespace-nowrap tabular-nums text-content-secondary">
            {item.kind === 'gap' ? '—' : formatDate(item.document.createdAt)}
          </span>
        );
      },
    };

    if (compact) {
      // State is the one statutory column worth keeping beside the inspector.
      return showStatutoryColumns ? [...base, ...statutory.filter((c) => c.id === 'state')] : base;
    }
    return showStatutoryColumns ? [...base, ...statutory, updated] : [...base, updated];
  }, [categoryNameById, compact, onSelectDocument, selectedId, showStatutoryColumns]);

  return (
    <DataTable
      columns={columns}
      data={rows}
      isLoading={isLoading}
      bare
      emptyMessage={emptyMessage}
      {...(emptyAction ? { emptyAction } : {})}
      getRowId={(row) => `${row.kind}-${row.id}`}
    />
  );
}
