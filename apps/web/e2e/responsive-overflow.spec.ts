/**
 * Responsive overflow probe — nothing may bleed out of its box between 320px and 1920px.
 *
 * Why this exists: the authenticated sidebar is a static flex sibling that PUSHES
 * (`app-shell.tsx`, `hidden md:block`: a 3.5rem rail from 768px, the 14.25rem full
 * sidebar from 1280px when the saved choice is expanded), so the content column is narrower than the viewport by that
 * width, plus 48px of `PageContainer` gutter. But every breakpoint in page content
 * keys off the VIEWPORT. At 768px the rail takes the content box below the viewport
 * just as every `md:` layout switches on, and at 1280px the full sidebar does it
 * where every `xl:` layout does. Three screens shipped
 * visibly broken in that band and no gate could see it: Playwright runs one project
 * (`devices['Desktop Chrome']` = 1280x720 — squarely inside the band) and asserts nothing
 * about layout, jsdom does no layout at all, and the lint guards check colour and
 * structure, never geometry — `guard:responsive-geometry` is the 31st and the only one
 * that goes near layout, and it deliberately asks only one structural question
 * (no raw `<table>`), because a geometry claim belongs in a browser.
 *
 * The check that matters is the second one. A page-level `scrollWidth` assertion alone
 * misses the common case, where an inner box overflows and the excess is clipped by an
 * ancestor's `overflow-hidden` — text simply disappears, with no scrollbar to reveal it.
 */
import { expect, test, type Page } from '@playwright/test';

import { loginAs } from './helpers/dev-login';
import { findOverflows } from './helpers/overflow';
import { findSmallTargets } from './helpers/target-size';

/**
 * 320 is the narrowest phone WCAG 1.4.10 reflows at; 375 and 414 are the two common
 * phone widths; 768 is tablet portrait; 1024 and 1280 are the two cliff edges; 1440 is
 * a large laptop; 1920 is a desktop monitor, where the shell's `max-w-[1600px]` page
 * frame is wider than the content it centres.
 *
 * 320 and 1920 were added 2026-12-01 with the shell rewrite (design spec section 13:
 * no horizontal overflow from 320 to 1920).
 *
 * The floor moved from 768 to 375 on 2026-09-14. The old floor was never a
 * product decision — the touch-target rule (`.claude/rules/design.md`, Component
 * Dimensions) has always required 44px targets *below* 768px, and `/mobile/` covers 16 routes with no equivalent for finance,
 * contracts, violations, esign, compliance or PM portfolio, so a phone user on
 * any of those gets this shell. Below 768 the sidebar is hidden and the drawer
 * is the navigation (`app-shell.tsx`, `hidden md:block`), so at 375 the content column is 343px:
 * viewport minus PageContainer's `px-4` gutter (288px at 320).
 *
 * Both new widths were measured offline before being added here, against the
 * real compiled CSS in the real shell geometry, so this is not a speculative
 * widening: the compliance queue's scroller holds (584px table in a 325px box,
 * zero unscrolled bleeds) and `data-table-types.ts:52-65` records the Documents
 * ladder being tuned at 375px when it was written.
 */
const VIEWPORTS = [320, 375, 414, 768, 1024, 1280, 1440, 1920] as const;

/**
 * A response a block must see before it measures, keyed by block label, for a
 * bleed that only exists once client data has rendered. It waits for the
 * response rather than for the element it renders, so a seed with nothing to
 * show still passes for the right reason instead of timing out.
 */
const SETTLE_ON: Partial<Record<string, string>> = {
  // The Website row's missing-records count (`useNavBadges`).
  dashboard: '/api/v1/pm/site/records-alert',
};

async function expectNoBleed(page: Page, where: string) {
  const pageScroll = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(
    pageScroll.scroll,
    `${where}: the page itself scrolls horizontally (${pageScroll.scroll} > ${pageScroll.client})`,
  ).toBeLessThanOrEqual(pageScroll.client + 1);

  const overflows = await findOverflows(page);
  expect(
    overflows,
    `${where}: content overflows its box with no scroller to reveal it —\n` +
      overflows
        .map((o) => `  ${o.selector}  parent box ends at ${o.box}, element ends at ${o.right} (+${o.over}px)`)
        .join('\n'),
  ).toEqual([]);
}

/**
 * The Settings menu's place: beside the first section from `cq-lg` (960px of the
 * page's own box, which 1440px clears), above it on a phone. A menu that
 * silently collapsed to one column would pass every no-bleed check.
 */
