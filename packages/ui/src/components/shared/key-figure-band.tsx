import * as React from "react";
import { Skeleton } from "../ui/skeleton";
import { cn } from "../../utils/cn";

export interface KeyFigure {
  label: string;
  value?: string | number;
  meta?: string;
  href?: string;
  status?: React.ReactNode;
  /** `unavailable` says so in words; it never draws a zero. */
  state?: "loading" | "unavailable";
}

const LINK_CLASS = "hover:underline focus-visible:underline";

/**
 * A row of headline figures across the top of a dashboard-style page.
 * Figure type matches `PanelGlance`. Pass `linkComponent` (e.g. `next/link`)
 * to route `href`s; packages/ui has no `next` dependency.
 */
export function KeyFigureBand({
  figures,
  linkComponent,
  className,
}: {
  figures: KeyFigure[];
  linkComponent?: React.ElementType;
  className?: string;
}) {
  const LinkComp = linkComponent ?? "a";
  return (
    <dl
      className={cn(
        "grid grid-cols-2 cq-md:grid-cols-4 gap-x-6 gap-y-4 border-b-4 border-double border-edge-strong pb-4",
        className,
      )}
    >
      {figures.map((raw, i) => {
        // A figure with no value and no state is a failed load, never a blank.
        const f: KeyFigure =
          raw.state === undefined && raw.value === undefined ? { ...raw, state: "unavailable" } : raw;
        return (
          <div key={i} className="flex flex-col gap-1">
            <dt className="text-sm text-content-secondary">{f.label}</dt>
            <dd className="flex flex-col gap-1">
              {f.state === "loading" ? (
                <Skeleton aria-busy="true" className="h-9 w-20">
                  <span className="sr-only">Loading</span>
                </Skeleton>
              ) : f.state === "unavailable" ? (
                <span className="text-sm text-content-secondary">Couldn&apos;t load</span>
              ) : (
                <span className="font-display text-3xl text-content">
                  {f.href ? (
                    <LinkComp href={f.href} className={LINK_CLASS}>
                      <span className="sr-only">{f.label}:</span>{" "}
                      {f.value}
                    </LinkComp>
                  ) : (
                    f.value
                  )}
                </span>
              )}
              {f.meta && f.state === undefined ? (
                <span className="text-sm text-content-secondary">{f.meta}</span>
              ) : null}
              {f.status && f.state === undefined ? <span className="text-sm">{f.status}</span> : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
