/**
 * Data export on the settings template: the page's three states (no community,
 * may not export, may export) and the full-archive section's states (failed
 * read, no job yet, job in flight).
 */
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({
  membership: vi.fn(),
  context: vi.fn(),
  jobs: vi.fn(),
  detail: vi.fn(),
  triggerReauth: vi.fn(),
  idle: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false }),
}));

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/request/page-auth-context', () => ({
  requirePageAuthenticatedUserId: async () => 'u1',
}));
vi.mock('@/lib/request/page-community-context', () => ({
  requirePageCommunityMembership: h.membership,
}));
vi.mock('@/lib/tenant/resolve-community-context', () => ({
  resolvePageCommunityContext: h.context,
}));
vi.mock('@/lib/tenant/community-resolution', () => ({ toUrlSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/settings/settings-menu', () => ({ settingsMenuFor: () => [{ label: 'Community', items: [] }] }));
vi.mock('@/hooks/use-reauth', () => ({
  useReauth: () => ({
    triggerReauth: h.triggerReauth,
    isOpen: false,
    onSuccess: vi.fn(),
    onCancel: vi.fn(),
    verify: vi.fn(),
  }),
}));
vi.mock('@/components/auth/reauth-modal', () => ({ ReauthModal: () => null }));
vi.mock('@/hooks/use-export-data', () => ({ useExportData: () => h.idle() }));
vi.mock('@/hooks/use-export-job', async () => {
  const actual = await vi.importActual<typeof import('@/hooks/use-export-job')>('@/hooks/use-export-job');
  return {
    ...actual,
    useExportJobs: () => h.jobs(),
    useExportJob: () => h.detail(),
    useRequestExportJob: () => h.idle(),
    useCancelExportJob: () => h.idle(),
    useDownloadExportPart: () => h.idle(),
  };
});

import ExportSettingsPage from '../../src/app/(authenticated)/settings/export/page';
import { ExportPage } from '../../src/components/settings/export-page';
import { ApiRequestError } from '../../src/lib/api/request-json';
import { retryUnlessRefused } from '../../src/hooks/use-export-job';
import { ExportJobCard } from '../../src/components/settings/export-job-card';

const run = async () =>
  ((await ExportSettingsPage({ searchParams: Promise.resolve({}) })) as {
    props: Record<string, unknown>;
  }).props;

beforeEach(() => {
  vi.clearAllMocks();
  h.detail.mockReturnValue({ data: undefined });
});

describe('settings/export page gate', () => {
  it('draws no menu and no exports without a community', async () => {
    h.context.mockReturnValue({ communityId: null });
    const props = await run();
    expect(h.membership).not.toHaveBeenCalled();
    expect(props.communityId).toBeUndefined();
    expect(props.menu).toBeUndefined();
  });

  it('allows a board-designated resident', async () => {
    h.context.mockReturnValue({ communityId: 7 });
    h.membership.mockResolvedValue({ isAdmin: false, designation: 'board_member' });
    expect((await run()).canExport).toBe(true);
  });

  it('allows a manager', async () => {
    h.context.mockReturnValue({ communityId: 7 });
    h.membership.mockResolvedValue({ isAdmin: true, designation: null });
    expect((await run()).canExport).toBe(true);
  });

  it('does not allow a tenant, but still hands over the menu', async () => {
    h.context.mockReturnValue({ communityId: 7 });
    h.membership.mockResolvedValue({ isAdmin: false, designation: null });
    const props = await run();
    expect(props.canExport).toBe(false);
    expect(props.menu).toHaveLength(1);
  });
});

describe('ExportPage frame', () => {
  it('says who can export, with no export controls, to a member who cannot', () => {
    render(<ExportPage communityId={7} canExport={false} menu={[{ label: 'Community', items: [] }]} />);
    expect(screen.getByText(/available to property managers and board members/)).toBeDefined();
    expect(screen.queryByText('Quick CSV export')).toBeNull();
  });

  it('names the missing communityId without one', () => {
    render(<ExportPage />);
    expect(screen.getByText(/to export community data/)).toBeDefined();
  });
});

describe('ExportPage menu current item', () => {
  const menu = [
    { label: 'Community', items: [{ id: 'export', label: 'Data export', href: '/x/export', section: false }] },
  ] as never;

  it('marks Data export current for a viewer who can export', () => {
    h.jobs.mockReturnValue({ isError: false, isLoading: false, data: [], refetch: vi.fn() });
    render(<ExportPage communityId={7} canExport menu={menu} />);
    expect(screen.getByRole('link', { name: 'Data export' }).getAttribute('aria-current')).toBe('page');
  });

  it('marks no item current for a viewer who cannot export', () => {
    render(<ExportPage communityId={7} canExport={false} menu={menu} />);
    expect(document.querySelector('[aria-current="page"]')).toBeNull();
  });
});

describe('ExportJobCard when re-verification is required', () => {
  const reauthError = () =>
    new ApiRequestError('Re-authentication required', { status: 403, code: 'REAUTH_REQUIRED' });

  it('asks for verification instead of drawing a failed load or the Request button', () => {
    h.jobs.mockReturnValue({ isError: true, isLoading: false, data: undefined, error: reauthError(), refetch: vi.fn() });
    render(<ExportJobCard communityId={7} />);
    expect(screen.getByText(/so we check it’s you before showing or preparing one/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Verify' })).toBeDefined();
    expect(screen.queryByText(/couldn’t load your exports/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Prepare full archive' })).toBeNull();
  });

  it('refetches the list once the person has verified, and not when they cancel', async () => {
    const refetch = vi.fn();
    h.jobs.mockReturnValue({ isError: true, isLoading: false, data: undefined, error: reauthError(), refetch });
    h.triggerReauth.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<ExportJobCard communityId={7} />);
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(h.triggerReauth).toHaveBeenCalledTimes(1));
    expect(refetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(refetch).toHaveBeenCalledTimes(1));
  });

  it('keeps SectionError with Try again for any other failure', () => {
    h.jobs.mockReturnValue({
      isError: true,
      isLoading: false,
      data: undefined,
      error: new ApiRequestError('Server error', { status: 500, code: 'INTERNAL_ERROR' }),
      refetch: vi.fn(),
    });
    render(<ExportJobCard communityId={7} />);
    expect(screen.getByText(/couldn’t load your exports/)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Verify' })).toBeNull();
  });
});

describe('retryUnlessRefused', () => {
  it('does not retry a 401 or 403, and retries anything else up to three times', () => {
    expect(retryUnlessRefused(0, new ApiRequestError('x', { status: 403, code: 'REAUTH_REQUIRED' }))).toBe(false);
    expect(retryUnlessRefused(0, new ApiRequestError('x', { status: 401 }))).toBe(false);
    expect(retryUnlessRefused(0, new ApiRequestError('x', { status: 500 }))).toBe(true);
    expect(retryUnlessRefused(2, new Error('network'))).toBe(true);
    expect(retryUnlessRefused(3, new Error('network'))).toBe(false);
  });
});

describe('ExportJobCard states', () => {
  it('keeps the held list drawn when a background refetch fails', () => {
    h.jobs.mockReturnValue({ isError: true, isLoading: false, data: [], refetch: vi.fn() });
    render(<ExportJobCard communityId={7} />);
    expect(screen.queryByText(/couldn’t load your exports/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Prepare full archive' })).toBeDefined();
  });

  it('says the exports could not load and offers Try again, with no Request button', () => {
    const refetch = vi.fn();
    h.jobs.mockReturnValue({ isError: true, isLoading: false, data: undefined, refetch });
    render(<ExportJobCard communityId={7} />);
    expect(screen.getByText(/couldn’t load your exports/)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Prepare full archive' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(refetch).toHaveBeenCalled();
  });

  it('makes Request the filled primary when no job exists yet', () => {
    h.jobs.mockReturnValue({ isError: false, isLoading: false, data: [], refetch: vi.fn() });
    render(<ExportJobCard communityId={7} />);
    const button = screen.getByRole('button', { name: 'Prepare full archive' });
    expect(button.className).toContain('bg-interactive');
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('shows Cancel and an outline, disabled Request while a job is in flight', () => {
    h.jobs.mockReturnValue({
      isError: false,
      isLoading: false,
      data: [{ id: 1, status: 'running', manifest: {} }],
      refetch: vi.fn(),
    });
    h.detail.mockReturnValue({ data: undefined });
    render(<ExportJobCard communityId={7} />);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDefined();
    const request = screen.getByRole('button', { name: 'Preparing…' }) as HTMLButtonElement;
    expect(request.disabled).toBe(true);
    expect(request.className).not.toContain('bg-interactive ');
    expect(screen.getByText('Preparing')).toBeDefined();
  });

  it('lists each part with an outline download button when ready', () => {
    h.jobs.mockReturnValue({
      isError: false,
      isLoading: false,
      data: [{ id: 1, status: 'ready', manifest: {}, expiresAt: null }],
      refetch: vi.fn(),
    });
    h.detail.mockReturnValue({
      data: {
        job: { id: 1, status: 'ready', manifest: {}, expiresAt: null },
        parts: [
          { id: 1, partIndex: 0, byteSize: 1024 },
          { id: 2, partIndex: 1, byteSize: 2048 },
        ],
      },
    });
    render(<ExportJobCard communityId={7} />);
    expect(screen.getByRole('button', { name: 'Download part 1' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Download part 2' })).toBeDefined();
  });
});