async function expectSettingsMenuPlacement(page: Page, width: number) {
  const menu = await page.locator('main nav[aria-label="Settings"]').boundingBox();
  const section = await page.locator('main section').first().boundingBox();
  expect(menu, `settings @ ${width}px: no Settings menu is drawn`).not.toBeNull();
  expect(section, `settings @ ${width}px: no section is drawn`).not.toBeNull();
  if (!menu || !section) return;
  if (width === 1440) {
    expect(menu.x, 'settings @ 1440px: the menu should sit left of the first section').toBeLessThan(
      section.x,
    );
    const overlap = Math.min(menu.y + menu.height, section.y + section.height) - Math.max(menu.y, section.y);
    expect(overlap, 'settings @ 1440px: the menu and first section should share vertical space').toBeGreaterThan(0);
  } else {
    expect(
      menu.y + menu.height,
      'settings @ 375px: the menu should sit above the first section',
    ).toBeLessThanOrEqual(section.y + 1);
  }
}

test.describe('responsive overflow', () => {
  // A dev server compiles these routes on demand and each block visits one route at
  // six viewports, so the default 30s is not enough on a cold `.next`.
  test.setTimeout(120_000);

  for (const [label, buildPath] of [
    ['compliance', (id: number) => `/communities/${id}/compliance`],
    ['documents', (id: number) => `/communities/${id}/documents`],
    // Added 2026-09-14. Carries the two defects the audit fixed on this route:
    // `FinanceKpiRow`'s four-up grid (was `lg:grid-cols-4`, which widens at the
    // exact pixel the rail costs the column 340px) and `RecentPayments`, whose
    // `overflow-hidden` wrapper clipped 165px of a 490px table at 375px with no
    // scrollbar. Sunset Condos is `professional`, and `condo_718 + professional`
    // resolves `hasFinance: true`, so this surface is not plan-gated for `cam`.
    ['payments', (id: number) => `/communities/${id}/payments`],
    // Added 2026-09-14, second round. Each of the three below was measured
    // bleeding and then fixed in this branch, and each has a distinct cause, so
    // one of them regressing tells you something the others would not.
    //
    // `meetings` is the page this audit found broken at ALL SIX widths, and it
    // needed two fixes: the event pill's `inline-flex` (every width) and the
    // month grid's phone geometry, where seven columns with `gap-2`/`p-2` left
    // each day cell a 15px CONTENT box. `announcements/new` is an implicit grid
    // track sized to a `datetime-local`'s UA intrinsic width — invisible to any
    // text-based guard, because the base grid declares no `grid-cols-*` at all.
    // `settings` is the only one whose bleed lives in a LOADING state
    // (`SupportAccessSettings`'s skeleton), so it is the only block here that
    // can pass vacuously when the fetch resolves before the measurement; that
    // is still worth having, because it cannot pass while the bleed is back.
    //
    // All three avoid record ids on purpose. `/esign/submissions/[id]` bled too
    // and is deliberately NOT here: it needs a seeded submission, and a block
    // that 404s when the seed shifts is worse than no block.
    ['meetings', (id: number) => `/communities/${id}/meetings`],
    ['announcements composer', (id: number) => `/announcements/new?communityId=${id}`],
    ['settings', (id: number) => `/settings?communityId=${id}`],
    // Added 2026-12-08 (batch 8, PR 2). Account, Data export and Transparency moved onto
    // the settings template (a menu column from `cq-lg`, a `max-w-3xl` main column), the
    // same frame as `settings` above; each has its own forms and rows, so each can bleed
    // where `settings` does not. Same persona and pin as `settings`: `cam` on Sunset Condos.
    ['settings account', (id: number) => `/settings/account?communityId=${id}`],
    ['settings export', (id: number) => `/settings/export?communityId=${id}`],
    ['settings transparency', (id: number) => `/settings/transparency?communityId=${id}`],
    // Added 2026-11-11. The first community route here that is not a section
    // page, and the only one whose bleed lived in the SHELL rather than the
    // page: the phone tab row (deleted 2026-12-01; the drawer is the only phone
    // navigation now) had a Website tab past 375px, and its count's
    // `sr-only` sentence (position: absolute) escaped the tab scroller, which
    // was not positioned, widening the page to 447px. The page-level
    // `scrollWidth` assertion is the one that catches it; `findOverflows`
    // cannot, because a 1px `sr-only` box is not what it looks for. The count
    // now draws in the sidebar's Website row, which arrives from the same client
    // query after `main` paints, so this block still waits for that response
    // (see SETTLE_ON): a count that widens a row shows only once it has rendered.
    ['dashboard', (id: number) => `/dashboard?communityId=${id}`],
  ] as const) {
    test(`${label} does not bleed from 320px to 1920px`, async ({ page }) => {
      const settleOn = SETTLE_ON[label];
      // Pinned: an unpinned demo user lands in Palm Shores (Essentials), where several
      // of these surfaces render "Upgrade now" instead of the layout under test.
      const { communityId } = await loginAs(page, 'cam', {
        communitySlug: 'sunset-condos',
        skipPortalNav: true,
      });

      for (const width of VIEWPORTS) {
        await page.setViewportSize({ width, height: 900 });
        // Registered before the navigation, so a fast response cannot be missed.
        const settled = settleOn
          ? page.waitForResponse((response) => response.url().includes(settleOn))
          : null;
        await page.goto(buildPath(communityId), { waitUntil: 'domcontentloaded' });
        // Layout is only meaningful once the client tree has painted; a server-rendered
        // heading appears before hydration by definition (see helpers/hydration.ts).
        await page.locator('main').waitFor({ state: 'visible' });
        await page.evaluate(() => document.fonts.ready);
        if (settled) {
          await settled;
          // One more frame, so React has committed what that response rendered.
          await page.evaluate(
            () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
          );
        }
        await expectNoBleed(page, `${label} @ ${width}px`);
        if (label === 'settings' && (width === 1440 || width === 375)) {
          await expectSettingsMenuPlacement(page, width);
        }
        // WCAG 2.5.8 (AA) floor at phone width. The project's 44px rule is pinned
        // by class tests on the shared primitives (and, for the shell, by shell.spec.ts);
        // this catches anything under 24.
        if (width === 375) {
          const small = await findSmallTargets(page);
          expect(
            small,
            `${label} @ 375px: controls under the 24px AA target size, with no spacing to spare —\n` +
              small.map((t) => `  ${t.selector}  ${t.width}x${t.height}`).join('\n'),
          ).toEqual([]);
        }
      }
    });
  }

  // Added 2026-12-08 (batch 8, PR 3). Roles & access is root-only, so it cannot ride the
  // `cam` loop above (a non-root visit is redirected to the dashboard). Same frame as
  // `settings account` / `settings export`; persona `root_sunset`, pinned to Sunset Condos.
  test('settings roles does not bleed from 320px to 1920px', async ({ page }) => {
    const { communityId } = await loginAs(page, 'root_sunset', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/settings/roles?communityId=${communityId}`, { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      // The roster loads on the client; the rows are what can bleed.
      await page.getByRole('heading', { name: 'Members' }).waitFor({ state: 'visible' });
      await expectNoBleed(page, `settings roles @ ${width}px`);
      if (width === 375) {
        const small = await findSmallTargets(page);
        expect(
          small,
          `settings roles @ 375px: controls under the 24px AA target size, with no spacing to spare —\n` +
            small.map((t) => `  ${t.selector}  ${t.width}x${t.height}`).join('\n'),
        ).toEqual([]);
      }
    }
  });

  // Added 2026-12-10 (batch 9, PR 1). The community picker on the focus template: a centred
  // `max-w-2xl` column of link rows. Persona `owner` belongs to two communities, so the
  // picker renders instead of auto-redirecting.
  test('select community does not bleed from 320px to 1920px', async ({ page }) => {
    await loginAs(page, 'owner', { skipPortalNav: true });

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/select-community', { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole('heading', { name: 'Choose a community' }).waitFor({ state: 'visible' });
      await expectNoBleed(page, `select community @ ${width}px`);
      if (width === 375) {
        const small = await findSmallTargets(page);
        expect(
          small,
          `select community @ 375px: controls under the 24px AA target size, with no spacing to spare —\n` +
            small.map((t) => `  ${t.selector}  ${t.width}x${t.height}`).join('\n'),
        ).toEqual([]);
      }
    }
  });

  // Added 2026-12-10 (batch 9, PR 1). Join a community on the focus template: the search
  // section only (the block does not search). Persona `owner`.
  test('join community does not bleed from 320px to 1920px', async ({ page }) => {
    await loginAs(page, 'owner', { skipPortalNav: true });

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/account/join-community', { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole('heading', { name: 'Join a community' }).waitFor({ state: 'visible' });
      await expectNoBleed(page, `join community @ ${width}px`);
      if (width === 375) {
        const small = await findSmallTargets(page);
        expect(
          small,
          `join community @ 375px: controls under the 24px AA target size, with no spacing to spare —\n` +
            small.map((t) => `  ${t.selector}  ${t.width}x${t.height}`).join('\n'),
        ).toEqual([]);
      }
    }
  });

  // Added 2026-12-10 (batch 9, PR 2). Claim root manager on the focus template. Persona `cam`,
  // pinned to Sunset Condos, which has nothing to claim: the block checks the frame and the
  // empty sentence, not the rows.
  test('claim root manager does not bleed from 320px to 1920px', async ({ page }) => {
    const { communityId } = await loginAs(page, 'cam', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/dashboard/claim-root?communityId=${communityId}`, { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole('heading', { name: 'Claim root manager' }).waitFor({ state: 'visible' });
      await page.getByText('None of your communities is missing a root manager.').waitFor({ state: 'visible' });
      await expectNoBleed(page, `claim root manager @ ${width}px`);
      if (width === 375) {
        const small = await findSmallTargets(page);
        expect(
          small,
          `claim root manager @ 375px: controls under the 24px AA target size, with no spacing to spare —\n` +
            small.map((t) => `  ${t.selector}  ${t.width}x${t.height}`).join('\n'),
        ).toEqual([]);
      }
    }
  });

  // Added 2026-12-10 (batch 10, PR 2). The help center's own frame, outside the app shell:
  // the home page (persona `owner`), a reading-column article with its margin (`owner`) and the
  // statutes index (persona `cam`), all pinned to Sunset Condos.
  test('help home does not bleed from 320px to 1920px', async ({ page }) => {
    const { communityId } = await loginAs(page, 'owner', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/help?communityId=${communityId}`, { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole('heading', { name: 'How can we help?' }).waitFor({ state: 'visible' });
      await expectNoBleed(page, `help home @ ${width}px`);
      if (width === 375) {
        const small = await findSmallTargets(page);
        expect(
          small,
          `help home @ 375px: controls under the 24px AA target size, with no spacing to spare —\n` +
            small.map((t) => `  ${t.selector}  ${t.width}x${t.height}`).join('\n'),
        ).toEqual([]);
      }
    }
  });

  // Added 2026-12-10 (batch 10, PR 3). Manage FAQs on the list template: persona `cam` on Sunset
  // Condos, the manager gate passes and the page seeds its FAQs on first view.
  test('manage FAQs does not bleed from 320px to 1920px', async ({ page }) => {
    const { communityId } = await loginAs(page, 'cam', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/help/manage?communityId=${communityId}`, { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole('heading', { name: 'Manage FAQs' }).waitFor({ state: 'visible' });
      await expectNoBleed(page, `manage FAQs @ ${width}px`);
      if (width === 375) {
        const small = await findSmallTargets(page);
        expect(
          small,
          `manage FAQs @ 375px: controls under the 24px AA target size, with no spacing to spare —\n` +
            small.map((t) => `  ${t.selector}  ${t.width}x${t.height}`).join('\n'),
        ).toEqual([]);
      }
    }
  });

  test('help article does not bleed from 320px to 1920px', async ({ page }) => {
    const { communityId } = await loginAs(page, 'owner', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/help/getting-started/getting-around?communityId=${communityId}`, { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole('heading', { name: 'Get around PropertyPro' }).waitFor({ state: 'visible' });
      await expectNoBleed(page, `help article @ ${width}px`);
      if (width === 375) {
        const small = await findSmallTargets(page);
        expect(
          small,
          `help article @ 375px: controls under the 24px AA target size, with no spacing to spare —\n` +
            small.map((t) => `  ${t.selector}  ${t.width}x${t.height}`).join('\n'),
        ).toEqual([]);
      }
    }
  });

  test('help statutes index does not bleed from 320px to 1920px', async ({ page }) => {
    const { communityId } = await loginAs(page, 'cam', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/help/statutes?communityId=${communityId}`, { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole('heading', { name: 'Statutes & bills' }).waitFor({ state: 'visible' });
      await expectNoBleed(page, `help statutes @ ${width}px`);
      if (width === 375) {
        const small = await findSmallTargets(page);
        expect(
          small,
          `help statutes @ 375px: controls under the 24px AA target size, with no spacing to spare —\n` +
            small.map((t) => `  ${t.selector}  ${t.width}x${t.height}`).join('\n'),
        ).toEqual([]);
      }
    }
  });

  // Billing on the settings template. Persona `root_sunset`, pinned to Sunset Condos, so the
  // plan section and the actions section both draw.
  test('settings billing does not bleed from 320px to 1920px', async ({ page }) => {
    const { communityId } = await loginAs(page, 'root_sunset', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/settings/billing?communityId=${communityId}`, { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole('heading', { name: 'Current plan' }).waitFor({ state: 'visible' });
      await expectNoBleed(page, `settings billing @ ${width}px`);
      if (width === 375) {
        const small = await findSmallTargets(page);
        expect(
          small,
          `settings billing @ 375px: controls under the 24px AA target size, with no spacing to spare —\n` +
            small.map((t) => `  ${t.selector}  ${t.width}x${t.height}`).join('\n'),
        ).toEqual([]);
      }
    }
  });

  // Payments on the settings template. Persona `root_sunset` (root manager, Sunset Condos,
  // a plan with finance), so the page body draws rather than the plan-locked state.
  test('settings payments does not bleed from 320px to 1920px', async ({ page }) => {
    const { communityId } = await loginAs(page, 'root_sunset', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/settings/payments?communityId=${communityId}`, { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole('heading', { name: 'Stripe connection' }).waitFor({ state: 'visible' });
      await expectNoBleed(page, `settings payments @ ${width}px`);
      if (width === 375) {
        const small = await findSmallTargets(page);
        expect(
          small,
          `settings payments @ 375px: controls under the 24px AA target size, with no spacing to spare —\n` +
            small.map((t) => `  ${t.selector}  ${t.width}x${t.height}`).join('\n'),
        ).toEqual([]);
      }
    }
  });

  // Change plan on the form template. Persona `root_sunset` (root manager, Sunset Condos).
  test('settings change plan does not bleed from 320px to 1920px', async ({ page }) => {
    const { communityId } = await loginAs(page, 'root_sunset', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/settings/billing/change-plan?communityId=${communityId}`, {
        waitUntil: 'domcontentloaded',
      });
      await page.locator('main').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole('button', { name: 'Monthly' }).waitFor({ state: 'visible' });
      await expectNoBleed(page, `settings change plan @ ${width}px`);
      if (width === 375) {
        const small = await findSmallTargets(page);
        expect(
          small,
          `settings change plan @ 375px: controls under the 24px AA target size, with no spacing to spare —\n` +
            small.map((t) => `  ${t.selector}  ${t.width}x${t.height}`).join('\n'),
        ).toEqual([]);
      }
    }
  });

  // The Stripe return page on the focus template. Persona `root_sunset`. Without Stripe keys
  // the completion call fails, so it draws the failure state; that is the state photographed.
  test('settings stripe return page does not bleed from 320px to 1920px', async ({ page }) => {
    const { communityId } = await loginAs(page, 'root_sunset', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/settings/payments/connected?communityId=${communityId}`, {
        waitUntil: 'domcontentloaded',
      });
      await page.locator('main').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole('heading', { name: 'Connection failed' }).waitFor({ state: 'visible' });
      await expectNoBleed(page, `settings stripe return @ ${width}px`);
      if (width === 375) {
        const small = await findSmallTargets(page);
        expect(
          small,
          `settings stripe return @ 375px: controls under the 24px AA target size, with no spacing to spare —\n` +
            small.map((t) => `  ${t.selector}  ${t.width}x${t.height}`).join('\n'),
        ).toEqual([]);
      }
    }
  });
});

/**
 * The site-preview iframe must contain the community's site and nothing else.
 *
 * `/pm/site-preview` used to live under `app/(authenticated)/`, whose layout renders
 * `AppShell` unconditionally — so a ~490px iframe contained the entire app (rail, search,
 * breadcrumb trail, billing banners) in mobile-drawer mode. The route now sits in the
 * shell-less `(site-preview)` group. Route groups do not change URLs, so no unit test
 * could have caught either the regression or the fix: asserting the iframe `src` string
 * passes whichever group the route lives in.
 */
test.describe('site preview chrome', () => {
  test.setTimeout(120_000);

  test('/pm/site-preview renders the community site with no app shell', async ({ page }) => {
    const { communityId } = await loginAs(page, 'cam', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });

    await page.goto(`/pm/site-preview?communityId=${communityId}&preview=true`, {
      waitUntil: 'domcontentloaded',
    });
    await page.locator('[data-testid="site-preview-root"]').waitFor({ state: 'visible' });

    // The three shell landmarks, by the attributes their components actually set:
    // sidebar-list.tsx (the sidebar's `<nav>`), app-top-bar.tsx (the bar's `role="search"`)
    // and shell-breadcrumbs.tsx respectively.
    await expect(page.locator('nav[aria-label="Main navigation"]')).toHaveCount(0);
    await expect(page.locator('[role="search"]')).toHaveCount(0);
    await expect(page.locator('nav[aria-label="Breadcrumb"]')).toHaveCount(0);

    // AppShell's `<main id="main-content">` and the public-site layout's own one used to
    // NEST, duplicating the id the root layout's skip link targets. Exactly one now.
    await expect(page.locator('#main-content')).toHaveCount(1);
  });
});
