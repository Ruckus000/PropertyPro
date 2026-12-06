/**
 * E-sign PDF service — server-side PDF manipulation.
 *
 * Handles: embedding signatures/text into PDFs, computing document hashes,
 * and uploading signed documents to Supabase Storage.
 *
 * Coordinates: the UI stores field positions as percentages of the pdf.js
 * viewport, which is the page's CropBox (the MediaBox when there is none) with
 * the page's /Rotate applied clockwise. `placeFieldOnPage` maps those
 * percentages back through the crop box and the rotation to a point in the
 * page's own coordinate system plus the angle to draw at, so a mark lands where
 * the signer saw it and reads upright on a rotated page.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFName, degrees, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
// AUTHZ: documents storage download/upload of e-sign PDFs at paths taken from the community-scoped submission row, and starter forms at server-built paths under the caller's own community
import { createAdminClient } from '@propertypro/db/supabase/admin';
import type { EsignFieldsSchema } from '@propertypro/shared';
import { formatEnteredDate } from './esign/dates';
import { cleanSignerText } from './esign/text';
import { ESIGN_IMAGE_MAX_CHARS, ESIGN_PNG_DATA_URL_PREFIX } from './esign/image-limits';
import { formatErrorForLog } from '@propertypro/shared/observability';
import { describeDevice } from '@/lib/esign/device';
import { drawTick, type StarterFontBytes } from '@/lib/esign/starters/render';

interface StoredValue {
  fieldId: string;
  type: string;
  value: string;
  signedAt: string;
}

interface SignerData {
  role: string;
  signed_values?: Record<string, StoredValue> | null;
  signedValues?: Record<string, StoredValue> | null;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// ---------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------

export interface PageGeometry {
  /** The visible box in page coordinates: the CropBox clipped to the MediaBox. */
  box: { x: number; y: number; width: number; height: number };
  /** The page's /Rotate, a multiple of 90. */
  rotation: 0 | 90 | 180 | 270;
}

export interface PlacedBox {
  /** Page-coordinate position of the box's lower-left corner AS DISPLAYED. */
  x: number;
  y: number;
  /** Counter-clockwise angle to draw at so the content reads upright. */
  rotate: 0 | 90 | 180 | 270;
  /** Size of the box as displayed, in points. */
  width: number;
  height: number;
}

function normalizeRotation(angle: number): 0 | 90 | 180 | 270 {
  const quarter = ((Math.round(angle / 90) % 4) + 4) % 4;
  return (quarter * 90) as 0 | 90 | 180 | 270;
}

/**
 * Map a field's viewport percentages to page coordinates.
 *
 * (u, v) is a point in the displayed page, from its top-left; (a, b) is the
 * same point in the unrotated crop box, from its bottom-left. A page shown
 * rotated clockwise by R is drawn on with content rotated counter-clockwise by R.
 */
export function placeFieldOnPage(
  geometry: PageGeometry,
  field: { x: number; y: number; width: number; height: number },
): PlacedBox {
  const { box, rotation } = geometry;
  const sideways = rotation === 90 || rotation === 270;
  const displayWidth = sideways ? box.height : box.width;
  const displayHeight = sideways ? box.width : box.height;

  const u = field.x / 100;
  const v = (field.y + field.height) / 100;
  let a: number;
  let b: number;
  if (rotation === 0) {
    a = u;
    b = 1 - v;
  } else if (rotation === 90) {
    a = v;
    b = u;
  } else if (rotation === 180) {
    a = 1 - u;
    b = v;
  } else {
    a = 1 - v;
    b = 1 - u;
  }

  return {
    x: box.x + a * box.width,
    y: box.y + b * box.height,
    rotate: rotation,
    width: (field.width / 100) * displayWidth,
    height: (field.height / 100) * displayHeight,
  };
}

/** A point `lx`, `ly` into the placed box (displayed axes), in page coordinates. */
export function localToPage(placed: PlacedBox, lx: number, ly: number): { x: number; y: number } {
  const cos = placed.rotate === 0 ? 1 : placed.rotate === 180 ? -1 : 0;
  const sin = placed.rotate === 90 ? 1 : placed.rotate === 270 ? -1 : 0;
  return { x: placed.x + lx * cos - ly * sin, y: placed.y + lx * sin + ly * cos };
}

function pageGeometry(page: PDFPage): PageGeometry {
  const media = page.getMediaBox();
  const crop = page.getCropBox();
  const x0 = Math.max(media.x, crop.x);
  const y0 = Math.max(media.y, crop.y);
  const x1 = Math.min(media.x + media.width, crop.x + crop.width);
  const y1 = Math.min(media.y + media.height, crop.y + crop.height);
  const clipped = x1 > x0 && y1 > y0;
  return {
    box: clipped
      ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
      : { x: media.x, y: media.y, width: media.width, height: media.height },
    rotation: normalizeRotation(page.getRotation().angle),
  };
}

