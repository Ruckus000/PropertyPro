// Photograph the showcase communities.
//   node scripts/agent-showcase/capture.mjs showcase-screenshots --base http://localhost:PORT [--only substring] [--scale 2]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isLoopback } from './loopback.mts';
const { chromium } = createRequire(new URL('../../apps/web/package.json', import.meta.url))('@playwright/test');
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const out = args[0] && !args[0].startsWith('--') ? args[0] : 'showcase-screenshots'; const base = opt('--base'); const only = opt('--only', ''); const scale = Number(opt('--scale', '2'));
if (!isLoopback(base, ['http:'])) throw new Error('Pass --base with the address pnpm agent:live:web prints; nothing else is allowed.');
const communityOf = async (login) => (await (await fetch(`${base}/dev/agent-login?email=${login}@agent.local`, { headers: { Accept: 'application/json' } })).json()).community.id;
const C = await communityOf('dana.whitfield'); const H = await communityOf('renee.castellano');


const DESK = { width: Number(opt('--width', '1440')), height: Number(opt('--height', '900')) }; const PHONE = { width: 390, height: 844 };
const common = (id) => [
  ['dashboard', `/dashboard?communityId=${id}`], ['documents', `/communities/${id}/documents`], ['meetings', `/communities/${id}/meetings`],
  ['announcements', `/announcements?communityId=${id}`], ['payments', `/communities/${id}/payments`], ['operations-requests', `/communities/${id}/operations?tab=requests`],
  ['arc-requests', `/arc-requests?communityId=${id}`], ['violations', `/violations?communityId=${id}`], ['reserves', `/communities/${id}/reserves`],
  ['board-polls', `/communities/${id}/board/polls`], ['board-forum', `/communities/${id}/board/forum`], ['notifications', `/notifications?communityId=${id}`],
];
const manager = (id, condo) => [
  ...common(id), ['operations-work-orders', `/communities/${id}/operations?tab=work-orders`], ['operations-amenities', `/communities/${id}/operations?tab=reservations`],
  ['compliance', `/communities/${id}/compliance`], ['directory', `/dashboard/directory?communityId=${id}`], ['contracts', `/contracts?communityId=${id}`],
  ['insurance', `/communities/${id}/insurance`], ['storm-damage', `/communities/${id}/storm-damage`], ['emergency-alerts', `/emergency?communityId=${id}`],
  ['esign', `/esign?communityId=${id}`], ['audit-trail', `/audit-trail?communityId=${id}`], ['website', `/pm/website?communityId=${id}`],
  ['website-public-site', `/pm/site-preview?communityId=${id}`], ['website-editor', `/pm/website-editor?communityId=${id}`],
  ...(condo ? [['packages', `/dashboard/packages?communityId=${id}`], ['visitors', `/dashboard/visitors?communityId=${id}`]] : []),
];
const resident = (id, condo) => [...common(id), ...(condo ? [['packages', `/dashboard/packages?communityId=${id}`], ['visitors', `/dashboard/visitors?communityId=${id}`]] : [])];
const pick = (list, names) => list.filter(([n]) => names.includes(n));
// Record pages whose id varies: look the record up by title, as the signed-in person.
function find(api, title, href) { return { api, title, href }; }
// A page's third entry is text to click once it has loaded.
const sets = [
  { dir: 'condo/manager', email: 'dana.whitfield', id: C, vp: DESK, pages: [...manager(C, true), ['meeting-detail', find(`/api/v1/meetings?communityId=${C}`, 'Budget Meeting', (id) => `/meetings/${id}?communityId=${C}`)], ['announcement-detail', `/announcements?communityId=${C}`, 'Exterior painting begins'], ['maintenance-detail', `/communities/${C}/operations?tab=requests`, 'Balcony slider does not lock'], ['contract-detail', `/contracts?communityId=${C}`, 'Exterior Painting'], ['documents-governing', `/communities/${C}/documents`, 'Governing Documents'], ['documents-board-view', `/communities/${C}/documents`, 'Board'], ['forum-thread', `/communities/${C}/board/forum`, 'Pickleball round robin']] },
  { dir: 'condo/board-president', email: 'marcus.ellery', id: C, vp: DESK, pages: pick(common(C), ['dashboard', 'violations', 'meetings', 'arc-requests', 'reserves']) },
  { dir: 'condo/owner', email: 'elena.vasquez', id: C, vp: DESK, pages: resident(C, true) },
  { dir: 'condo/owner-phone', email: 'elena.vasquez', id: C, vp: PHONE, pages: pick(resident(C, true), ['dashboard', 'documents', 'meetings', 'announcements', 'payments', 'operations-requests', 'visitors', 'packages', 'board-polls']) },
  { dir: 'condo/manager-phone', email: 'dana.whitfield', id: C, vp: PHONE, pages: pick(manager(C, true), ['dashboard', 'compliance', 'operations-requests', 'packages', 'visitors']) },
  { dir: 'condo/tenant', email: 'jordan.blake', id: C, vp: DESK, pages: pick(resident(C, true), ['dashboard', 'packages', 'visitors']) },
  { dir: 'hoa/manager', email: 'renee.castellano', id: H, vp: DESK, pages: [...manager(H, false), ['violation-detail', `/violations?communityId=${H}`, 'Unauthorized Modification'], ['arc-detail', `/arc-requests?communityId=${H}`, 'Black aluminum fence'], ['maintenance-detail', `/communities/${H}/operations?tab=requests`, 'Street light out']] },
  { dir: 'hoa/board-president', email: 'thomas.okafor', id: H, vp: DESK, pages: pick(common(H), ['dashboard', 'violations', 'arc-requests', 'meetings', 'board-polls']) },
  { dir: 'hoa/owner', email: 'grace.lindqvist', id: H, vp: DESK, pages: resident(H, false) },
  { dir: 'condo/manager', email: 'dana.whitfield', id: C, vp: DESK, pages: [['document-detail', find(`/api/v1/documents?communityId=${C}&pageSize=100`, 'Structural Integrity Reserve Study', (id) => `/documents/${id}?communityId=${C}`)]] },
  { dir: 'hoa/owner-phone', email: 'grace.lindqvist', id: H, vp: PHONE, pages: pick(resident(H, false), ['dashboard', 'arc-requests', 'payments', 'board-polls', 'meetings']) },
];

