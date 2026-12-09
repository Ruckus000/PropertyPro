import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ComplianceDetailPanel } from '../compliance-detail-panel';

// Default mock for useComplianceActivityFeed. Individual tests may override
// `mockActivityReturn` before rendering.
let mockActivityReturn: {
  data: unknown;
  isLoading: boolean;
  error: unknown;
} = {
  data: {
    data: [
      {
        id: 1,
        userId: 'u',
        action: 'link_document',
        resourceType: 'compliance_checklist_item',
        resourceId: '1',
        metadata: null,
        createdAt: '2026-05-26T10:42:00Z',
      },
    ],
    pagination: { nextCursor: null, hasMore: false },
    users: {},
  },
  isLoading: false,
  error: null,
};

vi.mock('@/hooks/use-compliance-activity', () => ({
  useComplianceActivityFeed: () => mockActivityReturn,
}));

const ITEM = {
  id: 1,
  templateKey: '718_insurance',
  title: 'Current insurance declaration',
  category: 'insurance',
  status: 'unsatisfied' as const,
  documentId: null,
  documentPostedAt: null,
  deadline: '2026-06-14T00:00:00.000Z',
  rollingWindow: null,
  isApplicable: true,
};

function withQuery(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  // Reset to default mock before each test
  mockActivityReturn = {
    data: {
      data: [
        {
          id: 1,
          userId: 'u',
          action: 'link_document',
          resourceType: 'compliance_checklist_item',
          resourceId: '1',
          metadata: null,
          createdAt: '2026-05-26T10:42:00Z',
        },
      ],
      pagination: { nextCursor: null, hasMore: false },
      users: {},
    },
    isLoading: false,
    error: null,
  };
});

describe('ComplianceDetailPanel', () => {
  it('renders the selected item title and pills', () => {
    withQuery(
      <ComplianceDetailPanel
        timeZone="America/New_York"
        item={ITEM}
        communityId={1}
        canWrite
        designation={null}
        onUpload={vi.fn()}
        onLink={vi.fn()}
        onView={vi.fn()}
        onMarkApplicable={vi.fn()}
      />,
    );
    expect(screen.getByText('Current insurance declaration')).toBeInTheDocument();
    expect(screen.getByText('Action needed')).toBeInTheDocument();
  });

  it('renders the resolved CTA for unsatisfied + no document + CAM', () => {
    withQuery(
      <ComplianceDetailPanel
        timeZone="America/New_York"
        item={ITEM}
        communityId={1}
        canWrite
        designation={null}
        onUpload={vi.fn()}
        onLink={vi.fn()}
        onView={vi.fn()}
        onMarkApplicable={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /Upload document/i })).toBeInTheDocument();
  });

  it('renders the empty-selection state when item is null', () => {
    withQuery(
      <ComplianceDetailPanel
        timeZone="America/New_York"
        item={null}
        communityId={1}
        canWrite
        designation={null}
        onUpload={vi.fn()}
        onLink={vi.fn()}
        onView={vi.fn()}
        onMarkApplicable={vi.fn()}
      />,
    );
    expect(screen.getByText(/Select a record/i)).toBeInTheDocument();
  });

  it('hides Recent Activity section when the activity hook 403s', () => {
    // Override the mock return value before rendering (no vi.doMock needed —
    // the module-level `mockActivityReturn` variable approach used for
    // compliance-command-center tests works cleanly in this vitest setup).
    mockActivityReturn = {
      data: undefined,
      isLoading: false,
      error: { status: 403, message: 'Forbidden' },
    };
    withQuery(
      <ComplianceDetailPanel
        timeZone="America/New_York"
        item={ITEM}
        communityId={1}
        canWrite
        designation={null}
        onUpload={vi.fn()}
        onLink={vi.fn()}
        onView={vi.fn()}
        onMarkApplicable={vi.fn()}
      />,
    );
    expect(screen.queryByText(/Recent activity/i)).not.toBeInTheDocument();
  });

  it('renders hidden-by-filter notice with Clear filter button when isSelectedHidden=true', () => {
    withQuery(
      <ComplianceDetailPanel
        timeZone="America/New_York"
        item={ITEM}
        communityId={1}
        canWrite
        designation={null}
        onUpload={vi.fn()}
        onLink={vi.fn()}
        onView={vi.fn()}
        onMarkApplicable={vi.fn()}
        isSelectedHidden={true}
        onClearFilter={vi.fn()}
      />,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Selected record is hidden by the current filter/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Clear filter/i })).toBeInTheDocument();
  });

  it('calls onClearFilter when the Clear filter button is clicked', () => {
    const onClearFilter = vi.fn();
    withQuery(
      <ComplianceDetailPanel
        timeZone="America/New_York"
        item={ITEM}
        communityId={1}
        canWrite
        designation={null}
        onUpload={vi.fn()}
        onLink={vi.fn()}
        onView={vi.fn()}
        onMarkApplicable={vi.fn()}
        isSelectedHidden={true}
        onClearFilter={onClearFilter}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Clear filter/i }));
    expect(onClearFilter).toHaveBeenCalledOnce();
  });

  // H-4: a meeting-notice row scored from meetings shows the meetings that
  // decided it, not the document checks that did not.
  it('shows the per-meeting notice result instead of the document checks', () => {
    withQuery(
      <ComplianceDetailPanel
        timeZone="America/New_York"
        item={{
          ...ITEM,
          templateKey: '718_meeting_notices',
          title: 'Meeting Notices and Agendas',
          status: 'overdue' as const,
          meetingNotices: {
            windowMonths: 12,
            dueCount: 2,
            onTimeCount: 1,
            missed: [
              {
                meetingId: 8,
                title: 'sunset-condos Annual Owners Meeting',
                startsAt: '2026-12-01T23:00:00.000Z',
                postBy: '2026-11-17T23:00:00.000Z',
                noticePostedAt: null,
                noticeMissed: true,
                lateDocumentCount: 0,
                lastLateDocumentAt: null,
              },
            ],
            nextDue: null,
          },
        }}
        communityId={7}
        canWrite
        designation={null}
        onUpload={vi.fn()}
        onLink={vi.fn()}
        onView={vi.fn()}
        onMarkApplicable={vi.fn()}
      />,
    );
    expect(screen.getByText('Notices on time: 1 of 2')).toBeInTheDocument();
    expect(screen.getByText('Annual Owners Meeting')).toBeInTheDocument();
    expect(screen.getByText(/not recorded/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Record notices in Meetings' })).toHaveAttribute(
      'href',
      '/communities/7/meetings',
    );
    expect(screen.queryByText('Document on file')).toBeNull();
  });

  // A meeting whose notice was on time but whose documents went up inside the
  // 7 days before it names the documents, not the notice.
  it('names late documents as the miss when the notice itself was on time', () => {
    withQuery(
      <ComplianceDetailPanel
        timeZone="America/New_York"
        item={{
          ...ITEM,
          templateKey: '718_meeting_notices',
          title: 'Meeting Notices and Agendas',
          status: 'overdue' as const,
          meetingNotices: {
            windowMonths: 12,
            dueCount: 1,
            onTimeCount: 0,
            missed: [
              {
                meetingId: 8,
                title: 'sunset-condos Annual Owners Meeting',
                startsAt: '2026-12-01T23:00:00.000Z',
                postBy: '2026-11-24T23:00:00.000Z',
                noticePostedAt: '2026-11-10T15:00:00.000Z',
                noticeMissed: false,
                lateDocumentCount: 2,
                lastLateDocumentAt: '2026-11-27T15:00:00.000Z',
              },
            ],
            nextDue: null,
          },
        }}
        communityId={7}
        canWrite
        designation={null}
        onUpload={vi.fn()}
        onLink={vi.fn()}
        onView={vi.fn()}
        onMarkApplicable={vi.fn()}
      />,
    );
    expect(screen.getByText(/documents due .*, 2 documents attached later/)).toBeInTheDocument();
    expect(screen.queryByText(/notice due/)).toBeNull();
  });
});

