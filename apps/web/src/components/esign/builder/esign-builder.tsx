'use client';

/**
 * The e-sign builder — one stepped flow for every way a signature request or a
 * template comes into being (design prototype `pp-esign-editor.js`):
 *
 *   Document → Recipients   → Place fields → Review & send    (send)
 *   Document → Signer roles → Place fields → Save template    (template)
 *
 * Four entry points, one component:
 *
 *   /esign/submissions/new                    send, from scratch
 *   /esign/submissions/new?templateId=…       send, seeded from a template
 *   /esign/templates/new                      template, from scratch
 *   /esign/templates/[id]/edit                template, seeded, starting on
 *                                             the fields step
 *
 * The gating lives in `lib/esign/builder-state.ts` so both modes provably
 * share one rule set and it can be tested without a DOM. This component owns
 * the parts that need a browser: the pending upload, the seeding queries, and
 * the commit.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, FileSignature, Loader2, Save, Send } from 'lucide-react';
import { toast } from 'sonner';
import type {
  EsignFieldDefinition,
  EsignFieldsSchema,
  EsignTemplateType,
} from '@propertypro/shared';
import { PageHeader } from '@/components/shared/page-header';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section, SectionError } from '@propertypro/ui/components/shared/section';
import { Button } from '@/components/ui/button';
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
import { cn } from '@/lib/utils';
import { TemplateFieldEditor } from '@/components/esign/template-field-editor';
import { ESIGN_FIELD_COLORS } from '@/components/esign/esign-field-colors';
import {
  useCreateEsignTemplate,
  useEsignTemplate,
  usePresignEsignTemplateUpload,
  useUpdateEsignTemplate,
} from '@/hooks/use-esign-templates';
import { useEsignTemplatePdfUrl } from '@/hooks/use-esign-template-pdf';
import { useCreateEsignSubmission, useEsignSubmission } from '@/hooks/use-esign-submissions';
import { Skeleton } from '@/components/ui/skeleton';
import { describeDelivery } from '@/lib/esign/delivery-message';
import {
  addField,
  addRecipient,
  builderSnapshot,
  canReachStep,
  clearFields,
  createBuilderState,
  fieldsForRecipient,
  fieldsSchemasEqual,
  fromEditorFields,
  gateReason,
  moveRecipient,
  recipientLabel,
  removeRecipient,
  toEditorFields,
  toExpiresAt,
  toFieldsSchema,
  toSigners,
  updateRecipient,
  type BuilderDocument,
  type BuilderMode,
  type BuilderRecipient,
  type BuilderState,
  type BuilderStep,
} from '@/lib/esign/builder-state';
import { BuilderStepper } from './builder-stepper';
import { StepDocument } from './step-document';
import { StepRecipients } from './step-recipients';
import { StepReview } from './step-review';

export interface EsignBuilderProps {
  communityId: number;
  mode: BuilderMode;
  /**
   * Send mode: start from this template's document and layout. Template mode:
   * the template being edited, which starts on the fields step.
   */
  templateId?: number;
  /** Template mode only — an edit rather than a create. */
  isEdit?: boolean;
  /** Send mode: start from this earlier request's document, people, layout and settings. */
  fromRequestId?: number;
}

const SEND_LABELS: [string, string, string, string] = [
  'Document',
  'Recipients',
  'Place fields',
  'Review',
];
const TEMPLATE_LABELS: [string, string, string, string] = [
  'Document',
  'Signer roles',
  'Place fields',
  'Review',
];

function buildUploadUrl(uploadUrl: string, token?: string): string {
  if (!token || uploadUrl.includes('token=')) return uploadUrl;
  return `${uploadUrl}${uploadUrl.includes('?') ? '&' : '?'}token=${token}`;
}

/** The new-template page's no-community hint, on the same frame as the builder. */
export function EsignBuilderNoCommunity() {
  return (
    <PageLayout
      template="canvas"
      header={<PageHeader title="New Template" icon={<FileSignature />} />}
    >
      <Section>
        <p className="px-4 py-4 text-sm text-content-secondary">
          Add a valid{' '}
          <code className="rounded bg-surface-muted px-1">communityId</code> query parameter to
          create a template.
        </p>
      </Section>
    </PageLayout>
  );
}

