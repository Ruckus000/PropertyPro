import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The frame for public pages that sit outside both the signed-in shell and the
 * association's own site (transparency, demo, not-found; page-anatomy spec §10).
 * A brand bar, then one centred column in the page's only `<main>`.
 *
 * The bar names whose page this is: the logo (decorative, the name sits beside
 * it) and the name in the display face. The name is not a heading; each page
 * supplies its own `<h1>`. The bar has no links, so no coral.
 */
export interface BareFrameProps {
  name: string;
  logoUrl?: string | null;
  children: ReactNode;
  width?: 'default' | 'narrow';
}

export function BareFrame({ name, logoUrl, children, width = 'default' }: BareFrameProps) {
  return (
    <div className="min-h-screen bg-surface-page">
      <header className="border-b border-edge bg-surface-card px-4 sm:px-6">
        <div
          className={cn(
            'mx-auto flex items-center gap-3 py-3',
            width === 'narrow' ? 'max-w-2xl' : 'max-w-5xl',
          )}
        >
          {logoUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={logoUrl} alt="" className="h-8 w-8 rounded-md object-contain" />
          ) : null}
          <p className="break-words font-display text-lg font-medium text-content">{name}</p>
        </div>
      </header>
      <main id="main-content" className="px-4 py-8 sm:px-6 sm:py-12 print:px-0 print:py-0">
        <div
          className={cn(
            'mx-auto w-full print:max-w-none',
            width === 'narrow' ? 'max-w-2xl' : 'max-w-5xl',
          )}
        >
          {children}
        </div>
      </main>
    </div>
  );
}
