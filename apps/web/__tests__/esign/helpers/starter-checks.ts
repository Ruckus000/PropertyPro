/**
 * The checks every starter form must pass, kept apart from the renderer so a
 * test can show each one goes red when its rule is broken.
 *
 * `readBackFieldErrors` is the independent proof of S1: it reads the lines and
 * boxes actually drawn in the finished PDF (decoding the page's content stream,
 * not the renderer's own records) and requires every edge of every stored field
 * to lie on a drawn rule, so each field IS a ruled box on the page. The other
 * checks read the renderer's record of what it printed.
 */
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream, type PDFObject } from 'pdf-lib';
import type { EsignFieldsSchema } from '@propertypro/shared';
import { MARGIN, PAGE, TOUCH_FLOOR, type PrintedMark, type StarterRender } from '../../../src/lib/esign/starters/render';

/** Nothing is printed closer to the top or bottom edge than this. */
const MIN_EDGE = 36;

type Point = [number, number];

/** Page 1's content stream, decoded. */
async function contentOf(pdfBytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(pdfBytes);
  const contents = doc.getPage(0).node.Contents();
  const streams: PDFObject[] = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
  let raw = '';
  for (const ref of streams) {
    const stream = doc.context.lookup(ref);
    if (!(stream instanceof PDFRawStream)) throw new Error('read-back expects raw content streams');
    raw += `${Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')}\n`;
  }
  return raw;
}

/** The current transform, translation and scale only, as pdf-lib draws. */
type Transform = [sx: number, sy: number, tx: number, ty: number];

/**
 * Walk the content stream, calling `onPath` for each painted path (as absolute
 * points) and `onImage` for each drawn image (its box on the page).
 */
async function walk(
  pdfBytes: Uint8Array,
  onPath: (path: Point[]) => void,
  onImage: (box: { x: number; y: number; w: number; h: number }) => void,
  onText: (run: { x: number; y: number; size: number }) => void = () => {},
): Promise<void> {
  const raw = await contentOf(pdfBytes);
  const stack: Transform[] = [];
  let m: Transform = [1, 1, 0, 0];
  let current: Point[] = [];
  let numbers: number[] = [];
  let fontSize = 0;
  const at = (x: number, y: number): Point => [m[0] * x + m[2], m[1] * y + m[3]];
  for (const token of raw.split(/\s+/)) {
    if (/^-?\d*\.?\d+$/.test(token)) {
      numbers.push(Number(token));
      continue;
    }
    if (token === 'q') stack.push([...m] as Transform);
    else if (token === 'Q') m = stack.pop() ?? [1, 1, 0, 0];
    else if (token === 'cm') {
      const [a, b, c, d, e, f] = numbers.slice(-6) as [number, number, number, number, number, number];
      if (b !== 0 || c !== 0) throw new Error('read-back handles translation and scale only');
      m = [m[0] * a, m[1] * d, m[2] + m[0] * e, m[3] + m[1] * f];
    } else if (token === 'Do') onImage({ x: m[2], y: m[3], w: m[0], h: m[1] });
    else if (token === 'Tf') fontSize = numbers.at(-1)!;
    else if (token === 'Tm') {
      const [x, y] = at(numbers.at(-2)!, numbers.at(-1)!);
      onText({ x, y, size: fontSize });
    }
    else if (token === 'm') current = [at(numbers.at(-2)!, numbers.at(-1)!)];
    else if (token === 'l') current.push(at(numbers.at(-2)!, numbers.at(-1)!));
    else if (['S', 's', 'B', 'b', 'f', 'F', 'n', 'B*', 'f*'].includes(token)) {
      if (current.length > 1) onPath(current);
      current = [];
    }
    if (token === 'cm' || token === 'm' || token === 'l' || token === 'Tf' || token === 'Tm') numbers = [];
    else if (numbers.length > 12) numbers = numbers.slice(-12);
  }
}

/** Every stroked or filled path on page 1, as absolute points. */
export async function drawnPaths(pdfBytes: Uint8Array): Promise<Point[][]> {
  const paths: Point[][] = [];
  await walk(pdfBytes, (path) => paths.push(path), () => {});
  return paths;
}

/** Where each image on page 1 is drawn. */
export async function drawnImages(pdfBytes: Uint8Array): Promise<Array<{ x: number; y: number; w: number; h: number }>> {
  const images: Array<{ x: number; y: number; w: number; h: number }> = [];
  await walk(pdfBytes, () => {}, (box) => images.push(box));
  return images;
}

const close = (a: number, b: number) => Math.abs(a - b) < 0.05;

interface Segment {
  /** The fixed coordinate: y for a horizontal segment, x for a vertical one. */
  at: number;
  from: number;
  to: number;
}

/**
 * Fields whose box is not drawn: each of a field's four edges must lie on a
 * drawn line or box side, and a checkbox's stub must hold a drawn 14 pt square
 * at its centre.
 */
