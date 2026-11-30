'use client';

/**
 * TemplateDetailClient — Read-only template preview with field overlay.
 *
 * Displays template metadata, PDF preview with field markers in view mode,
 * and action buttons (Send for Signing, Edit Fields, Clone, Archive), on the
 * page kit: Send for Signing is the one filled button, the rest are outline.
 *
 * Edit Fields was removed in #1020 for want of an honest destination — the
 * only one that existed was the blank new-template builder, and editing a
 * template would have rewritten what in-flight signers were being shown.
 * Migration 0063 fixed the second problem (a request now keeps the layout it
 * was sent with) and the stepped builder fixed the first, so it is back,
 * pointing at the builder seeded from this template.
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Archive,
  ArchiveRestore,
  Copy,
  FileSignature,
  Loader2,
  MoreHorizontal,
  PenLine,
  Send,
} from 'lucide-react';
import type { EsignFieldsSchema } from '@propertypro/shared';
import dynamic from 'next/dynamic';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section, SectionError, SectionHeader } from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { failureMessage } from '@/lib/api/failure-message';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/shared/page-header';
import {
  useEsignTemplate,
  useArchiveEsignTemplate,
  useCloneEsignTemplate,
  useRestoreEsignTemplate,
} from '@/hooks/use-esign-templates';
import { useEsignTemplatePdfUrl } from '@/hooks/use-esign-template-pdf';
import { FieldOverlay } from '@/components/esign/field-overlay';
import { ESIGN_FIELD_COLORS } from '@/components/esign/esign-field-colors';
import { templateHasSourceDocument } from '@/lib/esign/template-readiness';
import { formatShortDate } from '@/lib/utils/format-date';

const PdfViewer = dynamic(
  () => import('@/components/pdf/pdf-viewer').then((m) => m.PdfViewer),
  { ssr: false, loading: () => <div className="flex items-center justify-center p-12"><div className="text-sm text-content-tertiary">Loading PDF viewer...</div></div> },
);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface TemplateDetailClientProps {
  communityId: number;
  templateId: number;
}

interface PageDimension {
  width: number;
  height: number;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const TYPE_LABELS: Record<string, string> = {
  proxy: 'Proxy',
  consent: 'Consent',
  lease_addendum: 'Lease Addendum',
  maintenance_auth: 'Maintenance Auth',
  violation_ack: 'Violation Acknowledgment',
  assessment_agreement: 'Assessment Agreement',
  custom: 'Custom',
};

const STATUS_GLYPH: Record<string, { kind: StatusGlyphKind; label: string }> = {
  active: { kind: 'done', label: 'Active' },
  archived: { kind: 'not-started', label: 'Archived' },
};

const TERM = 'text-xs font-semibold uppercase tracking-wider text-content-tertiary';

function templateListHref(communityId: number): string {
  return `/esign?view=templates&communityId=${communityId}`;
}

/**
 * The template page's states that have no template to show (a bad id, no
 * community, still loading): the page's own header, the message in a Section.
 */
function TemplateDetailShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <PageLayout template="detail" header={<PageHeader title={title} icon={<FileSignature />} />}>
      {children}
    </PageLayout>
  );
}