describe('ComplianceDetailPanel — the full time-left chip from the record clock', () => {
  const withClock = (over: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    ...ITEM, ...extra,
    clock: { state: 'open', deadline: null, postedAt: null, basis: 'statute', ...over },
  }) as unknown as React.ComponentProps<typeof ComplianceDetailPanel>['item'];
  const panel = (item: React.ComponentProps<typeof ComplianceDetailPanel>['item'], timeZone = "America/New_York") =>
    withQuery(
      <ComplianceDetailPanel item={item} communityId={1} canWrite timeZone={timeZone}
        onUpload={vi.fn()} onLink={vi.fn()} onView={vi.fn()} onMarkApplicable={vi.fn()} />,
    );

  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-03T12:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); });

  it('says how late a late-posted record was, whatever its status', () => {
    panel(withClock({ state: 'met_late', deadline: '2026-12-01T00:00:00.000Z', postedAt: '2026-12-04T00:00:00.000Z' }, { status: 'overdue' }));
    expect(screen.getByText('Posted 3 days late')).toBeInTheDocument();
  });

  it('reads the same later, because the clock and not the instant decides', () => {
    const late = withClock({ state: 'met_late', deadline: '2026-12-01T00:00:00.000Z', postedAt: '2026-12-04T00:00:00.000Z' }, { status: 'overdue' });
    const { unmount } = panel(late);
    expect(screen.getByText('Posted 3 days late')).toBeInTheDocument();
    unmount();
    vi.setSystemTime(new Date('2027-01-02T12:00:00Z'));
    panel(late);
    expect(screen.getByText('Posted 3 days late')).toBeInTheDocument();
  });

  it('prints the full stamp in the community zone with its basis', () => {
    // Los Angeles, because 06:00Z is Dec 4 in UTC and New York alike: only a west-coast
    // zone separates the community's day from the machine's.
    const { container } = panel(withClock({ state: 'open', deadline: '2026-12-04T06:00:00.000Z', basis: 'product_default' }), 'America/Los_Angeles');
    expect(screen.getByText(/Dec 3, 2026 · 10:00 PM/)).toBeInTheDocument();
    const chip = container.querySelector('[data-basis="product_default"]');
    expect(chip).not.toBeNull();
    expect(chip).not.toHaveTextContent(/statute|§/i);
  });
});