// ---------------------------------------------------------------------------
// Font and text
// ---------------------------------------------------------------------------

const fontFileCache = new Map<string, Uint8Array>();
let fontCharacterSetCache: Set<number> | null = null;

/**
 * The bundled fonts are read from disk because a PDF font cannot be fetched or
 * bundled. The working directory is the app folder under `next dev` and
 * `next start` and the repo root on Vercel, where `outputFileTracingIncludes`
 * ships the folder at the same relative path.
 */
function readFontFile(name: string): Uint8Array {
  const cached = fontFileCache.get(name);
  if (cached) return cached;
  const relative = path.join('assets', 'fonts', name);
  const candidates = [
    path.join(process.cwd(), relative),
    path.join(process.cwd(), 'apps', 'web', relative),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const bytes = new Uint8Array(fs.readFileSync(candidate));
      fontFileCache.set(name, bytes);
      return bytes;
    }
  }
  throw new Error(`The font file ${name} was not found (looked in ${candidates.join(', ')})`);
}

/** DejaVu Sans: the font every signed value is checked against and, outside starter forms, drawn in. */
function loadSigningFontBytes(): Uint8Array {
  return readFontFile('DejaVuSans.ttf');
}

/** Liberation Sans, the starter forms' face, with DejaVu Sans for a string it cannot draw. */
export function loadStarterFontBytes(): StarterFontBytes {
  return {
    regular: readFontFile('LiberationSans-Regular.ttf'),
    bold: readFontFile('LiberationSans-Bold.ttf'),
    italic: readFontFile('LiberationSans-Italic.ttf'),
    fallback: loadSigningFontBytes(),
  };
}

/** A starter form is stored under its own folder (`uploadStarterDocument`, and the demo seed). */
export function isStarterSourcePath(storagePath: string): boolean {
  return /^communities\/\d+\/esign-starters\//.test(storagePath);
}

async function embedSigningFont(pdfDoc: PDFDocument): Promise<PDFFont> {
  pdfDoc.registerFontkit(fontkit);
  return pdfDoc.embedFont(loadSigningFontBytes(), { subset: true });
}

async function getFontCharacterSet(): Promise<Set<number>> {
  if (fontCharacterSetCache) return fontCharacterSetCache;
  const scratch = await PDFDocument.create();
  const font = await embedSigningFont(scratch);
  fontCharacterSetCache = new Set(font.getCharacterSet());
  return fontCharacterSetCache;
}

/**
 * Hebrew, Arabic and their neighbours. The font has the glyphs, but pdf-lib
 * draws them left to right, which would print a name backwards.
 * ponytail: refused rather than reordered. Trigger: a signer needs a right-to-left script.
 */
const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

/** Characters in `texts` the signing font cannot draw correctly, each listed once. */
export async function findUnsupportedCharacters(texts: string[]): Promise<string[]> {
  const supported = await getFontCharacterSet();
  const missing = new Set<string>();
  for (const text of texts) {
    for (const char of text) {
      if (!supported.has(char.codePointAt(0)!) || RIGHT_TO_LEFT.test(char)) missing.add(char);
    }
  }
  return [...missing];
}

const TEXT_PADDING = 2;
const MIN_TEXT_SIZE = 6;
const MAX_TEXT_SIZE = 12;
const SIZE_STEP = 0.5;
const LINE_HEIGHT = 1.2;

/**
 * Break `text` into lines no wider than `limit`, where `charWidth` is the
 * advance of one character at size 1. Widths scale linearly with the size, so
 * one running sum per line is enough: each character is measured once and the
 * whole pass is linear in the length of the text.
 */
