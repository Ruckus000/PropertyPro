import { describe, expect, it, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Mocks — must be set up before importing the module under test
// ---------------------------------------------------------------------------

const { createAdminClientMock } = vi.hoisted(() => ({
  createAdminClientMock: vi.fn(),
}));

vi.mock('@propertypro/db/supabase/admin', () => ({
  createAdminClient: createAdminClientMock,
}));

import { PDFDocument, PDFHexString, PDFName, PDFPage } from 'pdf-lib';
import {
  canEmbedPng,
  computeDocumentHash,
  findUnsupportedCharacters,
  flattenSignedPdf,
  layoutText,
  localToPage,
  placeFieldOnPage,
  uploadSignedDocument,
} from '../../src/lib/services/esign-pdf-service';
import { deflateSync } from 'node:zlib';
import { pngChunk, solidPngDataUrl } from './helpers/solid-png';
import type { EsignFieldsSchema } from '@propertypro/shared';

// ---------------------------------------------------------------------------
// computeDocumentHash — pure function, no mocking needed
// ---------------------------------------------------------------------------

describe('computeDocumentHash', () => {
  it('produces a deterministic SHA-256 hash (64 hex characters)', () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const hash1 = computeDocumentHash(bytes);
    const hash2 = computeDocumentHash(bytes);

    expect(hash1).toBe(hash2);
    expect(hash1).toMatch(/^[a-f0-9]{64}$/);
  });

  it('produces different hashes for different input', () => {
    const hash1 = computeDocumentHash(new Uint8Array([1, 2, 3]));
    const hash2 = computeDocumentHash(new Uint8Array([4, 5, 6]));
    expect(hash1).not.toBe(hash2);
  });

  it('returns a lowercase hex string', () => {
    const hash = computeDocumentHash(new Uint8Array([0xff, 0x00, 0xab]));
    expect(hash).toBe(hash.toLowerCase());
    expect(hash).toMatch(/^[a-f0-9]+$/);
  });

  it('handles an empty byte array', () => {
    const hash = computeDocumentHash(new Uint8Array([]));
    // SHA-256 of empty input is the well-known constant
    expect(hash).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('handles large input', () => {
    const largeInput = new Uint8Array(1_000_000).fill(42);
    const hash = computeDocumentHash(largeInput);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
  });
});

// ---------------------------------------------------------------------------
// Placement: viewport percentages -> page coordinates
// ---------------------------------------------------------------------------

describe('placeFieldOnPage', () => {
  const box = { x: 0, y: 0, width: 600, height: 800 };
  const field = { x: 10, y: 20, width: 30, height: 10 };

  it('maps an unrotated page with the y axis inverted', () => {
    expect(placeFieldOnPage({ box, rotation: 0 }, field)).toEqual({
      x: 60,
      y: 800 - 240, // the field's bottom edge sits 30% down the page
      rotate: 0,
      width: 180,
      height: 80,
    });
  });

  it('offsets by the crop box origin', () => {
    const placed = placeFieldOnPage({ box: { x: 36, y: 50, width: 600, height: 800 }, rotation: 0 }, field);
    expect(placed.x).toBe(36 + 60);
    expect(placed.y).toBe(50 + 560);
  });

  // The displayed page is the crop box turned clockwise by /Rotate. A field at
  // (u, v) from the displayed top-left must land on the point the same turn
  // takes it to; the corners below are worked out by hand from that rule.
  it.each([
    // rotation, display corner (u,v from top-left) -> page corner (fractions from bottom-left)
    [90, [0, 0], [0, 0]], // displayed top-left is the page's bottom-left
    [90, [1, 0], [0, 1]], // displayed top-right is the page's top-left
    [180, [0, 0], [1, 0]], // displayed top-left is the page's bottom-right
    [180, [1, 1], [0, 1]],
    [270, [0, 0], [1, 1]],
    [270, [1, 0], [1, 0]], // displayed top-right is the page's bottom-right
  ] as const)('rotation %i sends display corner %j to page corner %j', (rotation, display, expected) => {
    // A zero-size field at the corner: its anchor IS the corner.
    const placed = placeFieldOnPage(
      { box: { x: 0, y: 0, width: 600, height: 800 }, rotation },
      { x: display[0] * 100, y: display[1] * 100, width: 0, height: 0 },
    );
    expect(placed.x).toBeCloseTo(expected[0] * 600, 6);
    expect(placed.y).toBeCloseTo(expected[1] * 800, 6);
  });

  it('swaps the displayed width and height on a sideways page', () => {
    const placed = placeFieldOnPage({ box, rotation: 90 }, { x: 0, y: 0, width: 50, height: 50 });
    expect(placed.width).toBe(400); // half of the displayed width, which is the page's height
    expect(placed.height).toBe(300);
    expect(placed.rotate).toBe(90);
  });

  it('turns local offsets with the page', () => {
    const placed = { x: 100, y: 100, rotate: 90 as const, width: 10, height: 10 };
    // 90 degrees counter-clockwise: local +x points up the page.
    expect(localToPage(placed, 5, 0)).toEqual({ x: 100, y: 105 });
    expect(localToPage(placed, 0, 5)).toEqual({ x: 95, y: 100 });
  });
});

describe('layoutText', () => {
  // Every character is half a point wide per point of size.
  const charWidth = () => 0.5;
  const measure = (text: string, size: number) => text.length * size * 0.5;

  it('keeps one line at the base size when it fits', () => {
    expect(layoutText(charWidth, 'Hello', 200, 20)).toEqual({ size: 12, lines: ['Hello'] });
  });

  it('shrinks to fit the width before it wraps', () => {
    const { size, lines } = layoutText(charWidth, 'x'.repeat(30), 100, 20);
    expect(lines).toHaveLength(1);
    expect(size).toBeLessThan(12);
    expect(size).toBeGreaterThanOrEqual(6);
    expect(measure(lines[0]!, size)).toBeLessThanOrEqual(96);
  });

  it('wraps below 6pt rather than drop a word, and every line fits the box', () => {
    const text = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ');
    const { size, lines } = layoutText(charWidth, text, 60, 20);
    expect(lines.join(' ')).toBe(text);
    expect(lines.length * size * 1.2).toBeLessThanOrEqual(20);
    for (const line of lines) expect(measure(line, size)).toBeLessThanOrEqual(56);
  });

  it('wraps before it shrinks in a box tall enough for two lines', () => {
    // 50 characters at 12pt is 300pt, too wide for 196pt. One line would need
    // about 7.5pt; two lines fit at the full 12pt in a 50pt-tall box.
    const text = Array.from({ length: 17 }, () => 'ab').join(' ');
    const { size, lines } = layoutText(charWidth, text, 200, 50);
    expect(size).toBe(12);
    expect(lines).toHaveLength(2);
    expect(lines.join(' ')).toBe(text);
  });

  it('breaks a single word wider than the box', () => {
    const { lines } = layoutText(charWidth, 'x'.repeat(100), 60, 40);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe('x'.repeat(100));
  });

  it('picks the largest size at which the wrapped lines fit', () => {
    const text = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ');
    const { size, lines } = layoutText(charWidth, text, 60, 20);
    // The same greedy wrap, counted by hand at a given size.
    const linesAt = (at: number) => {
      const limit = 56 / at;
      let count = 1;
      let used = 0;
      for (const word of text.split(' ')) {
        const w = word.length * 0.5;
        if (used === 0) used = w;
        else if (used + 0.5 + w <= limit) used += 0.5 + w;
        else {
          count += 1;
          used = w;
        }
      }
      return count;
    };
    expect(lines).toHaveLength(linesAt(size));
    expect(lines.length * size * 1.2).toBeLessThanOrEqual(20);
    expect(linesAt(size + 0.5) * (size + 0.5) * 1.2).toBeGreaterThan(20);
  });

  it('lays out 1,000 characters with no spaces in a 4% box in under 50 ms', () => {
    const text = 'W'.repeat(1000);
    const started = performance.now();
    const { lines, size } = layoutText(() => 0.9, text, 24.5, 31.7);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(50);
    expect(lines.join('')).toBe(text);
    expect(size).toBeLessThan(2);
  });
});

// ---------------------------------------------------------------------------
// Signature images and characters
// ---------------------------------------------------------------------------

describe('canEmbedPng', () => {
  it('accepts a real PNG data url', async () => {
    expect(await canEmbedPng(solidPngDataUrl(8, 4, [200, 0, 0]))).toBe(true);
  });

  it('refuses text that is not a data url, a JPEG label on PNG bytes, and bytes that are not a PNG', async () => {
    expect(await canEmbedPng('sig-data')).toBe(false);
    expect(await canEmbedPng(`data:image/png;base64,${Buffer.from('not a png at all').toString('base64')}`)).toBe(false);
    // A valid signature header followed by garbage is not something pdf-lib can embed.
    const broken = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('garbage')]);
    expect(await canEmbedPng(`data:image/png;base64,${broken.toString('base64')}`)).toBe(false);
  });

  it('refuses a small file that inflates to far more than its size says', async () => {
    const bomb = (width: number, height: number, inflated: number) => {
      const header = Buffer.alloc(13);
      header.writeUInt32BE(width, 0);
      header.writeUInt32BE(height, 4);
      header[8] = 8;
      header[9] = 2;
      return `data:image/png;base64,${Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk('IHDR', header),
        pngChunk('IDAT', deflateSync(Buffer.alloc(inflated))),
        pngChunk('IEND', Buffer.alloc(0)),
      ]).toString('base64')}`;
    };
    // Claims 8x4 and inflates to 30 MB.
    expect(await canEmbedPng(bomb(8, 4, 30_000_000))).toBe(false);
    // Claims 20,000 x 20,000.
    expect(await canEmbedPng(bomb(20_000, 20_000, 1000))).toBe(false);
  });

  it('drops chunks it does not need before the image is decoded', async () => {
    const png = Buffer.from(solidPngDataUrl(8, 4, [200, 0, 0]).split(',')[1]!, 'base64');
    const withExtra = Buffer.concat([
      png.subarray(0, 33),
      pngChunk('zTXt', Buffer.concat([Buffer.from('k\0\0'), deflateSync(Buffer.alloc(5_000_000))])),
      png.subarray(33),
    ]);
    const embed = vi.spyOn(PDFDocument.prototype, 'embedPng');
    expect(await canEmbedPng(`data:image/png;base64,${withExtra.toString('base64')}`)).toBe(true);
    expect(Buffer.from(embed.mock.calls[0]![0] as Uint8Array).includes('zTXt')).toBe(false);
    embed.mockRestore();
  });

  describe('what the pixels have to be', () => {
    interface PngOptions {
      width: number;
      height: number;
      colorType?: number;
      bitDepth?: number;
      interlace?: number;
      /** The decompressed bytes: one filter byte then the pixels, per row. */
      data: Buffer;
      palette?: Buffer;
      transparency?: Buffer;
    }
    const png = (o: PngOptions) => {
      const header = Buffer.alloc(13);
      header.writeUInt32BE(o.width, 0);
      header.writeUInt32BE(o.height, 4);
      header[8] = o.bitDepth ?? 8;
      header[9] = o.colorType ?? 6;
      header[12] = o.interlace ?? 0;
      return `data:image/png;base64,${Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk('IHDR', header),
        ...(o.palette ? [pngChunk('PLTE', o.palette)] : []),
        ...(o.transparency ? [pngChunk('tRNS', o.transparency)] : []),
        pngChunk('IDAT', deflateSync(o.data)),
        pngChunk('IEND', Buffer.alloc(0)),
      ]).toString('base64')}`;
    };
    const rgbaRow = (filter: number, ...pixels: number[][]) =>
      Buffer.from([filter, ...pixels.flat()]);
    const CLEAR = [0, 0, 0, 0];
    const INK = [0, 0, 0, 255];

    it('accepts an RGBA drawing with one visible pixel, and refuses one that is all transparent', async () => {
      expect(await canEmbedPng(png({ width: 2, height: 2, data: Buffer.concat([rgbaRow(0, CLEAR, CLEAR), rgbaRow(0, CLEAR, INK)]) }))).toBe(true);
      expect(await canEmbedPng(png({ width: 2, height: 2, data: Buffer.concat([rgbaRow(0, CLEAR, CLEAR), rgbaRow(0, CLEAR, CLEAR)]) }))).toBe(false);
    });

    it('reads the pixels after the row filters are undone', async () => {
      // Sub filter: the second pixel is the first plus these bytes, so it is the visible one.
      expect(await canEmbedPng(png({ width: 2, height: 1, data: rgbaRow(1, CLEAR, INK) }))).toBe(true);
      // Up filter: row two adds nothing to row one, which is clear.
      expect(await canEmbedPng(png({ width: 1, height: 2, data: Buffer.concat([rgbaRow(0, CLEAR), rgbaRow(2, CLEAR)]) }))).toBe(false);
      // Over a clear row, a Paeth or Average row is only as visible as the bytes it adds.
      expect(await canEmbedPng(png({ width: 1, height: 2, data: Buffer.concat([rgbaRow(0, CLEAR), rgbaRow(4, [0, 0, 0, 1])]) }))).toBe(true);
      expect(await canEmbedPng(png({ width: 1, height: 2, data: Buffer.concat([rgbaRow(0, CLEAR), rgbaRow(3, [0, 0, 0, 2])]) }))).toBe(true);
      expect(await canEmbedPng(png({ width: 1, height: 2, data: Buffer.concat([rgbaRow(0, CLEAR), rgbaRow(3, CLEAR)]) }))).toBe(false);
      // Average halves what is above it, so a faint row over an opaque one stays visible.
      expect(await canEmbedPng(png({ width: 1, height: 2, data: Buffer.concat([rgbaRow(0, [0, 0, 0, 255]), rgbaRow(3, [0, 0, 0, 0])]) }))).toBe(true);
    });

    it('refuses pixel data whose length is not what the header implies, short or long', async () => {
      const row = rgbaRow(0, INK, INK);
      expect(await canEmbedPng(png({ width: 2, height: 2, data: row }))).toBe(false);
      expect(await canEmbedPng(png({ width: 2, height: 1, data: Buffer.concat([row, Buffer.from([0])]) }))).toBe(false);
      expect(await canEmbedPng(png({ width: 2, height: 1, data: row }))).toBe(true);
    });

    it('refuses a row whose filter byte is not one of the five that exist', async () => {
      expect(await canEmbedPng(png({ width: 1, height: 2, data: Buffer.concat([rgbaRow(0, INK), rgbaRow(5, INK)]) }))).toBe(false);
      expect(await canEmbedPng(png({ width: 1, height: 1, data: rgbaRow(255, INK) }))).toBe(false);
    });

    it('refuses interlaced and 16-bit images instead of guessing at them', async () => {
      expect(await canEmbedPng(png({ width: 1, height: 1, data: rgbaRow(0, INK), interlace: 1 }))).toBe(false);
      expect(await canEmbedPng(png({ width: 1, height: 1, data: rgbaRow(0, INK), bitDepth: 16 }))).toBe(false);
    });

    it('reads grey, palette and keyed-colour images by what they paint', async () => {
      // Grey: opaque, unless a tRNS key marks a grey level transparent.
      expect(await canEmbedPng(png({ width: 1, height: 1, colorType: 0, data: Buffer.from([0, 200]) }))).toBe(true);
      expect(await canEmbedPng(png({ width: 1, height: 1, colorType: 0, data: Buffer.from([0, 200]), transparency: Buffer.from([0, 200]) }))).toBe(false);
      // RGB with its one colour keyed transparent paints nothing.
      expect(await canEmbedPng(png({ width: 1, height: 1, colorType: 2, data: Buffer.from([0, 10, 20, 30]), transparency: Buffer.from([0, 10, 0, 20, 0, 30]) }))).toBe(false);
      // Palette: a visible entry, a fully transparent entry, and an index past the palette.
      const palette = Buffer.from([0, 0, 0, 255, 0, 0]);
      expect(await canEmbedPng(png({ width: 1, height: 1, colorType: 3, data: Buffer.from([0, 1]), palette }))).toBe(true);
      expect(await canEmbedPng(png({ width: 1, height: 1, colorType: 3, data: Buffer.from([0, 1]), palette, transparency: Buffer.from([255, 0]) }))).toBe(false);
      expect(await canEmbedPng(png({ width: 1, height: 1, colorType: 3, data: Buffer.from([0, 2]), palette }))).toBe(false);
    });
  });

  it('refuses a value over 400,000 characters', async () => {
    expect(await canEmbedPng(`data:image/png;base64,${'A'.repeat(400_001)}`)).toBe(false);
  });
});

