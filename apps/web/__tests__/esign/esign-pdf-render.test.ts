/**
 * Proves a signature lands where the signing page showed it on a rotated or
 * cropped page, and reads upright, by running the REAL flattener (only storage
 * is stubbed) two ways.
 *
 * The first reads the draw calls the flattener makes and compares them with
 * positions worked out by hand for each rotation. It needs nothing installed,
 * so CI always runs it. The second renders the output with poppler and finds the
 * coloured marks; it is skipped, loudly, when `pdftoppm` is not installed.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PDFDocument, PDFPage, degrees } from 'pdf-lib';
import type { EsignFieldsSchema } from '@propertypro/shared';
import { quadrantPngDataUrl, solidPngDataUrl } from './helpers/solid-png';

const { createAdminClientMock } = vi.hoisted(() => ({ createAdminClientMock: vi.fn() }));
vi.mock('@propertypro/db/supabase/admin', () => ({ createAdminClient: createAdminClientMock }));

import { flattenSignedPdf, placeFieldOnPage } from '../../src/lib/services/esign-pdf-service';

const hasPdftoppm = spawnSync('pdftoppm', ['-v']).error === undefined;
if (!hasPdftoppm) {
  console.warn('SKIPPED esign-pdf-render: pdftoppm (poppler) is not installed, so rendered placement is not checked here.');
}

const RED: [number, number, number] = [255, 0, 0];
const GREEN: [number, number, number] = [0, 255, 0];
const BLUE: [number, number, number] = [0, 0, 255];
const BLACK: [number, number, number] = [0, 0, 0];

interface Ppm {
  width: number;
  height: number;
  pixels: Buffer;
}

function readPpm(file: string): Ppm {
  const bytes = fs.readFileSync(file);
  // "P6\nW H\n255\n" then raw RGB.
  let offset = 0;
  const tokens: string[] = [];
  while (tokens.length < 4) {
    while (/\s/.test(String.fromCharCode(bytes[offset]!))) offset++;
    let token = '';
    while (!/\s/.test(String.fromCharCode(bytes[offset]!))) token += String.fromCharCode(bytes[offset++]!);
    tokens.push(token);
  }
  offset++;
  return { width: Number(tokens[1]), height: Number(tokens[2]), pixels: bytes.subarray(offset) };
}

/** Centroid and extent of pixels close to a colour. */
function findColour(ppm: Ppm, colour: [number, number, number]) {
  let count = 0;
  let sx = 0;
  let sy = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let y = 0; y < ppm.height; y++) {
    for (let x = 0; x < ppm.width; x++) {
      const i = (y * ppm.width + x) * 3;
      const near =
        Math.abs(ppm.pixels[i]! - colour[0]) < 60 &&
        Math.abs(ppm.pixels[i + 1]! - colour[1]) < 60 &&
        Math.abs(ppm.pixels[i + 2]! - colour[2]) < 60;
      if (!near) continue;
      count++;
      sx += x;
      sy += y;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return { count, cx: sx / Math.max(count, 1), cy: sy / Math.max(count, 1), minX, maxX, minY, maxY };
}

let workDir = '';
beforeAll(() => {
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'esign-render-'));
});
afterAll(() => {
  if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
});

const FIELD = { x: 20, y: 30, width: 40, height: 20 };

async function renderCase(rotation: 0 | 90 | 180 | 270, cropBox: { x: number; y: number; width: number; height: number } | null) {
  const source = await PDFDocument.create();
  const page = source.addPage([612, 792]);
  page.setRotation(degrees(rotation));
  if (cropBox) page.setCropBox(cropBox.x, cropBox.y, cropBox.width, cropBox.height);
  const sourceBytes = await source.save();
  createAdminClientMock.mockReturnValue({
    storage: {
      from: () => ({ download: async () => ({ data: new Blob([Buffer.from(sourceBytes)]), error: null }) }),
    },
  });

  // The box as the signer saw it, so the image has the box's aspect ratio.
  const box = cropBox ?? { x: 0, y: 0, width: 612, height: 792 };
  const placed = placeFieldOnPage({ box, rotation }, FIELD);
  const imageWidth = Math.round(placed.width * 2);
  const imageHeight = Math.round(placed.height * 2);

  const schema: EsignFieldsSchema = {
    version: 1,
    signerRoles: ['signer'],
    fields: [{ id: 'sig', type: 'signature', signerRole: 'signer', page: 0, required: true, ...FIELD }],
  };
  const bytes = await flattenSignedPdf(
    'source.pdf',
    [
      {
        role: 'signer',
        signed_values: {
          sig: {
            fieldId: 'sig',
            type: 'signature',
            value: quadrantPngDataUrl(imageWidth, imageHeight, [RED, GREEN, BLUE, BLACK]),
            signedAt: '2026-11-30T00:00:00.000Z',
          },
        },
      },
    ],
    schema,
  );

  const pdfPath = path.join(workDir, `case-${rotation}-${cropBox ? 'crop' : 'media'}.pdf`);
  const outPrefix = pdfPath.replace(/\.pdf$/, '');
  fs.writeFileSync(pdfPath, bytes);
  execFileSync('pdftoppm', ['-r', '72', '-cropbox', '-singlefile', pdfPath, outPrefix]);
  return { ppm: readPpm(`${outPrefix}.ppm`), displayWidth: rotation % 180 ? box.height : box.width, displayHeight: rotation % 180 ? box.width : box.height };
}

