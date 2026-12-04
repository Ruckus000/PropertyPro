import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AppQueryProvider } from '@/components/providers/query-provider';

// The first paint, and any state that does not name itself, says what this tab is.
// Each state then sets its own title (the page while signing, StateCard otherwise).
export const metadata: Metadata = {
  title: 'Signing request',
};

/**
 * Layout for the public signing route (/sign/[submissionExternalId]/[slug]).
 * Provides QueryClientProvider since this route is outside the authenticated layout.
 */
export default function SignLayout({ children }: { children: ReactNode }) {
  return <AppQueryProvider>{children}</AppQueryProvider>;
}
