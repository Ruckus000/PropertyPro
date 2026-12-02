/**
 * The shell: sidebar, rail, drawer and top bar, measured in a browser.
 *
 * jsdom does no layout, so none of these claims can be proven by a unit test. They
 * are the ones section 13 of the shell design (docs/superpowers/specs/2026-11-30-shell-design.md)
 * assigns to a browser: the saved choice does not change width after first paint,
 * the selected item is always inside the list, the drawer works by keyboard, the
 * side panel stays beside the content, and a phone user can hit every control.
 *
 * Numbers are asserted as RELATIONS (a width is `N rem` of whatever the root
 * font size is at that viewport), with a 1px tolerance, because the signed-in app
 * scales its root with the screen (`:root:has([data-app-shell])`: 16px to 1024,
 * 17.23px at 1280, 18px at 1440).
 *
 * Every block that signs in picks a role by what it needs and spends the sandbox's
 * read budget (about 100 a minute per user) on as few page loads as it can.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

import { formatTimeLeft } from '../../../packages/shared/src/compliance/time-left';
import { loginAs } from './helpers/dev-login';
import { clickWhenHydrated, waitForHydrated } from './helpers/hydration';

const NAV = 'nav[aria-label="Main navigation"]';
const COOKIE = 'pp_nav';

const navCookie = (expanded: boolean) =>
  encodeURIComponent(JSON.stringify({ expanded, closed: [] }));

/** The desktop sidebar (the drawer's own instance has `data-form="drawer"`). */
const desktopSidebar = (page: Page) => page.locator('[data-app-shell] [data-form="auto"]');

async function rootFontSize(page: Page): Promise<number> {
  return page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
}

async function sidebarWidth(page: Page): Promise<number> {
  return desktopSidebar(page).evaluate((el) => el.getBoundingClientRect().width);
}

