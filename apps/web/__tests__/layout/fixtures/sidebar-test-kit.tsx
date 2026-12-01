/**
 * Shared setup for the sidebar's render tests: one place that renders the real
 * AppSidebar inside the providers it needs. Each test file still declares its
 * own `vi.mock` calls (they are hoisted per file).
 */
import React, { type ComponentProps } from 'react';
import { render, type RenderResult } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getEffectiveFeatures, type CommunityRole, type CommunityType } from '@propertypro/shared';
import { AppSidebar } from '@/components/layout/app-sidebar';
import { SidebarProvider } from '@/components/layout/sidebar-context';
import type { NavState } from '@/components/layout/nav-cookie';

export type SidebarProps = ComponentProps<typeof AppSidebar>;

export function renderSidebar(
  overrides: Partial<SidebarProps> & {
    plan?: string | null;
    communityType?: CommunityType;
    role?: CommunityRole | null;
    initialNav?: NavState | null;
  } = {},
): RenderResult {
  const { initialNav = null, ...rest } = overrides;
  const communityType = rest.communityType ?? 'condo_718';
  const plan = rest.plan === undefined ? 'professional' : rest.plan;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props: SidebarProps = {
    communityId: 7,
    communityName: 'Sunset Condos',
    communityType,
    role: 'property_manager',
    features: getEffectiveFeatures(communityType, plan as never),
    plan,
    ...rest,
  };
  return render(
    <QueryClientProvider client={client}>
      <SidebarProvider initialNav={initialNav}>
        <AppSidebar {...props} />
      </SidebarProvider>
    </QueryClientProvider>,
  );
}
