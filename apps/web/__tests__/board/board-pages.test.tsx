/**
 * The Community Board pages on the page kit: the shared tabs, each tab's own
 * action, the forum's rows, the thread page's single <h1>, and the
 * attorney-review state that production shows on the Elections tab.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const {
  pathnameMock,
  useBoardPollsMock,
  useBoardPollMyVoteMock,
  useBoardForumThreadsMock,
  useBoardForumThreadMock,
  useBoardElectionsMock,
  useBoardElectionReceiptMock,
  detailDialogMock,
} = vi.hoisted(() => ({
  pathnameMock: vi.fn(() => '/communities/42/board/polls'),
  useBoardPollsMock: vi.fn(),
  useBoardPollMyVoteMock: vi.fn(),
  useBoardForumThreadsMock: vi.fn(),
  useBoardForumThreadMock: vi.fn(),
  useBoardElectionsMock: vi.fn(),
  useBoardElectionReceiptMock: vi.fn(),
  detailDialogMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: pathnameMock,
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@/hooks/use-board', () => ({
  useBoardPolls: useBoardPollsMock,
  useBoardPollMyVote: useBoardPollMyVoteMock,
  useBoardForumThreads: useBoardForumThreadsMock,
  useBoardForumThread: useBoardForumThreadMock,
  useBoardElections: useBoardElectionsMock,
  useBoardElectionReceipt: useBoardElectionReceiptMock,
  useSnapshotEligibility: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useCreateForumReply: () => ({ isPending: false, error: null, mutateAsync: vi.fn() }),
  useDeleteForumReply: () => ({ isPending: false, error: null, mutateAsync: vi.fn() }),
  useUpdateForumThread: () => ({ isPending: false, error: null, mutateAsync: vi.fn() }),
}));

vi.mock('@/hooks/use-user-names', () => ({
  useUserNames: () => ({ getName: (id: string) => `User ${id}` }),
}));

// The cards' bodies have their own tests; here they only need to render.
vi.mock('@/components/board/elections/election-detail-dialog', () => ({
  ElectionDetailDialog: (props: { open: boolean; electionId: number | null }) => {
    detailDialogMock(props);
    return props.open ? <div role="dialog">Election detail {props.electionId}</div> : null;
  },
}));
vi.mock('@/components/board/polls/poll-voting-section', () => ({
  PollVotingSection: () => <div>voting</div>,
}));
vi.mock('@/components/board/polls/poll-results-section', () => ({
  PollResultsSection: () => <div>results</div>,
}));

import {
  BoardProvider,
  BoardTabs,
  isBoardTabActive,
} from '../../src/components/board/board-chrome';
import { BoardPollsPanel } from '../../src/components/board/board-polls-panel';
import { BoardForumPanel, threadStatusWord } from '../../src/components/board/board-forum-panel';
import { BoardElectionsPanel } from '../../src/components/board/board-elections-panel';
import { BoardElectionsPending } from '../../src/components/board/board-elections-pending';
import { ForumThreadDetail } from '../../src/components/board/forum/forum-thread-detail';

function onBoard(ui: React.ReactElement, electionsEnabled = true, electionsPendingReview = false) {
  return render(
    <BoardProvider
      communityId={42}
      electionsEnabled={electionsEnabled}
      electionsPendingReview={electionsPendingReview}
    >
      {ui}
    </BoardProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  pathnameMock.mockReturnValue('/communities/42/board/polls');
  useBoardPollMyVoteMock.mockReturnValue({ data: { hasVoted: false }, isLoading: false });
});

describe('BoardTabs', () => {
  it('lists Polls, Forum and Elections when elections are enabled', () => {
    render(<BoardTabs communityId={42} electionsEnabled />);
    const nav = screen.getByRole('navigation', { name: 'Board sections' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual([
      'Polls',
      'Forum',
      'Elections',
    ]);
    expect(within(nav).getByRole('link', { name: 'Elections' })).toHaveAttribute(
      'href',
      '/communities/42/board/elections',
    );
  });

  it('hides Elections while they are not enabled', () => {
    render(<BoardTabs communityId={42} electionsEnabled={false} />);
    expect(screen.queryByRole('link', { name: 'Elections' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Polls' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Forum' })).toBeVisible();
  });

  it('marks only the current tab with aria-current, and keeps Forum current on a thread', () => {
    pathnameMock.mockReturnValue('/communities/42/board/forum/9');
    render(<BoardTabs communityId={42} electionsEnabled />);
    expect(screen.getByRole('link', { name: 'Forum' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Polls' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Elections' })).not.toHaveAttribute('aria-current');
    expect(isBoardTabActive('/communities/42/board/forum/9', '/communities/42/board/forum')).toBe(true);
  });
});

describe('Polls tab', () => {
  const poll = {
    id: 7,
    title: 'Pool hours',
    description: 'Should the pool open at 7?',
    endsAt: null,
    isActive: true,
    pollType: 'single_choice',
    options: ['Yes', 'No'],
  };

  beforeEach(() => {
    useBoardPollsMock.mockReturnValue({ data: [poll], isLoading: false, isError: false, isSuccess: true });
  });

  it('gives a manager the Create Poll action under one Community Board heading', () => {
    onBoard(<BoardPollsPanel communityId={42} isAdmin />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Community Board' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create Poll' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Pool hours' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Polls' })).toHaveAttribute('aria-current', 'page');
  });

  it('gives a resident no Create Poll action', () => {
    onBoard(<BoardPollsPanel communityId={42} isAdmin={false} />);
    expect(screen.queryByRole('button', { name: 'Create Poll' })).not.toBeInTheDocument();
    expect(screen.getByText('Results will appear after you vote or when this poll ends.')).toBeVisible();
  });

  it('offers Create Poll once, in the first-run block, when there are no polls', () => {
    useBoardPollsMock.mockReturnValue({ data: [], isLoading: false, isError: false, isSuccess: true });
    onBoard(<BoardPollsPanel communityId={42} isAdmin />);
    expect(screen.getByText('No active polls yet')).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Create Poll' })).toHaveLength(1);
  });

  it('says the polls could not load, with a retry', () => {
    useBoardPollsMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isSuccess: false,
      error: new Error('Nope'),
      refetch: vi.fn(),
    });
    onBoard(<BoardPollsPanel communityId={42} isAdmin={false} />);
    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load board polls.");
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});

describe('Polls tab, query not yet settled', () => {
  it('shows skeletons for a paused first load that is neither loading nor errored', () => {
    // Offline first load: status 'pending' with fetchStatus 'paused', so isLoading is false.
    useBoardPollsMock.mockReturnValue({
      data: undefined,
      isPending: true,
      isLoading: false,
      isError: false,
      isSuccess: false,
    });
    onBoard(<BoardPollsPanel communityId={42} isAdmin />);
    expect(screen.getByRole('status', { name: 'Loading polls' })).toBeVisible();
    expect(screen.queryByText('No active polls yet')).not.toBeInTheDocument();
  });
});

describe('Header note about elections', () => {
  const emptyPolls = { data: [], isPending: false, isLoading: false, isError: false, isSuccess: true };

  it('says elections follow attorney review only when review is what they wait on', () => {
    useBoardPollsMock.mockReturnValue(emptyPolls);
    onBoard(<BoardPollsPanel communityId={42} isAdmin />, false, true);
    expect(screen.getByText(/Elections appear after attorney review is complete\./)).toBeVisible();
  });

  it('promises nothing where elections will never come (apartment or a plan without voting)', () => {
    useBoardPollsMock.mockReturnValue(emptyPolls);
    onBoard(<BoardPollsPanel communityId={42} isAdmin />, false, false);
    expect(screen.queryByText(/attorney review/)).not.toBeInTheDocument();
  });
});

describe('Elections panel', () => {
  const election = (id: number, status: string) => ({
    id,
    title: `Election ${id}`,
    description: null,
    electionType: 'board',
    status,
    opensAt: '2026-12-12T16:28:39.000Z',
    closesAt: '2026-12-19T16:28:39.000Z',
  });

  beforeEach(() => {
    useBoardElectionReceiptMock.mockReturnValue({ data: { hasVoted: false }, isLoading: false, error: null });
  });

  it('offers Snapshot Eligibility only for a draft the viewer can administer, and View Details opens the dialog', async () => {
    useBoardElectionsMock.mockReturnValue({
      data: [election(1, 'draft'), election(2, 'open')],
      isPending: false,
      isError: false,
    });
    const user = userEvent.setup();
    onBoard(<BoardElectionsPanel communityId={42} isAdmin canAdminister userId="u" />);

    const cards = screen.getAllByRole('button', { expanded: false });
    await user.click(cards[0]!);
    expect(screen.getByRole('button', { name: 'Snapshot Eligibility' })).toBeVisible();
    await user.click(cards[1]!);
    expect(screen.getAllByRole('button', { name: 'Snapshot Eligibility' })).toHaveLength(1);

    await user.click(screen.getAllByRole('button', { name: 'View Details' })[0]!);
    expect(await screen.findByRole('dialog')).toHaveTextContent('Election detail 1');
  });

  it('hides Snapshot Eligibility from a viewer who cannot administer', async () => {
    useBoardElectionsMock.mockReturnValue({ data: [election(1, 'draft')], isPending: false, isError: false });
    const user = userEvent.setup();
    onBoard(<BoardElectionsPanel communityId={42} isAdmin={false} canAdminister={false} userId="u" />);
    await user.click(screen.getByRole('button', { expanded: false }));
    expect(screen.getByRole('button', { name: 'View Details' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Snapshot Eligibility' })).not.toBeInTheDocument();
  });

  it('words Closed and Certified as finished and prints dates without seconds', () => {
    useBoardElectionsMock.mockReturnValue({
      data: [election(1, 'closed'), election(2, 'certified'), election(3, 'canceled')],
      isPending: false,
      isError: false,
    });
    onBoard(<BoardElectionsPanel communityId={42} isAdmin canAdminister userId="u" />);
    expect(screen.getByText('Closed')).toBeVisible();
    expect(screen.getByText('Certified')).toBeVisible();
    // StatusGlyph 'done' colours its wrapper success; 'attention' would be warning.
    expect(screen.getByText('Closed').parentElement).toHaveClass('text-status-success');
    expect(screen.getByText('Certified').parentElement).toHaveClass('text-status-success');
    expect(screen.getByText('Canceled').parentElement).toHaveClass('text-content-tertiary');
    expect(screen.getAllByText(/Opens Dec 1\d, 2026, \d{1,2}:\d{2} (AM|PM) and closes/)[0]).toBeVisible();
    expect(document.body.textContent).not.toMatch(/:39/);
  });
});

describe('Forum tab', () => {
  const threads = [
    {
      id: 11,
      title: 'Parking rules',
      body: 'First line of the post\nsecond line',
      authorUserId: 'a',
      isPinned: true,
      isLocked: false,
      createdAt: '2026-04-10T14:00:00.000Z',
      updatedAt: '2026-04-10T14:00:00.000Z',
    },
    {
      id: 12,
      title: 'Lost cat',
      body: 'Grey tabby',
      authorUserId: 'b',
      isPinned: false,
      isLocked: true,
      createdAt: '2026-04-11T14:00:00.000Z',
      updatedAt: '2026-04-11T14:00:00.000Z',
    },
  ];

  it('lists each thread as a row linking to its own page, with its state in words', () => {
    pathnameMock.mockReturnValue('/communities/42/board/forum');
    useBoardForumThreadsMock.mockReturnValue({ data: threads, isLoading: false, isError: false, isSuccess: true });
    onBoard(<BoardForumPanel communityId={42} />);

    const list = screen.getByRole('list', { name: 'Forum threads' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByRole('link', { name: 'Parking rules' })).toHaveAttribute(
      'href',
      '/communities/42/board/forum/11',
    );
    expect(within(rows[1]!).getByRole('link', { name: 'Lost cat' })).toHaveAttribute(
      'href',
      '/communities/42/board/forum/12',
    );
    expect(within(rows[0]!).getByText('First line of the post')).toBeVisible();
    expect(rows[0]!).toHaveTextContent('Pinned');
    expect(rows[1]!).toHaveTextContent('Locked');
    expect(screen.getAllByRole('button', { name: 'New Thread' })).toHaveLength(1);
  });

  it('shows skeletons for a paused first load', () => {
    useBoardForumThreadsMock.mockReturnValue({
      data: undefined,
      isPending: true,
      isLoading: false,
      isError: false,
      isSuccess: false,
    });
    onBoard(<BoardForumPanel communityId={42} />);
    expect(screen.getByRole('status', { name: 'Loading forum threads' })).toBeVisible();
  });

  it('prints the thread date as a short date', () => {
    useBoardForumThreadsMock.mockReturnValue({ data: threads, isLoading: false, isError: false, isSuccess: true });
    onBoard(<BoardForumPanel communityId={42} />);
    expect(screen.getByText(/Apr 10, 2026/)).toBeVisible();
  });

  it('words a thread that is both pinned and locked', () => {
    expect(threadStatusWord({ isPinned: true, isLocked: true })).toBe('Pinned · Locked');
    expect(threadStatusWord({ isPinned: false, isLocked: false })).toBe('Open');
  });

  it('shows the first-run block with the one New Thread action when empty', () => {
    useBoardForumThreadsMock.mockReturnValue({ data: [], isLoading: false, isError: false, isSuccess: true });
    onBoard(<BoardForumPanel communityId={42} />);
    expect(screen.getByText('Start the board conversation')).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'New Thread' })).toHaveLength(1);
  });
});

describe('Forum thread page', () => {
  it('paints exactly one <h1>, the thread title, and no board tabs', () => {
    useBoardForumThreadMock.mockReturnValue({
      data: {
        thread: {
          id: 10,
          title: 'Landscape plan',
          body: 'Shade trees?',
          authorUserId: 'author-1',
          isPinned: true,
          isLocked: false,
          createdAt: '2026-04-10T14:00:00.000Z',
          updatedAt: '2026-04-10T14:00:00.000Z',
        },
        replies: [],
      },
      isLoading: false,
      error: null,
    });
    render(
      <ForumThreadDetail
        communityId={42}
        threadId={10}
        currentUserId="u"
        isAdmin
        canModerateReplies
      />,
    );
    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('Landscape plan');
    expect(screen.queryByRole('navigation', { name: 'Board sections' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unpin Thread' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Lock Thread' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 2, name: 'Replies' })).toBeVisible();
  });

  it('shows no Pin or Lock controls to a viewer who is not an admin', () => {
    useBoardForumThreadMock.mockReturnValue({
      data: {
        thread: {
          id: 10,
          title: 'Landscape plan',
          body: 'Shade trees?',
          authorUserId: 'author-1',
          isPinned: false,
          isLocked: false,
          createdAt: '2026-04-10T14:00:00.000Z',
          updatedAt: '2026-04-10T14:00:00.000Z',
        },
        replies: [],
      },
      isLoading: false,
      error: null,
    });
    render(
      <ForumThreadDetail
        communityId={42}
        threadId={10}
        currentUserId="u"
        isAdmin={false}
        canModerateReplies={false}
      />,
    );
    expect(screen.queryByRole('button', { name: /Pin Thread|Unpin Thread/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Lock Thread|Unlock Thread/ })).not.toBeInTheDocument();
  });

  it('keeps one <h1> when the thread cannot be found', () => {
    useBoardForumThreadMock.mockReturnValue({ data: undefined, isLoading: false, error: null });
    render(
      <ForumThreadDetail
        communityId={42}
        threadId={10}
        currentUserId="u"
        isAdmin={false}
        canModerateReplies={false}
      />,
    );
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText('Thread not found')).toBeVisible();
  });
});

describe('Elections tab, attorney review incomplete', () => {
  it('explains the gate inside the board frame and links back to the polls', () => {
    pathnameMock.mockReturnValue('/communities/42/board/elections');
    onBoard(<BoardElectionsPending communityId={42} />, false, true);

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Attorney review required before elections' }),
    ).toBeVisible();
    expect(
      screen.getByText(
        'Elections will appear after attorney review is complete. Polls and forum discussions are available now.',
      ),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Go to polls' })).toHaveAttribute(
      'href',
      '/communities/42/board/polls',
    );
    // Elections stays out of the tab strip while it is gated.
    expect(screen.queryByRole('link', { name: 'Elections' })).not.toBeInTheDocument();
  });
});
