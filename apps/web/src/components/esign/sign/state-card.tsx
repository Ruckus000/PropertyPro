'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** The page frame: one main landmark, with an optional header above it. A state change is announced by StateCard taking focus. */
export function SigningShell({
  children,
  header,
  mainClassName,
}: {
  children: ReactNode;
  header?: ReactNode;
  /** Replaces the main column's default, for the signing page's document-and-margin grid. */
  mainClassName?: string;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-surface-page">
      {header}
      <main id="main-content" className={mainClassName ?? 'flex flex-1 flex-col'}>
        {children}
      </main>
    </div>
  );
}

/** A full-page message. Takes focus on mount so a screen reader hears the change. */
export function StateCard({
  icon,
  title,
  description,
  detail,
  action,
  extra,
  pageTitle,
}: {
  icon: ReactNode;
  title: string;
  /** Also the browser tab's title, so tabs and history tell the states apart. */
  pageTitle?: string;
  description: ReactNode;
  detail?: ReactNode;
  action?: ReactNode;
  /** Block content under the sentences, such as a download control. */
  extra?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [title]);
  useEffect(() => {
    if (pageTitle) document.title = pageTitle;
  }, [pageTitle]);

  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="max-w-md text-center">
        <div className="mb-4 flex justify-center">{icon}</div>
        <h1
          ref={heading}
          tabIndex={-1}
          className="mb-2 text-xl font-semibold text-content outline-none"
        >
          {title}
        </h1>
        <p className="text-sm text-content-secondary">{description}</p>
        {detail && <p className="mt-2 text-sm text-content-secondary">{detail}</p>}
        {extra}
        {action && <div className="mt-4 flex justify-center">{action}</div>}
      </div>
    </div>
  );
}

export function LoadingSkeleton() {
  return (
    <div className="flex flex-1 flex-col" aria-busy="true">
      <div className="h-12 animate-pulse bg-surface-muted" />
      <div className="h-8 animate-pulse bg-surface-muted" />
      <div className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">
        <div className="h-96 animate-pulse rounded-md bg-surface-muted" />
      </div>
    </div>
  );
}
