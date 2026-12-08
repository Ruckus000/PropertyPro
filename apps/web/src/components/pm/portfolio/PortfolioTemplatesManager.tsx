'use client';

/**
 * PM Portfolio Templates (PT-PR6) on the page kit. Save a community's brand as
 * a template, list/rename/delete templates, and bulk-apply a template across
 * the communities you manage (one-time push with an explicit confirm +
 * per-community result reporting). Branding is live the instant it is applied,
 * unlike a manager's own design changes, which are drafts until Publish;
 * applying also replaces any unpublished design changes to the same settings
 * (see `applyTemplate`).
 *
 * Owns the PageLayout. Client component: talks to the API via the
 * use-portfolio-templates hooks only.
 */
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { LayoutTemplate } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { RecordList, RecordRow } from '@propertypro/ui/components/shared/record-row';
import {
  Section,
  SectionError,
  SectionFirstRun,
  SectionHeader,
} from '@propertypro/ui/components/shared/section';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import { PageHeader } from '@/components/shared/page-header';
import { failureMessage } from '@/lib/api/failure-message';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import {
  usePortfolioTemplates,
  useCreateTemplate,
  useRenameTemplate,
  useDeleteTemplate,
  useApplyTemplate,
  type ApplyResult,
} from '@/hooks/use-portfolio-templates';

interface CommunityOption {
  communityId: number;
  name: string;
}

interface Props {
  hasAccess: boolean;
  communities: CommunityOption[];
}

const DESCRIPTION =
  'A template is a community’s brand, saved so you can apply it across your portfolio.';

