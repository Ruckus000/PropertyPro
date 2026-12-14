'use client';

/**
 * Send one starter form to one resident (form template).
 *
 * The manager gives the resident's name and email, the unit, and the form's
 * own details; the server draws the form from those and the community's own
 * name and address. The form's words are not editable here: a manager who
 * needs other words uploads their own PDF. "Preview" draws the form exactly
 * as Send will, and any change afterwards clears it, so the preview on screen
 * is never one the send would not match.
 *
 * Send first asks the manager to accept the starter terms (`terms.ts`): the
 * form is a general starting point and PropertyPro is not liable for it. The
 * version accepted travels with the send, and the server refuses a starter
 * send without the current one.
 */
import { useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, FileSignature, Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section, SectionFooter, SectionHeader } from '@propertypro/ui/components/shared/section';
import { PageHeader } from '@/components/shared/page-header';
import { AlertBanner } from '@/components/shared/alert-banner';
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
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { useCreateEsignSubmission } from '@/hooks/use-esign-submissions';
import { ApiRequestError, requestJson } from '@/lib/api/request-json';
import { failureMessage } from '@/lib/api/failure-message';
import { describeDelivery } from '@/lib/esign/delivery-message';
import {
  listRows,
  STARTER_NAME_MAX,
  STARTER_ROLE,
  STARTER_UNIT_MAX,
  type StarterDetail,
} from '@/lib/esign/starters/definitions';
import { STARTER_TERMS, STARTER_TERMS_VERSION } from '@/lib/esign/starters/terms';
import type { StarterFormSummary, StarterSendAgain } from '@/lib/services/esign/starter-render';

// pdfjs loads only when a preview is asked for.
const PdfViewer = dynamic(() => import('@/components/pdf/pdf-viewer').then((m) => m.PdfViewer), {
  ssr: false,
  loading: () => <Skeleton className="h-96 w-full" role="status" aria-label="Loading the preview" />,
});

export interface StarterSendPageProps {
  communityId: number;
  form: StarterFormSummary;
  /** "Send again": the values a starter request was sent with. */
  initial: StarterSendAgain | null;
}

