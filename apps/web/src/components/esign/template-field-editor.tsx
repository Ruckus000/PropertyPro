'use client';

/**
 * Step 3 of the builder — place fields on the document.
 *
 * It owns only editor-local state (which page is showing, what is armed, what
 * is selected). The fields themselves belong to the caller, because the caller
 * is what knows how to persist them, and the caller also owns the header, the
 * navigation and the save — this is a step inside a flow, not a screen.
 *
 * `signerRoles` carries RECIPIENT ids rather than role strings. Two recipients
 * may share a role and a role may be renamed, so a field keyed on a role would
 * follow the wrong person; `roleLabels` is what the author actually reads.
 *
 * The source is whichever the caller has: bytes for a file still on disk, a
 * presigned URL for one already in storage. `PdfViewer` takes either.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import type { EsignFieldDefinition, EsignFieldType } from '@propertypro/shared';
import { FieldOverlay, FIELD_LABELS } from '@/components/esign/field-overlay';
import { Button } from '@/components/ui/button';
import { FieldPalette } from '@/components/esign/field-palette';
import { FieldPanel } from '@/components/esign/builder/field-panel';
import { applyFieldPatch } from '@/lib/esign/builder-state';

// pdfjs-dist has top-level side effects that crash during SSR — skip SSR entirely
const PdfViewer = dynamic(
  () => import('@/components/pdf/pdf-viewer').then((m) => m.PdfViewer),
  {
    ssr: false,
    loading: () => (
      <div className="flex items-center justify-center p-12">
        <div className="text-sm text-content-tertiary">Loading PDF viewer…</div>
      </div>
    ),
  },
);

export interface TemplateFieldEditorProps {
  /** Shown above the document so the author knows what they are editing. */
  templateName: string;
  /** Raw bytes (a file still on disk). Wins over `pdfUrl`. */
  pdfData?: Uint8Array | null;
  /** Presigned URL (a document already in storage). */
  pdfUrl?: string | null;
  /** Recipient ids, in the order they were added. */
  signerRoles: string[];
  /** Recipient id → the name to show for it. */
  roleLabels: Record<string, string>;
  /** Recipient id → its swatch colour. */
  roleColors: Record<string, string>;
  fields: EsignFieldDefinition[];
  onFieldsChange: (next: EsignFieldDefinition[]) => void;
  /**
   * A click on the page, as a percentage of it. Centring and clamping live in
   * `builder-state`, so the geometry has one owner and one set of tests.
   */
  onFieldPlace: (input: {
    id: string;
    recipientId: string;
    type: EsignFieldType;
    page: number;
    x: number;
    y: number;
  }) => void;
}

