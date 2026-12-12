import type { ReactNode } from 'react';
import { AppQueryProvider } from '@/components/providers/query-provider';

/**
 * Layout for the public demo routes (/demo/[slug], /upgrade, /converted).
 * Provides QueryClientProvider since this route is outside the authenticated
 * layout; the upgrade form's mutation needs it.
 */
export default function DemoLayout({ children }: { children: ReactNode }) {
  return <AppQueryProvider>{children}</AppQueryProvider>;
}