interface Preview {
  bytes: Uint8Array;
  fingerprint: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A starter request stays open this long, as a request built in the builder does by default. */
const EXPIRES_IN_DAYS = 14;
const TERMS_CHANGED =
  'The terms for starter forms changed after this page opened. Reload the page to read them, then send again.';

type ListDetail = Extract<StarterDetail, { kind: 'list' }>;

function initialDetails(form: StarterFormSummary, initial: StarterSendAgain | null): Record<string, string> {
  return Object.fromEntries(
    form.details.map((detail) => [
      detail.key,
      initial?.details[detail.key] ??
        (detail.kind === 'choice'
          ? detail.options[0]?.value ?? ''
          : detail.kind === 'list'
            ? (detail as { defaultValue?: string }).defaultValue ?? ''
            : ''),
    ]),
  );
}

/** The rows a list shows: what the value holds, padded to the columns, and never none. */
function rowsOf(detail: ListDetail, value: string): string[][] {
  const rows = listRows(value).map((row) => detail.columns.map((_, index) => row[index] ?? ''));
  return rows.length > 0 ? rows : [detail.columns.map(() => '')];
}

/** What the page can check on a list: a row with something in it must have every required column. */
function listError(detail: ListDetail, value: string): string | null {
  const filled = rowsOf(detail, value).filter((row) => row.some((cell) => cell.trim()));
  if (filled.length === 0) return `Enter ${detail.label.toLowerCase()}.`;
  for (const [index, row] of filled.entries()) {
    const missing = detail.columns.find((column, at) => !column.optional && !(row[at] ?? '').trim());
    if (missing) return `Row ${index + 1}: enter the ${missing.label.toLowerCase()}.`;
  }
  return null;
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function StarterSendPage({ communityId, form, initial }: StarterSendPageProps) {
  const router = useRouter();
  const createSubmission = useCreateEsignSubmission(communityId);
  const [name, setName] = useState(initial?.signerName ?? '');
  const [email, setEmail] = useState(initial?.signerEmail ?? '');
  const [unit, setUnit] = useState(initial?.unit ?? '');
  const [details, setDetails] = useState(() => initialDetails(form, initial));
  const [message, setMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewPage, setPreviewPage] = useState(0);
  const [busy, setBusy] = useState<'preview' | 'send' | null>(null);
  const [askingTerms, setAskingTerms] = useState(false);
  // One key per set of values: a repeated press of Send returns the request already made.
  const attempt = useRef<{ snapshot: string; key: string } | null>(null);
  // What the page holds now, read when a preview comes back: an edit made while
  // it was being drawn means the answer is for values no longer on the page.
  const latest = useRef('');

  const backHref = `/esign?view=templates&communityId=${communityId}`;
  const snapshot = useMemo(() => JSON.stringify({ name, email, unit, details, message }), [name, email, unit, details, message]);
  latest.current = snapshot;

  function edited(update: () => void, field: string) {
    update();
    setPreview(null);
    setError(null);
    setFieldErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  /** What the page can check itself, so an empty field is named before any request. */
  function localErrors(forSend: boolean): Record<string, string> {
    const errors: Record<string, string> = {};
    if (!name.trim()) errors.signerName = "Enter the resident's name.";
    if (forSend && !EMAIL.test(email.trim())) errors.email = "Enter the resident's email address.";
    if (!unit.trim()) errors.unit = `Enter the ${form.homeLabel.toLowerCase()}.`;
    for (const detail of form.details) {
      if (detail.kind === 'list') {
        const problem = listError(detail, details[detail.key] ?? '');
        if (problem) errors[detail.key] = problem;
      } else if (!(detail.kind === 'text' && detail.optional) && !(details[detail.key] ?? '').trim()) {
        errors[detail.key] = `Enter ${detail.label.toLowerCase()}.`;
      }
    }
    return errors;
  }

  function showFailure(caught: unknown, fallback: string) {
    // The server takes only the current terms: this page was loaded before they changed.
    if (caught instanceof ApiRequestError && caught.fields?.some((field) => field.field === 'starter.termsAccepted')) {
      setError(TERMS_CHANGED);
      return;
    }
    if (caught instanceof ApiRequestError && caught.fields?.length) {
      setFieldErrors(Object.fromEntries(caught.fields.map((field) => [field.field, field.message])));
    }
    setError(failureMessage(caught, fallback));
  }

  async function handlePreview() {
    const errors = localErrors(false);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setError('Fill in the highlighted fields to see the form.');
      return;
    }
    setBusy('preview');
    setError(null);
    const askedFor = snapshot;
    try {
      const result = await requestJson<{ pdfBase64: string; fingerprint: string }>(
        `/api/v1/esign/starters/${encodeURIComponent(form.key)}/preview`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ communityId, signerName: name, unit, details }),
        },
      );
      if (latest.current !== askedFor) return;
      setPreview({ bytes: base64ToBytes(result.pdfBase64), fingerprint: result.fingerprint });
      setPreviewPage(0);
    } catch (caught) {
      showFailure(caught, "We couldn't draw the form. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  /** Send pressed: check what the page can, then ask for the terms. */
  function handleSendPressed() {
    const errors = localErrors(true);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setError('Fill in the highlighted fields before sending.');
      return;
    }
    setError(null);
    setAskingTerms(true);
  }

  /** The terms were accepted: send. */
  async function handleSend() {
    setAskingTerms(false);
    if (!attempt.current || attempt.current.snapshot !== snapshot) {
      attempt.current = { snapshot, key: crypto.randomUUID() };
    }
    setBusy('send');
    setError(null);
    try {
      const created = await createSubmission.mutateAsync({
        requestKey: attempt.current.key,
        starter: { key: form.key, unit, details, termsAccepted: STARTER_TERMS_VERSION },
        signers: [{ email: email.trim(), name: name.trim(), role: STARTER_ROLE, sortOrder: 0 }],
        signingOrder: 'parallel',
        sendEmail: true,
        expiresAt: new Date(Date.now() + EXPIRES_IN_DAYS * 24 * 60 * 60 * 1000).toISOString(),
        ...(message.trim() ? { messageBody: message.trim() } : {}),
      });
      const note = describeDelivery(created, [name.trim()]);
      if (note.tone === 'warning') toast.warning(note.text);
      else toast.success(note.text);
      router.push(`/esign/submissions/${created.submission.id}?communityId=${communityId}`);
    } catch (caught) {
      // What was typed stays on the page.
      // A lost answer may still have sent it; pressing Send again with the same
      // values returns that request rather than sending a second.
      showFailure(caught, "We couldn't confirm the form was sent. Please try again; it will not be sent twice.");
      setBusy(null);
    }
  }

  const fieldError = (key: string) =>
    fieldErrors[key] ? (
      <p id={`${key}-error`} className="text-sm text-status-danger">
        {fieldErrors[key]}
      </p>
    ) : null;
  const describedBy = (key: string, hint?: boolean) =>
    [hint ? `${key}-hint` : null, fieldErrors[key] ? `${key}-error` : null].filter(Boolean).join(' ') || undefined;

  return (
    <PageLayout
      template="form"
      header={
        <PageHeader
          title={form.name}
          icon={<FileSignature />}
          description={form.summary}
          actions={
            <Button asChild variant="outline">
              <Link href={backHref}>Cancel</Link>
            </Button>
          }
        />
      }
    >
      <form
        noValidate
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          handleSendPressed();
        }}
      >
        <Section className="cq">
          <SectionHeader
            title="Who signs"
            description="One resident signs this form. The app prints their name and unit on it."
          />
          <div className="grid gap-4 p-4 cq-md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="signerName">Resident&apos;s name</Label>
              <Input
                id="signerName"
                value={name}
                maxLength={STARTER_NAME_MAX}
                autoComplete="off"
                aria-invalid={Boolean(fieldErrors.signerName)}
                aria-describedby={describedBy('signerName')}
                onChange={(event) => edited(() => setName(event.target.value), 'signerName')}
              />
              {fieldError('signerName')}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="email">Resident&apos;s email</Label>
              <Input
                id="email"
                type="email"
                value={email}
                autoComplete="off"
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={describedBy('email')}
                onChange={(event) => edited(() => setEmail(event.target.value), 'email')}
              />
              {fieldError('email')}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="unit">{form.homeLabel}</Label>
              <Input
                id="unit"
                value={unit}
                maxLength={STARTER_UNIT_MAX}
                autoComplete="off"
                aria-invalid={Boolean(fieldErrors.unit)}
                aria-describedby={describedBy('unit')}
                onChange={(event) => edited(() => setUnit(event.target.value), 'unit')}
              />
              {fieldError('unit')}
            </div>
          </div>
        </Section>