export function TemplateDetailInvalid() {
  return (
    <TemplateDetailShell title="Template Detail">
      <Section>
        <p className="px-4 py-4 text-sm text-content-secondary">
          Invalid template ID or missing community context.
        </p>
      </Section>
    </TemplateDetailShell>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function TemplateDetailClient({
  communityId,
  templateId,
}: TemplateDetailClientProps) {
  const router = useRouter();
  const {
    data: template,
    isLoading,
    error,
  } = useEsignTemplate(communityId, templateId);
  const archiveMutation = useArchiveEsignTemplate(communityId);
  const cloneMutation = useCloneEsignTemplate(communityId);
  const restoreMutation = useRestoreEsignTemplate(communityId);
  const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);

  const [currentPage, setCurrentPage] = useState(0);
  const [pageDimensions, setPageDimensions] = useState<PageDimension[]>([]);
  const [showCloneDialog, setShowCloneDialog] = useState(false);
  const [cloneName, setCloneName] = useState('');
  const moreRef = useRef<HTMLButtonElement>(null);

  // True while the menu is handing over to the clone dialog, so the menu's own
  // close-autofocus does not pull focus off the dialog's name field.
  const openingClone = useRef(false);

  const closeCloneDialog = useCallback(() => setShowCloneDialog(false), []);

  // Presigned PDF URL — fetched only when the template has a source document.
  const {
    data: pdfData,
    isLoading: pdfIsLoading,
    isFetching: pdfIsFetching,
    refetch: refetchPdf,
  } = useEsignTemplatePdfUrl({
    communityId,
    templateId,
    enabled: Boolean(template?.sourceDocumentPath),
  });
  const presignedPdfUrl = pdfData?.pdfUrl ?? null;

  // -----------------------------------------------------------------------
  // Derived state
  // -----------------------------------------------------------------------
  const fieldsSchema = template?.fieldsSchema as EsignFieldsSchema | null;
  const fields = fieldsSchema?.fields ?? [];
  const signerRoles = fieldsSchema?.signerRoles ?? [];

  const signerRoleColors = useMemo(() => {
    const map: Record<string, string> = {};
    signerRoles.forEach((role, i) => {
      map[role] = ESIGN_FIELD_COLORS[i % ESIGN_FIELD_COLORS.length]!;
    });
    return map;
  }, [signerRoles]);

  const currentDimensions = pageDimensions[currentPage] ?? {
    width: 612,
    height: 792,
  };

  // Send is withheld from a template with no stored PDF: `createSubmission`
  // refuses it, so the link would only move the failure later. An archived
  // template is read-only until it is restored, and the API refuses both.
  const isArchived = template?.status === 'archived';
  const canSend = template ? templateHasSourceDocument(template) && !isArchived : false;

  // -----------------------------------------------------------------------
  // Handlers
  // -----------------------------------------------------------------------
  const handleDocumentLoad = useCallback(
    (meta: { totalPages: number; pageDimensions: PageDimension[] }) => {
      setPageDimensions(meta.pageDimensions);
    },
    [],
  );

  const handleArchive = useCallback(async () => {
    setArchiveDialogOpen(false);
    try {
      await archiveMutation.mutateAsync(templateId);
    } catch (archiveError) {
      toast.error(
        failureMessage(archiveError, "We couldn't archive this template. Please try again."),
      );
      return;
    }
    router.push(templateListHref(communityId));
  }, [archiveMutation, templateId, communityId, router]);

  const handleRestore = useCallback(async () => {
    try {
      await restoreMutation.mutateAsync(templateId);
      toast.success('Template restored.');
    } catch (restoreError) {
      toast.error(
        failureMessage(restoreError, "We couldn't restore this template. Please try again."),
      );
    }
  }, [restoreMutation, templateId]);

  const handleClone = useCallback(async () => {
    if (!cloneName.trim()) return;
    try {
      await cloneMutation.mutateAsync({ templateId, name: cloneName.trim() });
    } catch {
      // Shown in the dialog, from cloneMutation.error.
      return;
    }
    closeCloneDialog();
    setCloneName('');
    router.push(templateListHref(communityId));
  }, [cloneMutation, templateId, cloneName, communityId, router, closeCloneDialog]);

  // -----------------------------------------------------------------------
  // Loading / error states
  // -----------------------------------------------------------------------
  if (isLoading) {
    return (
      <TemplateDetailShell title="Template">
        <div role="status" aria-busy="true" aria-label="Loading template" className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </TemplateDetailShell>
    );
  }

  if (error || !template) {
    return (
      <TemplateDetailShell title="Template">
        <Section>
          <SectionError message={error?.message ?? 'Template not found'} />
          <div className="px-4 pb-4">
            <Button asChild variant="outline">
              <Link href={templateListHref(communityId)}>Back to Templates</Link>
            </Button>
          </div>
        </Section>
      </TemplateDetailShell>
    );
  }

  // -----------------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------------
  const glyph = STATUS_GLYPH[template.status] ?? {
    kind: 'not-started' as const,
    label: template.status,
  };

  return (
    <>
      <PageLayout
        template="detail"
        header={
          <PageHeader
            title={template.name}
            icon={<FileSignature />}
            description={template.description ?? undefined}
            status={<StatusGlyph kind={glyph.kind} label={glyph.label} />}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {canSend && (
                  <Button asChild>
                    <Link
                      href={`/esign/submissions/new?communityId=${communityId}&templateId=${templateId}`}
                    >
                      <Send aria-hidden="true" />
                      Send for Signing
                    </Link>
                  </Button>
                )}
                {isArchived && (
                  <Button
                    type="button"
                    onClick={() => void handleRestore()}
                    disabled={restoreMutation.isPending}
                  >
                    <ArchiveRestore aria-hidden="true" />
                    Restore
                  </Button>
                )}
                {canSend && (
                  <Button asChild variant="outline">
                    <Link href={`/esign/templates/${templateId}/edit?communityId=${communityId}`}>
                      <PenLine aria-hidden="true" />
                      Edit Fields
                    </Link>
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      ref={moreRef}
                      type="button"
                      variant="outline"
                      aria-label="More actions"
                    >
                      <MoreHorizontal aria-hidden="true" />
                      More
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    onCloseAutoFocus={(e) => {
                      if (openingClone.current) {
                        e.preventDefault();
                        openingClone.current = false;
                      }
                    }}
                  >
                    <DropdownMenuItem
                      onSelect={() => {
                        openingClone.current = true;
                        setCloneName(`${template.name} (copy)`);
                        setShowCloneDialog(true);
                      }}
                    >
                      <Copy className="mr-2 size-4" aria-hidden="true" />
                      Clone
                    </DropdownMenuItem>
                    {isArchived ? (
                      <DropdownMenuItem
                        disabled={restoreMutation.isPending}
                        onSelect={() => void handleRestore()}
                      >
                        <ArchiveRestore className="mr-2 size-4" aria-hidden="true" />
                        Restore
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem
                        disabled={archiveMutation.isPending}
                        onSelect={() => setArchiveDialogOpen(true)}
                        className="text-status-danger focus:text-status-danger"
                      >
                        <Archive className="mr-2 size-4" aria-hidden="true" />
                        Archive
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            }
          />
        }
      >
        <div className="flex flex-col gap-5">
          <Section>
            <SectionHeader title="Details" />
            <dl className="grid grid-cols-2 gap-4 px-4 py-4 md:grid-cols-4">
              <div>
                <dt className={TERM}>Type</dt>
                <dd className="mt-1 text-sm text-content">
                  {TYPE_LABELS[template.templateType ?? ''] ??
                    template.templateType ??
                    'Unknown'}
                </dd>
              </div>
              <div>
                <dt className={TERM}>Fields</dt>
                <dd className="mt-1 text-sm tabular-nums text-content">{fields.length}</dd>
              </div>
              <div>
                <dt className={TERM}>Signer Roles</dt>
                <dd className="mt-1 flex flex-wrap gap-1">
                  {signerRoles.map((role) => (
                    <span
                      key={role}
                      className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2 py-0.5 text-xs capitalize text-content-secondary"
                    >
                      <span
                        aria-hidden="true"
                        className="size-2 rounded-full"
                        style={{ backgroundColor: signerRoleColors[role] }}
                      />
                      {role.replace(/_/g, ' ')}
                    </span>
                  ))}
                  {signerRoles.length === 0 && (
                    <span className="text-sm text-content-tertiary">None</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className={TERM}>Created</dt>
                <dd className="mt-1 text-sm text-content">{formatShortDate(template.createdAt)}</dd>
              </div>
            </dl>
          </Section>

          {/* PDF preview with field overlay */}
          {template.sourceDocumentPath ? (
            presignedPdfUrl ? (
              <div className="rounded-md border border-edge bg-surface-muted p-6">
                <PdfViewer
                  pdfUrl={presignedPdfUrl}
                  currentPage={currentPage}
                  onPageChange={setCurrentPage}
                  onDocumentLoad={handleDocumentLoad}
                  scale={1}
                  fitToWidth
                >
                  <FieldOverlay
                    fields={fields}
                    pageDimensions={currentDimensions}
                    currentPage={currentPage}
                    mode="view"
                    signerRoleColors={signerRoleColors}
                  />
                </PdfViewer>
              </div>
            ) : pdfIsLoading || pdfIsFetching ? (
              <div
                role="status"
                aria-label="Loading PDF preview"
                data-testid="pdf-preview-loading"
                className="rounded-md border border-edge bg-surface-card p-6"
              >
                <Skeleton className="h-[600px] w-full" />
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-4 rounded-md border border-edge bg-surface-card p-12">
                <p className="text-sm text-status-danger">We couldn&apos;t load the PDF preview. Please try again.</p>
                <Button type="button" variant="outline" onClick={() => void refetchPdf()}>
                  Retry
                </Button>
              </div>
            )
          ) : (
            <div className="flex items-center justify-center rounded-md border border-dashed border-edge bg-surface-card py-16">
              <p className="text-sm text-content-tertiary">
                No PDF document uploaded for this template.
              </p>
            </div>
          )}
        </div>
      </PageLayout>

      <AlertDialog open={archiveDialogOpen} onOpenChange={setArchiveDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive this template?</AlertDialogTitle>
            <AlertDialogDescription>
              It will move to the end of your templates and can no longer be sent or edited until
              you restore it. Requests already sent are not affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleArchive()}>Archive</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={showCloneDialog} onOpenChange={setShowCloneDialog}>
        <DialogContent
          size="sm"
          onCloseAutoFocus={(e) => {
            // No Trigger wraps this dialog, so Radix would drop focus on close.
            e.preventDefault();
            moreRef.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Clone Template</DialogTitle>
            <DialogDescription>Enter a name for the cloned template.</DialogDescription>
          </DialogHeader>
          <Input
            type="text"
            value={cloneName}
            onChange={(e) => setCloneName(e.target.value)}
            autoFocus
            aria-label="Template name"
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleClone();
            }}
          />
          {cloneMutation.error && (
            <p className="text-xs text-status-danger">{cloneMutation.error.message}</p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeCloneDialog}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleClone()}
              disabled={!cloneName.trim() || cloneMutation.isPending}
            >
              {cloneMutation.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              Clone
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
