// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { TransparencyPage } from '@/components/transparency/transparency-page';
import { TransparencyDisabledEmptyState } from '@/components/transparency/transparency-disabled-empty-state';
import type { TransparencyPageData } from '@/lib/services/transparency-service';

const data = {
  community: { id: 1, slug: 's', name: 'Sunset Condos', communityType: 'condo_718', city: 'Miami', state: 'FL', timezone: 'America/New_York' },
  documents: [
    {
      category: 'governing_docs',
      label: 'Governing Documents',
      items: [
        { templateKey: 'a', title: 'Bylaws', statuteReference: '718.111', status: 'posted', postedAt: '2026-01-02T00:00:00Z' },
        { templateKey: 'b', title: 'Budget', statuteReference: '718.112', status: 'not_posted', postedAt: null },
      ],
    },
  ],
  meetingNotices: {
    meetings: [
      { id: 1, title: 'Board', meetingType: 'board', startsAt: '2026-02-01T15:00:00Z', noticePostedAt: null, leadTimeHours: null, requiredLeadTimeHours: 48, metRequirement: false },
    ],
  },
  minutesAvailability: {
    monthsWithMinutes: 1,
    months: [
      { month: '2026-01', label: 'Jan 2026', status: 'minutes_posted' },
      { month: '2026-02', label: 'Feb 2026', status: 'minutes_missing' },
    ],
  },
  portalStatus: { passwordProtected: true, individualCredentials: false },
  metadata: { generatedAt: '2026-11-23T12:00:00.000Z' },
} as unknown as TransparencyPageData;

describe('TransparencyPage on the bare frame', () => {
  it('names the community in the bar and the page in the h1', () => {
    const { container } = render(<TransparencyPage data={data} logoUrl="https://x.test/l.png" />);
    expect(screen.getByText('Sunset Condos')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sunset Condos' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Compliance transparency' })).toBeInTheDocument();
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://x.test/l.png');
    expect(container.querySelectorAll('main')).toHaveLength(1);
  });

  it('has no link-colour eyebrow', () => {
    const { container } = render(<TransparencyPage data={data} />);
    // Footer links are real links and may use link colour; nothing else may.
    expect(container.querySelector(':not(a).text-content-link')).toBeNull();
  });

  it('draws sections, never a card inside a card', () => {
    const { container } = render(<TransparencyPage data={data} />);
    expect(container.querySelectorAll('section').length).toBeGreaterThanOrEqual(5);
    for (const el of container.querySelectorAll('.rounded-md')) {
      expect(el.parentElement?.closest('.rounded-md')).toBeNull();
    }
  });

  it('shows a glyph and a word for each state', () => {
    render(<TransparencyPage data={data} />);
    const docs = screen.getByRole('region', { name: 'Document Posting Status' });
    expect(within(docs).getByText('Posted')).toBeInTheDocument();
    expect(within(docs).getByText('Not yet posted')).toBeInTheDocument();
    expect(docs.querySelectorAll('svg[aria-hidden="true"]').length).toBeGreaterThanOrEqual(2);
    const meetings = screen.getByRole('region', { name: 'Meeting Compliance Records' });
    expect(within(meetings).getAllByText('Requirement missed').length).toBeGreaterThan(0);
    const minutes = screen.getByRole('region', { name: 'Minutes Tracking' });
    expect(within(minutes).getByText('Missing')).toBeInTheDocument();
    const access = screen.getByRole('region', { name: 'Access Controls' });
    expect(within(access).getByText('Active')).toBeInTheDocument();
    expect(within(access).getByText('Not available')).toBeInTheDocument();
  });
});

describe('TransparencyDisabledEmptyState', () => {
  it('renders in the frame with the community name', () => {
    const { container } = render(<TransparencyDisabledEmptyState communityName="Sunset Condos" />);
    expect(screen.getByText('Sunset Condos')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(container.querySelector('.text-content-link')).toBeNull();
  });
});
