// @vitest-environment jsdom
/**
 * Where keyboard focus lands when a dialog opened from a sidebar row closes.
 *
 * Uses the REAL UpgradeDialog and CommunityPickerDialog: the defect is in how
 * Radix restores focus. A row opens a dialog with no Radix Trigger, so without
 * a hand-off focus falls to <body>. The row that opened it gets it back, in
 * every form of the sidebar (the drawer's instance included).
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderSidebar } from './fixtures/sidebar-test-kit';

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/hooks/use-user-communities', () => ({
  useUserCommunities: () => ({ data: [], isPending: false, isError: false }),
}));
vi.mock('@/components/layout/use-nav-badges', () => ({
  useNavBadges: () => ({ pendingJoinRequests: 0, missingRecords: 0 }),
}));

afterEach(cleanup);

const FORMS = ['auto', 'rail', 'drawer'] as const;

describe('a plan-locked row opens the upgrade dialog', () => {
  it.each(FORMS)('Escape returns focus to that row (form %s)', async (form) => {
    const user = userEvent.setup();
    renderSidebar({ form, plan: 'essentials', communityType: 'apartment' });
    const row = screen.getByRole('button', { name: 'Leases, included in a higher plan' });
    await user.click(row);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(row).toHaveFocus());
  });

  it('the X returns focus to that row too', async () => {
    const user = userEvent.setup();
    renderSidebar({ plan: 'essentials', communityType: 'apartment' });
    const row = screen.getByRole('button', { name: 'Leases, included in a higher plan' });
    await user.click(row);
    await screen.findByRole('dialog');

    await user.click(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(row).toHaveFocus());
  });
});

describe('with no community, a row opens the community picker', () => {
  it.each(FORMS)('Escape returns focus to that row (form %s)', async (form) => {
    const user = userEvent.setup();
    renderSidebar({
      form,
      communityId: null,
      communityName: null,
      communityType: undefined,
      role: null,
      features: null,
      plan: null,
    });
    const row = await screen.findByRole('button', { name: /documents/i });
    await user.click(row);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(row).toHaveFocus());
  });
});
