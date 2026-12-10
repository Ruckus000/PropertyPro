import type { PropsWithChildren } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WelcomeScreen } from '../../../src/components/onboarding/welcome-screen';

const { mockPush } = vi.hoisted(() => ({ mockPush: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }));

// WelcomeScreen now sources its checklist bootstrap from the
// use-onboarding-checklist TanStack mutation hook, so it must render inside
// a QueryClientProvider.
function Wrapper({ children }: PropsWithChildren) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

const baseProps = {
  firstName: 'Alex',
  role: 'resident',
  designation: null as 'board_president' | 'board_member' | null,
  isUnitOwner: true,
  communityId: 42,
  community: {
    name: 'Sunset Condos',
    city: 'Miami', state: 'FL', communityType: 'condo_718' as const,
  },
  timeZone: 'America/New_York',
  announcement: null as { id: number; title: string; publishedAt: string } | null,
  compliance: { score: 0, totalItems: 0, satisfiedItems: 0 },
  unit: null as { unitNumber: string; building: string | null; floor: number | null } | null,
  canReadCompliance: true,
  logoUrl: null as string | null,
  checklistDisplayItems: [] as Array<{ key: string; displayText: string }>,
};

describe('WelcomeScreen — role display', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn(() => Promise.resolve(new Response(null))) as unknown as typeof fetch;
  });

  function renderScreen(overrides: Partial<typeof baseProps>) {
    render(
      <Wrapper>
        <WelcomeScreen {...baseProps} {...overrides} />
      </Wrapper>,
    );
  }

  it('board_president designation → "Board President" greeting + board cards', () => {
    renderScreen({ role: 'manager', designation: 'board_president', isUnitOwner: false });
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome, Alex' })).toBeInTheDocument();
    expect(screen.getByText(/Board President at Sunset Condos/)).toBeInTheDocument();
    expect(screen.getByText(/Here is a snapshot to get you started\./)).toBeInTheDocument();
  });

  it('board_member designation → "Board Member" greeting', () => {
    renderScreen({ role: 'manager', designation: 'board_member', isUnitOwner: false });
    expect(screen.getByText(/Board Member at Sunset Condos/)).toBeInTheDocument();
  });

  it('manager-tier (no designation) → "Property Manager" greeting + overview subtext', () => {
    renderScreen({ role: 'property_manager', designation: null, isUnitOwner: false });
    expect(screen.getByText(/Property Manager at Sunset Condos/)).toBeInTheDocument();
    expect(screen.getByText(/Here is an overview of the community\./)).toBeInTheDocument();
  });

  it('resident unit owner → "Owner" greeting', () => {
    renderScreen({ role: 'resident', designation: null, isUnitOwner: true });
    expect(screen.getByText(/Owner at Sunset Condos/)).toBeInTheDocument();
    expect(screen.getByText(/Here is what is happening in your community\./)).toBeInTheDocument();
  });

  it('resident non-owner → "Tenant" greeting', () => {
    renderScreen({ role: 'resident', designation: null, isUnitOwner: false });
    expect(screen.getByText(/Tenant at Sunset Condos/)).toBeInTheDocument();
    expect(screen.getByText(/Here are some helpful resources for living here\./)).toBeInTheDocument();
  });
});

describe('WelcomeScreen — dashboard CTA', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn(() => Promise.resolve(new Response(null))) as unknown as typeof fetch;
  });

  it('navigates to the community-scoped dashboard', async () => {
    render(
      <Wrapper>
        <WelcomeScreen {...baseProps} />
      </Wrapper>,
    );
    fireEvent.click(screen.getByRole('button', { name: /go to your dashboard/i }));
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith('/dashboard?communityId=42'),
    );
  });

  it('still navigates when the checklist bootstrap POST fails', async () => {
    global.fetch = vi.fn(() =>
      Promise.reject(new Error('network')),
    ) as unknown as typeof fetch;
    render(
      <Wrapper>
        <WelcomeScreen {...baseProps} />
      </Wrapper>,
    );
    fireEvent.click(screen.getByRole('button', { name: /go to your dashboard/i }));
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith('/dashboard?communityId=42'),
    );
  });
});