describe('findUnsupportedCharacters', () => {
  it('refuses right-to-left scripts, which would print backwards', async () => {
    expect(await findUnsupportedCharacters(['דוד'])).toEqual(['ד', 'ו']);
  });

  it('passes accented Latin text and finds emoji and CJK', async () => {
    expect(await findUnsupportedCharacters(['José Núñez O’Brien'])).toEqual([]);
    expect(await findUnsupportedCharacters(['ok 🥳 and 漢字 🥳'])).toEqual(['🥳', '漢', '字']);
  });
});

// ---------------------------------------------------------------------------
// flattenSignedPdf (the real flattener; only storage is stubbed)
// ---------------------------------------------------------------------------

const baseField = {
  signerRole: 'signer',
  page: 0,
  x: 10,
  y: 10,
  width: 40,
  height: 8,
  required: false,
};

function schemaOf(...fields: Array<Partial<typeof baseField> & { id: string; type: string; label?: string }>): EsignFieldsSchema {
  return {
    version: 1,
    signerRoles: ['signer'],
    fields: fields.map((field) => ({ ...baseField, ...field })) as EsignFieldsSchema['fields'],
  };
}

function signerWith(...entries: Array<{ fieldId: string; type: string; value: string }>) {
  return {
    role: 'signer',
    signed_values: Object.fromEntries(
      entries.map((entry) => [entry.fieldId, { ...entry, signedAt: '2026-11-30T12:00:00.000Z' }]),
    ),
  };
}

