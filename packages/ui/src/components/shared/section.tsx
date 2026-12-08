/**
 * Section kit — the box and its parts for a page body: header, toolbar,
 * footer, first-run block and error block. Presentational, server-safe.
 */
import * as React from "react";
import { ChevronRight, XCircle } from "lucide-react";
import { cn } from "../../utils/cn";

export function Section({
  bare,
  className,
  ...props
}: React.HTMLAttributes<HTMLElement> & { bare?: boolean }) {
  return (
    <section
      className={cn(!bare && "overflow-hidden rounded-md border border-edge bg-surface-card", className)}
      {...props}
    />
  );
}

export function SectionHeader({
  id,
  title,
  description,
  action,
}: {
  /** Anchor target for a section menu; lands on the heading. */
  id?: string;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    // The text box's floor (`basis-60`) is what makes the action wrap below a
    // description on a phone; without it the description shrinks to a thin column
    // instead. A title on its own needs no floor, so a short action stays beside it.
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-edge-strong px-4 py-3">
      <div className={cn("min-w-0", description && "flex-1 basis-60")}>
        <h2 id={id} className="scroll-mt-6 text-base font-semibold text-content">
          {title}
        </h2>
        {description ? <p className="text-sm text-content-secondary">{description}</p> : null}
      </div>
      {action ? <div className="min-w-0">{action}</div> : null}
    </div>
  );
}

export function SectionToolbar({
  filters,
  search,
  bulk,
}: {
  filters?: React.ReactNode;
  search?: React.ReactNode;
  bulk?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-edge px-4">
      {bulk ? (
        <div className="flex min-w-0 flex-1 items-center gap-2 py-2">{bulk}</div>
      ) : (
        // py-2 here, not at each call site: without it a filter pill touches the
        // section's top border and the column titles sit directly under it.
        <div data-filters className="min-w-0 flex-1 overflow-x-auto py-2">
          {filters}
        </div>
      )}
      {search ? <div className="shrink-0 py-2">{search}</div> : null}
    </div>
  );
}

export function SectionFooter({
  note,
  children,
}: {
  note?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    // With a note: below `sm` it sits above the buttons. Without one the buttons stay
    // at the right edge at every width and no empty element adds a gap.
    <div
      className={cn(
        "border-t border-edge px-4 py-2 text-xs text-content-secondary",
        note
          ? "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
          : "flex items-center justify-end gap-3",
      )}
    >
      {note ? <span className="min-w-0">{note}</span> : null}
      {children ? <div className="flex flex-wrap items-center gap-2 sm:shrink-0">{children}</div> : null}
    </div>
  );
}

/** One setting: label and help at the left, the control at the right (below on narrow boxes). */
export function SectionRow({
  label,
  description,
  control,
  children,
  inlineControl = false,
  className,
}: {
  /** Visible label. Pass a `<Label htmlFor>` when the control needs naming by it. */
  label: React.ReactNode;
  description?: React.ReactNode;
  control?: React.ReactNode;
  /** Extra content under the label/control line (a list, a nested input). */
  children?: React.ReactNode;
  /** Keep the control on the label line on phones. Right for a switch; wrong for a select. */
  inlineControl?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("space-y-3 border-b border-edge px-4 py-3 last:border-b-0", className)}>
      <div
        className={cn(
          "flex gap-3",
          inlineControl
            ? "items-center justify-between gap-4"
            : "flex-col cq-md:flex-row cq-md:items-center cq-md:justify-between cq-md:gap-6",
        )}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-base font-medium text-content">{label}</div>
          {description ? <div className="text-sm text-content-secondary">{description}</div> : null}
        </div>
        {control ? <div className="shrink-0">{control}</div> : null}
      </div>
      {children}
    </div>
  );
}

/** A title strip that groups several rows under one name. */
export function SectionGroup({
  title,
  description,
  titleId,
  descriptionId,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** For a wrapper that names itself by this title (`aria-labelledby`). */
  titleId?: string;
  /** For a wrapper that describes itself by this description (`aria-describedby`). */
  descriptionId?: string;
  children?: React.ReactNode;
}) {
  return (
    <div>
      <div className="space-y-1 border-b border-edge px-4 py-3">
        <h3 id={titleId} className="text-base font-semibold text-content">
          {title}
        </h3>
        {description ? (
          <p id={descriptionId} className="text-sm text-content-secondary">
            {description}
          </p>
        ) : null}
      </div>
      {children}
    </div>
  );
}

/** A row that navigates elsewhere. The whole row is the link. */
export function SectionLinkRow({
  href,
  title,
  description,
  linkComponent,
}: {
  href: string;
  title: string;
  description: string;
  /** The host app's router link (e.g. `next/link`); defaults to a plain `<a>`. */
  linkComponent?: React.ComponentType<{
    href: string;
    className?: string;
    children: React.ReactNode;
  }>;
}) {
  const LinkComp = linkComponent ?? "a";
  return (
    <LinkComp
      href={href}
      className="flex items-center justify-between gap-4 border-b border-edge px-4 py-3 transition-colors duration-quick last:border-b-0 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus"
    >
      <span className="min-w-0 space-y-1">
        <span className="block text-base font-medium text-content">{title}</span>
        <span className="block text-sm text-content-secondary">{description}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-content-tertiary" aria-hidden="true" />
    </LinkComp>
  );
}

export function SectionFirstRun({
  title,
  description,
  action,
  example,
  exampleLabel,
  headingLevel = 3,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  /** Rendered aria-hidden; must contain nothing focusable. */
  example?: React.ReactNode;
  exampleLabel?: string;
  /** h2 when no section header above supplies one; default h3 sits under a SectionHeader. */
  headingLevel?: 2 | 3;
}) {
  return (
    <div className="flex flex-col items-start gap-3 px-4 py-6">
      <div className="space-y-1">
        {headingLevel === 2 ? (
          <h2 className="text-base font-semibold text-content">{title}</h2>
        ) : (
          <h3 className="text-base font-semibold text-content">{title}</h3>
        )}
        <p className="text-sm text-content-secondary">{description}</p>
      </div>
      {action}
      {example ? (
        <div className="w-full space-y-2">
          {exampleLabel ? <p className="text-xs text-content-secondary">{exampleLabel}</p> : null}
          <div aria-hidden="true" inert>{example}</div>
        </div>
      ) : null}
    </div>
  );
}

export function SectionError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-4">
      <div className="flex min-w-0 flex-1 basis-60 items-start gap-2 text-status-danger">
        <XCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <p className="min-w-0 text-sm">
          <strong className="font-semibold">Error:</strong> <span>{message}</span>
        </p>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="min-h-11 shrink-0 text-sm font-medium text-content-link hover:text-content-link-hover md:min-h-0"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}