/** A template belongs to no community, so its date is the viewer's own day. */
function formatCreated(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function InlineAlert({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2 text-sm text-status-danger"
    >
      {children}
    </div>
  );
}

export function PortfolioTemplatesManager({ hasAccess, communities }: Props) {
  const header = (
    <PageHeader title="Portfolio Templates" description={DESCRIPTION} icon={<LayoutTemplate />} />
  );

  if (!hasAccess) {
    const firstId = communities[0]?.communityId;
    return (
      <PageLayout template="list" header={header}>
        <Section data-testid="portfolio-upsell">
          <SectionFirstRun
            headingLevel={2}
            title="Portfolio templates come with Operations Plus"
            description="Save a community’s brand and apply it across your whole portfolio in one action."
            action={
              firstId === undefined ? undefined : (
                <Button asChild>
                  <Link href={`/settings/billing/change-plan?communityId=${firstId}`}>Upgrade now</Link>
                </Button>
              )
            }
          />
        </Section>
      </PageLayout>
    );
  }
  return (
    <PageLayout template="list" header={header}>
      <ManagerBody communities={communities} />
    </PageLayout>
  );
}

function DeleteTemplateButton({
  name,
  disabled,
  onConfirm,
}: {
  name: string;
  disabled: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={disabled}>
          Delete
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            This cannot be undone. Sites that already use this template keep their branding.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className={cn(buttonVariants({ variant: 'destructive' }))}
            onClick={onConfirm}
          >
            Delete template
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ManagerBody({ communities }: { communities: CommunityOption[] }) {
  const templatesQuery = usePortfolioTemplates();
  const create = useCreateTemplate();
  const rename = useRenameTemplate();
  const del = useDeleteTemplate();
  const apply = useApplyTemplate();

  const [createName, setCreateName] = useState('');
  const [createCommunityId, setCreateCommunityId] = useState<number | ''>(
    communities[0]?.communityId ?? '',
  );

  // The deleted row (and its Delete button) is gone; focus lands on the section.
  const sectionRef = useRef<HTMLDivElement>(null);
  const [deleteName, setDeleteName] = useState<string | null>(null);
  const [renameId, setRenameId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const [applyId, setApplyId] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [results, setResults] = useState<ApplyResult[] | null>(null);

  const canSave = createName.trim().length > 0 && createCommunityId !== '';

  function onSave() {
    // `canSave` includes `createCommunityId !== ''`, so this guard narrows it to number.
    if (!canSave) return;
    create.mutate(
      { communityId: createCommunityId, name: createName.trim() },
      { onSuccess: () => setCreateName('') },
    );
  }

  function toggleTarget(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function openApply(id: number) {
    setApplyId(id);
    setSelected(new Set());
    setConfirming(false);
    setResults(null);
    apply.reset(); // clear stale error/data from a prior apply on another template
  }

  function onApply() {
    if (applyId === null || selected.size === 0) return;
    apply.mutate(
      { id: applyId, communityIds: Array.from(selected) },
      // Disarm the confirm: a second click on it would push the branding again.
      {
        onSuccess: (r) => {
          setResults(r);
          setConfirming(false);
        },
      },
    );
  }

  const templates = templatesQuery.data;

  return (
    <div className="flex flex-col gap-5">
      <Section>
        <SectionHeader title="Save a community’s brand as a template" />
        <div className="px-4 py-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="template-source-community">Source community</Label>
              <Select
                value={createCommunityId === '' ? undefined : String(createCommunityId)}
                onValueChange={(v) => setCreateCommunityId(Number(v))}
                disabled={communities.length === 0}
              >
                <SelectTrigger id="template-source-community" data-testid="create-community">
                  <SelectValue placeholder="No managed communities" />
                </SelectTrigger>
                <SelectContent>
                  {communities.map((c) => (
                    <SelectItem key={c.communityId} value={String(c.communityId)}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="template-name">Template name</Label>
              <Input
                id="template-name"
                data-testid="create-name"
                value={createName}
                maxLength={100}
                placeholder="e.g. Coastal Brand"
                onChange={(e) => setCreateName(e.target.value)}
              />
            </div>
            <Button type="button" disabled={!canSave || create.isPending} onClick={onSave}>
              {create.isPending ? 'Saving…' : 'Save as template'}
            </Button>
          </div>
          {create.isError && (
            <div className="mt-3">
              <InlineAlert>
                {failureMessage(create.error, 'We couldn’t save this template. Please try again.')}
              </InlineAlert>
            </div>
          )}
        </div>
      </Section>

      <div ref={sectionRef} tabIndex={-1} className="focus:outline-none">
      <Section aria-busy={templatesQuery.isLoading}>
        <SectionHeader title="Your templates" />

        {templatesQuery.isLoading && (
          <>
            <p role="status" className="sr-only">
              Loading templates
            </p>
            <div className="space-y-2 px-4 py-4" aria-hidden="true">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          </>
        )}

        {templatesQuery.isError && (
          <SectionError
            message="We couldn’t load your templates. Please try again."
            onRetry={() => void templatesQuery.refetch()}
          />
        )}

        {del.isError && (
          <div className="px-4 py-3">
            <InlineAlert>
              {`We couldn’t delete ${deleteName ? `“${deleteName}”` : 'that template'}. ${failureMessage(del.error, 'Please try again.')}`}
            </InlineAlert>
          </div>
        )}

        {!templatesQuery.isError && templates && templates.length === 0 && (
          <div data-testid="templates-empty">
            <SectionFirstRun
              title="No templates yet"
              description="Save a community’s brand above to create your first one."
            />
          </div>
        )}

        {templates && templates.length > 0 && (
          <RecordList data-testid="templates-list">
            {templates.map((t) => (
              <TemplateItem
                key={t.id}
                t={t}
                communities={communities}
                renaming={renameId === t.id}
                renameValue={renameValue}
                setRenameValue={setRenameValue}
                onStartRename={() => {
                  rename.reset();
                  setRenameId(t.id);
                  setRenameValue(t.name);
                }}
                anyRenaming={renameId !== null}
                onCancelRename={() => setRenameId(null)}
                onSaveRename={() =>
                  rename.mutate(
                    { id: t.id, name: renameValue.trim() },
                    { onSuccess: () => setRenameId(null) },
                  )
                }
                renamePending={rename.isPending}
                renameError={
                  rename.isError
                    ? failureMessage(rename.error, 'We couldn’t rename this template. Please try again.')
                    : null
                }
                onDelete={() => {
                  setDeleteName(t.name);
                  del.mutate(t.id, { onSuccess: () => sectionRef.current?.focus() });
                }}
                deletePending={del.isPending}
                onOpenApply={() => openApply(t.id)}
                applyOpen={applyId === t.id}
                onCloseApply={() => setApplyId(null)}
                selected={selected}
                toggleTarget={toggleTarget}
                confirming={confirming}
                setConfirming={setConfirming}
                applyPending={apply.isPending}
                applyError={
                  apply.isError
                    ? failureMessage(apply.error, 'We couldn’t apply this template. Please try again.')
                    : null
                }
                onApply={onApply}
                results={results}
              />
            ))}
          </RecordList>
        )}
      </Section>
      </div>
    </div>
  );
}

interface TemplateItemProps {
  t: { id: number; name: string; siteLogoPath: string | null; createdAt: string };
  communities: CommunityOption[];
  renaming: boolean;
  renameValue: string;
  setRenameValue: (v: string) => void;
  onStartRename: () => void;
  /** Some row (this one or another) has its editor open. */
  anyRenaming: boolean;
  onCancelRename: () => void;
  onSaveRename: () => void;
  renamePending: boolean;
  renameError: string | null;
  onDelete: () => void;
  deletePending: boolean;
  onOpenApply: () => void;
  applyOpen: boolean;
  onCloseApply: () => void;
  selected: Set<number>;
  toggleTarget: (id: number) => void;
  confirming: boolean;
  setConfirming: (v: boolean) => void;
  applyPending: boolean;
  applyError: string | null;
  onApply: () => void;
  results: ApplyResult[] | null;
}

function TemplateItem(p: TemplateItemProps) {
  const { t, communities, selected } = p;
  const count = selected.size;
  const noun = count === 1 ? 'community' : 'communities';

  // The editor replaces the row, so the Rename button unmounts while renaming.
  // Focus goes into the field on open and back to Rename when the editor closes.
  const renameBtnRef = useRef<HTMLButtonElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const wasRenaming = useRef(false);
  useEffect(() => {
    if (p.renaming) renameInputRef.current?.focus();
    // Not when another row's editor opened meanwhile: that field owns focus now.
    else if (wasRenaming.current && !p.anyRenaming) renameBtnRef.current?.focus();
    wasRenaming.current = p.renaming;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on this row's editor opening or closing only
  }, [p.renaming]);

  return (
    <>
      {p.renaming ? (
        <li className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              ref={renameInputRef}
              className="min-w-0 flex-1 basis-48"
              value={p.renameValue}
              maxLength={100}
              aria-label="New template name"
              onChange={(e) => p.setRenameValue(e.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={p.renamePending || p.renameValue.trim().length === 0}
              onClick={p.onSaveRename}
            >
              Save
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={p.onCancelRename}>
              Cancel
            </Button>
          </div>
          {p.renameError && (
            <div className="mt-2">
              <InlineAlert>{p.renameError}</InlineAlert>
            </div>
          )}
        </li>
      ) : (
        <RecordRow
          lead={null}
          title={t.name}
          statusWord={t.siteLogoPath ? 'Logo included' : 'No logo'}
          meta={[`Created ${formatCreated(t.createdAt)}`]}
          outcome={
            <span className="inline-flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={p.onOpenApply}>
                Apply
              </Button>
              <Button ref={renameBtnRef} type="button" variant="outline" size="sm" onClick={p.onStartRename}>
                Rename
              </Button>
              <DeleteTemplateButton name={t.name} disabled={p.deletePending} onConfirm={p.onDelete} />
            </span>
          }
        />
      )}

      {p.applyOpen && (
        <li data-testid="apply-panel" className="bg-surface-muted px-4 py-4">
          <h3 className="text-sm font-medium text-content">
            Apply &ldquo;{t.name}&rdquo; to communities
          </h3>
          {communities.length === 0 ? (
            <p className="mt-2 text-sm text-content-secondary">No managed communities.</p>
          ) : (
            <div className="mt-2 grid gap-1 sm:grid-cols-2">
              {communities.map((c) => {
                const id = `apply-${t.id}-${c.communityId}`;
                return (
                  <div key={c.communityId} className="flex items-center gap-2">
                    <Checkbox
                      id={id}
                      checked={selected.has(c.communityId)}
                      onCheckedChange={() => p.toggleTarget(c.communityId)}
                    />
                    <Label htmlFor={id} className="font-normal">
                      {c.name}
                    </Label>
                  </div>
                );
              })}
            </div>
          )}

          {!p.confirming ? (
            <Button
              type="button"
              className="mt-3"
              disabled={count === 0}
              onClick={() => p.setConfirming(true)}
            >
              Apply to {count} {noun}
            </Button>
          ) : (
            <div className="mt-3 space-y-2">
              <p className="text-sm text-content-secondary">
                This replaces the colors, fonts, layout, theme, tagline, and logo on the{' '}
                <strong className="font-medium text-content">live sites</strong> of {count} {noun},
                and replaces any unpublished design changes to those settings.
              </p>
              <div className="flex items-center gap-2">
                <Button type="button" disabled={p.applyPending} onClick={p.onApply}>
                  {p.applyPending ? 'Applying…' : 'Confirm — replace branding'}
                </Button>
                <Button type="button" variant="outline" onClick={() => p.setConfirming(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {p.applyError && (
            <div className="mt-2">
              <InlineAlert>{p.applyError}</InlineAlert>
            </div>
          )}

          {p.results && (
            <ul data-testid="apply-results" className="mt-3 space-y-1">
              {p.results.map((r) => (
                <li
                  key={r.communityId}
                  className={cn(
                    'flex items-center gap-2 text-sm',
                    r.status === 'applied' ? 'text-content' : 'font-medium text-status-danger',
                  )}
                >
                  {/* The word is in the text beside it; keep AT from hearing it twice. */}
                  <span aria-hidden="true" className="inline-flex">
                    <StatusGlyph
                      kind={r.status === 'applied' ? 'done' : 'overdue'}
                      label={r.status === 'applied' ? 'Applied' : 'Failed'}
                      hideLabel
                    />
                  </span>
                  <span>
                    {r.communityName} —{' '}
                    {r.status === 'applied'
                      ? `Applied${r.notes?.length ? `. ${r.notes.join('. ')}` : ''}`
                      : `Failed${r.reason ? `: ${r.reason}` : ''}`}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-3">
            <Button type="button" variant="ghost" onClick={p.onCloseApply}>
              Close
            </Button>
          </div>
        </li>
      )}
    </>
  );
}