const ANNOUNCEMENT = { id: 7, title: 'Pool closed Friday', publishedAt: '2026-12-10T15:00:00.000Z' };
const SCORE = { score: 72, totalItems: 25, satisfiedItems: 18 };

function renderScreen(overrides: Partial<typeof baseProps>) {
  global.fetch = vi.fn(() => Promise.resolve(new Response(null))) as unknown as typeof fetch;
  return render(
    <Wrapper>
      <WelcomeScreen {...baseProps} {...overrides} />
    </Wrapper>,
  );
}

describe('WelcomeScreen — your community section', () => {
  it('owner: community, latest announcement and compliance rows', () => {
    renderScreen({ announcement: ANNOUNCEMENT, compliance: SCORE });
    expect(screen.getByRole('heading', { name: 'Your community' })).toBeInTheDocument();
    expect(screen.getByText('Sunset Condos · Condo §718 · Miami, FL')).toBeInTheDocument();
    expect(screen.getByText('Pool closed Friday')).toBeInTheDocument();
    expect(screen.getByText(/Posted Dec 10/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View announcements' }))
      .toHaveAttribute('href', '/announcements?communityId=42');
    expect(screen.getByText('72% · 18 of 25 items satisfied')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review compliance' }))
      .toHaveAttribute('href', '/communities/42/compliance');
  });

  it('owner with no announcement says so', () => {
    renderScreen({});
    expect(screen.getByText('No announcements yet')).toBeInTheDocument();
  });

  it('board member: compliance and announcement, no responsibilities card', () => {
    renderScreen({
      role: 'resident', designation: 'board_member', announcement: ANNOUNCEMENT, compliance: SCORE,
    });
    expect(screen.getByText('72% · 18 of 25 items satisfied')).toBeInTheDocument();
    expect(screen.getByText('Pool closed Friday')).toBeInTheDocument();
    expect(screen.queryByText(/Board responsibilities/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Community')).not.toBeInTheDocument();
  });

  it('manager: compliance and announcement', () => {
    renderScreen({ role: 'property_manager', isUnitOwner: false, announcement: ANNOUNCEMENT, compliance: SCORE });
    expect(screen.getByRole('link', { name: 'Review compliance' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View announcements' })).toBeInTheDocument();
  });

  it('tenant: unit, documents and maintenance, no compliance anywhere', () => {
    const { container } = renderScreen({
      role: 'resident', isUnitOwner: false, canReadCompliance: false,
      unit: { unitNumber: '4B', building: 'C', floor: 3 },
    });
    expect(screen.getByText('Unit 4B · Building C · Floor 3')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse documents' }))
      .toHaveAttribute('href', '/communities/42/documents');
    expect(screen.getByRole('link', { name: 'Submit a request' })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/compliance/i);
  });

  it('tenant with no unit', () => {
    renderScreen({ role: 'resident', isUnitOwner: false, canReadCompliance: false });
    expect(screen.getByText('Your unit will show here once it is assigned')).toBeInTheDocument();
  });

  it('tenant unit drops missing parts', () => {
    renderScreen({
      role: 'resident', isUnitOwner: false, canReadCompliance: false,
      unit: { unitNumber: '4B', building: null, floor: null },
    });
    expect(screen.getByText('Unit 4B')).toBeInTheDocument();
  });
});

describe('WelcomeScreen — compliance row', () => {
  it('is absent when the viewer cannot read compliance', () => {
    const { container } = renderScreen({ canReadCompliance: false, compliance: SCORE });
    expect(container.textContent).not.toMatch(/compliance/i);
    expect(screen.queryByText('Not set up yet')).not.toBeInTheDocument();
  });

  it('says "Not set up yet" with nothing to score', () => {
    renderScreen({});
    expect(screen.getByText('Not set up yet')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Review compliance' })).not.toBeInTheDocument();
  });

  it('uses no judgement words', () => {
    const { container } = renderScreen({ compliance: { score: 95, totalItems: 20, satisfiedItems: 19 } });
    expect(container.textContent).not.toMatch(/Excellent|Good|Critical|Needs attention/);
  });
});

describe('WelcomeScreen — header logo and checklist', () => {
  it('draws the logo as the header icon when there is one', () => {
    const { container } = renderScreen({ logoUrl: 'https://x.test/logo.png' });
    expect(container.querySelector('[data-page-header] img')).toHaveAttribute('src', 'https://x.test/logo.png');
  });

  it('backs the logo with a light box and fits it whole (not cropped on the dark mark)', () => {
    const { container } = renderScreen({ logoUrl: 'https://x.test/logo.png' });
    const img = container.querySelector('[data-page-header] img')!;
    expect(img.className).toContain('object-contain');
    expect(img.className).not.toContain('object-cover');
    expect(img.parentElement!.className).toContain('bg-surface-card');
  });

  it('draws no icon without a logo', () => {
    const { container } = renderScreen({});
    expect(container.querySelector('[data-page-header] img')).toBeNull();
    expect(container.querySelector('[data-page-header] span[aria-hidden]')).toBeNull();
  });

  it('omits the explore section when there are no items', () => {
    renderScreen({});
    expect(screen.queryByRole('heading', { name: 'A few things to explore' })).not.toBeInTheDocument();
  });

  it('lists items once each, with the text visible', () => {
    renderScreen({ checklistDisplayItems: [{ key: 'a', displayText: 'Post a document' }] });
    expect(screen.getByRole('heading', { name: 'A few things to explore' })).toBeInTheDocument();
    expect(screen.getAllByText('Post a document')).toHaveLength(1);
  });

  it('speaks "Not started" beside each item', () => {
    renderScreen({ checklistDisplayItems: [{ key: 'a', displayText: 'Post a document' }] });
    expect(screen.getByText('Not started')).toHaveClass('sr-only');
  });

  it('has exactly one button, the dashboard one', () => {
    renderScreen({ checklistDisplayItems: [{ key: 'a', displayText: 'Post a document' }] });
    const buttons = screen.getAllByRole('button').filter((b) => b.textContent?.trim());
    expect(buttons.map((b) => b.textContent)).toEqual(['Go to your dashboard']);
  });
});

describe('WelcomeScreen — announcement date is drawn in the community zone', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses the community zone, not the browser zone', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
    // 03:00Z on Dec 11 is still Dec 10 in Los Angeles.
    renderScreen({
      announcement: { id: 1, title: 'T', publishedAt: '2026-12-11T03:00:00.000Z' },
      timeZone: 'America/Los_Angeles',
    });
    expect(screen.getByText('Posted Dec 10')).toBeInTheDocument();
  });

  it('adds the year when it is not this year in that zone', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
    renderScreen({
      announcement: { id: 1, title: 'T', publishedAt: '2025-03-04T15:00:00.000Z' },
    });
    expect(screen.getByText('Posted Mar 4, 2025')).toBeInTheDocument();
  });

  it('falls back to the default zone instead of throwing on an invalid zone', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
    // 03:00Z on Dec 11 is Dec 10 in New York, the communities column default.
    renderScreen({
      announcement: { id: 1, title: 'T', publishedAt: '2026-12-11T03:00:00.000Z' },
      timeZone: 'Not/A_Zone',
    });
    expect(screen.getByText('Posted Dec 10')).toBeInTheDocument();
  });
});

describe('WelcomeScreen — the description names the community once', () => {
  it('names the community in "<Role> at <community>." and not again in the role sentence', () => {
    renderScreen({});
    expect(screen.queryByText(/Here (is|are)[^.]*Sunset Condos/)).toBeNull();
    expect(screen.getByText(/at Sunset Condos\./)).toBeInTheDocument();
  });
});