        {form.details.length > 0 ? (
          <Section>
            <SectionHeader title="What the form says" description="These print on the form, labeled as given by you." />
            <div className="space-y-4 p-4">
              {form.details.map((detail) => {
                const value = details[detail.key] ?? '';
                const set = (next: string) =>
                  edited(() => setDetails((current) => ({ ...current, [detail.key]: next })), detail.key);
                const hint = detail.hint ? (
                  <p id={`${detail.key}-hint`} className="text-sm text-content-secondary">
                    {detail.hint}
                  </p>
                ) : null;
                if (detail.kind === 'list') {
                  const rows = rowsOf(detail, value);
                  const save = (next: string[][]) => set(JSON.stringify(next));
                  const atMax = rows.length >= detail.maxRows;
                  const blank = detail.columns.map(() => '');
                  return (
                    <fieldset key={detail.key} className="cq space-y-3" aria-describedby={describedBy(detail.key, Boolean(detail.hint))}>
                      <legend className="text-sm font-medium text-content">{detail.label}</legend>
                      {hint}
                      <div className="space-y-3">
                        {rows.map((row, rowIndex) => (
                          <div key={rowIndex} className="flex flex-col gap-2 cq-md:flex-row cq-md:items-end">
                            {detail.columns.map((column, columnIndex) => (
                              <div key={column.key} className="min-w-0 flex-1 space-y-1">
                                {/* Headers show once on wide boxes; each stacked row repeats them. */}
                                <p
                                  className={rowIndex === 0 ? 'text-sm font-medium text-content' : 'text-sm font-medium text-content cq-md:hidden'}
                                  aria-hidden="true"
                                >
                                  {column.label}
                                  {column.optional ? ' (optional)' : ''}
                                </p>
                                <Input
                                  value={row[columnIndex] ?? ''}
                                  maxLength={column.max}
                                  autoComplete="off"
                                  aria-label={`Row ${rowIndex + 1}, ${column.label}`}
                                  aria-invalid={Boolean(fieldErrors[detail.key])}
                                  onChange={(event) =>
                                    save(
                                      rows.map((r, at) =>
                                        at === rowIndex ? r.map((cell, c) => (c === columnIndex ? event.target.value : cell)) : r,
                                      ),
                                    )
                                  }
                                />
                              </div>
                            ))}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Remove row ${rowIndex + 1}`}
                              disabled={rows.length === 1 && row.every((cell) => !cell)}
                              onClick={() => save(rows.length === 1 ? [blank] : rows.filter((_, at) => at !== rowIndex))}
                            >
                              Remove
                            </Button>
                          </div>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <Button type="button" variant="outline" size="sm" disabled={atMax} onClick={() => save([...rows, blank])}>
                          Add row
                        </Button>
                        <p className="text-sm text-content-secondary">Up to {detail.maxRows} rows</p>
                      </div>
                      {fieldErrors[detail.key] ? (
                        <p id={`${detail.key}-error`} role="alert" className="text-sm text-status-danger">
                          {fieldErrors[detail.key]}
                        </p>
                      ) : null}
                    </fieldset>
                  );
                }
                if (detail.kind === 'choice') {
                  return (
                    <fieldset key={detail.key} className="space-y-1.5">
                      <legend className="text-sm font-medium text-content">{detail.label}</legend>
                      <div className="flex flex-wrap gap-x-6 gap-y-2">
                        {detail.options.map((option) => (
                          <label key={option.value} className="flex min-h-11 items-center gap-2 text-sm text-content md:min-h-0">
                            <input
                              type="radio"
                              name={detail.key}
                              value={option.value}
                              checked={value === option.value}
                              onChange={() => set(option.value)}
                              className="size-4"
                            />
                            {option.label}
                          </label>
                        ))}
                      </div>
                      {fieldError(detail.key)}
                    </fieldset>
                  );
                }
                const common = {
                  id: detail.key,
                  value,
                  'aria-invalid': Boolean(fieldErrors[detail.key]),
                  'aria-describedby': describedBy(detail.key, Boolean(detail.hint)),
                };
                return (
                  <div key={detail.key} className="space-y-1.5">
                    <Label htmlFor={detail.key}>
                      {detail.label}
                      {detail.kind === 'text' && detail.optional ? (
                        <span className="font-normal text-content-secondary"> (optional)</span>
                      ) : null}
                    </Label>
                    {detail.kind === 'date' ? (
                      <Input {...common} type="date" className="w-auto md:w-auto" onChange={(event) => set(event.target.value)} />
                    ) : (
                      <Input {...common} maxLength={detail.max} onChange={(event) => set(event.target.value)} />
                    )}
                    {hint}
                    {detail.kind === 'text' ? (
                      <p className="text-xs text-content-tertiary">
                        {value.length} of {detail.max} characters
                      </p>
                    ) : null}
                    {fieldError(detail.key)}
                  </div>
                );
              })}
            </div>
          </Section>
        ) : null}

        <Section>
          <SectionHeader
            title="Message"
            description="Optional. Shown to the resident above the form's own words."
          />
          <div className="p-4">
            <Label htmlFor="message" className="sr-only">
              Message to the resident
            </Label>
            <Textarea
              id="message"
              rows={3}
              maxLength={2000}
              value={message}
              onChange={(event) => edited(() => setMessage(event.target.value), 'message')}
            />
          </div>
          <SectionFooter
            note={`We email the resident a link to sign. The request stays open ${EXPIRES_IN_DAYS} days, and the signed copy is filed in Documents for managers only.`}
          />
        </Section>

        {error ? <AlertBanner status="danger" title={error} /> : null}

        {preview ? (
          <Section>
            <SectionHeader
              title="Preview"
              description={`This is the form Send will deliver. Wording ${preview.fingerprint}.`}
            />
            <div className="p-4">
              <PdfViewer
                pdfData={preview.bytes}
                currentPage={previewPage}
                onPageChange={setPreviewPage}
                scale={1}
                fitToWidth
              />
            </div>
          </Section>
        ) : null}

        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" onClick={() => void handlePreview()} disabled={busy !== null}>
            {busy === 'preview' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Eye className="mr-2 h-4 w-4" aria-hidden="true" />
            )}
            Preview
          </Button>
          <Button type="submit" disabled={busy !== null}>
            {busy === 'send' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="mr-2 h-4 w-4" aria-hidden="true" />
            )}
            Send
          </Button>
        </div>
      </form>

      <AlertDialog open={askingTerms} onOpenChange={setAskingTerms}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{STARTER_TERMS.title}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                {STARTER_TERMS.paragraphs.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Go Back</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleSend()}>{STARTER_TERMS.agree}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageLayout>
  );
}