export function TemplateFieldEditor({
  templateName,
  pdfData,
  pdfUrl,
  signerRoles,
  roleLabels,
  roleColors,
  fields,
  onFieldsChange,
  onFieldPlace,
}: TemplateFieldEditorProps) {
  const hasDocument = Boolean(pdfData || pdfUrl);
  const [currentPage, setCurrentPage] = useState(0);
  const [activeRole, setActiveRole] = useState(signerRoles[0] ?? '');
  const [activeFieldType, setActiveFieldType] = useState<EsignFieldType | null>(null);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);

  // A type stays armed so several fields can be placed in a row. Picking
  // another type changes it; Escape puts it down.
  useEffect(() => {
    if (!activeFieldType) return;
    const disarm = (e: KeyboardEvent) => {
      // An Escape that closed a dialog or a menu was not meant for this.
      if (e.key === 'Escape' && !e.defaultPrevented) setActiveFieldType(null);
    };
    document.addEventListener('keydown', disarm);
    return () => document.removeEventListener('keydown', disarm);
  }, [activeFieldType]);

  // A recipient removed on step 2 must not stay armed on step 3.
  const effectiveRole = signerRoles.includes(activeRole) ? activeRole : (signerRoles[0] ?? '');

  const fieldCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const role of signerRoles) {
      counts[role] = fields.filter((f) => f.signerRole === role).length;
    }
    return counts;
  }, [signerRoles, fields]);

  // The viewer reports its own geometry through the layer it renders our
  // overlay in, so there is nothing to track here.
  const [pageCount, setPageCount] = useState<number | null>(null);
  const handleDocumentLoad = useCallback(
    ({ totalPages }: { totalPages: number }) => setPageCount(totalPages),
    [],
  );
  // Fields kept from a longer document sit on pages that no longer exist, so
  // the page view cannot show them; they are listed here to be removed.
  const strayFields = useMemo(
    () => (pageCount === null ? [] : fields.filter((f) => f.page >= pageCount)),
    [fields, pageCount],
  );

  const handlePlaceAt = useCallback(
    (point: { x: number; y: number }) => {
      if (!activeFieldType || !effectiveRole) return;
      const id = crypto.randomUUID();
      onFieldPlace({
        id,
        recipientId: effectiveRole,
        type: activeFieldType,
        page: currentPage,
        x: point.x,
        y: point.y,
      });
      setSelectedFieldId(id);
    },
    [activeFieldType, effectiveRole, currentPage, onFieldPlace],
  );

  const handleKeyboardPlace = useCallback(
    (type: EsignFieldType) => {
      if (!effectiveRole || !hasDocument) return;
      const id = crypto.randomUUID();
      onFieldPlace({ id, recipientId: effectiveRole, type, page: currentPage, x: 50, y: 50 });
      setSelectedFieldId(id);
      setActiveFieldType(type);
      // Land on the field so the arrow keys move it without another Tab.
      requestAnimationFrame(() => {
        document.querySelector<HTMLElement>(`[data-field-id="${id}"]`)?.focus();
      });
    },
    [effectiveRole, currentPage, onFieldPlace, hasDocument],
  );

  const handleFieldUpdate = useCallback(
    (
      fieldId: string,
      update: Partial<Pick<EsignFieldDefinition, 'x' | 'y' | 'width' | 'height'>>,
    ) => {
      onFieldsChange(fields.map((f) => (f.id === fieldId ? { ...f, ...update } : f)));
    },
    [fields, onFieldsChange],
  );

  const handleFieldPatch = useCallback(
    (fieldId: string, patch: Parameters<typeof applyFieldPatch>[1]) => {
      onFieldsChange(fields.map((f) => (f.id === fieldId ? applyFieldPatch(f, patch) : f)));
    },
    [fields, onFieldsChange],
  );

  const handleFieldRemove = useCallback(
    (fieldId: string) => {
      onFieldsChange(fields.filter((f) => f.id !== fieldId));
      setSelectedFieldId(null);
    },
    [fields, onFieldsChange],
  );

  const handleFieldSelect = useCallback((fieldId: string) => {
    setSelectedFieldId(fieldId || null);
  }, []);

  const selectedField = fields.find((f) => f.id === selectedFieldId) ?? null;

  return (
    <div className="overflow-hidden rounded-lg border border-edge-subtle">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge-subtle bg-surface-card px-4 py-3">
        <span className="truncate text-sm font-medium text-content">{templateName}</span>
        <span className="text-xs tabular-nums text-content-tertiary">
          {fields.length} field{fields.length === 1 ? '' : 's'} placed
        </span>
      </div>

      {/*
        A fixed viewport height was the old shape here, and its arithmetic never
        reconciled: the editor sits inside the shell's gutter, a top bar and a
        breadcrumb strip, so `100vh - 4rem` was always wrong by whatever those
        came to. A plain min-height lets the step size itself and lets the page
        scroll as one thing.
      */}
      <div className="flex min-h-[32rem] flex-col lg:flex-row">
        <div className="shrink-0 border-b border-edge-subtle bg-surface-page p-4 lg:border-b-0 lg:border-r">
          <FieldPalette
            signerRoles={signerRoles}
            roleLabels={roleLabels}
            activeRole={effectiveRole}
            onRoleChange={setActiveRole}
            activeFieldType={activeFieldType}
            onFieldTypeSelect={setActiveFieldType}
            onFieldTypeKeyboardPlace={handleKeyboardPlace}
            fieldCounts={fieldCounts}
            signerRoleColors={roleColors}
          />
        </div>

        <div className="min-w-0 flex-1 bg-surface-page">
          <p className="px-6 pt-4 text-sm text-content-secondary">
            Choose a field type, then click the page to place it. Click again to place another, or
            press Escape to stop. Drag the corner of a selected field to resize it. With the
            keyboard, press Enter on a field type to place it in the middle of the page, then use
            the arrow keys to move it.
          </p>
          <div className="overflow-auto p-6">
            {hasDocument ? (
              <PdfViewer
                {...(pdfData ? { pdfData } : { pdfUrl: pdfUrl as string })}
                currentPage={currentPage}
                onPageChange={setCurrentPage}
                onDocumentLoad={handleDocumentLoad}
                scale={1}
                fitToWidth
              >
                <FieldOverlay
                  fields={fields}
                  currentPage={currentPage}
                  mode="edit"
                  selectedFieldId={selectedFieldId}
                  onFieldSelect={handleFieldSelect}
                  onFieldUpdate={handleFieldUpdate}
                  onFieldRemove={handleFieldRemove}
                  signerRoleColors={roleColors}
                  signerLabels={roleLabels}
                  {...(activeFieldType ? { onPlace: handlePlaceAt } : {})}
                />
              </PdfViewer>
            ) : (
              <p className="p-12 text-center text-sm text-content-secondary">
                Choose a document first.
              </p>
            )}
          </div>
          {strayFields.length > 0 && (
            <section
              aria-label="Fields beyond the last page"
              className="mx-6 mb-4 rounded-md border border-status-warning-border bg-status-warning-bg p-4"
            >
              <h3 className="text-sm font-semibold text-content">
                {strayFields.length === 1 ? 'A field is' : `${strayFields.length} fields are`} on a page
                this document does not have
              </h3>
              <p className="mt-1 text-sm text-content-secondary">
                The document has {pageCount} page{pageCount === 1 ? '' : 's'}, so a signer would
                never see {strayFields.length === 1 ? 'it' : 'them'}. Remove{' '}
                {strayFields.length === 1 ? 'it' : 'them'} here.
              </p>
              <ul className="mt-3 space-y-2">
                {strayFields.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="text-content">
                      {FIELD_LABELS[f.type]} for {roleLabels[f.signerRole] ?? 'a recipient'}
                      {f.label ? `, ${f.label}` : ''}, page {f.page + 1}
                    </span>
                    <Button type="button" variant="outline" size="sm" onClick={() => handleFieldRemove(f.id)}>
                      Remove
                      <span className="sr-only">
                        {' '}
                        {FIELD_LABELS[f.type]} on page {f.page + 1}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {selectedField && (
            <FieldPanel
              field={selectedField}
              recipientIds={signerRoles}
              recipientLabels={roleLabels}
              onChange={(patch) => handleFieldPatch(selectedField.id, patch)}
              onRemove={() => handleFieldRemove(selectedField.id)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
