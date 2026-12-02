'use client';

import { FileSignature } from 'lucide-react';

/** One request waiting on the viewer, as the dashboard loader reports it. */
export interface EsignPendingItem {
  signerId: number;
  title: string;
  expiresAt: string | null;
  submissionExternalId: string;
  /** Null when the viewer cannot sign yet, or under a support session. */
  slug: string | null;
  canSign: boolean;
  /** Who must sign first, when `canSign` is false. */
  waitingFor: string | null;
}

interface DashboardEsignPendingProps {
  items: EsignPendingItem[];
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** "3 days left", "5 hours left" or "less than an hour left". Exact to the unit shown, never rounded up past the deadline. */
export function timeLeftWords(expiresAt: string, now: Date = new Date()): string {
  const left = new Date(expiresAt).getTime() - now.getTime();
  if (Number.isNaN(left)) return '';
  if (left <= 0) return 'Expired';
  if (left < HOUR_MS) return 'less than an hour left';
  if (left < DAY_MS) {
    const hours = Math.floor(left / HOUR_MS);
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} left`;
  }
  const days = Math.floor(left / DAY_MS);
  return `${days} ${days === 1 ? 'day' : 'days'} left`;
}

function expiryLine(expiresAt: string): string {
  const words = timeLeftWords(expiresAt);
  const date = new Date(expiresAt).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return words === 'Expired' ? `Expired ${date}` : `Expires ${date}, ${words}`;
}

export function DashboardEsignPending({ items }: DashboardEsignPendingProps) {
  return (
    <section id="documents-to-sign" className="rounded-md border border-edge bg-surface-card p-5">
      <h2 className="text-lg font-semibold text-content">Documents to Sign</h2>
      <div className="mt-4 space-y-3">
        {/* Mounted only when something waits (dashboard/page.tsx), so it has no empty state (audit R-8). */}
        {items.map((item) => (
          <article
            key={item.signerId}
            className="rounded-md border border-edge-subtle p-3"
          >
            <div className="flex items-center gap-2">
              <FileSignature className="h-4 w-4 shrink-0 text-interactive" aria-hidden="true" />
              <h3 className="truncate font-medium text-content">{item.title}</h3>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              {item.expiresAt && (
                <p className="text-sm text-status-warning">{expiryLine(item.expiresAt)}</p>
              )}
              {!item.canSign ? (
                <p className="text-sm text-content-secondary">
                  Waiting for {item.waitingFor ?? 'another signer'} to sign first
                </p>
              ) : item.slug ? (
                <a
                  href={`/sign/${item.submissionExternalId}/${item.slug}`}
                  className="inline-flex min-h-11 items-center text-sm font-medium text-content-link hover:text-interactive-hover md:min-h-0"
                >
                  Sign now
                </a>
              ) : (
                <p className="text-sm text-content-secondary">
                  Signing is not available during a support session.
                </p>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
