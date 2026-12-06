/**
 * E-Sign + library documents E2E (dev server + agent-login + seeded demo data).
 *
 * Run from repo root (do not pass --filter to Playwright; root test:e2e already targets web):
 *   pnpm test:e2e -- e2e/esign-and-documents-flow.spec.ts
 *   pnpm test:e2e:esign
 * Or: cd apps/web && pnpm test:e2e e2e/esign-and-documents-flow.spec.ts
 *
 * Requires: NODE_ENV=development, Supabase from .env.local, `pnpm seed:demo`.
 * Not run in CI by default (see playwright.config.ts + root package.json).
 *
 * If the template dropdown never opens, the first thing to suspect is a click
 * dispatched BEFORE React hydrated the trigger — the event is swallowed and no
 * timeout can recover it. That was the measured cause here; use
 * `clickWhenHydrated` (helpers/hydration.ts). A stale process on port 3000
 * serving an old bundle produces the same symptom and is worth ruling out
 * second, but it was not the cause of this spec's long-standing failure.
 *
 * Library upload uses board_president: CAM is not in ELEVATED_ROLES for document
 * library upload (see packages/shared/src/access-policies.ts — isElevatedRole).
 *
 * Navigation uses `waitUntil: 'domcontentloaded'`, never `'networkidle'`. Every
 * page here renders a PDF.js preview, which keeps fetching (worker, font and
 * range requests) well past any idle window — `networkidle` did not settle
 * inside the 120s test timeout and failed in `page.goto` before a single
 * assertion ran. The assertions below already auto-wait, and
 * `expectPdfPreviewCanvas` polls for a real terminal state, so nothing is lost.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { loginAs } from './helpers/dev-login';
import { clickWhenHydrated } from './helpers/hydration';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_PDF = path.join(__dirname, 'fixtures', 'sample.pdf');

/** Demo seed slug on a plan with E-Sign. */
const SUNSET_CONDOS_SLUG = 'sunset-condos';

/** The fields of the old seeded "Violation Acknowledgment" template, which this spec fills in. */
const VIOLATION_FIELDS = {
  version: 1,
  signerRoles: ['owner'],
  fields: [
    { id: 'owner_name', type: 'text', signerRole: 'owner', page: 0, x: 10, y: 20, width: 35, height: 4, required: true, label: 'Owner Name' },
    { id: 'owner_unit', type: 'text', signerRole: 'owner', page: 0, x: 55, y: 20, width: 20, height: 4, required: true, label: 'Unit Number' },
    { id: 'violation_description', type: 'text', signerRole: 'owner', page: 0, x: 10, y: 32, width: 65, height: 4, required: false, label: 'Violation Description' },
    { id: 'corrective_deadline', type: 'date_entry', signerRole: 'owner', page: 0, x: 10, y: 42, width: 20, height: 4, required: true, label: 'Correction Deadline' },
    { id: 'acknowledge_checkbox', type: 'checkbox', signerRole: 'owner', page: 0, x: 10, y: 55, width: 3, height: 3, required: true, label: 'I acknowledge receipt of this violation notice' },
    { id: 'agree_checkbox', type: 'checkbox', signerRole: 'owner', page: 0, x: 10, y: 62, width: 3, height: 3, required: true, label: 'I agree to take corrective action by the deadline' },
    { id: 'owner_signature', type: 'signature', signerRole: 'owner', page: 0, x: 10, y: 75, width: 35, height: 8, required: true, label: 'Owner Signature' },
    { id: 'sign_date', type: 'date', signerRole: 'owner', page: 0, x: 55, y: 77, width: 20, height: 4, required: true, label: 'Date' },
  ],
};

