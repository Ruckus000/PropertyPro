import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import React from 'react';

const {
  useMyRootlessMock,
  useClaimRootMock,
  useDisputeRootClaimMock,
  searchParamsGetMock,
} = vi.hoisted(() => ({
  useMyRootlessMock: vi.fn(),
  useClaimRootMock: vi.fn(),
  useDisputeRootClaimMock: vi.fn(),
  searchParamsGetMock: vi.fn(),
}));

vi.mock('@/hooks/use-claim-root', () => ({
  useMyRootless: useMyRootlessMock,
  useClaimRoot: useClaimRootMock,
  useDisputeRootClaim: useDisputeRootClaimMock,
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => ({ get: searchParamsGetMock }),
}));

import { ClaimRootBanner } from '@/components/dashboard/ClaimRootBanner';
import { ClaimRootClient } from '@/components/dashboard/ClaimRootClient';
import { ApiRequestError } from '@/lib/api/request-json';

function mutationStub(overrides: Record<string, unknown> = {}) {
  return {
    mutate: vi.fn(),
    mutateAsync: vi.fn().mockResolvedValue([]),
    isPending: false,
    isError: false,
    data: undefined,
    error: undefined,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  searchParamsGetMock.mockReturnValue(null);
  useClaimRootMock.mockReturnValue(mutationStub());
  useDisputeRootClaimMock.mockReturnValue(mutationStub({ mutate: vi.fn() }));
});

describe('ClaimRootBanner', () => {
  it('renders for an admin with rootless communities', () => {
    useMyRootlessMock.mockReturnValue({ data: [{ id: 1, name: 'Sunset', slug: 'sunset' }] });
    render(<ClaimRootBanner isAdmin />);
    expect(screen.getByTestId('claim-root-banner')).toBeInTheDocument();
    expect(screen.getByText(/no root manager/i)).toBeInTheDocument();
  });

  it('does not render for a non-admin', () => {
    useMyRootlessMock.mockReturnValue({ data: undefined });
    render(<ClaimRootBanner isAdmin={false} />);
    expect(screen.queryByTestId('claim-root-banner')).not.toBeInTheDocument();
    // resident never fetches: hook called with enabled=false
    expect(useMyRootlessMock).toHaveBeenCalledWith(false);
  });

  it('does not render when there are no rootless communities', () => {
    useMyRootlessMock.mockReturnValue({ data: [] });
    render(<ClaimRootBanner isAdmin />);
    expect(screen.queryByTestId('claim-root-banner')).not.toBeInTheDocument();
  });

  it('dismisses per-session via sessionStorage', () => {
    useMyRootlessMock.mockReturnValue({ data: [{ id: 1, name: 'Sunset', slug: 'sunset' }] });
    render(<ClaimRootBanner isAdmin />);
    fireEvent.click(screen.getByTestId('claim-root-banner-dismiss'));
    expect(sessionStorage.getItem('claim-root-dismissed')).toBe('1');
    expect(screen.queryByTestId('claim-root-banner')).not.toBeInTheDocument();
  });
});

const TWO = [
  { id: 1, name: 'Sunset Condos', slug: 'sunset-condos' },
  { id: 2, name: 'Palm Shores', slug: 'palm-shores' },
];

function loaded(data: unknown, extra: Record<string, unknown> = {}) {
  useMyRootlessMock.mockReturnValue({
    data,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    ...extra,
  });
}

