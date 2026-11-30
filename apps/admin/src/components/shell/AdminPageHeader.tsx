import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';

interface AdminPageHeaderProps {
  title: string;
  description?: string;
  /** Badges / meta line under the title. */
  eyebrow?: ReactNode;
  actions?: ReactNode;
  backHref?: string;
  backLabel?: string;
}

/**
 * Admin always paints its page title: the console has no breadcrumb trail, so
 * the Fraunces h1 here is how a screen names itself. Web's PageHeader paints
 * only inside a PageLayout and has a trail. Do not reuse or merge the two.
 */
export function AdminPageHeader({
  title,
  description,
  eyebrow,
  actions,
  backHref,
  backLabel,
}: AdminPageHeaderProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        {backHref && (
          <Link
            href={backHref}
            className="mb-1 inline-flex items-center gap-1 text-sm text-content-tertiary hover:text-content"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            {backLabel ?? 'Back'}
          </Link>
        )}
        <h1 className="font-display text-2xl font-medium tracking-tight md:text-3xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-content-secondary">{description}</p>}
        {eyebrow && <div className="mt-2 flex flex-wrap items-center gap-2">{eyebrow}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