describe.skipIf(!hasPdftoppm)('flattened signature, rendered', () => {
  const crop = { x: 40, y: 60, width: 400, height: 600 };
  const cases: Array<[0 | 90 | 180 | 270, typeof crop | null]> = [];
  for (const rotation of [0, 90, 180, 270] as const) {
    cases.push([rotation, null], [rotation, crop]);
  }

  it.each(cases)('rotation %i, %j: lands in the box the viewer showed, upright', async (rotation, cropBox) => {
    const { ppm, displayWidth, displayHeight } = await renderCase(rotation, cropBox);

    // The rendered page is the displayed page: same size the viewer used.
    expect(ppm.width).toBeCloseTo(displayWidth, -1);
    expect(ppm.height).toBeCloseTo(displayHeight, -1);

    const boxLeft = (FIELD.x / 100) * ppm.width;
    const boxTop = (FIELD.y / 100) * ppm.height;
    const boxRight = ((FIELD.x + FIELD.width) / 100) * ppm.width;
    const boxBottom = ((FIELD.y + FIELD.height) / 100) * ppm.height;

    const red = findColour(ppm, RED);
    const green = findColour(ppm, GREEN);
    const blue = findColour(ppm, BLUE);
    expect(red.count).toBeGreaterThan(50);

    // Every mark sits inside the displayed box (a pixel of slack for resampling).
    for (const mark of [red, green, blue]) {
      expect(mark.minX).toBeGreaterThanOrEqual(boxLeft - 2);
      expect(mark.maxX).toBeLessThanOrEqual(boxRight + 2);
      expect(mark.minY).toBeGreaterThanOrEqual(boxTop - 2);
      expect(mark.maxY).toBeLessThanOrEqual(boxBottom + 2);
    }
    // Upright: red is top-left, green top-right, blue bottom-left.
    expect(red.cx).toBeLessThan(green.cx);
    expect(red.cy).toBeLessThan(blue.cy);
    expect(Math.abs(red.cy - green.cy)).toBeLessThan(4);
    expect(Math.abs(red.cx - blue.cx)).toBeLessThan(4);
  });
});

describe.skipIf(!hasPdftoppm)('flattened signature image fit', () => {
  it('keeps the drawing\'s aspect ratio and centres it in the box instead of stretching it', async () => {
    const source = await PDFDocument.create();
    source.addPage([612, 792]);
    const sourceBytes = await source.save();
    createAdminClientMock.mockReturnValue({
      storage: { from: () => ({ download: async () => ({ data: new Blob([Buffer.from(sourceBytes)]), error: null }) }) },
    });

    // A box about 245 x 158 points that a 10:1 drawing must fit by width.
    const box = { x: 20, y: 30, width: 40, height: 20 };
    const bytes = await flattenSignedPdf(
      'source.pdf',
      [{
        role: 'signer',
        signed_values: {
          sig: { fieldId: 'sig', type: 'signature', value: solidPngDataUrl(200, 20, RED), signedAt: 'x' },
        },
      }],
      {
        version: 1,
        signerRoles: ['signer'],
        fields: [{ id: 'sig', type: 'signature', signerRole: 'signer', page: 0, required: true, ...box }],
      },
    );
    const pdfPath = path.join(workDir, 'fit.pdf');
    fs.writeFileSync(pdfPath, bytes);
    execFileSync('pdftoppm', ['-r', '72', '-singlefile', pdfPath, path.join(workDir, 'fit')]);
    const ppm = readPpm(path.join(workDir, 'fit.ppm'));
    const red = findColour(ppm, RED);

    const boxWidth = 0.4 * 612;
    const boxHeight = 0.2 * 792;
    const boxCentreY = 0.3 * 792 + boxHeight / 2;
    expect(red.maxX - red.minX + 1).toBeGreaterThan(boxWidth - 3);
    expect(red.maxX - red.minX + 1).toBeLessThan(boxWidth + 3);
    expect(red.maxY - red.minY + 1).toBeCloseTo(boxWidth / 10, -1); // a tenth as tall as it is wide
    expect(red.cy).toBeCloseTo(boxCentreY, -1);
  });
});

// ---------------------------------------------------------------------------
// The same placement, read off the draw calls (no poppler needed)
// ---------------------------------------------------------------------------

type Rotation = 0 | 90 | 180 | 270;