/** Two frames, so React has committed what the last event rendered. */
const settle = (page: Page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

async function openShell(page: Page, width: number, height: number, url: string) {
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(page.locator(NAV).first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
}

const activeRowId = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute('data-nav-row') ?? null);

const DEADLINE_PATH = '/api/v1/compliance/next-deadline';
const LABEL_START = /^Next deadline: /;

interface DeadlineAnswer {
  applies: boolean;
  state: 'item' | 'nothing_due' | 'quiet';
  more: number;
  item: null | { title: string; state: 'overdue' | 'owed_now' | 'due'; dueAt: string | null };
}

/** Counts requests to the route (the script chunk is also named next-deadline, so match the path). */
function trackDeadlineRequests(page: Page) {
  let n = 0;
  const onRequest = (req: { url(): string }) => {
    if (req.url().includes(DEADLINE_PATH)) n += 1;
  };
  page.on('request', onRequest);
  return { count: () => n, dispose: () => page.off('request', onRequest) };
}

async function waitForDeadlineAnswer(page: Page): Promise<DeadlineAnswer> {
  const res = await page.waitForResponse((r) => r.url().includes(DEADLINE_PATH) && r.request().method() === 'GET', {
    timeout: 120_000,
  });
  expect(res.status()).toBe(200);
  return ((await res.json()) as { data: DeadlineAnswer }).data;
}

/** The chip's accessible name for an item, built the way the section 9 words say. */
function labelFor(item: NonNullable<DeadlineAnswer['item']>, more: number): RegExp {
  const now = new Date();
  const words =
    item.state === 'owed_now'
      ? 'Owed now'
      : item.dueAt
        ? formatTimeLeft(item.dueAt, now, { overdue: item.state === 'overdue' })
        : item.state === 'overdue'
          ? 'Overdue'
          : 'Due soon';
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // The name holds the visible text in drawn order (WCAG 2.5.3): words, then title, then +N.
  return new RegExp(`^Next deadline: ${esc(words)}, ${esc(item.title)}${more > 0 ? ` and ${more} more` : ''}$`);
}

/** Signs in on Sunset Condos and checks the bar shows what the one next-deadline answer means. */
async function expectBarToMatchAnswer(page: Page, role: 'cam' | 'board_member') {
  const { communityId } = await loginAs(page, role, { communitySlug: 'sunset-condos', skipPortalNav: true });
  const requests = trackDeadlineRequests(page);
  const answered = waitForDeadlineAnswer(page); // asserts a 200
  answered.catch(() => undefined);
  const [answer] = await Promise.all([answered, openShell(page, 1280, 800, `/dashboard?communityId=${communityId}`)]);
  await waitForHydrated(page.getByRole('button', { name: /^(Collapse|Expand) sidebar$/ }));
  const header = page.locator('header');

  if (answer.applies && answer.state === 'item') {
    const chip = header.getByRole('link', { name: LABEL_START });
    await expect(chip).toBeVisible({ timeout: 30_000 });
    await expect(chip).toHaveAttribute('aria-label', labelFor(answer.item!, answer.more));
  } else if (answer.applies && answer.state === 'nothing_due') {
    await expect(header.getByText('Nothing due this week')).toBeVisible({ timeout: 30_000 });
    await expect(header.getByRole('link', { name: LABEL_START })).toHaveCount(0);
  } else {
    // quiet: no chip, no placeholder left behind once the answer has landed
    await expect(header.locator('[data-next-deadline]')).toHaveCount(0, { timeout: 30_000 });
    await expect(header.getByText('Nothing due this week')).toHaveCount(0);
  }
  await page.waitForTimeout(1500);
  expect(requests.count(), `${role}: the route is asked once`).toBe(1);
  requests.dispose();
}

test.describe('shell', () => {
  // A dev server compiles each route on demand, and several blocks visit many.
  test.setTimeout(180_000);

  // ---------------------------------------------------------------------------
  // 1. No flicker
  // ---------------------------------------------------------------------------
  test('the saved sidebar choice does not change width after first paint, expanded and collapsed, at 1280 and 1440', async ({
    page,
    browser,
    baseURL,
  }) => {
    const { communityId } = await loginAs(page, 'root_sunset', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });
    const state = await page.context().storageState();
    const url = `/dashboard?communityId=${communityId}`;

    // JavaScript OFF is the server's HTML and the CSS, nothing else: the width the
    // first paint has. It is the deterministic form of "does not change after".
    const bare = await browser.newContext({ baseURL, storageState: state, javaScriptEnabled: false });
    const live = await browser.newContext({ baseURL, storageState: state });
    try {
      const bareTab = await bare.newPage();
      const liveTab = await live.newPage();

      for (const width of [1280, 1440]) {
        for (const expanded of [true, false]) {
          const where = `${expanded ? 'expanded' : 'collapsed'} @ ${width}px`;
          const cookie = { name: COOKIE, value: navCookie(expanded), url: baseURL! };
          await bare.addCookies([cookie]);
          await live.addCookies([cookie]);

          await openShell(bareTab, width, 800, url);
          const first = await sidebarWidth(bareTab);
          const rem = await rootFontSize(bareTab);

          await openShell(liveTab, width, 800, url);
          await waitForHydrated(liveTab.getByRole('button', { name: /^(Collapse|Expand) sidebar$/ }));
          const hydrated = await sidebarWidth(liveTab);
          // The design's claim is "does not change width after first paint": the 2s lets any
          // late effect (cookie rewrite, query-driven re-render) move the width before we read it.
          await liveTab.waitForTimeout(2000);
          const later = await sidebarWidth(liveTab);

          // The relation: 14.25rem full, 3.5rem rail.
          const expected = (expanded ? 14.25 : 3.5) * rem;
          expect(first, `${where}: the server's first paint is ${expanded ? '14.25rem' : '3.5rem'}`).toBeCloseTo(expected, 0);
          expect(Math.abs(hydrated - first), `${where}: width at hydration ${hydrated} vs first paint ${first}`).toBeLessThanOrEqual(1);
          expect(Math.abs(later - first), `${where}: width 2s later ${later} vs first paint ${first}`).toBeLessThanOrEqual(1);
          await expect(desktopSidebar(bareTab)).toHaveAttribute('data-expanded', String(expanded));
        }
      }
    } finally {
      await bare.close();
      await live.close();
    }
  });

  // ---------------------------------------------------------------------------
  // 2. The selected item is always in view
  // ---------------------------------------------------------------------------
  test('at 1280x720 every navigation item, once visited, is the selected row and sits fully inside the list', async ({
    page,
  }) => {
    test.setTimeout(600_000);
    const { communityId } = await loginAs(page, 'root_sunset', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });
    await openShell(page, 1280, 720, `/dashboard?communityId=${communityId}`);

    // Links only: a plan-locked row is a button that opens a dialog and goes nowhere.
    const rows = await page.locator(`${NAV} a[data-nav-row]`).evaluateAll((els) =>
      els.map((el) => ({ id: el.getAttribute('data-nav-row')!, href: el.getAttribute('href')! })),
    );
    expect(rows.length, 'the root manager sees a full list of links').toBeGreaterThanOrEqual(15);

    // The list must actually need scrolling at this height, or "fully inside" proves nothing.
    const scrolls = await page.locator(NAV).first().evaluate((el) => el.scrollHeight > el.clientHeight);
    expect(scrolls, 'the list is taller than its box at 1280x720').toBe(true);

    for (const row of rows) {
      await page.goto(row.href, { waitUntil: 'domcontentloaded' });
      const selected = page.locator(`${NAV} [aria-current="page"]`);
      await expect(selected, `${row.id} (${row.href}): one selected row`).toHaveCount(1, { timeout: 60_000 });
      await expect(selected).toHaveAttribute('data-nav-row', row.id);
      // The scroll happens on hydration, so poll rather than read once.
      await expect
        .poll(
          async () =>
            page.evaluate(() => {
              const nav = document.querySelector('nav[aria-label="Main navigation"]')!;
              const sel = nav.querySelector('[aria-current="page"]')!;
              const n = nav.getBoundingClientRect();
              const s = sel.getBoundingClientRect();
              return s.top >= n.top - 0.5 && s.bottom <= n.bottom + 0.5 ? 'inside' : `outside (row ${Math.round(s.top)}-${Math.round(s.bottom)}, list ${Math.round(n.top)}-${Math.round(n.bottom)})`;
            }),
          { message: `${row.id} (${row.href}): the selected row is fully inside the list`, timeout: 15_000 },
        )
        .toBe('inside');
    }
  });

  // ---------------------------------------------------------------------------
  // 3. The drawer, by keyboard
  // ---------------------------------------------------------------------------
  for (const width of [375, 1024]) {
    test(`the drawer works by keyboard at ${width}px: open, arrow, close, focus returns, a link closes it and navigates`, async ({
      page,
    }) => {
      const { communityId } = await loginAs(page, 'root_sunset', {
        communitySlug: 'sunset-condos',
        skipPortalNav: true,
      });
      await openShell(page, width, 800, `/dashboard?communityId=${communityId}`);

      const menu = page.getByRole('button', { name: 'Open navigation' });
      const drawer = page.getByRole('dialog', { name: 'Navigation menu' });
      await waitForHydrated(menu);

      await menu.focus();
      await page.keyboard.press('Enter');
      await expect(drawer).toBeVisible();
      expect(
        await drawer.locator('[data-nav-row]').first().evaluate((el) => el.getBoundingClientRect().height),
        'a drawer row is 2.75rem at every width',
      ).toBeGreaterThanOrEqual(44);

      // Arrow keys walk the rows (the first two, so the order is the DOM's).
      const ids = await drawer.locator('[data-nav-row]:visible').evaluateAll((els) => els.map((e) => e.getAttribute('data-nav-row')));
      expect(ids.length).toBeGreaterThan(3);
      await drawer.locator('[data-nav-row]:visible').first().focus();
      expect(await activeRowId(page)).toBe(ids[0]);
      await page.keyboard.press('ArrowDown');
      expect(await activeRowId(page), 'ArrowDown moves to the next row').toBe(ids[1]);
      await page.keyboard.press('ArrowDown');
      expect(await activeRowId(page)).toBe(ids[2]);
      await page.keyboard.press('ArrowUp');
      expect(await activeRowId(page), 'ArrowUp moves back').toBe(ids[1]);

      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await expect(menu, 'focus is back on the menu button').toBeFocused();

      // Reopen, follow a link that is not the current page: it closes and navigates.
      await page.keyboard.press('Enter');
      await expect(drawer).toBeVisible();
      const target = drawer.locator('a[data-nav-row]:not([aria-current])').first();
      const href = await target.getAttribute('href');
      await clickWhenHydrated(target);
      await expect(drawer).toBeHidden();
      await expect(page).toHaveURL((u) => (u.pathname + u.search).startsWith(href!.split('?')[0]!));
    });
  }

  // ---------------------------------------------------------------------------
  // 4. The side panel stays beside the content at 1280
  // ---------------------------------------------------------------------------
  // The panel's two thresholds are container queries on the page's own box, not the
  // viewport: a list page (`records="rows"`) puts its panel beside the content from a
  // 960px box (`cq-lg`), a table page (`records="table"`) from 1280px (`cq-xl`). At a 1280px
  // viewport the box is about 982px, and about 967px with a classic scrollbar, so the 960
  // threshold holds on Windows too and a table page stacks, by design, at that width.
  /** Where the panel sits against the content column, from bounding boxes. */
  const placement = (page: Page) =>
    page.evaluate(() => {
      const grid = document.querySelector('[data-page-grid]');
      const aside = grid?.querySelector('aside') ?? null;
      const column = grid?.querySelector(':scope > .min-w-0') ?? null;
      const cq = document.querySelector('.cq');
      if (!aside || !column || !cq) return null;
      const a = aside.getBoundingClientRect();
      const c = column.getBoundingClientRect();
      return {
        asideLeft: Math.round(a.left),
        asideTop: Math.round(a.top),
        asideBottom: Math.round(a.bottom),
        columnRight: Math.round(c.right),
        columnTop: Math.round(c.top),
        cq: Math.round(cq.getBoundingClientRect().width),
      };
    });

  /** A classic scrollbar takes 15px off the main column's content box. */
  const narrowMain = async (page: Page, px: number) => {
    await page.evaluate((n) => {
      document.getElementById('main-content')!.style.paddingRight = n ? `${n}px` : '';
    }, px);
    await settle(page);
  };

  test('at 1280 the Emergency alerts list keeps its side panel beside the content, with and without a 15px scrollbar', async ({
    page,
  }) => {
    const { communityId } = await loginAs(page, 'cam', { communitySlug: 'sunset-condos', skipPortalNav: true });
    await openShell(page, 1280, 900, `/emergency?communityId=${communityId}`);
    await expect(
      page.locator('main a[href^="/emergency/"]').filter({ hasText: 'Hurricane Preparation Advisory' }).first(),
      'the seeded alert is listed',
    ).toBeVisible({ timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);

    for (const scrollbar of [0, 15]) {
      await narrowMain(page, scrollbar);
      const m = await placement(page);
      expect(m, `${scrollbar}px: the panel, the content column and the cq box all exist`).not.toBeNull();
      expect(
        m!.asideLeft,
        `${scrollbar}px scrollbar: the panel starts at x ${m!.asideLeft}, the content ends at x ${m!.columnRight}`,
      ).toBeGreaterThanOrEqual(m!.columnRight - 1);
      expect(m!.cq, `${scrollbar}px scrollbar: the cq box (${m!.cq}px) keeps the 960px threshold`).toBeGreaterThanOrEqual(960);
    }
  });

  test('at 1280 the Emergency alert detail, a table page, stacks its panel above the content and never overlaps it, with and without a 15px scrollbar', async ({
    page,
  }) => {
    const { communityId } = await loginAs(page, 'cam', { communitySlug: 'sunset-condos', skipPortalNav: true });
    await openShell(page, 1280, 900, `/emergency?communityId=${communityId}`);
    const alert = page
      .locator('main a[href^="/emergency/"]')
      .filter({ hasText: 'Hurricane Preparation Advisory' })
      .first();
    await expect(alert, 'the seeded alert is listed').toBeVisible({ timeout: 60_000 });
    await page.goto((await alert.getAttribute('href'))!, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Delivery', { exact: true })).toBeVisible({ timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);

    for (const scrollbar of [0, 15]) {
      await narrowMain(page, scrollbar);
      const m = await placement(page);
      expect(m, `${scrollbar}px: the panel and the content column exist`).not.toBeNull();
      // cq-xl needs a 1280px box, which a 1280px viewport never has beside a sidebar.
      expect(m!.cq, `${scrollbar}px: the box is under 1280`).toBeLessThan(1280);
      expect(
        m!.asideLeft >= m!.columnRight - 1 || m!.asideBottom <= m!.columnTop + 1,
        `${scrollbar}px scrollbar: the panel (x ${m!.asideLeft}, y ${m!.asideTop}-${m!.asideBottom}) overlaps the content (ends x ${m!.columnRight}, starts y ${m!.columnTop})`,
      ).toBe(true);
    }
  });

  // ---------------------------------------------------------------------------
  // 4b. The Directory's split pane ends at the bottom of the window
  // ---------------------------------------------------------------------------
  // The pane is sized from the viewport (`h-[calc(100dvh-...)]`, floor `min-h-[28rem]`
  // in directory-page-client.tsx), not from its parent, so its bottom is only right if
  // the chrome above it adds up. Where the window is too short for the floor, the floor
  // wins and the page scrolls; that is asserted as such, not hidden.
  for (const role of ['cam', 'owner'] as const) {
    test(`the Directory split pane ends inside the window, within 48px of its bottom, once the window clears its 28rem floor (${role})`, async ({
      page,
    }) => {
      await page.addInitScript(() => {
        try {
          localStorage.setItem('propertypro:directory:units-view', 'split');
        } catch {
          // storage unavailable: the pane never opens and the assertion below says so
        }
      });
      const { communityId } = await loginAs(page, role, { communitySlug: 'sunset-condos', skipPortalNav: true });
      // An admin's pane needs a 59.25rem window to clear the floor (1070px at 1440), a
      // non-admin's 48.4rem, so the admin is measured taller than the non-admin.
      const tallHeight = role === 'cam' ? 1300 : 900;
      const seen: Array<Record<string, number>> = [];
      for (const [width, height] of (role === 'cam' ? [[1280, tallHeight], [1440, tallHeight], [1440, 900]] : [[1280, 900], [1440, 900]]) as ReadonlyArray<readonly [number, number]>) {
        await openShell(page, width, height, `/dashboard/directory?communityId=${communityId}&tab=units`);
        const pane = page.locator('[class*="grid-cols-[300px"]');
        await expect(pane, `${role} @ ${width}x${height}: the split pane is drawn`).toBeVisible({ timeout: 60_000 });
        await page.evaluate(() => document.fonts.ready);
        await settle(page);
        const box = await pane.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return {
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            height: Math.round(r.height),
            inner: window.innerHeight,
            rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
          };
        });
        seen.push({ width, windowHeight: height, ...box, gap: box.inner - box.bottom });
        const where = `${role} @ ${width}x${height} ${JSON.stringify(seen.at(-1))}`;
        const floorsOut = role === 'cam' && height === 900 && width === 1440;
        if (floorsOut) {
          // Too short for the 28rem floor: the pane sits exactly at it and the page scrolls.
          expect(Math.abs(box.height - 28 * box.rem), `${where}: the pane is at its 28rem floor`).toBeLessThanOrEqual(1);
        } else {
          expect(box.inner - box.bottom, `${where}: the pane ends inside the window`).toBeGreaterThanOrEqual(0);
          expect(box.inner - box.bottom, `${where}: the pane ends within 48px of the bottom`).toBeLessThanOrEqual(48);
        }
      }
    });
  }

  // ---------------------------------------------------------------------------
  // 5. Touch targets at 375
  // ---------------------------------------------------------------------------
  test('at 375 every control in the bar and the open drawer is at least 44px', async ({ page }) => {
    const { communityId } = await loginAs(page, 'root_sunset', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });
    await openShell(page, 375, 800, `/dashboard?communityId=${communityId}`);
    const menu = page.getByRole('button', { name: 'Open navigation' });
    await waitForHydrated(menu);

    const boxes = (scope: Locator, selector: string) =>
      scope.locator(selector).evaluateAll((els) =>
        els
          .filter((el) => el.getClientRects().length > 0)
          .map((el) => {
            const r = el.getBoundingClientRect();
            return {
              name: el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().slice(0, 30),
              width: Math.round(r.width * 10) / 10,
              height: Math.round(r.height * 10) / 10,
            };
          }),
      );

    const bar = await boxes(page.locator('header').first(), 'button, a');
    expect(bar.length, 'the bar has controls to measure').toBeGreaterThanOrEqual(4);
    expect(bar.filter((c) => c.width < 43.5 || c.height < 43.5), 'bar controls under 44x44').toEqual([]);

    await clickWhenHydrated(menu);
    const drawer = page.getByRole('dialog', { name: 'Navigation menu' });
    await expect(drawer).toBeVisible();
    const inside = await boxes(drawer, 'button, a');
    expect(inside.length).toBeGreaterThan(8);
    expect(inside.filter((c) => c.height < 43.5), 'drawer controls under 44px tall').toEqual([]);
    const close = await boxes(drawer, 'button[aria-label="Close navigation"]');
    expect(close, 'the Close button is 44x44').toEqual([{ name: 'Close navigation', width: 44, height: 44 }]);
  });

  // ---------------------------------------------------------------------------
  // 6. The portfolio page. The seeded pm_admin manages Sunset Ridge Apartments,
  // which is seeded on operations_plus (hasSitePortfolioTemplates), so the
  // Templates read succeeds and the row is there, last. A manager without that
  // plan would see Communities and Reports only (unit-tested: 403 = no row).
  // ---------------------------------------------------------------------------
  test('the portfolio page has exactly Communities, Reports and Templates, in the sidebar at 1440 and in the drawer at 375', async ({
    page,
  }) => {
    await loginAs(page, 'pm_admin', { skipPortalNav: true });
    await openShell(page, 1440, 900, '/pm/dashboard/communities');
    await expect(page.locator(`${NAV} [data-nav-row]`).first()).toBeVisible({ timeout: 60_000 });
    // Templates arrives after its plan read, by design, so wait for it.
    const labels = (scope: Locator) => scope.locator('[data-nav-row] [data-nav-label]');
    await expect(labels(page.locator(NAV).first()), 'sidebar at 1440').toHaveText(['Communities', 'Reports', 'Templates']);

    await page.setViewportSize({ width: 375, height: 800 });
    const menu = page.getByRole('button', { name: 'Open navigation' });
    await clickWhenHydrated(menu);
    const drawer = page.getByRole('dialog', { name: 'Navigation menu' });
    await expect(drawer).toBeVisible();
    await expect(labels(drawer), 'drawer at 375').toHaveText(['Communities', 'Reports', 'Templates']);
  });

  // ---------------------------------------------------------------------------
  // 7. Compliance for a board member who owns a unit
  // ---------------------------------------------------------------------------
  test('a board member who owns a unit has a Compliance row and reaches the page; an owner and a tenant have no row', async ({
    page,
  }) => {
    const { communityId } = await loginAs(page, 'board_member', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });
    await openShell(page, 1440, 900, `/dashboard?communityId=${communityId}`);
    const row = page.locator(`${NAV} a[data-nav-row="compliance"]`);
    await expect(row, 'the Compliance row').toBeVisible({ timeout: 60_000 });
    await clickWhenHydrated(row);
    await expect(page).toHaveURL(new RegExp(`/communities/${communityId}/compliance`), { timeout: 60_000 });
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.locator(`${NAV} [aria-current="page"]`)).toHaveAttribute('data-nav-row', 'compliance');

    for (const role of ['owner', 'tenant'] as const) {
      const login = await loginAs(page, role, { communitySlug: 'sunset-condos', skipPortalNav: true });
      await openShell(page, 1440, 900, `/dashboard?communityId=${login.communityId}`);
      // A row that must exist, so an unrendered list cannot pass for "no Compliance row".
      await expect(page.locator(`${NAV} a[data-nav-row="dashboard"]`), `${role}: the list rendered`).toBeVisible({ timeout: 60_000 });
      await expect(page.locator(`${NAV} [data-nav-row="compliance"]`), `${role} has no Compliance row`).toHaveCount(0);
    }
  });

  // ---------------------------------------------------------------------------
  // 8. Widening with the drawer open
  // ---------------------------------------------------------------------------
  test('an open drawer at 1024 that is widened to 1300 closes: no dialog, the main column is not inert, focus is on the collapse button', async ({
    page,
  }) => {
    const { communityId } = await loginAs(page, 'root_sunset', {
      communitySlug: 'sunset-condos',
      skipPortalNav: true,
    });
    await openShell(page, 1024, 800, `/dashboard?communityId=${communityId}`);
    const menu = page.getByRole('button', { name: 'Open navigation' });
    await clickWhenHydrated(menu);
    const drawer = page.getByRole('dialog', { name: 'Navigation menu' });
    await expect(drawer).toBeVisible();
    const column = page.locator('[data-app-shell] > div.min-w-0.flex-1');
    await expect(column, 'the main column is inert while the drawer is open').toHaveAttribute('inert', '');

    await page.setViewportSize({ width: 1300, height: 800 });
    await expect(drawer).toBeHidden();
    await expect(column).not.toHaveAttribute('inert', /.*/);
    await expect(page.getByRole('button', { name: /^(Collapse|Expand) sidebar$/ })).toBeFocused();
  });

  // ---------------------------------------------------------------------------
  // 9. Next deadline: one request, in the bar from md and in the drawer below it
  // ---------------------------------------------------------------------------
  // Needs a seed less than 21 days old (CI seeds fresh each run); Palm Shores' deadline comes from seeded
  // dates.
  test('a manager with a deadline sees the chip in the bar at 1280 and in the drawer at 375, with one request in all', async ({
    page,
  }) => {
    const { communityId } = await loginAs(page, 'founding_admin', {
      communitySlug: 'palm-shores-hoa',
      skipPortalNav: true,
    });
    const requests = trackDeadlineRequests(page);
    const answered = waitForDeadlineAnswer(page);
    answered.catch(() => undefined); // a failed load surfaces at the await below, not as an unhandled rejection
    const [answer] = await Promise.all([answered, openShell(page, 1280, 800, `/dashboard?communityId=${communityId}`)]);
    expect(answer.state, 'the seed gives Palm Shores a deadline to show').toBe('item');
    const item = answer.item!;

    const bar = page.locator('header').getByRole('link', { name: LABEL_START });
    await expect(bar, 'the chip is in the top bar at 1280').toBeVisible({ timeout: 60_000 });
    await expect(bar).toHaveAttribute('aria-label', labelFor(item, answer.more));
    await expect(bar).toHaveAttribute('aria-label', /^Next deadline: .+/);

    await page.setViewportSize({ width: 375, height: 800 });
    await expect(page.locator('header').getByRole('link', { name: LABEL_START }), 'not in the bar below md').toBeHidden();
    const menu = page.getByRole('button', { name: 'Open navigation' });
    await clickWhenHydrated(menu);
    const drawer = page.getByRole('dialog', { name: 'Navigation menu' });
    await expect(drawer).toBeVisible();
    const chip = drawer.getByRole('link', { name: LABEL_START });
    await expect(chip, 'the chip is at the top of the drawer at 375').toBeVisible();
    await expect(chip).toHaveAttribute('aria-label', labelFor(item, answer.more));

    expect(requests.count(), 'one request across load, the drawer and the resize').toBe(1);
  });

  test('a manager on Sunset Condos sees exactly what the answer means: a chip, "Nothing due this week", or nothing', async ({
    page,
  }) => {
    await expectBarToMatchAnswer(page, 'cam');
  });

  test('a board-seated unit owner on Sunset Condos is asked once, gets 200, and sees exactly what the answer means', async ({
    page,
  }) => {
    await expectBarToMatchAnswer(page, 'board_member');
  });

  test('an owner, a tenant and an apartment manager make no next-deadline request and see no chip', async ({
    page,
  }) => {
    const cases = [
      { role: 'owner', slug: 'sunset-condos' },
      { role: 'tenant', slug: 'sunset-condos' },
      { role: 'root_sunsetridge', slug: 'sunset-ridge-apartments' },
    ] as const;
    for (const { role, slug } of cases) {
      const login = await loginAs(page, role, { communitySlug: slug, skipPortalNav: true });
      const requests = trackDeadlineRequests(page);
      await openShell(page, 1280, 800, `/dashboard?communityId=${login.communityId}`);
      // A control that must exist, so an unrendered shell cannot pass for "no chip".
      await expect(page.locator(`${NAV} a[data-nav-row="dashboard"]`), `${role}: the shell rendered`).toBeVisible({ timeout: 60_000 });
      await waitForHydrated(page.getByRole('button', { name: /^(Collapse|Expand) sidebar$/ }));
      await page.waitForTimeout(2000);
      expect(requests.count(), `${role}: no request`).toBe(0);
      await expect(page.locator('[data-next-deadline]'), `${role}: no chip or placeholder`).toHaveCount(0);
      requests.dispose();
    }
  });

  // ---------------------------------------------------------------------------
  // 10. The "As of" stamp
  // ---------------------------------------------------------------------------
  test('Packages (staff) stamps the breadcrumb strip with a <time>, short on a phone; the dashboard has none', async ({
    page,
  }) => {
    const { communityId } = await loginAs(page, 'root_sunset', { communitySlug: 'sunset-condos', skipPortalNav: true });
    await openShell(page, 1440, 900, `/dashboard/packages?communityId=${communityId}`);

    const stamp = page.locator('time[datetime]:visible');
    await expect(stamp, 'one stamp shows at 1440').toHaveCount(1, { timeout: 60_000 });
    const dateTime = (await stamp.getAttribute('datetime'))!;
    const ms = Date.parse(dateTime);
    expect(Number.isFinite(ms) && new Date(ms).toISOString() === dateTime, `dateTime ${dateTime} is an ISO instant`).toBe(true);
    expect(Math.abs(Date.now() - ms), 'the stamp is the time of this read').toBeLessThan(10 * 60_000);
    await expect(stamp).toHaveText(/^As of [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} [AP]M/);
    const strip = stamp.locator('xpath=ancestor::div[contains(@class,"border-b")][1]');
    await expect(strip.locator('nav[aria-label="Breadcrumb"]'), 'the stamp sits in the breadcrumb strip').toHaveCount(1);

    await page.setViewportSize({ width: 375, height: 800 });
    const short = page.locator('time[datetime]:visible');
    await expect(short).toHaveCount(1);
    // Read today in the community's zone, so the date is dropped.
    await expect(short).toHaveText(/^As of \d{1,2}:\d{2} [AP]M/);
    await expect(short).not.toHaveText(/[A-Z][a-z]{2} \d{1,2},/);

    await openShell(page, 1440, 900, `/dashboard?communityId=${communityId}`);
    await expect(page.locator(`${NAV} a[data-nav-row="dashboard"]`)).toBeVisible({ timeout: 60_000 });
    await waitForHydrated(page.getByRole('button', { name: /^(Collapse|Expand) sidebar$/ }));
    await page.waitForTimeout(1500);
    await expect(page.locator('div.border-b time[datetime]'), 'no stamp in the breadcrumb strip on the dashboard').toHaveCount(0);
  });
});
