import type { CSSProperties, ReactNode } from 'react';
import Link from 'next/link';
import { AlertTriangle, XCircle } from 'lucide-react';
import { PropertyProMark } from '@/components/brand/property-pro-mark';

/**
 * The frame for pages people see before they sign in (page-anatomy spec §10):
 * one narrow column on the page background, outside the signed-in shell, so it
 * does not use `PageLayout`. It owns the page's only `<main>`.
 *
 * In order: the wordmark (the community's logo and name when tenant branding is
 * present, else PropertyPro), a display-face `<h1>`, one sentence, the page's
 * content, and a legal line. `aside` is a margin beside the column from `lg`
 * (login only): a stack that stretches to the column's height, so a photo in it
 * can fill the space.
 */
export interface AuthFrameBranding {
  communityName: string | null;
  logoUrl: string | null;
  cssVars?: Record<string, string>;
}

export interface AuthFrameProps {
  /** What `resolveAuthPageBranding` returns; omit on pages with no tenant context. */
  branding?: AuthFrameBranding;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  aside?: ReactNode;
  /** A step strip (or similar), between the wordmark and the `<h1>`. */
  progress?: ReactNode;
  /**
   * `wide` lets the single column grow to `max-w-xl`, for pages whose content
   * needs it (signup's type cards and the embedded checkout). Ignored when
   * there is an `aside`.
   */
  width?: 'default' | 'wide';
  /** Show "Terms · Privacy". Defaults to true. */
  legal?: boolean;
}

const LEGAL_LINK =
  'text-content-secondary underline underline-offset-2 hover:text-content';

function Wordmark({ branding }: { branding?: AuthFrameBranding }) {
  if (branding?.logoUrl || branding?.communityName) {
    return (
      <div className="flex items-center gap-3">
        {branding.logoUrl && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={branding.logoUrl}
            alt={branding.communityName ? '' : 'Community logo'}
            className="h-10 w-10 rounded-md object-contain"
          />
        )}
        {branding.communityName && (
          <span className="text-base font-medium text-content">{branding.communityName}</span>
        )}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 text-content">
      <PropertyProMark className="h-8 w-8" />
      <span className="text-base font-medium">PropertyPro</span>
    </div>
  );
}

export function AuthFrame({
  branding,
  title,
  description,
  children,
  aside,
  progress,
  width = 'default',
  legal = true,
}: AuthFrameProps) {
  return (
    <main
      id="main-content"
      className="min-h-screen bg-surface-page px-4 pb-12 pt-12 sm:pt-20"
      style={branding?.cssVars as CSSProperties | undefined}
    >
      <div
        className={
          aside
            ? 'mx-auto w-full max-w-sm lg:grid lg:max-w-4xl lg:grid-cols-[24rem_minmax(0,1fr)] lg:gap-16'
            : width === 'wide'
              ? 'mx-auto w-full max-w-xl'
              : 'mx-auto w-full max-w-sm'
        }
      >
        <div className="space-y-6">
          <Wordmark branding={branding} />
          {progress}
          <div className="space-y-2">
            <h1 className="break-words font-display text-3xl font-medium tracking-tight text-content">
              {title}
            </h1>
            {description ? (
              <p className="text-sm text-content-secondary">{description}</p>
            ) : null}
          </div>
          {children}
          {legal ? (
            <p className="border-t border-edge pt-4 text-xs text-content-tertiary">
              <Link
                href="/legal/terms"
                target="_blank"
                rel="noopener noreferrer"
                className={LEGAL_LINK}
              >
                Terms<span className="sr-only"> (opens in a new tab)</span>
              </Link>
              {' · '}
              <Link
                href="/legal/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className={LEGAL_LINK}
              >
                Privacy<span className="sr-only"> (opens in a new tab)</span>
              </Link>
            </p>
          ) : null}
        </div>
        {aside ? (
          <aside className="hidden text-sm text-content-secondary lg:flex lg:flex-col lg:gap-4">{aside}</aside>
        ) : null}
      </div>
    </main>
  );
}

/** An error on an auth page: icon, the word, then the message. */
export function AuthError({
  children,
  word = 'Error',
  testId,
  tone = 'danger',
}: {
  children: ReactNode;
  word?: string;
  testId?: string;
  tone?: 'danger' | 'warning';
}) {
  const Icon = tone === 'warning' ? AlertTriangle : XCircle;
  return (
    <div
      role="alert"
      data-testid={testId}
      className={`flex items-start gap-2 text-sm ${
        tone === 'warning' ? 'text-status-warning' : 'text-status-danger'
      }`}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <p>
        <span className="font-medium">{word}.</span> {children}
      </p>
    </div>
  );
}