export async function readBackFieldErrors(fieldsSchema: EsignFieldsSchema, pdfBytes: Uint8Array): Promise<string[]> {
  const paths = await drawnPaths(pdfBytes);
  const horizontal: Segment[] = [];
  const vertical: Segment[] = [];
  const squares: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (const path of paths) {
    for (let i = 0; i < path.length; i++) {
      const p = path[i]!;
      const q = path[(i + 1) % path.length]!;
      if (path.length === 2 && i === 1) break;
      if (close(p[1], q[1]) && !close(p[0], q[0])) horizontal.push({ at: p[1], from: Math.min(p[0], q[0]), to: Math.max(p[0], q[0]) });
      if (close(p[0], q[0]) && !close(p[1], q[1])) vertical.push({ at: p[0], from: Math.min(p[1], q[1]), to: Math.max(p[1], q[1]) });
    }
    if (path.length === 4) {
      const xs = path.map((point) => point[0]);
      const ys = path.map((point) => point[1]);
      squares.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
    }
  }
  if (horizontal.length === 0 || vertical.length === 0) return ['read-back found no drawn lines at all'];
  const covered = (segments: Segment[], at: number, from: number, to: number) =>
    segments.some((segment) => close(segment.at, at) && segment.from <= from + 0.05 && segment.to >= to - 0.05);

  const errors: string[] = [];
  for (const field of fieldsSchema.fields) {
    const x = (field.x / 100) * PAGE.width;
    const w = (field.width / 100) * PAGE.width;
    const h = (field.height / 100) * PAGE.height;
    const y = PAGE.height - (field.y / 100) * PAGE.height - h;
    const edges =
      covered(horizontal, y, x, x + w) &&
      covered(horizontal, y + h, x, x + w) &&
      covered(vertical, x, y, y + h) &&
      covered(vertical, x + w, y, y + h);
    if (!edges) errors.push(`no drawn box around ${field.id}`);
    if (field.type === 'checkbox') {
      const square = squares.some(
        (box) => close(box.w, 14) && close(box.h, 14) && close(box.x + 7, x + w / 2) && close(box.y + 7, y + h / 2),
      );
      if (!square) errors.push(`no tick square in ${field.id}`);
    }
  }
  return errors;
}

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

const describe = (mark: PrintedMark) => `${mark.kind}${mark.text ? ` "${mark.text.slice(0, 30)}"` : ''}`;

/** The layout rules: whole boxes, touch floor, labels, margins, overlaps, field count. */
export function layoutErrors(rendered: StarterRender): string[] {
  const errors: string[] = [];
  const { printed, slots } = rendered.layout;
  const labels = new Set<string>();
  for (const field of rendered.fieldsSchema.fields) {
    const slot = slots.get(field.id);
    if (!slot) {
      errors.push(`no slot recorded for ${field.id}`);
      continue;
    }
    // The stored percentages turn back into the drawn box exactly (S1).
    const back = {
      x: (field.x / 100) * PAGE.width,
      y: PAGE.height - ((field.y + field.height) / 100) * PAGE.height,
      w: (field.width / 100) * PAGE.width,
      h: (field.height / 100) * PAGE.height,
    };
    for (const key of ['x', 'y', 'w', 'h'] as const) {
      if (Math.abs(back[key] - slot.rect[key]) > 1e-6) errors.push(`S1 ${field.id}.${key} is ${back[key]}, slot is ${slot.rect[key]}`);
    }
    // The box is the field, so it must already be as large as the phone's touch floor.
    if (slot.rect.w < TOUCH_FLOOR || slot.rect.h < TOUCH_FLOOR) {
      errors.push(`touch floor: ${field.id} is ${slot.rect.w.toFixed(1)} by ${slot.rect.h.toFixed(1)}`);
    }
    // Only the box's own label, hint and unit are printed inside it.
    for (const mark of printed) {
      if (mark.kind === 'text' && mark.field !== field.id && overlaps(slot.rect, mark)) {
        errors.push(`covers: ${field.id} covers ${describe(mark)}`);
      }
    }
    for (const [otherId, other] of slots) {
      if (otherId !== field.id && overlaps(slot.rect, other.rect)) errors.push(`overlap: ${field.id} and field ${otherId}`);
    }
    if (!field.label?.trim()) errors.push(`${field.id} has no label`);
    const key = `${field.signerRole}|${field.label}`;
    if (labels.has(key)) errors.push(`duplicate label "${field.label}"`);
    labels.add(key);
    if (field.type === 'checkbox' && /\b(above|below)\b/i.test(field.label ?? '')) {
      errors.push(`${field.id}'s label points at the page`);
    }
  }
  for (const mark of printed) {
    if (mark.x < MARGIN - 0.6 || mark.x + mark.w > PAGE.width - MARGIN + 0.6) errors.push(`margin: ${describe(mark)} runs past a side margin`);
    if (mark.y < MIN_EDGE || mark.y + mark.h > PAGE.height - MIN_EDGE) errors.push(`margin: ${describe(mark)} is inside the top or bottom margin`);
  }
  // No two words overlap, and no rule runs through words.
  const words = printed.filter((mark) => mark.kind === 'text');
  const rules = printed.filter((mark) => mark.kind === 'rule');
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j < words.length; j++) {
      if (overlaps(words[i]!, words[j]!)) errors.push(`overlap: ${describe(words[i]!)} and ${describe(words[j]!)}`);
    }
    for (const rule of rules) if (overlaps(words[i]!, rule)) errors.push(`overlap: ${describe(words[i]!)} and a rule`);
  }
  if (rendered.fieldsSchema.fields.length > 8) errors.push(`${rendered.fieldsSchema.fields.length} fields, more than 8`);
  return errors;
}

/** Where each run of text on page 1 starts (its baseline) and its size. */
export async function drawnTexts(pdfBytes: Uint8Array): Promise<Array<{ x: number; y: number; size: number }>> {
  const runs: Array<{ x: number; y: number; size: number }> = [];
  await walk(pdfBytes, () => {}, () => {}, (run) => runs.push(run));
  return runs;
}
