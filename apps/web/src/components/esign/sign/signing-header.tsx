'use client';

/** The page header: association, the request heading (focus target), who is signing and how to reach the sender. */

import type { ReactNode } from 'react';

export function SigningHeader({
  association,
  heading,
  signerName,
  signerEmail,
  contact,
}: {
  association: string | undefined;
  heading: string;
  signerName: string | null | undefined;
  signerEmail: string;
  contact: ReactNode;
}) {
  return (
    <header className="border-b bg-surface-card">
      <div className="mx-auto max-w-7xl px-4 py-3">
        {association && <p className="text-sm text-content-secondary">{association}</p>}
        <h1 id="signing-heading" tabIndex={-1} className="text-lg font-semibold text-content outline-none">
          {heading}
        </h1>
        <p className="mt-1 text-sm text-content-secondary">
          Signing as <span className="font-medium">{signerName ?? 'Signer'}</span>
          {' · '}
          {signerEmail}
        </p>
        <p className="mt-1 text-sm text-content-secondary">{contact}</p>
      </div>
    </header>
  );
}
