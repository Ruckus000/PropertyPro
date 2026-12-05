'use client';

/**
 * Templates — what can we send again.
 *
 * Ported from `app/(authenticated)/esign/templates/templates-list-client.tsx`,
 * which owned a whole page: its own `PageHeader`, its own `mx-auto max-w-5xl`,
 * and its own loading and error branches that returned BEFORE the header — so
 * while templates were loading the page had no `<h1>` and the breadcrumb trail
 * had no leaf to resolve. As a view it renders only its own content and that
 * problem goes away with the chrome.
 *
 * The `[var(--…)]` classes it carried are gone too. They pass the token guard
 * (its arbitrary-colour rule only matches `#`/`rgb`/`hsl`/`oklch`), but
 * `design.md` asks for the semantic class and there is one for every case.
 */

import Link from 'next/link';
import { Plus } from 'lucide-react';
import { Badge } from '@propertypro/ui';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import type { EsignFieldsSchema } from '@propertypro/shared';
import { Button } from '@/components/ui/button';
import { Section, SectionError, SectionHeader } from '@propertypro/ui/components/shared/section';
import { RECORD_TITLE_LINK } from '@propertypro/ui/components/shared/record-row';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/shared/empty-state';
import { DocumentsScene } from '@propertypro/ui';
import { formatShortDate } from '@/lib/utils/format-date';
import { useEsignTemplates } from '@/hooks/use-esign-templates';
import { templateTypeLabel } from './template-type-labels';

function fieldCount(schema: EsignFieldsSchema | null): number {
  return schema?.fields?.length ?? 0;
}

/** One starter form as the list shows it. */
export interface StarterFormListItem {
  key: string;
  name: string;
  summary: string;
  availability: 'approved' | 'draft';
}

export interface TemplatesViewProps {
  communityId: number;
  starterForms?: StarterFormListItem[];
}

/**
 * Ready-made one-page forms, drawn per resident by the server. Listed only when
 * this community may send at least one: an attorney approved its words, or this
 * is a demo community, which sees drafts marked as such.
 */
function StarterFormsSection({ communityId, forms }: { communityId: number; forms: StarterFormListItem[] }) {
  if (forms.length === 0) return null;
  const anyDraft = forms.some((form) => form.availability === 'draft');
  return (
    <Section id="starter-forms" aria-labelledby="starter-forms-title">
      <SectionHeader
        title="Starter forms"
        description={
          anyDraft
            ? 'One-page forms the app fills in for each resident. Drafts: their wording has not been reviewed by an attorney, so only demo communities see them.'
            : 'One-page forms the app fills in for each resident. Their wording cannot be edited; to use other words, create a template.'
        }
      />
      <ul className="divide-y divide-edge-subtle">
        {forms.map((form) => (
          <li key={form.key} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-3">
            <div className="min-w-0 flex-1 basis-60">
              <Link
                href={`/esign/templates/starter/${form.key}?communityId=${communityId}`}
                className={RECORD_TITLE_LINK}
              >
                {form.name}
              </Link>
              <p className="text-sm text-content-secondary">{form.summary}</p>
            </div>
            {form.availability === 'draft' ? (
              <StatusGlyph kind="attention" label="Draft" className="whitespace-nowrap" />
            ) : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function TemplatesView({ communityId, starterForms = [] }: TemplatesViewProps) {
  return (
    <div className="space-y-5">
      <StarterFormsSection communityId={communityId} forms={starterForms} />
      <SavedTemplates communityId={communityId} />
    </div>
  );
}

function SavedTemplates({ communityId }: { communityId: number }) {
  const { data: templates, isLoading, error, refetch } = useEsignTemplates(communityId);

  if (error) {
    return (
      <Section>
        <SectionError
          message="Couldn't load your templates. Something went wrong while loading them."
          onRetry={() => void refetch()}
        />
      </Section>
    );
  }

  if (isLoading) {
    return (
      <Section>
        <div className="space-y-3 p-4" role="status" aria-label="Loading templates">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      </Section>
    );
  }

  if (!templates || templates.length === 0) {
    return (
      <Section className="p-6">
        <EmptyState
          size="section"
          illustration={<DocumentsScene size="section" />}
          preset="no_esign_templates"
          action={
            <Button asChild>
              <Link href={`/esign/templates/new?communityId=${communityId}`}>
                <Plus aria-hidden="true" className="size-4" />
                Create Template
              </Link>
            </Button>
          }
        />
      </Section>
    );
  }

  return (
    <Section>
      {/* Owned wrapper: shadcn's `Table` nests an `overflow-auto` div with no
          `tabIndex`, which a keyboard-only user cannot scroll. */}
      <div
        role="region"
        aria-label="E-sign templates"
        tabIndex={0}
        className="w-full overflow-x-auto focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
      >
        <table className="w-full caption-bottom text-sm">
          <thead>
            <tr className="border-b border-edge-subtle bg-surface-subtle">
              <th scope="col" className="px-5 py-2 text-left font-medium text-content-tertiary">
                Name
              </th>
              <th scope="col" className="hidden px-5 py-2 text-left font-medium text-content-tertiary sm:table-cell">
                Type
              </th>
              <th scope="col" className="hidden px-5 py-2 text-center font-medium text-content-tertiary sm:table-cell">
                Fields
              </th>
              <th scope="col" className="px-5 py-2 text-left font-medium text-content-tertiary">
                Status
              </th>
              <th scope="col" className="hidden px-5 py-2 text-left font-medium text-content-tertiary sm:table-cell">
                Created
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-edge-subtle">
            {templates.map((template) => (
              <tr key={template.id} className="transition-colors hover:bg-surface-subtle">
                <td className="w-full max-w-0 px-5 py-4 sm:w-auto sm:max-w-none">
                  <Link
                    href={`/esign/templates/${template.id}?communityId=${communityId}`}
                    className="text-sm font-medium text-content hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
                  >
                    {template.name}
                  </Link>
                  {template.description ? (
                    <p className="mt-0.5 line-clamp-1 text-xs text-content-tertiary">
                      {template.description}
                    </p>
                  ) : null}
                  {/* Below sm the Type, Fields and Created columns fold in here. */}
                  <p className="mt-0.5 text-xs text-content-tertiary sm:hidden">
                    {templateTypeLabel(template.templateType)}
                    {' · '}
                    {fieldCount(template.fieldsSchema as EsignFieldsSchema | null)} fields
                    {' · '}
                    {formatShortDate(template.createdAt as string | Date)}
                  </p>
                </td>
                <td className="hidden px-5 py-4 sm:table-cell">
                  <Badge variant="brand" size="sm">
                    {templateTypeLabel(template.templateType)}
                  </Badge>
                </td>
                <td className="hidden px-5 py-4 text-center sm:table-cell">
                  <span className="text-sm tabular-nums text-content-secondary">
                    {fieldCount(template.fieldsSchema as EsignFieldsSchema | null)}
                  </span>
                </td>
                <td className="px-5 py-4">
                  <StatusGlyph
                    kind={template.status === 'active' ? 'done' : 'not-started'}
                    label={template.status.charAt(0).toUpperCase() + template.status.slice(1)}
                    className="whitespace-nowrap"
                  />
                </td>
                <td className="hidden px-5 py-4 text-sm text-content-secondary sm:table-cell">
                  {formatShortDate(template.createdAt as string | Date)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