/** Upload the fixture PDF and make a template from it, as the templates screen does. */
async function createViolationTemplate(page: Page, communityId: number): Promise<{ id: number }> {
  const pdf = await readFile(FIXTURE_PDF);
  const presign = await page.request.post('/api/v1/esign/templates/upload', {
    data: { communityId, fileName: 'violation-acknowledgment.pdf', fileSize: pdf.length, mimeType: 'application/pdf' },
  });
  expect(presign.ok(), `template upload presign failed: ${presign.status()} ${await presign.text()}`).toBe(true);
  const { data: upload } = (await presign.json()) as { data: { path: string; uploadUrl: string } };

  const put = await page.request.put(upload.uploadUrl, {
    data: pdf,
    headers: { 'content-type': 'application/pdf' },
  });
  expect(put.ok(), `template PDF upload failed: ${put.status()} ${await put.text()}`).toBe(true);

  const created = await page.request.post('/api/v1/esign/templates', {
    data: {
      communityId,
      name: `E2E Violation Acknowledgment ${Date.now()}`,
      templateType: 'violation_ack',
      sourceDocumentPath: upload.path,
      fieldsSchema: VIOLATION_FIELDS,
    },
  });
  expect(created.ok(), `template create failed: ${created.status()} ${await created.text()}`).toBe(true);
  const { data: template } = (await created.json()) as { data: { id: number } };
  expect(template.id).toBeTruthy();
  return template;
}

async function assertPdfJsAssetsReachable(page: Page) {
  const [moduleResponse, workerResponse] = await Promise.all([
    page.request.get('/pdfjs/pdf.mjs'),
    page.request.get('/pdfjs/pdf.worker.min.mjs'),
  ]);

  expect(moduleResponse.status()).toBe(200);
  expect(workerResponse.status()).toBe(200);
}

async function expectPdfPreviewCanvas(page: Page, timeout = 30_000) {
  const canvas = page.locator('canvas').first();
  const previewUnavailable = page.getByText(/preview unavailable/i).first();

  await expect
    .poll(
      async () => {
        if (await previewUnavailable.count()) {
          return 'preview_unavailable';
        }

        if (await canvas.count()) {
          return (await canvas.isVisible()) ? 'canvas' : 'pending';
        }

        return 'pending';
      },
      { timeout, message: 'Expected the PDF preview to render a canvas or surface a stable unavailable state.' },
    )
    .toBe('canvas');
}

async function gotoEsignOrSkipForSeedMismatch(
  page: Page,
  communityId: number,
  testInfo: TestInfo,
) {
  const esignPath = `/esign?communityId=${communityId}`;
  const response = await page.request.get(esignPath, { maxRedirects: 0 });
  const redirectLocation = response.headers()['location'] ?? null;
  const responseText = await response.text();

  if (
    redirectLocation?.includes('/dashboard?reason=feature-not-available') ||
    responseText.includes('/dashboard?reason=feature-not-available')
  ) {
    testInfo.skip(
      true,
      // `DEMO_SEED_SYNC_AUTH_USERS=0` was a workaround for the wrapper leaving
      // Supabase pointed at production; the wrapper now redirects Supabase to
      // local and refuses to run otherwise, so the seed is safe with auth sync
      // ON — given local keys. See the script's own usage text.
      'Sunset Condos is not on a hasEsign-enabled plan in this database. Run: scripts/with-env-local-demo-db.sh pnpm seed:demo (supply PROPERTYPRO_LOCAL_SUPABASE_* keys from `supabase status`).',
    );
    return false;
  }

  await page.goto(esignPath, { waitUntil: 'domcontentloaded' });

  const currentUrl = new URL(page.url());
  expect(
    currentUrl.pathname,
    `Expected /esign after CAM login, but landed on ${page.url()} (initial /esign response: ${response.status()}${redirectLocation ? ` -> ${redirectLocation}` : ''})`,
  ).toBe('/esign');

  return true;
}

test.describe.configure({ mode: 'serial' });

