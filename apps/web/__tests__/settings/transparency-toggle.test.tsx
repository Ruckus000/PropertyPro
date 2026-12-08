/**
 * TransparencyToggle on the settings template: the load states (loading, failed,
 * loaded), the switch and acknowledgement rows, and a failed save that keeps what
 * was chosen. The hooks are mocked so each data state renders directly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// Radix Switch and Checkbox read their size through ResizeObserver, absent in jsdom.
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const useTransparencySettingsMock = vi.fn();
const useUpdateTransparencySettingsMock = vi.fn();

vi.mock('@/hooks/use-transparency', () => ({
  useTransparencySettings: (id: number) => useTransparencySettingsMock(id),
  useUpdateTransparencySettings: (id: number) => useUpdateTransparencySettingsMock(id),
}));

import { TransparencyToggle } from '../../src/components/transparency/transparency-toggle';

function makeMutation(overrides: Record<string, unknown> = {}) {
  return { mutate: vi.fn(), isPending: false, ...overrides };
}

const loaded = (data = { enabled: false, acknowledgedAt: null as string | null }) => ({
  data,
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
});

beforeEach(() => {
  useTransparencySettingsMock.mockReset();
  useUpdateTransparencySettingsMock.mockReset();
  useUpdateTransparencySettingsMock.mockReturnValue(makeMutation());
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('TransparencyToggle', () => {
  it('draws no switch while loading', () => {
    useTransparencySettingsMock.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    render(<TransparencyToggle communityId={1} subdomain="sunset" />);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save Settings' })).toBeNull();
  });

  it('says the read failed with Try again and draws no switch', () => {
    const refetch = vi.fn();
    useTransparencySettingsMock.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch });
    render(<TransparencyToggle communityId={1} subdomain="sunset" />);
    expect(screen.getByText(/couldn’t load the transparency settings/)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save Settings' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(refetch).toHaveBeenCalled();
  });

  it('keeps the form drawn when a background refetch fails but data is held', () => {
    useTransparencySettingsMock.mockReturnValue({ ...loaded(), isError: true });
    render(<TransparencyToggle communityId={1} subdomain="sunset" />);
    expect(screen.getByRole('switch', { name: 'Enable public transparency page' })).toBeInTheDocument();
    expect(screen.queryByText(/couldn’t load the transparency settings/)).toBeNull();
  });

  it('keeps the status on the saved state until the change is saved', () => {
    useTransparencySettingsMock.mockReturnValue(loaded());
    render(<TransparencyToggle communityId={1} subdomain="sunset" />);
    expect(screen.getByText('Page is not publicly visible')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Enable public transparency page' }));
    expect(screen.getByText('Page is not publicly visible')).toBeInTheDocument();
    expect(screen.queryByText('Page is live')).toBeNull();
    expect(screen.getByText('Unsaved change. Save to apply.')).toBeInTheDocument();
    // The acknowledgement note sits beside the status, not in place of it.
    expect(
      screen.getByText('Check the acknowledgment box before enabling transparency for the first time.'),
    ).toBeInTheDocument();
  });

  it('moves the status to the new state once saved and clears the banner on a further change', async () => {
    const mutate = vi.fn((_vars: unknown, opts: { onSuccess: (d: unknown) => void }) =>
      opts.onSuccess({ enabled: true, acknowledgedAt: '2026-05-18T00:00:00.000Z' }),
    );
    useTransparencySettingsMock.mockReturnValue(loaded());
    useUpdateTransparencySettingsMock.mockReturnValue(makeMutation({ mutate }));
    render(<TransparencyToggle communityId={1} subdomain="sunset" />);
    fireEvent.click(screen.getByRole('switch', { name: 'Enable public transparency page' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Acknowledge the page\'s scope' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Settings' }));
    await waitFor(() => expect(screen.getByText('Page is live')).toBeInTheDocument());
    expect(screen.getByText('Transparency settings updated.')).toBeInTheDocument();
    expect(screen.queryByText('Unsaved change. Save to apply.')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Enable public transparency page' }));
    expect(screen.queryByText('Transparency settings updated.')).toBeNull();
  });

  it('adds no second named region when the page above already has a heading', () => {
    useTransparencySettingsMock.mockReturnValue(loaded());
    const { container } = render(<TransparencyToggle communityId={1} subdomain="sunset" heading={false} />);
    expect(container.querySelector('section[aria-label]')).toBeNull();
    expect(container.querySelector('section[aria-labelledby]')).toBeNull();
  });

  it('seeds the switch from the query and shows the preview link', () => {
    useTransparencySettingsMock.mockReturnValue(
      loaded({ enabled: true, acknowledgedAt: '2026-05-18T00:00:00.000Z' }),
    );
    render(<TransparencyToggle communityId={1} subdomain="sunset" />);
    expect(screen.getByRole('switch', { name: 'Enable public transparency page' })).toBeChecked();
    expect(screen.getByText('Page is live')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Preview what your transparency page will look like' }),
    ).toHaveAttribute('href', 'https://sunset.getpropertypro.com/transparency');
  });

  it('calls the mutation on save and shows the success banner', async () => {
    const mutate = vi.fn((_vars: unknown, opts: { onSuccess: (d: unknown) => void }) =>
      opts.onSuccess({ enabled: false, acknowledgedAt: null }),
    );
    useTransparencySettingsMock.mockReturnValue(loaded());
    useUpdateTransparencySettingsMock.mockReturnValue(makeMutation({ mutate }));
    render(<TransparencyToggle communityId={1} subdomain="sunset" />);
    fireEvent.click(screen.getByRole('button', { name: 'Save Settings' }));
    expect(mutate).toHaveBeenCalledWith(
      { enabled: false, acknowledged: false },
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    );
    await waitFor(() => expect(screen.getByText('Transparency settings updated.')).toBeInTheDocument());
  });

  it('keeps the chosen values and shows the server message when the save fails', async () => {
    const mutate = vi.fn((_vars: unknown, opts: { onError: (e: Error) => void }) =>
      opts.onError(new Error('Failed to save settings')),
    );
    useTransparencySettingsMock.mockReturnValue(loaded());
    useUpdateTransparencySettingsMock.mockReturnValue(makeMutation({ mutate }));
    render(<TransparencyToggle communityId={1} subdomain="sunset" />);
    fireEvent.click(screen.getByRole('switch', { name: 'Enable public transparency page' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Acknowledge the page\'s scope' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Settings' }));
    await waitFor(() => expect(screen.getByText('Failed to save settings')).toBeInTheDocument());
    expect(screen.getByRole('switch', { name: 'Enable public transparency page' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Acknowledge the page\'s scope' })).toBeChecked();
  });

  it('resets transient state and reseeds when communityId changes', async () => {
    useTransparencySettingsMock.mockReturnValue(
      loaded({ enabled: true, acknowledgedAt: '2026-01-01T00:00:00.000Z' }),
    );
    const { rerender } = render(<TransparencyToggle communityId={1} subdomain="sunset" />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Acknowledge the page\'s scope' }));
    expect(screen.getByRole('checkbox', { name: 'Acknowledge the page\'s scope' })).toBeChecked();

    useTransparencySettingsMock.mockReturnValue(loaded());
    rerender(<TransparencyToggle communityId={2} subdomain="palm" />);
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Acknowledge the page\'s scope' })).not.toBeChecked(),
    );
    expect(screen.getByRole('switch', { name: 'Enable public transparency page' })).not.toBeChecked();
  });

  it('blocks save until the acknowledgment box is checked when enabling', () => {
    useTransparencySettingsMock.mockReturnValue(loaded());
    render(<TransparencyToggle communityId={1} subdomain="sunset" />);
    fireEvent.click(screen.getByRole('switch', { name: 'Enable public transparency page' }));
    expect(screen.getByRole('button', { name: 'Save Settings' })).toBeDisabled();
    expect(
      screen.getByText('Check the acknowledgment box before enabling transparency for the first time.'),
    ).toBeInTheDocument();
  });
});

describe('TransparencyPage frame', () => {
  const item = (id: string, label: string) => ({ id, label, href: `/x/${id}`, section: false });

  it('says what is missing and draws no menu without a community', async () => {
    const { TransparencyPage } = await import('../../src/components/settings/transparency-page');
    render(<TransparencyPage />);
    expect(screen.getByText(/Provide a communityId/)).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('marks Transparency current only when the menu lists it', async () => {
    const { TransparencyPage } = await import('../../src/components/settings/transparency-page');
    useTransparencySettingsMock.mockReturnValue(loaded());
    const listed = render(
      <TransparencyPage
        communityId={1}
        subdomain="sunset"
        menu={[{ label: 'Community', items: [item('transparency', 'Transparency')] } as never]}
      />,
    );
    expect(screen.getByRole('link', { name: 'Transparency' })).toHaveAttribute('aria-current', 'page');
    listed.unmount();
    render(
      <TransparencyPage
        communityId={1}
        subdomain="sunset"
        menu={[{ label: 'Community', items: [item('export', 'Data export')] } as never]}
      />,
    );
    expect(document.querySelector('[aria-current="page"]')).toBeNull();
  });
});