function wrapText(charWidth: (char: string) => number, text: string, limit: number): string[] {
  const spaceWidth = charWidth(' ');
  const lines: string[] = [];
  let current = '';
  let currentWidth = 0;

  for (const word of text.split(' ')) {
    const chars = [...word];
    const widths = chars.map(charWidth);
    const wordWidth = widths.reduce((sum, width) => sum + width, 0);

    if (current) {
      if (currentWidth + spaceWidth + wordWidth <= limit) {
        current += ` ${word}`;
        currentWidth += spaceWidth + wordWidth;
        continue;
      }
      lines.push(current);
      current = '';
      currentWidth = 0;
    }
    if (wordWidth <= limit) {
      current = word;
      currentWidth = wordWidth;
      continue;
    }
    // A word wider than the box is cut where it stops fitting, one character at least.
    let piece = '';
    let pieceWidth = 0;
    chars.forEach((char, index) => {
      const width = widths[index]!;
      if (piece && pieceWidth + width > limit) {
        lines.push(piece);
        piece = '';
        pieceWidth = 0;
      }
      piece += char;
      pieceWidth += width;
    });
    current = piece;
    currentWidth = pieceWidth;
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Fit text into a box: shrink to the box width down to 6pt, then wrap, then
 * keep shrinking until every line fits. It never drops a word: what the signer
 * typed is the record, so small print beats a cut sentence.
 *
 * `charWidth` is one character's advance at size 1. The size that makes the
 * wrapped lines fit is found by bisection, because whether they fit only gets
 * easier as the size falls.
 */
export function layoutText(
  charWidth: (char: string) => number,
  text: string,
  width: number,
  height: number,
): { size: number; lines: string[] } {
  const innerWidth = Math.max(width - TEXT_PADDING * 2, 1);
  const floor = Math.min(MIN_TEXT_SIZE, height * 0.9);
  const start = Math.max(Math.min(height * 0.6, MAX_TEXT_SIZE), floor);
  const unitWidth = [...text].reduce((sum, char) => sum + charWidth(char), 0);

  // A box tall enough for two lines at the starting size wraps before it
  // shrinks: a long answer in a tall box reads at full size on two lines, not
  // at 6pt on one (study PROS-8). A one-line box still shrinks first.
  const holdsTwoLines = 2 * start * LINE_HEIGHT <= height;
  let size = start;
  while (!holdsTwoLines && size > floor && unitWidth * size > innerWidth) {
    size = Math.max(size - SIZE_STEP, floor);
  }
  if (unitWidth * size <= innerWidth) return { size, lines: [text] };

  const lay = (candidate: number) => wrapText(charWidth, text, innerWidth / candidate);
  const fits = (candidate: number, lines: string[]) =>
    lines.length * candidate * LINE_HEIGHT <= height;

  // Sizes are `size - k * SIZE_STEP` down to 1; the largest that fits wins.
  const steps = Math.max(Math.ceil((size - 1) / SIZE_STEP), 0);
  const sizeAt = (k: number) => (k === 0 ? size : Math.max(size - k * SIZE_STEP, 1));
  let low = 0;
  let high = steps;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (fits(sizeAt(mid), lay(sizeAt(mid)))) high = mid;
    else low = mid + 1;
  }
  const best = sizeAt(low);
  return { size: best, lines: lay(best) };
}

// ---------------------------------------------------------------------------
// Signature images
// ---------------------------------------------------------------------------

/** More pixels than any signature needs, few enough to decode cheaply. */
const PNG_MAX_PIXELS = 2_000_000;
/** What is needed to paint the image. Everything else is dropped unread. */
const PNG_KEPT_CHUNKS = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
/** Bytes per pixel of the 8-bit layouts a browser canvas writes: grey, RGB, palette, grey + alpha, RGBA. */
const PNG_BYTES_PER_PIXEL: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

interface PngHeader {
  width: number;
  height: number;
  colorType: number;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/**
 * True when at least one pixel of the decoded image would show on the page.
 * An image that is all transparent embeds fine and prints nothing, so a signer
 * who sent one would be recorded as having signed a blank box.
 *
 * Returns null when the data is not what its header says: a filter byte that
 * does not exist, or a palette index past the palette.
 */
function hasVisiblePixel(
  raw: Buffer,
  header: PngHeader,
  palette: Buffer | null,
  transparency: Buffer | null,
): boolean | null {
  const { width, height, colorType } = header;
  const bpp = PNG_BYTES_PER_PIXEL[colorType]!;
  const stride = width * bpp;

  for (let row = 0; row < height; row += 1) {
    if (raw[row * (stride + 1)]! > 4) return null;
  }

  let previous = new Uint8Array(stride);
  let current = new Uint8Array(stride);
  let visible = false;
  for (let row = 0; row < height; row += 1) {
    const offset = row * (stride + 1);
    const filter = raw[offset]!;
    for (let i = 0; i < stride; i += 1) {
      const x = raw[offset + 1 + i]!;
      const left = i >= bpp ? current[i - bpp]! : 0;
      const up = previous[i]!;
      const upLeft = i >= bpp ? previous[i - bpp]! : 0;
      let value: number;
      if (filter === 0) value = x;
      else if (filter === 1) value = x + left;
      else if (filter === 2) value = x + up;
      else if (filter === 3) value = x + ((left + up) >> 1);
      else value = x + paeth(left, up, upLeft);
      current[i] = value & 0xff;
    }
    if (!visible) {
      for (let px = 0; px < width && !visible; px += 1) {
        const at = px * bpp;
        if (colorType === 6) visible = current[at + 3]! > 0;
        else if (colorType === 4) visible = current[at + 1]! > 0;
        else if (colorType === 3) {
          const index = current[at]!;
          if (!palette || index >= palette.length / 3) return null;
          visible = (transparency && index < transparency.length ? transparency[index]! : 255) > 0;
        } else if (colorType === 2) {
          const keyed =
            transparency !== null &&
            transparency.length >= 6 &&
            current[at] === transparency[1] &&
            current[at + 1] === transparency[3] &&
            current[at + 2] === transparency[5];
          visible = !keyed;
        } else {
          const keyed = transparency !== null && transparency.length >= 2 && current[at] === transparency[1];
          visible = !keyed;
        }
      }
    }
    [previous, current] = [current, previous];
  }
  return visible;
}

/**
 * The PNG bytes in a data URL, or null when it is not a PNG we accept.
 *
 * The image comes from anyone holding a signing link, and a few hundred
 * kilobytes of PNG can inflate to hundreds of megabytes whatever size its
 * header claims. So the dimensions are checked, the pixel data is inflated here
 * under a hard limit, and every other chunk (some of which a decoder would also
 * inflate) is dropped before pdf-lib sees it.
 *
 * It must also be an image that prints something: the inflated size has to be
 * exactly what the header implies, every row's filter byte has to exist, and
 * one pixel at least has to be visible. Only the 8-bit, non-interlaced layouts
 * a browser canvas writes are read; anything else is refused rather than guessed at.
 */
function parsePngDataUrl(value: string): Uint8Array | null {
  if (!value.startsWith(ESIGN_PNG_DATA_URL_PREFIX) || value.length > ESIGN_IMAGE_MAX_CHARS) {
    return null;
  }
  const bytes = Buffer.from(value.slice(ESIGN_PNG_DATA_URL_PREFIX.length), 'base64');
  if (!PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) return null;

  const kept: Buffer[] = [bytes.subarray(0, PNG_SIGNATURE.length)];
  const pixelData: Buffer[] = [];
  let header: PngHeader | null = null;
  let palette: Buffer | null = null;
  let transparency: Buffer | null = null;
  let offset = PNG_SIGNATURE.length;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > bytes.length) return null;
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      if (length !== 13 || header) return null;
      const width = data.readUInt32BE(0);
      const height = data.readUInt32BE(4);
      const [bitDepth, colorType, compression, filterMethod, interlace] = [
        data[8]!,
        data[9]!,
        data[10]!,
        data[11]!,
        data[12]!,
      ];
      if (width === 0 || height === 0 || width * height > PNG_MAX_PIXELS) return null;
      if (bitDepth !== 8 || !(colorType in PNG_BYTES_PER_PIXEL)) return null;
      if (compression !== 0 || filterMethod !== 0 || interlace !== 0) return null;
      header = { width, height, colorType };
    }
    if (type === 'PLTE') palette = data;
    if (type === 'tRNS') transparency = data;
    if (type === 'IDAT') pixelData.push(data);
    if (PNG_KEPT_CHUNKS.has(type)) kept.push(bytes.subarray(offset, end));
    offset = end;
    if (type === 'IEND') break;
  }
  if (!header || pixelData.length === 0) return null;

  const expected = header.height * (header.width * PNG_BYTES_PER_PIXEL[header.colorType]! + 1);
  let raw: Buffer;
  try {
    raw = zlib.inflateSync(Buffer.concat(pixelData), { maxOutputLength: expected + 1 });
  } catch {
    return null;
  }
  if (raw.length !== expected) return null;
  if (hasVisiblePixel(raw, header, palette, transparency) !== true) return null;
  return new Uint8Array(Buffer.concat(kept));
}

