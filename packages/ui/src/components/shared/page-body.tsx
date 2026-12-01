import * as React from "react";

import { cn } from "../../utils/cn";

/**
 * PageBody — the content wrapper for authenticated pages not yet on PageLayout.
 * Never put one inside a PageLayout, which owns the spacing between its parts.
 *
 * Standardises the two things pages used to improvise (and got inconsistent):
 *   1. vertical rhythm between sections (`space-y-*`), and
 *   2. an optional narrower reading column (centred `max-w-*`).
 *
 * It applies **no horizontal padding** — the page gutter is owned solely by
 * `PageContainer` in the app shell. A page that needs a narrower column picks a
 * `width` instead of hand-writing `mx-auto max-w-* px-*` (which double-pads).
 *
 *   <PageBody>                       // full width, space-y-6 (the default)
 *   <PageBody width="prose">         // centred 2xl reading column
 *   <PageBody spacing="none">        // manage spacing yourself
 */

const SPACING = {
  /** Standard section rhythm — matches the dominant dashboard convention. */
  default: 'space-y-6',
  /** Looser rhythm for settings-style pages with large sections. */
  loose: 'space-y-8',
  /** Opt out — the page manages its own internal spacing. */
  none: '',
} as const;

/**
 * Widths are Tailwind's nominal rem figures: neither apps/web nor apps/admin
 * overrides the root font size, so 1rem is the browser default (16px) and
 * `max-w-*` renders at the size its comment says. The authenticated content box
 * is the viewport less the page gutter (`PageContainer`) and, from 768px up, the
 * sidebar's width (3.5rem as a rail, 14.25rem full from 1280px); below 768px
 * the sidebar is a drawer and takes none.
 */
const WIDTHS = {
  /** Full app width (inherits the container cap). */
  full: '',
  /** 32rem = 512px — status/confirmation pages. */
  narrow: 'mx-auto w-full max-w-lg',
  /** 42rem = 672px — notifications and other single-column feeds. */
  prose: 'mx-auto w-full max-w-2xl',
  /** 48rem = 768px — forms and detail pages. */
  form: 'mx-auto w-full max-w-3xl',
  /** 56rem = 896px — focused hubs. */
  content: 'mx-auto w-full max-w-4xl',
  /** 64rem = 1024px — long documents / transparency reports. */
  reading: 'mx-auto w-full max-w-5xl',
} as const;

export type PageBodySpacing = keyof typeof SPACING;
export type PageBodyWidth = keyof typeof WIDTHS;

interface PageBodyProps extends React.HTMLAttributes<HTMLDivElement> {
  spacing?: PageBodySpacing;
  width?: PageBodyWidth;
}

export function PageBody({
  spacing = 'default',
  width = 'full',
  className,
  children,
  ...props
}: PageBodyProps) {
  return (
    <div className={cn(SPACING[spacing], WIDTHS[width], className)} {...props}>
      {children}
    </div>
  );
}
