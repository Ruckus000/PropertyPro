/**
 * Component tests — storm-damage intake UI (legal redlines).
 *
 * These lock in the attorney-reviewed 2026-07-20 redlines at the render layer,
 * where the route tests can't reach:
 *  - the resident-visible status badge shows the NEUTRAL vocabulary
 *    (Logged / Reviewed by management / Archived), never the old
 *    Submitted/Acknowledged/Closed claim-adjudication words;
 *  - a successful report submission surfaces the strengthened
 *    STORM_DAMAGE_SUBMITTED_CONFIRMATION (previously dead code) via a toast;
 *  - the primary CTA uses the neutral 'Saving…' verb, not the regulated 'file'.
 *
 * This records damage for the association — it is NOT an insurance claim
 * (§626.854); no claim/coverage logic is asserted here.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import React from 'react';

const {
  useStormDamageReportsMock,
  useCreateStormDamageReportMock,
  useUpdateStormDamageStatusMock,
  toastSuccessMock,
} = vi.hoisted(() => ({
  useStormDamageReportsMock: vi.fn(),
  useCreateStormDamageReportMock: vi.fn(),
  useUpdateStormDamageStatusMock: vi.fn(),
  toastSuccessMock: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { success: toastSuccessMock, error: vi.fn() },
}));

vi.mock('@/hooks/use-storm-damage', () => ({
  useStormDamageReports: useStormDamageReportsMock,
  useCreateStormDamageReport: useCreateStormDamageReportMock,
  useUpdateStormDamageStatus: useUpdateStormDamageStatusMock,
}));

import { StormDamageSection } from '@/components/storm-damage/storm-damage-section';
import { StormDamageFormDialog } from '@/components/storm-damage/storm-damage-form-dialog';
import { STORM_DAMAGE_DISCLAIMER, STORM_DAMAGE_SUBMITTED_CONFIRMATION } from '@/lib/constants/storm-disclaimers';
import type { StormDamageReportRecord } from '@/components/storm-damage/types';
import { PageAsOfProvider, usePageAsOf } from '@/components/layout/page-as-of';

function mutationStub(overrides: Record<string, unknown> = {}) {
  return {
    mutate: vi.fn(),
    mutateAsync: vi.fn().mockResolvedValue({ id: 1 }),
    isPending: false,
    isSuccess: false,
    isError: false,
    data: undefined,
    error: undefined,
    ...overrides,
  };
}

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

const REPORT: StormDamageReportRecord = {
  id: 1,
  communityId: 42,
  unitId: null,
  reportedBy: 'user-1',
  occurredAt: null,
  locationLabel: 'Building B — 3rd floor hallway',
  category: 'roof',
  severity: 'moderate',
  description: 'Water intrusion through the ceiling.',
  photoDocumentIds: [],
  status: 'submitted',
  createdAt: '2026-07-20T00:00:00Z',
  updatedAt: '2026-07-20T00:00:00Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  useCreateStormDamageReportMock.mockReturnValue(mutationStub());
  useUpdateStormDamageStatusMock.mockReturnValue(mutationStub());
});

describe('StormDamageSection — resident-visible status badge', () => {
  it('shows the neutral "Logged" label for a submitted report (not "Submitted")', () => {
    useStormDamageReportsMock.mockReturnValue({
      data: [REPORT],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<StormDamageSection communityId={42} canManage={false} />, {
      wrapper: makeWrapper(),
    });

    expect(screen.getByText('Logged')).toBeInTheDocument();
    expect(screen.queryByText('Submitted')).not.toBeInTheDocument();
  });

  it('uses neutral labels for acknowledged and closed statuses too', () => {
    useStormDamageReportsMock.mockReturnValue({
      data: [
        { ...REPORT, id: 2, status: 'acknowledged' },
        { ...REPORT, id: 3, status: 'closed' },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<StormDamageSection communityId={42} canManage={false} />, {
      wrapper: makeWrapper(),
    });

    expect(screen.getByText('Reviewed by management')).toBeInTheDocument();
    expect(screen.getByText('Archived')).toBeInTheDocument();
    expect(screen.queryByText('Acknowledged')).not.toBeInTheDocument();
    expect(screen.queryByText('Closed')).not.toBeInTheDocument();
  });
});

describe('StormDamageFormDialog — success confirmation is wired', () => {
  it('fires the strengthened confirmation toast on a successful submit', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({ id: 99 });
    useCreateStormDamageReportMock.mockReturnValue(mutationStub({ mutateAsync }));
    const onOpenChange = vi.fn();

    render(
      <StormDamageFormDialog communityId={42} open onOpenChange={onOpenChange} />,
      { wrapper: makeWrapper() },
    );

    fireEvent.change(screen.getByLabelText(/Location/), {
      target: { value: 'North pool deck' },
    });
    fireEvent.change(screen.getByLabelText(/Description/), {
      target: { value: 'Cracked deck tiles after the storm.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Report Damage' }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(toastSuccessMock).toHaveBeenCalledWith(STORM_DAMAGE_SUBMITTED_CONFIRMATION);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('does not fire the confirmation toast when submit fails', async () => {
    const mutateAsync = vi.fn().mockRejectedValue(new Error('boom'));
    useCreateStormDamageReportMock.mockReturnValue(mutationStub({ mutateAsync }));

    render(
      <StormDamageFormDialog communityId={42} open onOpenChange={vi.fn()} />,
      { wrapper: makeWrapper() },
    );

    fireEvent.change(screen.getByLabelText(/Location/), {
      target: { value: 'North pool deck' },
    });
    fireEvent.change(screen.getByLabelText(/Description/), {
      target: { value: 'Cracked deck tiles after the storm.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Report Damage' }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(toastSuccessMock).not.toHaveBeenCalled();
  });
});

// ── Empty states (docs/design-system/patterns/empty-states.md; plan D18) ──

describe('StormDamageSection — the §626.854 notice stays verbatim and visible in every state', () => {
  const empty = { data: [], isLoading: false, isError: false, refetch: vi.fn() };
  // Present AND visible: never inside a visually hidden element.
  const notice = () => {
    const el = screen.getByText(STORM_DAMAGE_DISCLAIMER);
    expect(el.closest('.sr-only')).toBeNull();
    return el;
  };

  it('loading: the notice is in the header', () => {
    useStormDamageReportsMock.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
    render(<StormDamageSection communityId={42} canManage />, { wrapper: makeWrapper() });
    expect(notice()).toBeInTheDocument();
  });

  it('load error: the notice is in the header', () => {
    useStormDamageReportsMock.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch: vi.fn() });
    render(<StormDamageSection communityId={42} canManage={false} />, { wrapper: makeWrapper() });
    expect(notice()).toBeInTheDocument();
  });

  it('manager, no reports: setup guide, then the full notice as a note', () => {
    useStormDamageReportsMock.mockReturnValue(empty);
    render(<StormDamageSection communityId={42} canManage />, { wrapper: makeWrapper() });
    expect(screen.getByRole('heading', { level: 2, name: 'One place for every damage report' })).toBeInTheDocument();
    expect(notice()).toBeInTheDocument();
    expect(notice().closest('[role="note"]')).not.toBeNull();
    // The real statuses, in order; no repair stage.
    expect(screen.getAllByText('Logged → Reviewed by management → Archived').length).toBeGreaterThan(0);
    expect(screen.queryByText(/repair/i)).not.toBeInTheDocument();
  });

  it('resident, no reports: calm waiting state with their one action, then the full notice', () => {
    useStormDamageReportsMock.mockReturnValue(empty);
    render(<StormDamageSection communityId={42} canManage={false} />, { wrapper: makeWrapper() });
    expect(screen.getByRole('heading', { level: 2, name: 'Your damage reports appear here' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Setup steps' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Report damage' })).toBeInTheDocument();
    expect(notice()).toBeInTheDocument();
  });

  it('with reports: the notice stays in the section header', () => {
    useStormDamageReportsMock.mockReturnValue({ data: [REPORT], isLoading: false, isError: false, refetch: vi.fn() });
    render(<StormDamageSection communityId={42} canManage />, { wrapper: makeWrapper() });
    expect(notice()).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'One place for every damage report' })).not.toBeInTheDocument();
  });
});

describe('StormDamageSection — page frame and focus return', () => {
  const header = () => document.querySelector('[data-page-header]') as HTMLElement;

  it('paints the title as the one h1 (no duplicate section h2)', () => {
    useStormDamageReportsMock.mockReturnValue({ data: [REPORT], isLoading: false, isError: false, refetch: vi.fn() });
    render(<StormDamageSection communityId={42} canManage />, { wrapper: makeWrapper() });
    expect(screen.getAllByRole('heading', { level: 1, name: 'Storm Damage' })).toHaveLength(1);
    expect(screen.queryByRole('heading', { level: 2, name: 'Storm Damage' })).toBeNull();
  });

  it('with reports the header holds the one Report Damage; while empty the header holds none', () => {
    useStormDamageReportsMock.mockReturnValue({ data: [REPORT], isLoading: false, isError: false, refetch: vi.fn() });
    const { unmount } = render(<StormDamageSection communityId={42} canManage={false} />, { wrapper: makeWrapper() });
    expect(header().textContent).toContain('Report Damage');
    unmount();

    useStormDamageReportsMock.mockReturnValue({ data: [], isLoading: false, isError: false, refetch: vi.fn() });
    render(<StormDamageSection communityId={42} canManage={false} />, { wrapper: makeWrapper() });
    expect(header().textContent).not.toContain('Report Damage');
  });

  it('closing the dialog returns focus to the header Report Damage that opened it', async () => {
    useStormDamageReportsMock.mockReturnValue({ data: [REPORT], isLoading: false, isError: false, refetch: vi.fn() });
    render(<StormDamageSection communityId={42} canManage={false} />, { wrapper: makeWrapper() });
    const opener = screen.getByRole('button', { name: 'Report Damage' });
    opener.focus();
    fireEvent.click(opener);
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    fireEvent.click(cancel);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('focus returns to the opener even when the click never focused it (Safari, macOS Firefox)', async () => {
    useStormDamageReportsMock.mockReturnValue({ data: [REPORT], isLoading: false, isError: false, refetch: vi.fn() });
    render(<StormDamageSection communityId={42} canManage={false} />, { wrapper: makeWrapper() });
    const opener = screen.getByRole('button', { name: 'Report Damage' });
    // No opener.focus(): activeElement is <body> when the click lands.
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(opener);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('empty hero: focus returns to the hero button after Cancel, even when the click never focused it', async () => {
    useStormDamageReportsMock.mockReturnValue({ data: [], isLoading: false, isError: false, refetch: vi.fn() });
    render(<StormDamageSection communityId={42} canManage={false} />, { wrapper: makeWrapper() });
    const hero = screen.getByRole('button', { name: 'Report damage' });
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(hero);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(hero).toHaveFocus());
  });

  it('after the first report replaces the empty hero, focus lands on the header Report Damage', async () => {
    useStormDamageReportsMock.mockReturnValue({ data: [], isLoading: false, isError: false, refetch: vi.fn() });
    const view = render(<StormDamageSection communityId={42} canManage={false} />, { wrapper: makeWrapper() });
    const hero = screen.getByRole('button', { name: 'Report damage' });
    hero.focus();
    fireEvent.click(hero);
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    // The report lands: the list replaces the hero, so the opener is gone.
    useStormDamageReportsMock.mockReturnValue({ data: [REPORT], isLoading: false, isError: false, refetch: vi.fn() });
    view.rerender(<StormDamageSection communityId={42} canManage={false} />);
    fireEvent.click(cancel);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(within(header()).getByRole('button', { name: 'Report Damage' })).toHaveFocus());
  });
});

describe('StormDamageSection — the status select has a name', () => {
  it('names each select after its report, starting with the visible word', () => {
    useStormDamageReportsMock.mockReturnValue({
      data: [REPORT, { ...REPORT, id: 2, locationLabel: 'Pool deck' }],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(<StormDamageSection communityId={42} canManage />, { wrapper: makeWrapper() });
    expect(screen.getByRole('combobox', { name: /^Status of .*Building B — 3rd floor hallway$/ })).toBeVisible();
    expect(screen.getByRole('combobox', { name: /^Status of .*Pool deck$/ })).toBeVisible();
  });
});

function StampProbe() {
  const at = usePageAsOf();
  return <p data-testid="as-of">{at ? at.toISOString() : 'none'}</p>;
}

describe('StormDamageSection running head', () => {
  const stamped = (state: Record<string, unknown>) =>
    render(
      <PageAsOfProvider>
        <StampProbe />
        <StormDamageSection communityId={42} canManage />
      </PageAsOfProvider>,
      { wrapper: makeWrapper() },
    ).container;

  it('stamps the strip with when the reports were read', () => {
    useStormDamageReportsMock.mockReturnValue({
      data: [REPORT], isLoading: false, isError: false, refetch: vi.fn(), dataUpdatedAt: 1_790_000_000_000,
    });
    stamped({});
    expect(screen.getByTestId('as-of')).toHaveTextContent(new Date(1_790_000_000_000).toISOString());
  });

  it('has no stamp when the load failed', () => {
    useStormDamageReportsMock.mockReturnValue({
      data: undefined, isLoading: false, isError: true, refetch: vi.fn(), dataUpdatedAt: 1_790_000_000_000,
    });
    stamped({});
    expect(screen.getByTestId('as-of')).toHaveTextContent('none');
  });

  it('has no stamp when a refetch failed over cached reports', () => {
    useStormDamageReportsMock.mockReturnValue({
      data: [REPORT], isLoading: false, isError: true, refetch: vi.fn(), dataUpdatedAt: 1_790_000_000_000,
    });
    stamped({});
    expect(screen.getByTestId('as-of')).toHaveTextContent('none');
  });
});