// Presentation only: hide the dev badge, and show the address a customer would see instead of the sandbox's.
const SWAP = [[/https?:\/\/agent-([a-z-]+)\.localhost:\d+/g, 'https://$1.getpropertypro.com'], [/agent-(marlowe-key|larkmoor-preserve)\.localhost:\d+/g, '$1.getpropertypro.com'], [/agent-(marlowe-key|larkmoor-preserve)/g, '$1'], [/@agent\.local/g, '@example.com'], [/localhost:\d+/g, 'getpropertypro.com']];
async function present(page) {
  for (const f of page.frames()) await f.addStyleTag({ content: 'nextjs-portal{display:none!important}' }).catch(() => {});
  await page.addStyleTag({ content: 'nextjs-portal,[data-nextjs-toast]{display:none!important} *{caret-color:transparent!important} ::-webkit-scrollbar{display:none}' }).catch(() => {});
  await page.evaluate((swap) => {
    const rules = swap.map(([s, t]) => [new RegExp(s, 'g'), t]);
    const fix = (v) => rules.reduce((x, [r, t]) => x.replace(r, t), v);
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const v = fix(w.currentNode.nodeValue); if (v !== w.currentNode.nodeValue) w.currentNode.nodeValue = v; }
    document.querySelectorAll('input').forEach((i) => { const v = fix(i.value); if (v !== i.value) i.value = v; });
  }, SWAP.map(([r, t]) => [r.source, t]));
}
// Returns what is still loading, if anything: a half-loaded page must not pass for a picture of the app.
const settle = async (page) => {
  await page.waitForLoadState('networkidle', { timeout: 25000 }).catch(() => {});
  const loaded = await page.waitForFunction(() => !document.querySelector('main .animate-pulse, main [aria-busy=\"true\"]'), null, { timeout: 20000 }).then(() => true, () => false);
  await page.waitForTimeout(900);
  return loaded;
};