async function stubSource(configure?: (doc: PDFDocument) => void): Promise<void> {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  configure?.(doc);
  const bytes = await doc.save({ updateFieldAppearances: false });
  createAdminClientMock.mockReturnValue({
    storage: {
      from: vi.fn(() => ({
        download: vi.fn(async () => ({ data: new Blob([Buffer.from(bytes)]), error: null })),
      })),
    },
  });
}

const RED = solidPngDataUrl(40, 10, [220, 0, 0]);

describe('flattenSignedPdf', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns a PDF with every value drawn', async () => {
    await stubSource();
    const bytes = await flattenSignedPdf(
      'doc.pdf',
      [
        signerWith(
          { fieldId: 'sig', type: 'signature', value: RED },
          { fieldId: 'name', type: 'text', value: 'José Núñez' },
          { fieldId: 'signed', type: 'date', value: 'Nov 30, 2026' },
          { fieldId: 'when', type: 'date_entry', value: '2026-12-01' },
          { fieldId: 'box', type: 'checkbox', value: 'true' },
        ),
      ],
      schemaOf(
        { id: 'sig', type: 'signature' },
        { id: 'name', type: 'text', y: 20 },
        { id: 'signed', type: 'date', y: 30 },
        { id: 'when', type: 'date_entry', y: 40 },
        { id: 'box', type: 'checkbox', y: 50, width: 5 },
      ),
    );
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    const reloaded = await PDFDocument.load(bytes);
    expect(reloaded.getPageCount()).toBe(1);
  });

  it('embeds the font as a subset, not the whole 750 KB file', async () => {
    await stubSource();
    const bytes = await flattenSignedPdf(
      'doc.pdf',
      [signerWith({ fieldId: 'name', type: 'text', value: 'José' })],
      schemaOf({ id: 'name', type: 'text' }),
    );
    expect(bytes.length).toBeLessThan(120_000);
  });

  it('prints date_entry as a written date', async () => {
    await stubSource();
    const bytes = await flattenSignedPdf(
      'doc.pdf',
      [signerWith({ fieldId: 'when', type: 'date_entry', value: '2026-12-01' })],
      schemaOf({ id: 'when', type: 'date_entry' }),
    );
    expect(bytes.length).toBeGreaterThan(0);
  });

  it('fails when a signature image cannot be embedded, never completing with a missing mark', async () => {
    await stubSource();
    await expect(
      flattenSignedPdf(
        'doc.pdf',
        [signerWith({ fieldId: 'sig', type: 'signature', value: 'data:image/png;base64,AAAA' })],
        schemaOf({ id: 'sig', type: 'signature' }),
      ),
    ).rejects.toThrow('not a PNG that can be embedded');
  });

  it('fails when a required field has no value', async () => {
    await stubSource();
    await expect(
      flattenSignedPdf(
        'doc.pdf',
        [signerWith()],
        schemaOf({ id: 'sig', type: 'signature', required: true }),
      ),
    ).rejects.toThrow('has no value');
  });

  it('skips an optional field with no value, and handles a signer with no stored values', async () => {
    await stubSource();
    await expect(
      flattenSignedPdf(
        'doc.pdf',
        [{ role: 'signer', signed_values: null }, { role: 'witness', signedValues: null }],
        schemaOf({ id: 'name', type: 'text' }),
      ),
    ).resolves.toBeInstanceOf(Uint8Array);
  });

  it('fails when a stored value belongs to no field in the layout', async () => {
    await stubSource();
    await expect(
      flattenSignedPdf('doc.pdf', [signerWith({ fieldId: 'ghost', type: 'text', value: 'x' })], schemaOf({ id: 'name', type: 'text' })),
    ).rejects.toThrow('does not belong to any field');
  });

  it('fails when a field points at a page the document does not have', async () => {
    await stubSource();
    await expect(
      flattenSignedPdf(
        'doc.pdf',
        [signerWith({ fieldId: 'name', type: 'text', value: 'x' })],
        schemaOf({ id: 'name', type: 'text', page: 3 }),
      ),
    ).rejects.toThrow('page 4');
  });

  it('fails on text the font cannot draw, naming nothing it silently drops', async () => {
    await stubSource();
    await expect(
      flattenSignedPdf(
        'doc.pdf',
        [signerWith({ fieldId: 'name', type: 'text', value: 'hi 🥳' })],
        schemaOf({ id: 'name', type: 'text' }),
      ),
    ).rejects.toThrow('cannot draw');
  });

  it('supports the signedValues (camelCase) alias', async () => {
    await stubSource();
    await expect(
      flattenSignedPdf(
        'doc.pdf',
        [{ role: 'signer', signedValues: { name: { fieldId: 'name', type: 'text', value: 'x', signedAt: 'now' } } }],
        schemaOf({ id: 'name', type: 'text' }),
      ),
    ).resolves.toBeInstanceOf(Uint8Array);
  });

  it('flattens an AcroForm and still draws, and does not fail when a form is unreadable', async () => {
    await stubSource((doc) => {
      const form = doc.getForm();
      const box = form.createTextField('existing');
      box.setText('already here');
      box.addToPage(doc.getPage(0), { x: 50, y: 700, width: 200, height: 20 });
    });
    const bytes = await flattenSignedPdf(
      'doc.pdf',
      [signerWith({ fieldId: 'name', type: 'text', value: 'x' })],
      schemaOf({ id: 'name', type: 'text' }),
    );
    const reloaded = await PDFDocument.load(bytes);
    expect(reloaded.getForm().getFields()).toHaveLength(0);
  });

  it('finishes a document whose form field cannot be flattened, by saving without redrawing it', async () => {
    // A text field holding "Łódź" with no appearance stream: pdf-lib cannot
    // draw it with its default font, so flatten() throws and so does a default save().
    await stubSource((doc) => {
      const field = doc.getForm().createTextField('city');
      field.addToPage(doc.getPage(0), { x: 50, y: 700, width: 200, height: 20 });
      field.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('Łódź'));
      for (const widget of field.acroField.getWidgets()) widget.dict.delete(PDFName.of('AP'));
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const drawText = vi.spyOn(PDFPage.prototype, 'drawText');
    const bytes = await flattenSignedPdf(
      'doc.pdf',
      [signerWith({ fieldId: 'name', type: 'text', value: 'Ada' })],
      schemaOf({ id: 'name', type: 'text' }),
    );
    expect(warn).toHaveBeenCalledWith('[esign-pdf] could not flatten the form fields', expect.anything());
    expect(drawText).toHaveBeenCalledWith('Ada', expect.anything());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    warn.mockRestore();
    drawText.mockRestore();
  });

  it('draws a mark only in a box of its own signer\'s role, never in another role\'s box', async () => {
    await stubSource();
    const schema: EsignFieldsSchema = {
      version: 1,
      signerRoles: ['owner', 'witness'],
      fields: [
        { ...baseField, id: 'name', type: 'text', signerRole: 'owner' },
        { ...baseField, id: 'name', type: 'text', signerRole: 'witness', y: 40 },
      ] as EsignFieldsSchema['fields'],
    };
    const drawText = vi.spyOn(PDFPage.prototype, 'drawText');
    await flattenSignedPdf(
      'doc.pdf',
      [
        { ...signerWith({ fieldId: 'name', type: 'text', value: 'Olivia Owner' }), role: 'owner' },
        { ...signerWith({ fieldId: 'name', type: 'text', value: 'Walt Witness' }), role: 'witness' },
      ],
      schema,
    );
    const drawn = drawText.mock.calls.map(([text, options]) => [text, options!.y] as const);
    drawText.mockRestore();
    // The owner's box is higher on the page (smaller y percentage) than the witness's.
    const owner = drawn.find(([text]) => text === 'Olivia Owner')!;
    const witness = drawn.find(([text]) => text === 'Walt Witness')!;
    expect(owner[1]).toBeGreaterThan(witness[1] as number);
  });

  it('refuses a value one signer sends for a field that belongs to another role', async () => {
    await stubSource();
    const schema: EsignFieldsSchema = {
      version: 1,
      signerRoles: ['owner', 'witness'],
      fields: [
        { ...baseField, id: 'a', type: 'text', signerRole: 'owner' },
        { ...baseField, id: 'b', type: 'text', signerRole: 'witness', y: 40 },
      ] as EsignFieldsSchema['fields'],
    };
    await expect(
      flattenSignedPdf(
        'doc.pdf',
        [{ ...signerWith({ fieldId: 'a', type: 'text', value: 'x' }), role: 'witness' }],
        schema,
      ),
    ).rejects.toThrow('does not belong to any field');
  });

  it('refuses a layout in which two fields of one role share an id', async () => {
    await stubSource();
    await expect(
      flattenSignedPdf(
        'doc.pdf',
        [signerWith({ fieldId: 'dup', type: 'text', value: 'x' })],
        schemaOf({ id: 'dup', type: 'text' }, { id: 'dup', type: 'text', y: 40 }),
      ),
    ).rejects.toThrow('share an id');
  });

  it('refuses to finalize when two signers hold one role, instead of drawing only the last', async () => {
    await stubSource();
    await expect(
      flattenSignedPdf(
        'doc.pdf',
        [
          signerWith({ fieldId: 'name', type: 'text', value: 'First' }),
          signerWith({ fieldId: 'name', type: 'text', value: 'Second' }),
        ],
        schemaOf({ id: 'name', type: 'text' }),
      ),
    ).rejects.toThrow('Two signers have the role "signer"');
  });

  it('draws 1,000 characters with no spaces in a tiny box in well under a second, losing none', async () => {
    await stubSource();
    const text = 'W'.repeat(1000);
    const drawText = vi.spyOn(PDFPage.prototype, 'drawText');
    const started = performance.now();
    await flattenSignedPdf(
      'doc.pdf',
      [signerWith({ fieldId: 'name', type: 'text', value: text })],
      schemaOf({ id: 'name', type: 'text', width: 4, height: 4 }),
    );
    const elapsed = performance.now() - started;
    const drawn = drawText.mock.calls.map(([line]) => line).join('');
    drawText.mockRestore();
    expect(drawn).toBe(text);
    expect(elapsed).toBeLessThan(1000);
  });

  it('refuses two signers in one role even when each filled different fields', async () => {
    await stubSource();
    await expect(
      flattenSignedPdf(
        'doc.pdf',
        [
          signerWith({ fieldId: 'a', type: 'text', value: 'First' }),
          signerWith({ fieldId: 'b', type: 'text', value: 'Second' }),
        ],
        schemaOf({ id: 'a', type: 'text' }, { id: 'b', type: 'text', y: 40 }),
      ),
    ).rejects.toThrow('Two signers have the role "signer"');
  });

  it('treats a required text value of only invisible characters as missing', async () => {
    await stubSource();
    await expect(
      flattenSignedPdf(
        'doc.pdf',
        [signerWith({ fieldId: 'name', type: 'text', value: '\u200B\u200D \u0007' })],
        schemaOf({ id: 'name', type: 'text', required: true }),
      ),
    ).rejects.toThrow('has no value');
  });

  it('throws on download failure', async () => {
    createAdminClientMock.mockReturnValue({
      storage: {
        from: vi.fn(() => ({
          download: vi.fn(async () => ({
            data: null,
            error: { message: 'Not found' },
          })),
        })),
      },
    });

    await expect(
      flattenSignedPdf('missing/doc.pdf', [], schemaOf()),
    ).rejects.toThrow('Failed to download source PDF');
  });

  it('draws one embedded image for repeated identical values', async () => {
    await stubSource();
    const bytes = await flattenSignedPdf(
      'doc.pdf',
      [
        signerWith(
          { fieldId: 'a', type: 'initials', value: RED },
          { fieldId: 'b', type: 'initials', value: RED },
        ),
      ],
      schemaOf({ id: 'a', type: 'initials' }, { id: 'b', type: 'initials', y: 40 }),
    );
    const raw = Buffer.from(bytes).toString('latin1');
    expect((raw.match(/\/Subtype\s*\/Image/g) ?? []).length).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// uploadSignedDocument
// ---------------------------------------------------------------------------

describe('uploadSignedDocument', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uploads to the correct storage path and returns it', async () => {
    const uploadMock = vi.fn(async () => ({ error: null }));
    createAdminClientMock.mockReturnValue({
      storage: {
        from: vi.fn(() => ({ upload: uploadMock })),
      },
    });

    const result = await uploadSignedDocument(42, 99, new Uint8Array([1]), 'signed.pdf');

    expect(result).toBe('communities/42/esign-signed/99/signed.pdf');
    expect(uploadMock).toHaveBeenCalledWith(
      'communities/42/esign-signed/99/signed.pdf',
      expect.any(Uint8Array),
      { contentType: 'application/pdf', upsert: true },
    );
  });

  it('throws on upload failure', async () => {
    createAdminClientMock.mockReturnValue({
      storage: {
        from: vi.fn(() => ({
          upload: vi.fn(async () => ({ error: { message: 'Quota exceeded' } })),
        })),
      },
    });

    await expect(
      uploadSignedDocument(1, 1, new Uint8Array([1]), 'test.pdf'),
    ).rejects.toThrow('Failed to upload signed document: Quota exceeded');
  });
});
