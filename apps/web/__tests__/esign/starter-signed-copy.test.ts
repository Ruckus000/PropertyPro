/**
 * The signed copy of a starter form prints answers the way the form prints its
 * own values (design review R19): Liberation Sans in the box, and a tick drawn
 * as two strokes inside the printed square. Every other document keeps the
 * flattener's own style, chosen by where the source file is stored.
 */
import { describe, expect, it, vi } from 'vitest';

const { createAdminClientMock } = vi.hoisted(() => ({ createAdminClientMock: vi.fn() }));
vi.mock('@propertypro/db/supabase/admin', () => ({ createAdminClient: createAdminClientMock }));

import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { STARTER_FORMS } from '../../src/lib/esign/starters/definitions';
import { checkStarterInput } from '../../src/lib/esign/starters/input';
import { renderStarter } from '../../src/lib/esign/starters/render';
import { flattenSignedPdf, isStarterSourcePath, loadStarterFontBytes } from '../../src/lib/services/esign-pdf-service';
import { drawnImages, drawnPaths, drawnTexts } from './helpers/starter-checks';
import { solidPngDataUrl } from './helpers/solid-png';

const pet = STARTER_FORMS.find((form) => form.key === 'pet-registration')!;

async function signedCopy(sourcePath: string, answers: { petName?: string; breed?: string; signature?: boolean } = {}) {
  const { printed } = checkStarterInput(pet, 'condo_718', { signerName: 'Maria Pena', unit: '304', details: {} });
  const rendered = await renderStarter(
    pet,
    { communityType: 'condo_718', associationName: 'Sunset Condos', addressLine: '', contactLine: '', values: printed, draft: true, reference: null },
    loadStarterFontBytes(),
  );
  createAdminClientMock.mockReturnValue({
    storage: { from: () => ({ download: async () => ({ data: new Blob([Buffer.from(rendered.pdfBytes)]), error: null }) }) },
  });
  const schema = structuredClone(rendered.fieldsSchema);
  if (!answers.signature) schema.fields.find((field) => field.id === 'signature')!.required = false;
  const at = '2026-12-05T15:00:00.000Z';
  const value = (fieldId: string, type: string, v: string) => ({ fieldId, type, value: v, signedAt: at });
  const signed = await flattenSignedPdf(
    sourcePath,
    [
      {
        role: 'resident',
        signedValues: {
          pet_kind: value('pet_kind', 'text', 'Dog'),
          pet_name: value('pet_name', 'text', answers.petName ?? 'Biscuit'),
          pet_weight: value('pet_weight', 'text', '28'),
          pet_breed: value('pet_breed', 'text', answers.breed ?? 'Beagle mix'),
          ...(answers.signature ? { signature: value('signature', 'signature', solidPngDataUrl(300, 80, [20, 20, 20])) } : {}),
          pet_facts_true: value('pet_facts_true', 'checkbox', 'true'),
          date_signed: value('date_signed', 'date', 'December 5, 2026'),
        },
      },
    ],
    schema,
  );
  const tick = rendered.layout.slots.get('pet_facts_true')!.rect;
  const strokesInTick = (await drawnPaths(signed)).filter(
    (path) =>
      path.length === 2 &&
      path.every(([x, y]) => x > tick.x + 15 && x < tick.x + tick.w - 15 && y > tick.y + 15 && y < tick.y + tick.h - 15),
  );
  const doc = await PDFDocument.load(signed);
  const fontDict = doc.getPage(0).node.Resources()!.lookup(PDFName.of('Font'), PDFDict);
  // Distinct embedded faces; the regular face's name is `LiberationSans-<n>`.
  const fonts = [
    ...new Set(fontDict.keys().map((key) => String((doc.context.lookup(fontDict.get(key)) as PDFDict).get(PDFName.of('BaseFont'))))),
  ];
  return { strokesInTick, fonts, images: await drawnImages(signed), texts: await drawnTexts(signed), slots: rendered.layout.slots };
}

describe('the signed copy of a starter form', () => {
  it('is told apart by its storage folder', () => {
    expect(isStarterSourcePath('communities/7/esign-starters/abc.pdf')).toBe(true);
    expect(isStarterSourcePath('communities/7/esign-templates/abc.pdf')).toBe(false);
    expect(isStarterSourcePath('x/communities/7/esign-starters/abc.pdf')).toBe(false);
  });

  it('draws the tick as two strokes inside the printed square, and answers in Liberation Sans', async () => {
    const { strokesInTick, fonts } = await signedCopy('communities/7/esign-starters/abc.pdf');
    expect(strokesInTick).toHaveLength(2);
    // Two Liberation Sans faces: the form's own (embedded when it was drawn) and the answers'.
    expect(fonts.filter((name) => /^\/LiberationSans-\d+$/.test(name))).toHaveLength(2);
    expect(fonts.some((name) => name.includes('DejaVuSans'))).toBe(false);
  });

  it('leaves any other document in the flattener’s own style', async () => {
    const { strokesInTick, fonts } = await signedCopy('communities/7/esign-templates/abc.pdf');
    expect(strokesInTick).toHaveLength(0);
    expect(fonts.filter((name) => /^\/LiberationSans-\d+$/.test(name))).toHaveLength(1);
    expect(fonts.some((name) => name.includes('DejaVuSans'))).toBe(true);
  });

  it('signs on the signature line from the left, as a pen would, and keeps other documents centred', async () => {
    const starter = await signedCopy('communities/7/esign-starters/abc.pdf', { signature: true });
    const box = starter.slots.get('signature')!.rect;
    expect(starter.images).toHaveLength(1);
    expect(starter.images[0]!.x).toBeCloseTo(box.x + 14, 3);
    expect(starter.images[0]!.y).toBeCloseTo(box.y + 10, 3);
    const other = await signedCopy('communities/7/esign-templates/abc.pdf', { signature: true });
    expect(other.images[0]!.x).toBeGreaterThan(box.x + 14 + 1);
  });

  it('draws an answer Liberation Sans cannot print in DejaVu Sans', async () => {
    const { fonts } = await signedCopy('communities/7/esign-starters/abc.pdf', { petName: 'Lǎo' });
    expect(fonts.some((name) => name.includes('DejaVuSans'))).toBe(true);
  });

  it('fits a very long answer under the box’s label instead of over it', async () => {
    const breed = 'Beagle and basset mix, brown and white, '.repeat(25).trim();
    const { texts, slots } = await signedCopy('communities/7/esign-starters/abc.pdf', { breed });
    const box = slots.get('pet_breed')!.rect;
    const top = box.y + box.h;
    const inBox = texts.filter((run) => run.x >= box.x && run.x < box.x + box.w && run.y > box.y && run.y < top);
    // The form's own label (7.5 pt) and hint (7 pt) sit 9.5 pt under the top edge.
    const answer = inBox.filter((run) => !(run.size <= 7.5 && Math.abs(run.y - (top - 9.5)) < 0.01));
    expect(answer.length).toBeGreaterThan(3);
    for (const run of answer) {
      expect(run.y + run.size * 0.75, `answer line at ${run.y}`).toBeLessThanOrEqual(top - 12);
      expect(run.y - run.size * 0.25, `answer line at ${run.y}`).toBeGreaterThanOrEqual(box.y);
    }
  });
});