describe('ClaimRootClient — claim list', () => {
  it('draws the page title and the communities section with one row and outline Claim button each', () => {
    loaded(TWO);
    render(<ClaimRootClient />);
    expect(screen.getByRole('heading', { level: 1, name: 'Claim root manager' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Communities without a root manager' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('rootless-community-1')).toHaveTextContent('Sunset Condos');
    expect(screen.getByTestId('rootless-community-1')).toHaveTextContent('sunset-condos');
    expect(screen.getByTestId('claim-1')).toHaveTextContent('Claim');
    expect(screen.getByTestId('claim-2')).toBeEnabled();
    // Each button's accessible name carries its community.
    expect(screen.getByRole('button', { name: 'Claim Sunset Condos' })).toBe(screen.getByTestId('claim-1'));
  });

  it('puts "Claim all" and the note in the section footer', () => {
    loaded(TWO);
    render(<ClaimRootClient />);
    expect(screen.getByTestId('claim-all')).toHaveTextContent('Claim all');
    expect(
      screen.getByText(
        'Claiming makes you the root manager. Other managers of the community will be notified.',
      ),
    ).toBeInTheDocument();
  });

  it('claimed: the row shows "Claimed" and its button is gone', async () => {
    const mutateAsync = vi.fn().mockResolvedValue([{ communityId: 1, claimed: true }]);
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded(TWO);
    render(<ClaimRootClient />);
    fireEvent.click(screen.getByTestId('claim-1'));
    expect(mutateAsync).toHaveBeenCalledWith({ communityId: 1 });
    await waitFor(() =>
      expect(within(screen.getByTestId('rootless-community-1')).getByText('Claimed')).toBeInTheDocument(),
    );
    expect(screen.queryByTestId('claim-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('claim-2')).toBeInTheDocument();
  });

  it('already_claimed: the row shows "Already claimed"', async () => {
    const mutateAsync = vi
      .fn()
      .mockResolvedValue([{ communityId: 1, claimed: false, reason: 'already_claimed' }]);
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded(TWO);
    render(<ClaimRootClient />);
    fireEvent.click(screen.getByTestId('claim-1'));
    await waitFor(() => expect(screen.getByText('Already claimed')).toBeInTheDocument());
    expect(screen.queryByTestId('claim-1')).not.toBeInTheDocument();
  });

  it('any other unclaimed reason: the row shows "Couldn’t claim"', async () => {
    const mutateAsync = vi
      .fn()
      .mockResolvedValue([{ communityId: 1, claimed: false, reason: 'error' }]);
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded(TWO);
    render(<ClaimRootClient />);
    fireEvent.click(screen.getByTestId('claim-1'));
    await waitFor(() => expect(screen.getByText('Couldn’t claim')).toBeInTheDocument());
  });

  it('Claim all records every result and hides the footer button once all rows have one', async () => {
    const mutateAsync = vi.fn().mockResolvedValue([
      { communityId: 1, claimed: true },
      { communityId: 2, claimed: true },
    ]);
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded(TWO);
    render(<ClaimRootClient />);
    fireEvent.click(screen.getByTestId('claim-all'));
    expect(mutateAsync).toHaveBeenCalledWith({ claimAll: true });
    await waitFor(() => expect(screen.getAllByText('Claimed')).toHaveLength(2));
    expect(screen.queryByTestId('claim-all')).not.toBeInTheDocument();
  });

  it('a REJECTED claim shows the server’s words in a danger banner and keeps every Claim button enabled', async () => {
    const mutateAsync = vi
      .fn()
      .mockRejectedValue(new ApiRequestError('You no longer manage this community.', { status: 403 }));
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded(TWO);
    render(<ClaimRootClient />);
    fireEvent.click(screen.getByTestId('claim-1'));
    await waitFor(() =>
      expect(screen.getByText('You no longer manage this community.')).toBeInTheDocument(),
    );
    expect(screen.getByTestId('claim-1')).toBeEnabled();
    expect(screen.getByTestId('claim-2')).toBeEnabled();
    expect(screen.getByTestId('claim-all')).toBeInTheDocument();
  });

  it('a rejected claim with no server words falls back, and the banner clears on the next attempt', async () => {
    const mutateAsync = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce([{ communityId: 1, claimed: true }]);
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded(TWO);
    render(<ClaimRootClient />);
    fireEvent.click(screen.getByTestId('claim-1'));
    await waitFor(() =>
      expect(screen.getByText('We couldn’t claim right now. Please try again.')).toBeInTheDocument(),
    );
    expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('claim-1'));
    await waitFor(() =>
      expect(
        screen.queryByText('We couldn’t claim right now. Please try again.'),
      ).not.toBeInTheDocument(),
    );
  });

  it('empty: says so, with no Claim all', () => {
    loaded([]);
    render(<ClaimRootClient />);
    expect(
      screen.getByText('None of your communities is missing a root manager.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('claim-all')).not.toBeInTheDocument();
  });

  it('loading: skeleton rows inside the section', () => {
    useMyRootlessMock.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    render(<ClaimRootClient />);
    expect(screen.getByTestId('claim-root-loading')).toBeInTheDocument();
    expect(screen.queryByText('None of your communities is missing a root manager.')).not.toBeInTheDocument();
  });

  it('a failed load is a SectionError, never the empty sentence, and Retry calls refetch', () => {
    const refetch = vi.fn();
    useMyRootlessMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new ApiRequestError('Server is having trouble.', { status: 500 }),
      refetch,
    });
    render(<ClaimRootClient />);
    expect(screen.getByRole('alert')).toHaveTextContent('Server is having trouble.');
    expect(screen.queryByText('None of your communities is missing a root manager.')).not.toBeInTheDocument();
    expect(screen.queryByTestId('claim-all')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});

describe('ClaimRootClient — results stay, retry, announcements, focus', () => {
  it('a claimed row stays on screen after the refetched list drops it, and the empty sentence does not show', async () => {
    const mutateAsync = vi.fn().mockImplementation(async () => {
      // The hook awaits the refetch before mutateAsync resolves: the list is already empty.
      loaded([]);
      return [{ communityId: 1, claimed: true }];
    });
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded([TWO[0]]);
    render(<ClaimRootClient />);
    fireEvent.click(screen.getByTestId('claim-1'));
    await waitFor(() => expect(screen.getByText('Claimed')).toBeInTheDocument());
    expect(screen.getByTestId('rootless-community-1')).toHaveTextContent('Sunset Condos');
    expect(screen.queryByText('None of your communities is missing a root manager.')).not.toBeInTheDocument();
    expect(screen.queryByTestId('claim-all')).not.toBeInTheDocument();
  });

  it('a "Couldn’t claim" row can be retried, and Claim all stays available', async () => {
    const mutateAsync = vi
      .fn()
      .mockResolvedValueOnce([{ communityId: 1, claimed: false, reason: 'error' }])
      .mockResolvedValueOnce([{ communityId: 1, claimed: true }]);
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded([TWO[0]]);
    render(<ClaimRootClient />);
    fireEvent.click(screen.getByTestId('claim-1'));
    await waitFor(() => expect(screen.getByText('Couldn’t claim')).toBeInTheDocument());
    expect(screen.getByTestId('claim-1')).toBeEnabled();
    expect(screen.getByTestId('claim-all')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('claim-1'));
    await waitFor(() => expect(screen.getByText('Claimed')).toBeInTheDocument());
    expect(screen.queryByTestId('claim-1')).not.toBeInTheDocument();
    expect(mutateAsync).toHaveBeenCalledTimes(2);
  });

  it('announces a claim in an always-mounted polite region', async () => {
    const mutateAsync = vi.fn().mockResolvedValue([{ communityId: 1, claimed: true }]);
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded(TWO);
    render(<ClaimRootClient />);
    const region = screen
      .getAllByRole('status')
      .find((r) => r.className.includes('sr-only'))!;
    expect(region).toBeInTheDocument();
    expect(region).toHaveTextContent('');
    fireEvent.click(screen.getByTestId('claim-1'));
    await waitFor(() => expect(region).toHaveTextContent('Sunset Condos: Claimed'));
  });

  it('Claim all announces a count sentence', async () => {
    const mutateAsync = vi.fn().mockResolvedValue([
      { communityId: 1, claimed: true },
      { communityId: 2, claimed: false, reason: 'error' },
    ]);
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded(TWO);
    render(<ClaimRootClient />);
    fireEvent.click(screen.getByTestId('claim-all'));
    await waitFor(() =>
      expect(screen.getByText('1 claimed, 1 couldn’t be claimed')).toBeInTheDocument(),
    );
  });

  it('moves focus to the next row’s Claim button after a claim', async () => {
    const mutateAsync = vi.fn().mockResolvedValue([{ communityId: 1, claimed: true }]);
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded(TWO);
    render(<ClaimRootClient />);
    fireEvent.click(screen.getByTestId('claim-1'));
    await waitFor(() => expect(screen.getByTestId('claim-2')).toHaveFocus());
  });

  it('moves focus to the section heading when no Claim button remains', async () => {
    const mutateAsync = vi.fn().mockResolvedValue([{ communityId: 1, claimed: true }]);
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded([TWO[0]]);
    render(<ClaimRootClient />);
    fireEvent.click(screen.getByTestId('claim-1'));
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Communities without a root manager' })).toHaveFocus(),
    );
  });

  it('shows busy on the clicked row only; every other button is disabled', () => {
    let resolve!: (v: ClaimResultLike[]) => void;
    const mutateAsync = vi.fn().mockReturnValue(new Promise<ClaimResultLike[]>((r) => (resolve = r)));
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded(TWO);
    render(<ClaimRootClient />);
    fireEvent.click(screen.getByTestId('claim-1'));
    expect(screen.getByTestId('claim-1')).toHaveAttribute('data-loading', 'true');
    expect(screen.getByTestId('claim-2')).toBeDisabled();
    expect(screen.getByTestId('claim-2')).toHaveAttribute('data-loading', 'false');
    expect(screen.getByTestId('claim-all')).toBeDisabled();
    expect(screen.getByTestId('claim-all')).toHaveAttribute('data-loading', 'false');
    resolve([{ communityId: 1, claimed: true }]);
  });

  it('Claim all shows busy on itself only', () => {
    const mutateAsync = vi.fn().mockReturnValue(new Promise(() => {}));
    useClaimRootMock.mockReturnValue(mutationStub({ mutateAsync }));
    loaded(TWO);
    render(<ClaimRootClient />);
    fireEvent.click(screen.getByTestId('claim-all'));
    expect(screen.getByTestId('claim-all')).toHaveAttribute('data-loading', 'true');
    expect(screen.getByTestId('claim-1')).toHaveAttribute('data-loading', 'false');
    expect(screen.getByTestId('claim-1')).toBeDisabled();
  });
});

type ClaimResultLike = { communityId: number; claimed: boolean; reason?: 'already_claimed' | 'error' };

describe('ClaimRootClient — dispute section', () => {
  it('does NOT render the dispute section without ?dispute=', () => {
    searchParamsGetMock.mockReturnValue(null);
    loaded([]);
    render(<ClaimRootClient />);
    expect(screen.queryByTestId('dispute-card')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Dispute this claim' })).not.toBeInTheDocument();
  });

  it('with ?dispute=<id> the section comes first, names the community, and confirming calls mutate', () => {
    searchParamsGetMock.mockReturnValue('42');
    const mutate = vi.fn();
    useDisputeRootClaimMock.mockReturnValue(mutationStub({ mutate }));
    loaded([{ id: 42, name: 'Disputed Towers', slug: 'disputed' }]);
    render(<ClaimRootClient />);
    const card = screen.getByTestId('dispute-card');
    expect(within(card).getByRole('heading', { name: 'Dispute this claim' })).toBeInTheDocument();
    expect(within(card).getByText(/Disputed Towers/)).toBeInTheDocument();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toBe('Dispute this claim');
    expect(headings).toContain('Communities without a root manager');
    fireEvent.click(screen.getByTestId('dispute-confirm'));
    expect(mutate).toHaveBeenCalledWith({ communityId: 42 });
  });

  it('keeps an empty status region mounted before any result, then fills it and moves focus there', () => {
    searchParamsGetMock.mockReturnValue('42');
    let state = mutationStub();
    useDisputeRootClaimMock.mockImplementation(() => state);
    loaded([]);
    const { rerender } = render(<ClaimRootClient />);
    const status = within(screen.getByTestId('dispute-card')).getByRole('status');
    expect(status).toBeEmptyDOMElement();
    state = mutationStub({ data: { disputed: true, alreadyOpen: false } });
    rerender(<ClaimRootClient />);
    expect(within(screen.getByTestId('dispute-card')).getByRole('status')).toBe(status);
    expect(status).toHaveTextContent('Dispute opened');
    expect(status).toHaveFocus();
  });

  it('an invalid ?dispute= draws no section', () => {
    searchParamsGetMock.mockReturnValue('abc');
    loaded([]);
    render(<ClaimRootClient />);
    expect(screen.queryByTestId('dispute-card')).not.toBeInTheDocument();
  });

  it.each([
    [{ disputed: true, alreadyOpen: false }, 'Dispute opened', /sent it to the platform team/i],
    [{ disputed: true, alreadyOpen: true }, 'Dispute already open', /already open/i],
    [{ disputed: false, reason: 'no_current_root' }, 'Nothing to dispute', /nothing to dispute/i],
  ])('outcome %j shows %s in a status region and replaces the button', (data, word, sentence) => {
    searchParamsGetMock.mockReturnValue('42');
    useDisputeRootClaimMock.mockReturnValue(mutationStub({ data }));
    loaded([]);
    render(<ClaimRootClient />);
    const status = within(screen.getByTestId('dispute-card')).getByRole('status');
    expect(within(status).getByText(word)).toBeInTheDocument();
    expect(status).toHaveTextContent(sentence);
    expect(screen.queryByTestId('dispute-confirm')).not.toBeInTheDocument();
  });

  it('a rejected dispute shows the server’s words and keeps the button', () => {
    searchParamsGetMock.mockReturnValue('42');
    useDisputeRootClaimMock.mockReturnValue(
      mutationStub({
        isError: true,
        error: new ApiRequestError('Disputes are closed for this community.', { status: 409 }),
      }),
    );
    loaded([]);
    render(<ClaimRootClient />);
    expect(screen.getByText('Disputes are closed for this community.')).toBeInTheDocument();
    expect(screen.getByTestId('dispute-confirm')).toBeEnabled();
  });

  it('a rejected dispute with no server words falls back', () => {
    searchParamsGetMock.mockReturnValue('42');
    useDisputeRootClaimMock.mockReturnValue(
      mutationStub({ isError: true, error: new TypeError('Failed to fetch') }),
    );
    loaded([]);
    render(<ClaimRootClient />);
    expect(
      screen.getByText('We couldn’t open the dispute. Please try again.'),
    ).toBeInTheDocument();
  });
});
