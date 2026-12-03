'use client';

import { FileSignature } from 'lucide-react';
import { Section, SectionHeader } from '@propertypro/ui/components/shared/section';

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
    <Section id="documents-to-sign" aria-label="Documents to Sign">
      <SectionHeader title="Documents to Sign" />
      <div className="divide-y divide-edge">
        {/* Mounted only when something waits (dashboard/page.tsx), so it has no empty state (audit R-8). */}
        {items.map((item) => (
          <article key={item.signerId} className="px-4 py-3">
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
    </Section>
  );
}
