/**
 * Portfolio Communities draws a community's status the way every moved page
 * does: a `StatusGlyph` with its word, from the page's one status map (`TONE`
 * in CommunityStatus.tsx). It used to be a bare coloured dot.
 *
 * The glyph kinds follow DESIGN.md: Needs attention is `attention`, On track is
 * `done`, Not tracked is `not-started`. The chooser's panel and the group count
 * take the same colour as the glyph, so one row does not say amber and red.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { StatusLabel, StatusLine, StatusPanel, statusCountClass } from '@/components/pm/communities/CommunityStatus';
import type { PortfolioCommunity } from '@/hooks/use-portfolio-dashboard';

afterEach(cleanup);

const COMMUNITY: PortfolioCommunity = {
  communityId: 1,
  communityName: 'Sunset Condos',
  communityType: 'condo_718',
  totalUnits: 40,
  residentCount: 60,
  occupancyRate: null,
  occupiedUnits: null,
  openMaintenanceRequests: 2,
  complianceScore: 80,
  outstandingBalance: 0,
  expiringLeases: 0,
  siteOnboardingCompletedAt: null,
  sitePublishedAt: null,
  hasUnpublishedSiteDrafts: false,
  slug: 'sunset-condos',
  pastDeadlineCount: 3,
  overdueDuesCents: 0,
  status: 'needs_attention',
  brandColor: null,
};

// What StatusGlyph draws for each kind (packages/ui status-glyph.tsx).
const CASES = [
  { status: 'needs_attention', word: 'Needs attention', color: 'text-status-warning', mark: 'M8 4.75v4' },
  { status: 'on_track', word: 'On track', color: 'text-status-success', mark: 'M5.25 8.25l1.9 1.9 3.6-3.9' },
  { status: 'not_tracked', word: 'Not tracked', color: 'text-content-tertiary', mark: null },
] as const;

function glyphIn(container: HTMLElement) {
  const svg = container.querySelector('svg[aria-hidden="true"]');
  expect(svg, 'a glyph is drawn').not.toBeNull();
  return { svg: svg!, wrapper: svg!.parentElement! };
}

describe('Portfolio Communities status is a StatusGlyph with its word', () => {
  for (const c of CASES) {
    it(`${c.status}: the table cell and the status line draw the ${c.word} glyph and its word, and no dot`, () => {
      for (const ui of [
        <StatusLabel key="label" status={c.status} />,
        <StatusLine key="line" community={{ ...COMMUNITY, status: c.status }} />,
      ]) {
        const { container } = render(ui);
        const { svg, wrapper } = glyphIn(container);
        expect(wrapper.className).toContain(c.color);
        expect(wrapper.textContent).toContain(c.word);
        if (c.mark) expect(svg.querySelector(`path[d="${c.mark}"]`)).not.toBeNull();
        else expect(svg.querySelector('circle[stroke-dasharray]')).not.toBeNull();
        // The old mark: a 6px round dot beside the word.
        expect(container.querySelector('.rounded-full')).toBeNull();
        cleanup();
      }
    });
  }

  it('the status line keeps what was measured after the word', () => {
    const { container } = render(<StatusLine community={COMMUNITY} />);
    expect(container.textContent).toMatch(/^Needs attention · 3 /);
  });

  it('the chooser panel and the group count wear the glyph colour, so a row never says two colours', () => {
    const { container } = render(<StatusPanel community={COMMUNITY} />);
    expect(container.querySelector('p')!.className).toContain('text-status-warning');
    expect(statusCountClass('needs_attention')).toContain('text-status-warning');
    expect(statusCountClass('on_track')).toContain('text-status-success');
  });
});