/** Where a rectangle drawn at (x, y) with size w x h and turned counter-clockwise by `angle` has its centre. */
function drawnCentre(call: { x: number; y: number; width: number; height: number; angle: number }) {
  const a = call.width / 2;
  const b = call.height / 2;
  const turned: Record<number, [number, number]> = {
    0: [a, b],
    90: [-b, a],
    180: [-a, -b],
    270: [b, -a],
  };
  const [dx, dy] = turned[call.angle]!;
  return { x: call.x + dx, y: call.y + dy };
}

async function stubSource(rotation: Rotation, cropBox: { x: number; y: number; width: number; height: number } | null) {
  const source = await PDFDocument.create();
  const page = source.addPage([612, 792]);
  page.setRotation(degrees(rotation));
  if (cropBox) page.setCropBox(cropBox.x, cropBox.y, cropBox.width, cropBox.height);
  const sourceBytes = await source.save();
  createAdminClientMock.mockReturnValue({
    storage: {
      from: () => ({ download: async () => ({ data: new Blob([Buffer.from(sourceBytes)]), error: null }) }),
    },
  });
}

const crop = { x: 40, y: 60, width: 400, height: 600 };
// Worked out by hand. The field spans 20-60% across and 30-50% down the page as
// displayed, so its centre is 40% across and 40% down. A page shown turned
// clockwise by R is drawn on counter-clockwise by R, so the display's left edge
// is the page's bottom edge at 90, its right edge at 180, and so on.
const CENTRES: Array<[Rotation, typeof crop | null, number, number]> = [
  [0, null, 244.8, 475.2],
  [90, null, 244.8, 316.8],
  [180, null, 367.2, 316.8],
  [270, null, 367.2, 475.2],
  [0, crop, 200, 420],
  [90, crop, 200, 300],
  [180, crop, 280, 300],
  [270, crop, 280, 420],
];

describe('flattened marks, by the draw calls', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(CENTRES)('rotation %i, crop %j: the signature is centred at (%d, %d), turned to read upright', async (rotation, cropBox, cx, cy) => {
    await stubSource(rotation, cropBox);
    const drawImage = vi.spyOn(PDFPage.prototype, 'drawImage');
    await flattenSignedPdf(
      'source.pdf',
      [
        {
          role: 'signer',
          signed_values: {
            sig: {
              fieldId: 'sig',
              type: 'signature',
              value: quadrantPngDataUrl(40, 20, [RED, GREEN, BLUE, BLACK]),
              signedAt: '2026-11-30T00:00:00.000Z',
            },
          },
        },
      ],
      {
        version: 1,
        signerRoles: ['signer'],
        fields: [{ id: 'sig', type: 'signature', signerRole: 'signer', page: 0, required: true, ...FIELD }],
      },
    );

    expect(drawImage).toHaveBeenCalledTimes(1);
    const [, options] = drawImage.mock.calls[0]!;
    const angle = (options!.rotate as { angle: number }).angle;
    expect(angle).toBe(rotation);
    const centre = drawnCentre({
      x: options!.x as number,
      y: options!.y as number,
      width: options!.width as number,
      height: options!.height as number,
      angle,
    });
    expect(centre.x).toBeCloseTo(cx, 3);
    expect(centre.y).toBeCloseTo(cy, 3);
    // 2:1 drawing in a wider box: fits by height, never stretched.
    expect((options!.width as number) / (options!.height as number)).toBeCloseTo(2, 5);
  });

  it('draws text from the box\'s left edge and vertical middle, turned with the page', async () => {
    const field = { id: 'name', type: 'text' as const, signerRole: 'signer', page: 0, required: true, ...FIELD };
    const run = async (rotation: Rotation) => {
      await stubSource(rotation, null);
      const drawText = vi.spyOn(PDFPage.prototype, 'drawText');
      await flattenSignedPdf(
        'source.pdf',
        [{ role: 'signer', signed_values: { name: { fieldId: 'name', type: 'text', value: 'Ada Lovelace', signedAt: 'x' } } }],
        { version: 1, signerRoles: ['signer'], fields: [field] },
      );
      expect(drawText).toHaveBeenCalledTimes(1);
      const call = drawText.mock.calls[0]!;
      drawText.mockRestore();
      return { text: call[0], ...call[1]! };
    };

    // Upright page: the box's lower-left is (122.4, 396); 12pt text sits 2pt in
    // and (158.4 - 12 * 0.73) / 2 = 74.82 up.
    const upright = await run(0);
    expect(upright.text).toBe('Ada Lovelace');
    expect(upright.x).toBeCloseTo(124.4, 3);
    expect(upright.y).toBeCloseTo(470.82, 3);
    expect((upright.rotate as { angle: number }).angle).toBe(0);

    // Turned 90: the lower-left of the box is (306, 158.4) and "up" for the
    // text is toward smaller x, so the baseline offset (122.4 - 8.76) / 2 = 56.82 comes off x.
    const turned = await run(90);
    expect(turned.x).toBeCloseTo(249.18, 3);
    expect(turned.y).toBeCloseTo(160.4, 3);
    expect((turned.rotate as { angle: number }).angle).toBe(90);
  });
});