interface PendingConfirm {
  title: string;
  description: string;
  actionLabel: string;
  onConfirm: () => void;
}

export function EsignBuilder({
  communityId,
  mode,
  templateId,
  isEdit = false,
  fromRequestId,
}: EsignBuilderProps) {
  const router = useRouter();

  const [state, setState] = useState<BuilderState>(() => createBuilderState(mode));
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  const requestSeeded = useRef(false);
  const [requestSeedDone, setRequestSeedDone] = useState(false);
  // What the builder looked like before the author touched it: blank, or as
  // seeded. Anything different from it is work that leaving would lose.
  const baseline = useRef<string | null>(null);
  if (baseline.current === null) baseline.current = builderSnapshot(state);
  const committed = useRef(false);
  // The key that goes with this exact request. It is kept while the builder and
  // the held file are unchanged, so a second press (or a retry after a lost
  // response) names the request it already made; any edit mints a new one.
  const attempt = useRef<{ snapshot: string; file: File | null; key: string } | null>(null);

  const presignUpload = usePresignEsignTemplateUpload();
  const createTemplate = useCreateEsignTemplate(communityId);
  const updateTemplate = useUpdateEsignTemplate(communityId);
  const createSubmission = useCreateEsignSubmission(communityId);

  // The template to start from: the one in the URL, or one picked on step 1.
  // Each pick is a new object, so picking the same template again starts again.
  const [chosen, setChosen] = useState<{ id: number } | null>(() =>
    templateId ? { id: templateId } : null,
  );
  // The pick that has been dealt with: seeded, or set aside for another document.
  // Held in state for the screen, and in a ref so one pick is applied once.
  const [seeded, setSeeded] = useState<{ id: number } | null>(null);
  const dealtWith = useRef<{ id: number } | null>(null);
  const seedingFrom = chosen?.id ?? null;
  const {
    data: seedTemplate,
    isError: seedFailed,
    refetch: refetchSeed,
  } = useEsignTemplate(communityId, seedingFrom);
  const { data: seedPdf } = useEsignTemplatePdfUrl({
    communityId,
    templateId: seedingFrom ?? 0,
    enabled: Boolean(seedingFrom && seedTemplate?.sourceDocumentPath),
  });

  /**
   * Seed once, from the template's stored layout. Roles become recipients so
   * fields keep pointing at something the author can rename; in send mode the
   * names and emails are what is still missing, which is why the seeded flow
   * lands on step 2 rather than step 1.
   */
  useEffect(() => {
    if (!chosen || dealtWith.current === chosen || !seedTemplate) return;

    const schema = seedTemplate.fieldsSchema as EsignFieldsSchema | null;
    if (!schema) return;

    dealtWith.current = chosen;
    setSeeded(chosen);

    const seedState = (prev: BuilderState): BuilderState => {
      const roles = schema.signerRoles.length > 0 ? schema.signerRoles : ['owner'];
      // People already typed for a role stay, as when a template is picked again.
      const typed = new Map(prev.recipients.map((r) => [r.role, r]));
      const recipients: BuilderRecipient[] = roles.map((role) => ({
        id: crypto.randomUUID(),
        name: typed.get(role)?.name ?? '',
        email: typed.get(role)?.email ?? '',
        role,
      }));
      const byRole = new Map(recipients.map((r) => [r.role, r.id]));

      return {
        ...prev,
        step: isEdit ? 3 : 2,
        recipients,
        fields: schema.fields.map((f) => ({
          id: f.id,
          recipientId: byRole.get(f.signerRole) ?? recipients[0]!.id,
          type: f.type,
          page: f.page,
          x: f.x,
          y: f.y,
          width: f.width,
          height: f.height,
          required: f.required,
          ...(f.label === undefined ? {} : { label: f.label }),
        })),
        templateName: seedTemplate.name,
        templateType: (seedTemplate.templateType as EsignTemplateType | null) ?? 'custom',
        templateDescription: seedTemplate.description ?? '',
        document: {
          sourceDocumentPath: seedTemplate.sourceDocumentPath,
          name: seedTemplate.name,
          pdfData: null,
          // Already here when this template was read before; otherwise it follows.
          pdfUrl: seedPdf?.pdfUrl ?? null,
        },
      };
    };

    const before = baseline.current;
    setState((prev) => {
      const next = seedState(prev);
      // Only an untouched builder starts clean: work typed before the pick is
      // still work that leaving would lose.
      if (builderSnapshot(prev) === before) baseline.current = builderSnapshot(next);
      return next;
    });
  }, [chosen, seedTemplate, seedPdf?.pdfUrl, isEdit]);

  // -------------------------------------------------------------------------
  // Send again: seed from an earlier request, once
  // -------------------------------------------------------------------------

  const fromRequest = mode === 'send' && fromRequestId ? fromRequestId : null;
  const requestQuery = useEsignSubmission(communityId, fromRequest);
  const requestData = requestQuery.data;
  const requestPath = requestData?.submission.sourceDocumentPath ?? null;
  const requestSchema = requestData?.submission.fieldsSchema ?? null;
  // What the page can say about the source: loading, usable, or why not.
  const requestSeedReason: 'loading' | 'ready' | 'failed' | 'no-layout' | null = !fromRequest
    ? null
    : requestQuery.isLoading
      ? 'loading'
      : requestQuery.isError || !requestData
        ? 'failed'
        : !requestPath || !requestSchema
          ? 'no-layout'
          : 'ready';

  useEffect(() => {
    if (requestSeeded.current || requestSeedReason !== 'ready' || !requestData) return;
    const schema = requestSchema as EsignFieldsSchema;
    requestSeeded.current = true;

    const people = [...requestData.signers].sort((a, b) => a.sortOrder - b.sortOrder);
    const recipients: BuilderRecipient[] = people.map((signer) => ({
      id: crypto.randomUUID(),
      name: signer.name ?? '',
      email: signer.email,
      role: signer.role,
    }));
    const byRole = new Map<string, string>();
    for (const r of recipients) if (!byRole.has(r.role)) byRole.set(r.role, r.id);
    const first = recipients[0];

    setState((prev) => {
      const next: BuilderState = {
        ...prev,
        step: 2,
        recipients: recipients.length > 0 ? recipients : prev.recipients,
        fields: schema.fields.flatMap((f) => {
          const recipientId = byRole.get(f.signerRole) ?? first?.id;
          return recipientId
            ? [
                {
                  id: f.id,
                  recipientId,
                  type: f.type,
                  page: f.page,
                  x: f.x,
                  y: f.y,
                  width: f.width,
                  height: f.height,
                  required: f.required,
                  ...(f.label === undefined ? {} : { label: f.label }),
                },
              ]
            : [];
        }),
        document: {
          sourceDocumentPath: requestPath,
          name: requestData.submission.messageSubject?.trim() || requestData.templateName?.trim() || 'Document',
          pdfData: null,
          pdfUrl: requestData.sourcePdfUrl,
        },
        signingOrder: requestData.submission.signingOrder === 'sequential' ? 'sequential' : 'parallel',
        sendEmail: requestData.submission.sendEmail,
        requireCode: requestData.submission.requireCode,
        messageSubject: requestData.submission.messageSubject ?? '',
        messageBody: requestData.submission.messageBody ?? '',
      };
      baseline.current = builderSnapshot(next);
      return next;
    });
    setRequestSeedDone(true);
  }, [requestSeedReason, requestData, requestSchema, requestPath]);

  // A presigned link expires; take the fresh one when the request is read again.
  const requestPdfUrl = requestData?.sourcePdfUrl ?? null;
  useEffect(() => {
    if (!requestPdfUrl) return;
    setState((prev) =>
      prev.document && prev.document.sourceDocumentPath === requestPath
        ? { ...prev, document: { ...prev.document, pdfUrl: requestPdfUrl } }
        : prev,
    );
  }, [requestPdfUrl, requestPath]);

  // The presigned URL arrives after the template does; fold it in when it lands.
  useEffect(() => {
    if (!seedPdf?.pdfUrl) return;
    setState((prev) =>
      // Only the template's own file: a document the user has since swapped in
      // must not be overwritten by the link that was fetched for the old one.
      prev.document && prev.document.sourceDocumentPath === seedTemplate?.sourceDocumentPath
        ? { ...prev, document: { ...prev.document, pdfUrl: seedPdf.pdfUrl } }
        : prev,
    );
  }, [seedPdf?.pdfUrl, seedTemplate?.sourceDocumentPath]);

  // -------------------------------------------------------------------------
  // Navigation
  // -------------------------------------------------------------------------

  const reach = useCallback((step: BuilderStep) => canReachStep(state, step), [state]);
  const goTo = useCallback(
    (step: BuilderStep) => {
      if (canReachStep(state, step)) setState((prev) => ({ ...prev, step }));
    },
    [state],
  );

  const nextStep = (state.step + 1) as BuilderStep;
  const canGoNext = state.step < 4 && canReachStep(state, nextStep);
  const blocked = gateReason(state);

  // -------------------------------------------------------------------------
  // Step 3 plumbing
  //
  // The editor speaks `EsignFieldDefinition`, whose `signerRole` carries the
  // RECIPIENT id here — two recipients may share a role, and a role may be
  // renamed, so a field keyed on a role string would follow the wrong person.
  // -------------------------------------------------------------------------

  const recipientIds = useMemo(() => state.recipients.map((r) => r.id), [state.recipients]);
  const recipientLabels = useMemo(() => {
    const map: Record<string, string> = {};
    state.recipients.forEach((r, i) => {
      map[r.id] = recipientLabel(state, r, i);
    });
    return map;
  }, [state]);

  const editorFields = useMemo(() => toEditorFields(state), [state]);
  const handleEditorFields = useCallback((next: EsignFieldDefinition[]) => {
    setState((prev) => fromEditorFields(prev, next));
  }, []);
  const handlePlaceField = useCallback(
    (input: {
      id: string;
      recipientId: string;
      type: EsignFieldDefinition['type'];
      page: number;
      x: number;
      y: number;
    }) => {
      setState((prev) => addField(prev, input));
    },
    [],
  );

  // -------------------------------------------------------------------------
  // Commit
  // -------------------------------------------------------------------------

  /** Uploads the held file if there is one, and returns the storage path. */
  const resolveSourcePath = useCallback(async (): Promise<string> => {
    const existing = state.document?.sourceDocumentPath;
    if (existing) return existing;

    if (!pendingFile) {
      throw new Error('No document to send.');
    }

    const presigned = await presignUpload.mutateAsync({
      communityId,
      fileName: pendingFile.name,
      fileSize: pendingFile.size,
      mimeType: pendingFile.type || 'application/pdf',
    });

    const res = await fetch(buildUploadUrl(presigned.uploadUrl, presigned.token), {
      method: 'PUT',
      headers: { 'content-type': pendingFile.type || 'application/pdf' },
      body: pendingFile,
    });
    if (!res.ok) {
      throw new Error('We could not upload the document. Please try again.');
    }
    return presigned.path;
  }, [state.document, pendingFile, presignUpload, communityId]);

  const handleCommit = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const fieldsSchema = toFieldsSchema(state);
      const sourceDocumentPath = await resolveSourcePath();

      if (state.mode === 'template') {
        const description = state.templateDescription.trim();
        if (isEdit && templateId) {
          await updateTemplate.mutateAsync({
            templateId,
            name: state.templateName.trim(),
            templateType: state.templateType,
            // null clears it; leaving it out would keep the old one.
            description: description || null,
            // Only a replaced file changes the path; the same one is left alone.
            ...(sourceDocumentPath !== seedTemplate?.sourceDocumentPath
              ? { sourceDocumentPath }
              : {}),
            fieldsSchema,
          });
          committed.current = true;
          router.push(`/esign/templates/${templateId}?communityId=${communityId}`);
          return;
        }

        const created = await createTemplate.mutateAsync({
          name: state.templateName.trim(),
          templateType: state.templateType,
          sourceDocumentPath,
          fieldsSchema,
          description: description || undefined,
        });
        committed.current = true;
        router.push(`/esign/templates/${created.id}?communityId=${communityId}`);
        return;
      }

      // A send seeded from a template keeps its link only while the document
      // and layout are both as the template has them. Once either changes, the
      // request carries its own, which the template would no longer describe.
      const seededSchema = seedTemplate?.fieldsSchema as EsignFieldsSchema | undefined;
      const unchanged =
        Boolean(seedingFrom) &&
        Boolean(seededSchema) &&
        sourceDocumentPath === seedTemplate?.sourceDocumentPath &&
        fieldsSchemasEqual(seededSchema as EsignFieldsSchema, fieldsSchema);

      const snapshot = builderSnapshot(state);
      if (
        !attempt.current ||
        attempt.current.snapshot !== snapshot ||
        attempt.current.file !== pendingFile
      ) {
        attempt.current = { snapshot, file: pendingFile, key: crypto.randomUUID() };
      }

      const created = await createSubmission.mutateAsync({
        requestKey: attempt.current.key,
        ...(unchanged && seedingFrom
          ? { templateId: seedingFrom }
          : {
              document: {
                name: state.document?.name ?? 'Document for signature',
                sourceDocumentPath,
                fieldsSchema,
              },
            }),
        signers: toSigners(state),
        signingOrder: state.signingOrder,
        sendEmail: state.sendEmail,
        requireCode: state.requireCode,
        ...(toExpiresAt(state) ? { expiresAt: toExpiresAt(state) as string } : {}),
        ...(state.messageSubject.trim() ? { messageSubject: state.messageSubject.trim() } : {}),
        ...(state.messageBody.trim() ? { messageBody: state.messageBody.trim() } : {}),
      });

      committed.current = true;
      const message = describeDelivery(
        created,
        state.recipients.map((r, i) => recipientLabel(state, r, i)),
      );
      if (message.tone === 'warning') toast.warning(message.text);
      else toast.success(message.text);
      router.push(`/esign/submissions/${created.submission.id}?communityId=${communityId}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'We could not finish that. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }, [
    pendingFile,
    state,
    resolveSourcePath,
    isEdit,
    templateId,
    seedingFrom,
    seedTemplate,
    updateTemplate,
    createTemplate,
    createSubmission,
    router,
    communityId,
  ]);

  // -------------------------------------------------------------------------
  // Leaving with work in hand
  // -------------------------------------------------------------------------

  const hasWork = useMemo(() => builderSnapshot(state) !== baseline.current, [state]);

  useEffect(() => {
    if (!hasWork) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (committed.current) return;
      e.preventDefault();
      // Some browsers still need a value here to show their own prompt.
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasWork]);

  // Recipients and the document are the two things that take fields with them.
  const requestRemoveRecipient = useCallback(
    (id: string) => {
      const index = state.recipients.findIndex((r) => r.id === id);
      const recipient = state.recipients[index];
      if (!recipient) return;
      const count = fieldsForRecipient(state, id).length;
      if (count === 0) {
        setState((prev) => removeRecipient(prev, id));
        return;
      }
      const who = recipientLabel(state, recipient, index);
      setConfirm({
        title: `Remove ${who}?`,
        description: `${count} field${count === 1 ? '' : 's'} placed for ${who} will be removed too.`,
        actionLabel: 'Remove',
        onConfirm: () => setState((prev) => removeRecipient(prev, id)),
      });
    },
    [state],
  );

  /** Start from a picked template, asking first if that would remove anyone typed. */
  const requestTemplate = useCallback(
    (template: { id: number; name: string; roles: string[] }) => {
      const start = () => {
        // The same read again would not be repeated on its own.
        if (seedFailed && template.id === seedingFrom) void refetchSeed();
        setChosen({ id: template.id });
      };
      const removed = state.recipients
        .filter((r) => (r.name.trim() || r.email.trim()) && !template.roles.includes(r.role))
        .map((r) => r.name.trim() || r.email.trim());
      if (removed.length === 0) {
        start();
        return;
      }
      setConfirm({
        title: `Start from ${template.name}?`,
        description: `Its roles are different, so these people will be removed: ${removed.join(', ')}.`,
        actionLabel: 'Use Template',
        onConfirm: start,
      });
    },
    [state.recipients, seedFailed, seedingFrom, refetchSeed],
  );

  const requestChangeDocument = useCallback(() => {
    const clear = () => {
      setPendingFile(null);
      // The fields were placed on the old file's pages, so they go with it.
      setState((prev) => ({ ...clearFields(prev), document: null }));
    };
    const count = state.fields.length;
    if (count === 0) {
      clear();
      return;
    }
    setConfirm({
      title: 'Change the document?',
      description: `The ${count} field${count === 1 ? '' : 's'} you placed will be removed, because they were placed on the current document.`,
      actionLabel: 'Change Document',
      onConfirm: clear,
    });
  }, [state.fields.length]);

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  const isTemplate = state.mode === 'template';
  const commitLabel = isTemplate ? (isEdit ? 'Save Changes' : 'Save Template') : 'Send for Signing';
  const CommitIcon = isTemplate ? Save : Send;

  const roleColors = useMemo(() => {
    const map: Record<string, string> = {};
    state.recipients.forEach((r, i) => {
      map[r.id] = ESIGN_FIELD_COLORS[i % ESIGN_FIELD_COLORS.length] as string;
    });
    return map;
  }, [state.recipients]);

  const title = isTemplate ? (isEdit ? 'Edit template' : 'New template') : 'Send for signature';
  // Editing leaves for the template it was editing; everything else for the
  // E-Sign home.
  const cancelHref =
    isTemplate && isEdit && templateId
      ? `/esign/templates/${templateId}?communityId=${communityId}`
      : `/esign?communityId=${communityId}`;

  // Steps 1, 2 and 4 are forms and read best in a column; step 3 is the PDF
  // and needs the whole canvas.
  const bodyWidth = state.step === 3 ? undefined : 'max-w-2xl';

  return (
    <PageLayout
      template="canvas"
      header={
        <PageHeader
          title={title}
          icon={<FileSignature />}
          actions={
            <Button asChild variant="outline">
              <Link
                href={cancelHref}
                onClick={(e) => {
                  if (!hasWork) return;
                  e.preventDefault();
                  setConfirm({
                    title: 'Leave without saving?',
                    description: isTemplate
                      ? 'What you have entered here will be lost.'
                      : 'The request has not been sent, and what you have entered here will be lost.',
                    actionLabel: 'Leave',
                    onConfirm: () => {
                      committed.current = true;
                      router.push(cancelHref);
                    },
                  });
                }}
              >
                Cancel
              </Link>
            </Button>
          }
        />
      }
      tabs={
        <BuilderStepper
          current={state.step}
          labels={isTemplate ? TEMPLATE_LABELS : SEND_LABELS}
          canReach={reach}
          onSelect={goTo}
        />
      }
    >
      <Section bare className="flex flex-col gap-5">
          {error && (
            <div
              role="alert"
              className="rounded-md border border-status-danger-border bg-status-danger-bg px-4 py-3 text-sm text-status-danger"
            >
              {error}
            </div>
          )}

          {requestSeedReason === 'failed' || requestSeedReason === 'no-layout' ? (
            <div
              role="alert"
              className="rounded-md border border-status-warning-border bg-status-warning-bg px-4 py-3 text-sm text-content"
            >
              {requestSeedReason === 'failed'
                ? "We couldn't load that request, so you are starting from the first step."
                : 'That request has no saved document layout to reuse, so you are starting from the first step.'}
            </div>
          ) : null}

          {requestSeedDone ? (
            <p role="status" className="text-sm text-content-secondary">
              Started from an earlier request. Check the people and the document. It expires 14 days
              after you send it unless you change that.
            </p>
          ) : null}

          {requestSeedReason === 'loading' || (requestSeedReason === 'ready' && !requestSeedDone) ? (
            <div className="space-y-3" role="status" aria-label="Loading the earlier request">
              <Skeleton className="h-8 w-48" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : (
          <div className={bodyWidth}>
            {state.step === 1 && isEdit && chosen && seeded !== chosen ? (
              // An edit saves over the template, so nothing is chosen until it is read:
              // a file picked first would be saved without the rest of it.
              <div className="rounded-lg border border-edge-subtle bg-surface-card">
                {seedFailed ? (
                  <SectionError
                    message="We couldn't open that template. Please try again."
                    onRetry={() => void refetchSeed()}
                  />
                ) : (
                  <div className="space-y-3 p-4" role="status" aria-label="Loading the template">
                    <Skeleton className="h-8 w-48" />
                    <Skeleton className="h-40 w-full" />
                  </div>
                )}
              </div>
            ) : state.step === 1 ? (
              <StepDocument
                communityId={communityId}
                document={state.document}
                {...(isTemplate
                  ? {}
                  : {
                      fromTemplate: {
                        opening: chosen && seeded !== chosen && !seedFailed ? chosen.id : null,
                        onChoose: requestTemplate,
                      },
                    })}
                {...(seedFailed && seeded !== chosen
                  ? { templateFailed: { onRetry: () => void refetchSeed() } }
                  : {})}
                onStart={() => {
                  // A template still on its way must not replace what is chosen now.
                  dealtWith.current = chosen;
                  setSeeded(chosen);
                }}
                onPick={(doc: BuilderDocument, file: File | null) => {
                  setPendingFile(file);
                  setState((prev) => ({ ...prev, document: doc }));
                }}
                onClear={requestChangeDocument}
              />
            ) : null}

            {state.step === 2 && (
              <StepRecipients
                state={state}
                onChange={setState}
                onAdd={() => setState((prev) => addRecipient(prev))}
                onRemove={requestRemoveRecipient}
                onMove={(id, direction) => setState((prev) => moveRecipient(prev, id, direction))}
                showRole={isTemplate || Boolean(seedingFrom) || Boolean(fromRequest)}
                onUpdate={(id, patch) => setState((prev) => updateRecipient(prev, id, patch))}
              />
            )}

            {state.step === 3 && (
              <TemplateFieldEditor
                templateName={isTemplate ? state.templateName : (state.document?.name ?? '')}
                pdfData={state.document?.pdfData ?? null}
                pdfUrl={state.document?.pdfUrl ?? null}
                signerRoles={recipientIds}
                roleLabels={recipientLabels}
                roleColors={roleColors}
                fields={editorFields}
                onFieldsChange={handleEditorFields}
                onFieldPlace={handlePlaceField}
              />
            )}

            {state.step === 4 && <StepReview state={state} />}
          </div>
          )}

        <div className={cn('flex flex-wrap items-center justify-between gap-3 rounded-md border border-edge bg-surface-card px-4 py-3', bodyWidth)}>
          <Button
            type="button"
            variant="outline"
            onClick={() => goTo(Math.max(1, state.step - 1) as BuilderStep)}
            disabled={state.step === 1}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back
          </Button>

          <div className="flex flex-wrap items-center gap-3">
            {/* A disabled button that says nothing is how a stepped form strands people. */}
            {blocked && state.step < 4 && !canGoNext && (
              <span className="text-sm text-content-secondary">{blocked}</span>
            )}

            {state.step < 4 ? (
              <Button type="button" onClick={() => goTo(nextStep)} disabled={!canGoNext}>
                Next
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => void handleCommit()}
                disabled={busy || Boolean(blocked)}
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CommitIcon className="size-4" aria-hidden="true" />
                )}
                {busy ? 'Working…' : commitLabel}
              </Button>
            )}
          </div>
        </div>

        <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
              <AlertDialogDescription>{confirm?.description}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Go Back</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  confirm?.onConfirm();
                  setConfirm(null);
                }}
              >
                {confirm?.actionLabel}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Section>
    </PageLayout>
  );
}