/** True when pdf-lib can embed this PNG data URL, which is what finalizing needs. */
export async function canEmbedPng(value: string): Promise<boolean> {
  const bytes = parsePngDataUrl(value);
  if (!bytes) return false;
  try {
    const scratch = await PDFDocument.create();
    await scratch.embedPng(bytes);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Flattening
// ---------------------------------------------------------------------------

/**
 * Loads the source PDF the way finalizing does, and flattens its form fields.
 * A form that cannot be flattened is left as it is: it must not stop a
 * signature from being applied.
 */
async function openSourceForSigning(sourceBytes: Uint8Array): Promise<PDFDocument> {
  const pdfDoc = await PDFDocument.load(sourceBytes);
  if (pdfDoc.catalog.has(PDFName.of('AcroForm'))) {
    try {
      pdfDoc.getForm().flatten();
    } catch (error) {
      console.warn('[esign-pdf] could not flatten the form fields', {
        error: formatErrorForLog(error),
      });
    }
  }
  return pdfDoc;
}

/**
 * Saving without regenerating form appearances: a field pdf-lib could not
 * flatten (a value its default font cannot encode, say) would make the default
 * save throw, and a document that cannot be saved cannot be finalized.
 */
function saveSigned(pdfDoc: PDFDocument): Promise<Uint8Array> {
  return pdfDoc.save({ updateFieldAppearances: false });
}

/**
 * Runs the first and last steps of finalizing on a PDF with nothing drawn on
 * it: load, try to flatten, save. A file that fails here would fail after
 * everyone had signed, so it is refused at the point of sending.
 */
export async function dryRunFinalization(sourceBytes: Uint8Array): Promise<{ pageCount: number }> {
  const pdfDoc = await openSourceForSigning(sourceBytes);
  await saveSigned(pdfDoc);
  return { pageCount: pdfDoc.getPageCount() };
}

/** What one signer's values are filed under: a role's field ids are only unique within the role. */
function valueKey(role: string, fieldId: string): string {
  return JSON.stringify([role, fieldId]);
}

// ---------------------------------------------------------------------------
// Certificate page (C23)
// ---------------------------------------------------------------------------

/**
 * Every signer downloads this file, so it carries no one's full email, IP
 * address or raw browser string: those stay in the request's history, which
 * the association's managers see.
 * ponytail: identifiers masked on the shared certificate (coordinating session,
 * 2026-12-02: the owner's safest-path rule; masking can be undone, publishing
 * cannot). Trigger: an owner or counsel asks for full identifiers on the certificate.
 */
export interface CertificateSigner {
  name: string | null;
  /** Masked: enough to recognise, not enough to learn. */
  email: string;
  signedAt: Date | null;
  /** Read for the device's short name only. */
  userAgent: string | null;
  /** From the signature's event: how the person was identified. Null on rows from before it was recorded. */
  identifiedBy: 'emailed_code' | 'code_waived' | 'link' | null;
  /** The manager who let them through without a code, when one did and their name could be read. */
  waivedBy: string | null;
  consentText: string | null;
  consentVersion: string | null;
  disclosure: Array<{ heading: string; body: string }> | null;
}

export interface CertificateFacts {
  documentName: string;
  association: string;
  timeZone: string;
  requestId: string;
  sentAt: Date | null;
  completedAt: Date;
  signers: CertificateSigner[];
}

const CERT_PAGE: [number, number] = [612, 792];
const CERT_MARGIN = 54;
const CERT_SIZE = 9;

function formatInstant(date: Date | null, timeZone: string): string {
  if (!date || Number.isNaN(date.getTime())) return 'Not recorded';
  let local: string;
  try {
    local = date.toLocaleString('en-US', {
      timeZone,
      dateStyle: 'medium',
      timeStyle: 'long',
    });
  } catch {
    local = date.toUTCString();
  }
  return `${local} (${date.toISOString()})`;
}

function identifiedLine(signer: CertificateSigner): string {
  switch (signer.identifiedBy) {
    case 'emailed_code':
      return 'Entered a code emailed to the address above.';
    case 'code_waived':
      return `No code: let through by ${signer.waivedBy ?? 'a manager whose name could not be read'}.`;
    case 'link':
      return 'Link only. The request did not ask for an emailed code.';
    default:
      return 'Not recorded.';
  }
}

/**
 * Adds the certificate pages after the document. Text the font cannot draw is
 * printed as "?" rather than stopping a document everyone has signed.
 * ponytail: a name in a script the font lacks prints as "?". Trigger: a
 * certificate shows "?" where a name should be.
 */
function appendCertificate(
  pdfDoc: PDFDocument,
  font: PDFFont,
  characters: Set<number>,
  facts: CertificateFacts,
  sourceHash: string,
): void {
  const width = CERT_PAGE[0] - CERT_MARGIN * 2;
  const printable = (value: string) =>
    Array.from(cleanSignerText(value), (char) =>
      characters.has(char.codePointAt(0)!) && !RIGHT_TO_LEFT.test(char) ? char : '?',
    ).join('');
  const charWidth = (char: string) => font.widthOfTextAtSize(char, 1);

  let page = pdfDoc.addPage(CERT_PAGE);
  let y = CERT_PAGE[1] - CERT_MARGIN;
  const newPage = () => {
    page = pdfDoc.addPage(CERT_PAGE);
    y = CERT_PAGE[1] - CERT_MARGIN;
    write('Certificate of signing, continued', { size: 11 });
    gap(6);
  };
  const gap = (points: number) => {
    y -= points;
  };
  function write(value: string, options: { size?: number; indent?: number } = {}) {
    const size = options.size ?? CERT_SIZE;
    const indent = options.indent ?? 0;
    const lines = wrapText(charWidth, printable(value), (width - indent) / size);
    for (const line of lines.length > 0 ? lines : ['']) {
      if (y - size < CERT_MARGIN) newPage();
      y -= size * LINE_HEIGHT;
      page.drawText(line, { x: CERT_MARGIN + indent, y, size, font });
    }
  }
  const field = (label: string, value: string, indent = 0) => write(`${label}: ${value}`, { indent });

  write('Certificate of signing', { size: 16 });
  gap(4);
  write(
    `PropertyPro added this page when every signer had signed. It records what PropertyPro saw for ${facts.association}. ` +
      'It is not a cryptographic seal or a digital signature.',
  );
  gap(10);

  write('The document', { size: 11 });
  field('Name', facts.documentName);
  field('Association', facts.association);
  field('Request', facts.requestId);
  field('Sent', formatInstant(facts.sentAt, facts.timeZone));
  field('Completed', formatInstant(facts.completedAt, facts.timeZone));
  field('SHA-256 of the PDF that was sent for signing', sourceHash);
  gap(10);

  write('Signers', { size: 11 });
  write(
    "Each signer's full email address, IP address and browser are kept in the request's history, " +
      `which ${facts.association}'s managers can see. They are left off this page because every signer gets a copy.`,
  );
  for (const signer of facts.signers) {
    gap(4);
    write(signer.name ? `${signer.name} <${signer.email}>` : signer.email);
    field('Signed', formatInstant(signer.signedAt, facts.timeZone), 12);
    field('Device', describeDevice(signer.userAgent) ?? 'Not recorded', 12);
    field('How they were identified', identifiedLine(signer), 12);
    field(
      'Agreed to sign electronically',
      signer.consentText
        ? `yes, wording version ${signer.consentVersion ?? 'not recorded (given before versions were kept)'}`
        : 'Not recorded',
      12,
    );
  }
  gap(10);

  // Each wording once, with the disclosure that was shown beside it.
  const seen = new Set<string>();
  for (const signer of facts.signers) {
    if (!signer.consentText) continue;
    const key = `${signer.consentVersion ?? ''} ${signer.consentText}`;
    if (seen.has(key)) continue;
    seen.add(key);
    write(`Consent wording, version ${signer.consentVersion ?? 'not recorded'}`, { size: 11 });
    write(signer.consentText);
    if (signer.disclosure && signer.disclosure.length > 0) {
      gap(4);
      write('Shown before the first field, under "About signing electronically":');
      for (const item of signer.disclosure) write(`${item.heading}. ${item.body}`, { indent: 12 });
    }
    gap(10);
  }

  write('Checking this file', { size: 11 });
  write(
    'A file cannot contain its own fingerprint. The SHA-256 of this whole file, this page included, is kept in ' +
      `PropertyPro and shown to ${facts.association}'s managers on the request's page, where they can check a copy against it.`,
  );
}

/**
 * A starter form's answer: 11 pt under the box's label, wrapping before it
 * shrinks, never below 9 pt. The date the server stamps sits low in its box, on
 * the signature's line. Returns false when the text does not fit, so the
 * caller falls back to the shrinking layout every document uses.
 */
function drawStarterAnswer(
  page: PDFPage,
  placed: PlacedBox,
  text: string,
  type: string,
  answerFont: PDFFont,
  answerCharacters: Set<number>,
  fallbackFont: PDFFont,
  rotate: ReturnType<typeof degrees>,
): boolean {
  if (placed.height < 30 || placed.width < 30) return false;
  const font = [...text].every((char) => char.codePointAt(0)! <= 32 || answerCharacters.has(char.codePointAt(0)!))
    ? answerFont
    : fallbackFont;
  if (type === 'date') {
    if (font.widthOfTextAtSize(text, 11) > placed.width - 8) return false;
    const origin = localToPage(placed, 4, 15);
    page.drawText(text, { x: origin.x, y: origin.y, size: 11, font, rotate });
    return true;
  }
  const charWidth = (char: string) => font.widthOfTextAtSize(char, 1);
  const draw = (lines: string[], size: number, first: number) =>
    lines.forEach((line, index) => {
      const origin = localToPage(placed, 4, first - index * size * 1.2);
      page.drawText(line, { x: origin.x, y: origin.y, size, font, rotate });
    });
  for (let size = 11; size >= 9; size -= 0.5) {
    const lines = wrapText(charWidth, text, (placed.width - 8) / size);
    const first = placed.height - 14.5 - size;
    const last = first - (lines.length - 1) * size * 1.2;
    if (last < size * 0.25 + 2) continue;
    draw(lines, size, first);
    return true;
  }
  // Longer still: shrink, but only in the space under the box's printed label,
  // so a long answer never runs over the words that name it.
  const room = placed.height - 13;
  const { size, lines } = layoutText(charWidth, text, placed.width - 4, room);
  draw(lines, size, room - 1 - size * 0.95);
  return true;
}

/**
 * Embeds every signed value into the source PDF bytes. Throws rather than
 * produce a document with a missing mark: a value that cannot be drawn, or a
 * required field with no value, fails the whole document.
 */
async function renderSignedPdf(
  sourceBytes: Uint8Array,
  signers: SignerData[],
  fieldsSchema: EsignFieldsSchema,
  certificate?: CertificateFacts,
  options: { starter?: boolean } = {},
): Promise<Uint8Array> {
  const pdfDoc = await openSourceForSigning(sourceBytes);
  const pages = pdfDoc.getPages();
  const font = await embedSigningFont(pdfDoc);
  const characters = await getFontCharacterSet();
  // Starter forms print answers the way the form prints its own values (design
  // review R19): Liberation Sans 11 pt in the box, under its label.
  const answerFont = options.starter
    ? await pdfDoc.embedFont(loadStarterFontBytes().regular, { subset: true })
    : null;
  const answerCharacters = answerFont ? new Set(answerFont.getCharacterSet()) : null;

  // A value belongs to the field with its id AND its signer's role, so one
  // signer's mark can never be drawn in another role's box. Two signers in one
  // role would leave only one of them drawn, so that is refused too.
  const roles = new Set<string>();
  const fieldValues = new Map<string, { type: string; value: string }>();
  for (const signer of signers) {
    if (roles.has(signer.role)) {
      throw new Error(`Two signers have the role "${signer.role}", so their marks cannot be told apart`);
    }
    roles.add(signer.role);
    const values = signer.signed_values ?? signer.signedValues;
    if (!values) continue;
    for (const [key, val] of Object.entries(values)) {
      const mapKey = valueKey(signer.role, val.fieldId ?? key);
      if (fieldValues.has(mapKey)) {
        throw new Error('A field has been given a value more than once');
      }
      fieldValues.set(mapKey, { type: val.type, value: val.value });
    }
  }

  const knownKeys = new Set<string>();
  for (const field of fieldsSchema.fields) {
    const mapKey = valueKey(field.signerRole, field.id);
    if (knownKeys.has(mapKey)) {
      throw new Error('Two fields in the document layout share an id');
    }
    knownKeys.add(mapKey);
  }
  for (const mapKey of fieldValues.keys()) {
    if (!knownKeys.has(mapKey)) {
      throw new Error('A signed value does not belong to any field in the document layout');
    }
  }

  const images = new Map<string, PDFImage>();
  const advances = new Map<string, number>();
  // One character's advance at size 1, measured once per distinct character.
  const charWidth = (char: string): number => {
    let width = advances.get(char);
    if (width === undefined) {
      width = font.widthOfTextAtSize(char, 1);
      advances.set(char, width);
    }
    return width;
  };

  for (const field of fieldsSchema.fields) {
    const value = fieldValues.get(valueKey(field.signerRole, field.id));
    const hasValue =
      value !== undefined &&
      (value.type === 'checkbox' ? true : cleanSignerText(value.value).length > 0);
    if (!hasValue) {
      if (field.required) {
        throw new Error(`The required ${field.type} field on page ${field.page + 1} has no value`);
      }
      continue;
    }

    const page = pages[field.page];
    if (!page) {
      throw new Error(`A ${field.type} field points at page ${field.page + 1}, which the document does not have`);
    }
    const placed = placeFieldOnPage(pageGeometry(page), field);
    const rotate = degrees(placed.rotate);

    if (value.type === 'signature' || value.type === 'initials') {
      let image = images.get(value.value);
      if (!image) {
        const bytes = parsePngDataUrl(value.value);
        if (!bytes) throw new Error(`The ${value.type} image is not a PNG that can be embedded`);
        image = await pdfDoc.embedPng(bytes);
        images.set(value.value, image);
      }
      if (options.starter && placed.width > 40 && placed.height > 30) {
        // On the box's signing line, from the left, as a pen would sign it.
        const scale = Math.min((placed.width - 28) / image.width, Math.min(32, placed.height - 20) / image.height);
        const origin = localToPage(placed, 14, 10);
        page.drawImage(image, { x: origin.x, y: origin.y, width: image.width * scale, height: image.height * scale, rotate });
        continue;
      }
      const scale = Math.min(placed.width / image.width, placed.height / image.height);
      const drawWidth = image.width * scale;
      const drawHeight = image.height * scale;
      const origin = localToPage(
        placed,
        (placed.width - drawWidth) / 2,
        (placed.height - drawHeight) / 2,
      );
      page.drawImage(image, { x: origin.x, y: origin.y, width: drawWidth, height: drawHeight, rotate });
    } else if (value.type === 'checkbox') {
      if (value.value !== 'true' && value.value !== 'checked') continue;
      if (options.starter && placed.rotate === 0) {
        // The form prints a 14 pt box in the middle of the stub; the tick fills it.
        const origin = localToPage(placed, (placed.width - 14) / 2, (placed.height - 14) / 2);
        drawTick(page, origin.x, origin.y, 14);
        continue;
      }
      const mark = characters.has(0x2713) ? '\u2713' : 'X';
      const size = Math.max(Math.min(placed.height * 0.7, 14), MIN_TEXT_SIZE);
      const markWidth = font.widthOfTextAtSize(mark, size);
      const origin = localToPage(placed, (placed.width - markWidth) / 2, (placed.height - size * 0.73) / 2);
      page.drawText(mark, { x: origin.x, y: origin.y, size, font, rotate });
    } else if (value.type === 'text' || value.type === 'date' || value.type === 'date_entry') {
      const text = cleanSignerText(value.type === 'date_entry' ? formatEnteredDate(value.value) : value.value);
      for (const char of text) {
        if (!characters.has(char.codePointAt(0)!)) {
          throw new Error(`The text "${text}" has a character the document font cannot draw`);
        }
      }
      if (answerFont && answerCharacters && drawStarterAnswer(page, placed, text, value.type, answerFont, answerCharacters, font, rotate)) {
        continue;
      }
      const { size, lines } = layoutText(charWidth, text, placed.width, placed.height);
      lines.forEach((line, index) => {
        const baseline =
          lines.length === 1
            ? (placed.height - size * 0.73) / 2
            : placed.height - 1 - size * 0.95 - index * size * 1.2;
        const origin = localToPage(placed, TEXT_PADDING, baseline);
        page.drawText(line, { x: origin.x, y: origin.y, size, font, rotate });
      });
    } else {
      throw new Error(`A ${value.type} value cannot be drawn on the document`);
    }
  }

  if (certificate) appendCertificate(pdfDoc, font, characters, certificate, computeDocumentHash(sourceBytes));

  return saveSigned(pdfDoc);
}

/**
 * Downloads a PDF from Supabase Storage, embeds all signatures and field
 * values, appends the certificate page when given one, and returns the PDF.
 */
export async function flattenSignedPdf(
  sourceDocumentPath: string,
  signers: SignerData[],
  fieldsSchema: EsignFieldsSchema,
  certificate?: CertificateFacts,
): Promise<Uint8Array> {
  const admin = createAdminClient();

  const { data: fileData, error: downloadError } = await admin.storage
    .from('documents')
    .download(sourceDocumentPath);

  if (downloadError || !fileData) {
    throw new Error(`Failed to download source PDF: ${downloadError?.message ?? 'No data returned'}`);
  }

  return renderSignedPdf(new Uint8Array(await fileData.arrayBuffer()), signers, fieldsSchema, certificate, {
    starter: isStarterSourcePath(sourceDocumentPath),
  });
}

/**
 * Computes a SHA-256 hash of the given PDF bytes.
 */
export function computeDocumentHash(pdfBytes: Uint8Array): string {
  return crypto.createHash('sha256').update(pdfBytes).digest('hex');
}

/**
 * Stores a starter form drawn for one request, under the starter folder that no
 * other route accepts as a source path (`assertCommunityOwnedStoragePath` pins
 * each route to its own folder). The name is random, so two sends never share
 * a file and a send cannot overwrite another's.
 */
export async function uploadStarterDocument(communityId: number, pdfBytes: Uint8Array): Promise<string> {
  const storagePath = `communities/${communityId}/esign-starters/${crypto.randomUUID()}.pdf`;
  const { error } = await createAdminClient()
    .storage.from('documents')
    .upload(storagePath, pdfBytes, { contentType: 'application/pdf', upsert: false });
  if (error) throw new Error(`Failed to upload starter form: ${error.message}`);
  return storagePath;
}

/** Takes back a starter form whose send did not go out. Never throws: the file is only wasted space. */
export async function deleteStarterDocument(storagePath: string): Promise<void> {
  try {
    const { error } = await createAdminClient().storage.from('documents').remove([storagePath]);
    if (error) throw new Error(error.message);
  } catch (error) {
    console.error('[esign-starters] could not delete an unsent starter form', {
      storagePath,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Uploads a signed PDF to Supabase Storage and returns the storage path.
 */
export async function uploadSignedDocument(
  communityId: number,
  submissionId: number,
  pdfBytes: Uint8Array,
  fileName: string,
): Promise<string> {
  const admin = createAdminClient();
  const storagePath = `communities/${communityId}/esign-signed/${submissionId}/${fileName}`;

  const { error } = await admin.storage
    .from('documents')
    .upload(storagePath, pdfBytes, {
      contentType: 'application/pdf',
      upsert: true,
    });

  if (error) {
    throw new Error(`Failed to upload signed document: ${error.message}`);
  }

  return storagePath;
}