test.describe('E-Sign send flow (CAM)', () => {
  // Raised from 120s when the single-page form became the four-step builder.
  // The flow legitimately does more than it used to — one more route to
  // compile, and a stepped UI in front of the send — and at 120s all three
  // attempts died mid-navigation to the signing page, each one getting
  // further than the last as the dev server's caches warmed. That is a budget
  // that no longer fits, not a hang.
  //
  // Raised 180s -> 240s on 2026-09-05. This block crosses roughly five routes
  // and mounts PDF.js twice, and it was failing at EXACTLY 3.0m — the cap, not
  // an assertion. That distinction matters beyond pass/fail: a block that hits
  // its cap reports "Test timeout of 180000ms exceeded" and names nothing, so
  // the run tells you only that it was slow somewhere. The swallowed-click
  // fixes below should reclaim most of the time on their own; the wider cap is
  // here so that if it fails again it fails AT an assertion, with a name.
  test.setTimeout(240_000);

  test('CAM sends Violation Acknowledgment; public signer types, draws and completes', async ({
    page,
  }, testInfo) => {
    const { communityId } = await loginAs(page, 'cam', {
      communitySlug: SUNSET_CONDOS_SLUG,
    });

    if (!(await gotoEsignOrSkipForSeedMismatch(page, communityId, testInfo))) {
      return;
    }

    // The single-page form became a four-step builder. The E-Sign screen's own
    // link still lands on it, at step 1.
    await clickWhenHydrated(page.getByRole('link', { name: /Send Document/i }));
    // `exact` matters: without it this also matches the global search button,
    // whose aria-label is "Search documents, residents, meetings".
    await expect(
      page.getByRole('button', { name: 'Document', exact: true }),
    ).toBeVisible({ timeout: 30_000 });

    // The template is made here, through the same upload and create routes the
    // templates screen uses, rather than read from the seed: the demo seed no
    // longer carries custom templates (it sends starter forms instead), and a
    // template this spec owns cannot drift from the fields it fills in below.
    // What this spec is here to exercise is the builder and everything
    // downstream of it.
    const violationTemplate = await createViolationTemplate(page, communityId);

    await page.goto(
      `/esign/submissions/new?communityId=${communityId}&templateId=${violationTemplate.id}`,
      { waitUntil: 'domcontentloaded' },
    );

    // Seeded from a template, the builder opens on Recipients — the one thing a
    // template cannot supply. The role arrives filled in; the person does not.
    // Waiting for the seeded value also waits out hydration, since this step is
    // only rendered by a client effect.
    await expect(page.getByLabel(/^Role/)).toHaveValue('owner', { timeout: 30_000 });

    await page.getByPlaceholder('Alice Alvarez').fill('Tenant One');
    await page.getByPlaceholder('alice@example.com').fill('tenant.one@sunset.local');

    // Straight to Review via the stepper, rather than Next twice. Stepping
    // through Place fields mounts PDF.js and renders the document, and this
    // spec's expensive half is still ahead of it — the public signing page,
    // whose first compile the assertions below already budget 30-60s for. The
    // step is not skipped so much as not paid for twice: the stepper only
    // enables Review once every recipient has a field, which is the rule that
    // step exists to enforce, and the editor itself is covered by
    // `__tests__/esign/esign-builder.test.tsx`.
    await clickWhenHydrated(page.getByRole('button', { name: 'Review', exact: true }));
    await expect(page.getByText('tenant.one@sunset.local')).toBeVisible({
      timeout: 30_000,
    });

    const createResponsePromise = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        r.url().includes('/api/v1/esign/submissions') &&
        r.ok(),
      { timeout: 120_000 },
    );

    await clickWhenHydrated(page.getByRole('button', { name: /Send for Signing/i }));
    const createResp = await createResponsePromise;
    const createJson = (await createResp.json()) as {
      data: {
        submission: { id: number; externalId: string };
        signers: Array<{ id: number }>;
      };
    };
    const submissionId = createJson.data.submission.id;
    const externalId = createJson.data.submission.externalId;
    const signerId = createJson.data.signers[0]?.id;
    expect(submissionId).toBeTruthy();
    expect(externalId).toBeTruthy();
    expect(signerId).toBeTruthy();

    // Settle the client-side navigation Send-for-Signing kicked off BEFORE
    // navigating away. `page.goto` issued while another navigation is in flight
    // aborts it, which is the observed
    // `page.goto: net::ERR_ABORTED; maybe frame was detached?`.
    await page.waitForURL((url) => url.pathname.endsWith(`/submissions/${submissionId}`), {
      timeout: 30_000,
    });

    // The link is not in any response but this one, which records that it was asked for.
    const signingPath = await page.evaluate(
      async ({ id, signer }) => {
        const communityId = Number(new URLSearchParams(window.location.search).get('communityId'));
        const response = await fetch(`/api/v1/esign/submissions/${id}/signers/${signer}/link`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ communityId }),
        });
        const { data } = (await response.json()) as { data: { url: string } };
        return new URL(data.url).pathname;
      },
      { id: submissionId, signer: signerId as number },
    );
    expect(signingPath).toContain(`/sign/${externalId}/`);

    await page.goto(signingPath, { waitUntil: 'domcontentloaded' });

    await assertPdfJsAssetsReachable(page);
    // `/sign/[externalId]/[slug]` is a route this run has not compiled yet, and
    // `domcontentloaded` returns before it has rendered. Measured: this assertion
    // passes comfortably when the spec runs alone but fails DETERMINISTICALLY at
    // the 5s default in a full-suite run, where the dev server has already
    // compiled ~20 other routes — it is first-compile latency, not missing
    // content. Neighbouring assertions in this file already allow 30-60s for the
    // same reason. The assertion itself is unchanged.
    await expect(
      page.getByRole('heading', { level: 1, name: /asked you to sign/i }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/tenant\.one@sunset\.local/i)).toBeVisible({
      timeout: 30_000,
    });
    await expectPdfPreviewCanvas(page);
    await expect(page.getByText('PDF Document Preview')).toHaveCount(0);

    // Real keystrokes, not `fill`: `fill` sets the value in one event and cannot
    // see a field that loses focus after the first character.
    const ownerName = page.getByRole('textbox', { name: /Owner Name/i });
    await ownerName.click();
    await page.keyboard.type('Tenant Łukasz One');
    await expect(ownerName).toHaveValue('Tenant Łukasz One');
    const unitNumber = page.getByRole('textbox', { name: /Unit Number/i });
    await unitNumber.click();
    await page.keyboard.type('101');
    await expect(unitNumber).toHaveValue('101');

    await page.getByLabel(/Correction Deadline/i).fill('2027-01-15');

    // The overlays below are on a page this run has just navigated to, so each
    // one is in the swallowed-click window that `clickWhenHydrated` closes: a
    // click into unhydrated markup is lost, and no timeout can recover it.
    await clickWhenHydrated(page.getByRole('button', { name: /^Date/i }).first());
    await clickWhenHydrated(
      page.getByRole('checkbox', { name: /I acknowledge receipt of this violation notice/i }),
    );
    await clickWhenHydrated(
      page.getByRole('checkbox', { name: /I agree to take corrective action/i }),
    );

    // The dialog opens on Type with the signer's name filled in (C45). Draw is
    // the tab exercised here, because it is the one only a real stroke on the
    // real canvas can prove. `Owner Signature` is the last control that needs
    // the hydration guard; everything after it lives inside the dialog, which
    // only exists because a client-side interaction opened it.
    await clickWhenHydrated(page.getByRole('button', { name: /Owner Signature/i }));
    await expect(page.getByLabel('Your full name')).toHaveValue('Tenant One');
    await page.getByRole('dialog').getByRole('tab', { name: /Draw/ }).click();
    const canvas = page.getByRole('dialog').locator('canvas');
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + 40, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(box.x + 40 + i * 8, box.y + box.height / 2 + Math.sin(i) * 20);
    }
    await page.mouse.up();
    await page.getByRole('button', { name: 'Confirm' }).click();

    await page.getByRole('checkbox', { name: /I agree to sign it electronically/i }).check();
    // Bare click: every control above has already responded, so hydration is
    // not in question.
    await page.getByRole('button', { name: 'Finish' }).click();

    // Finish posts and then re-renders; the default 5s budget was being spent
    // on the round trip.
    await expect(page.getByRole('heading', { name: /^You signed/i })).toBeVisible({
      timeout: 30_000,
    });

    await loginAs(page, 'cam', {
      communitySlug: SUNSET_CONDOS_SLUG,
    });
    await page.goto(`/esign/submissions/${submissionId}?communityId=${communityId}`, {
      waitUntil: 'domcontentloaded',
    });

    await expectPdfPreviewCanvas(page);
    await expect(page.getByText('PDF preview unavailable')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /Download Signed Document/i }),
    ).toBeVisible();
  });
});