const browser = await chromium.launch();
const problems = []; let taken = 0;
for (const set of sets) {
  const pages = set.pages.filter(([n]) => `${set.dir}/${n}`.includes(only));
  if (!pages.length) continue;
  const phone = set.vp.width < 500;
  const ctx = await browser.newContext({ viewport: set.vp, deviceScaleFactor: phone ? 3 * (scale / 2) : scale, isMobile: phone, hasTouch: phone, timezoneId: 'America/New_York', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  await page.goto(`${base}/dev/agent-login?email=${set.email}@agent.local&communityId=${set.id}`, { waitUntil: 'domcontentloaded' });
  await settle(page);
  for (const [name, url, open] of pages) {
    const file = join(out, set.dir, `${name}.png`);
    try {
      mkdirSync(dirname(file), { recursive: true });
      const bad = []; const onResp = (r) => { if (r.status() >= 400 && r.url().includes('/api/')) bad.push(`${r.status()} ${new URL(r.url()).pathname}`); };
      await page.setViewportSize(set.vp);
      page.on('response', onResp);
      let target = url;
      if (typeof url === 'object') {
        const id = await page.evaluate(async ({ api, title }) => {
          const j = await (await fetch(api)).json();
          const rows = Array.isArray(j.data) ? j.data : j.data?.data ?? [];
          return rows.find((r) => r.title?.includes(title))?.id;
        }, { api: url.api, title: url.title });
        if (!id) throw new Error(`no record titled ${url.title}`);
        target = url.href(id);
      }
      const res = await page.goto(base + target, { waitUntil: 'domcontentloaded' });
      let loaded = await settle(page);
      // A record looked up by title redirects into its list; everything else must stay where it was sent.
      const landed = new URL(page.url()).pathname; const wanted = new URL(base + target).pathname;
      if (typeof url !== 'object' && landed !== wanted) throw new Error(`landed on ${landed}`);
      if (open) {
        const exact = page.getByRole('main').getByText(open, { exact: true }).first();
        await ((await exact.isVisible()) ? exact : page.getByRole('main').getByText(open).first()).click(); await page.waitForTimeout(2500); loaded = await settle(page);
      }
      if (!loaded) bad.push('still loading');
      if (await page.getByText(/something went wrong|couldn.t load/i).first().isVisible()) bad.push('an error is on screen');
      for (const label of ['Hide setup for now', 'Dismiss checklist', 'Dismiss setup celebration']) {
        const b = page.getByRole('button', { name: label, exact: true }).first();
        if (await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); await page.waitForTimeout(700); }
      }
      await page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('*').forEach((e) => { if (e.scrollTop > 0) e.scrollTop = 0; }); });
      await page.mouse.move(set.vp.width / 2, set.vp.height - 2);
      await present(page);
      await page.screenshot({ path: file });
      // The app scrolls inside itself, so a whole-page picture needs a taller window.
      const tall = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, ...[...document.querySelectorAll('main, main *, [data-app-shell] *')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY)).map((e) => e.scrollHeight + e.getBoundingClientRect().top)));
      if (tall > set.vp.height + 40) {
        await page.setViewportSize({ width: set.vp.width, height: Math.min(Math.ceil(tall), 4200) });
        await page.waitForTimeout(900); await present(page);
        await page.screenshot({ path: file.replace('.png', '.full.png') });
        await page.setViewportSize(set.vp);
      }
      taken += 1;
      const at = page.url().replace(base, '');
      const line = `${set.dir}/${name} ${res?.status()} ${at}${bad.length ? `  problem: ${[...new Set(bad)].join(', ')}` : ''}`;
      console.log(line); if (bad.length || (res && res.status() >= 400)) problems.push(line);
      page.removeAllListeners('response');
      await page.waitForTimeout(5000); // the API allows 100 reads a minute per person
    } catch (e) { const line = `${set.dir}/${name} FAILED ${String(e.message).split('\n')[0]}`; console.log(line); problems.push(line); page.removeAllListeners('response'); }
  }
  await ctx.close();
}
await browser.close();
console.log(`\n${taken} screens captured`);
// Nothing captured is not a pass: --only matched no screen.
process.exitCode = taken === 0 ? 2 : problems.length ? 1 : 0;
console.log(problems.length ? `\nPROBLEMS\n${problems.join('\n')}` : '\nno problems');