test.describe('Library documents (board admin → tenant)', () => {
  // Raised 120s -> 180s for the same reason as the block above: its retry was
  // observed at 2.1m, i.e. past the cap, so the failure it reported was the
  // budget rather than whatever was actually slow. It uploads a file, waits on
  // a POST, mounts PDF.js twice and logs in twice.
  test.setTimeout(180_000);

  test('board admin uploads a PDF to the library; tenant sees it on mobile documents', async ({
    page,
  }) => {
    const { communityId } = await loginAs(page, 'board_president', {
      communitySlug: SUNSET_CONDOS_SLUG,
    });
    const uniqueTitle = `E2E Library Doc ${Date.now()}`;

    await page.goto(`/communities/${communityId}/documents`, {
      waitUntil: 'domcontentloaded',
    });

    // First compile of this route, same reason the neighbouring assertions in
    // this file carry 30-60s budgets rather than the 5s default.
    await expect(
      page.locator('#main-content').getByRole('heading', { name: /^Documents$/i }),
    ).toBeVisible({ timeout: 30_000 });

    // Category pills load async.
    //
    // The pill is "Governing Documents", NOT "Rules & Regulations". No category
    // by that name exists — `document_categories` has `Rules` (0 documents) and
    // `Governing Documents` (13), and the doc this test goes on to open,
    // "Sunset Condos Annual Budget", is itself in `Governing Documents`. So the
    // old locator asked for a pill that could never render and then burned its
    // full 60s budget; the assertion was self-inconsistent with the very next
    // line.
    const categoryTab = page.getByRole('button', { name: /^Governing Documents$/i });
    await expect(categoryTab).toBeVisible({ timeout: 60_000 });
    await clickWhenHydrated(categoryTab);

    // Bare click: the pill above has already responded, so hydration is proven
    // for this page. And `getByText` matches the TEXT node, whose clickable
    // ancestor is what carries the handler — `waitForHydrated` probes the
    // matched node and would find no `onClick` on it.
    const seededDoc = page.getByText('Sunset Condos Annual Budget').first();
    await expect(seededDoc).toBeVisible({ timeout: 30_000 });
    await seededDoc.click();
    await assertPdfJsAssetsReachable(page);
    await expectPdfPreviewCanvas(page);
    await expect(page.locator('iframe')).toHaveCount(0);

    await page.getByRole('button', { name: /Open upload panel/i }).click();

    await page.setInputFiles('input[type="file"][accept]', FIXTURE_PDF);

    // The upload queue: one row per chosen file, its category pre-selected
    // from the pill above, its title editable (labelled "Title").
    await page.getByLabel('Title', { exact: true }).fill(uniqueTitle);

    const createDocResponse = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        r.url().includes('/api/v1/documents') &&
        r.ok(),
      { timeout: 120_000 },
    );

    // Bare click: the panel's file input already responded, so the queue is hydrated.
    await page.getByRole('button', { name: /^Post 1 now$/ }).click();
    const docResp = await createDocResponse;
    expect(docResp.ok(), `POST /api/v1/documents failed: ${docResp.status()}`).toBeTruthy();

    // A fully successful send closes the panel; its row list goes with it.
    await expect(page.getByRole('list', { name: 'Files to upload' })).toBeHidden({
      timeout: 120_000,
    });
    await expect(page.getByText(uniqueTitle)).toBeVisible({ timeout: 30_000 });
    await page.getByText(uniqueTitle).click();
    await expectPdfPreviewCanvas(page);
    await expect(page.locator('iframe')).toHaveCount(0);

    await loginAs(page, 'tenant', { communitySlug: SUNSET_CONDOS_SLUG });
    await page.goto(`/mobile/documents?communityId=${communityId}`, {
      waitUntil: 'domcontentloaded',
    });

    // Mobile route, freshly compiled, after a second dev-login. Same budget as
    // every other first-visit assertion in this file.
    await expect(page.getByText(uniqueTitle)).toBeVisible({ timeout: 30_000 });
  });
});
