/**
 * The checks every starter form must pass, kept apart from the renderer so a
 * test can show each one goes red when its rule is broken.
 *
 * `readBackFieldErrors` is the independent proof of S1: it reads the lines and
 * boxes actually drawn in the finished PDF (decoding the page's content stream,
 * not the renderer's own records) and requires every stored field to sit on
 * one. The other checks read the renderer's record of what it printed.
 */
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream, type PDFObject } from 'pdf-lib';
import type { EsignFieldsSchema } from '@propertypro/shared';
import {
  MARGIN,
  MIN_EDGE,
  PAGE,
  TOUCH_FLOOR,
  type PrintedMark,
  type StarterRender,
} from '../../../src/lib/esign/starters/render';

type Point = [number, number];

/** Every stroked or filled path on page 1, as absolute points. Translation only, as pdf-lib draws. */
export async function drawnPaths(pdfBytes: Uint8Array): Promise<Point[][]> {
  const doc = await PDFDocument.load(pdfBytes);
  const contents = doc.getPage(0).node.Contents();
  const streams: PDFObject[] = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
  let raw = '';
  for (const ref of streams) {
    const stream = doc.context.lookup(ref);
    if (!(stream instanceof PDFRawStream)) throw new Error('read-back expects raw content streams');
    raw += `${Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')}\n`;
  }

  const paths: Point[][] = [];
  const stack: Point[] = [];
  let offset: Point = [0, 0];
  let current: Point[] = [];
  let numbers: number[] = [];
  for (const token of raw.split(/\s+/)) {
    if (/^-?\d*\.?\d+$/.test(token)) {
      numbers.push(Number(token));
      continue;
    }
    if (token === 'q') stack.push([...offset] as Point);
    else if (token === 'Q') offset = stack.pop() ?? [0, 0];
    else if (token === 'cm') {
      const [a, b, c, d, e, f] = numbers.slice(-6) as [number, number, number, number, number, number];
      if (a !== 1 || b !== 0 || c !== 0 || d !== 1) throw new Error('read-back handles translation only');
      offset = [offset[0] + e, offset[1] + f];
    } else if (token === 'm') current = [[numbers.at(-2)! + offset[0], numbers.at(-1)! + offset[1]]];
    else if (token === 'l') current.push([numbers.at(-2)! + offset[0], numbers.at(-1)! + offset[1]]);
    else if (['S', 's', 'B', 'b', 'f', 'F', 'n', 'B*', 'f*'].includes(token)) {
      if (current.length > 1) paths.push(current);
      current = [];
    }
    if (token === 'cm' || token === 'm' || token === 'l') numbers = [];
    else if (numbers.length > 12) numbers = numbers.slice(-12);
  }
  return paths;
}

const close = (a: number, b: number) => Math.abs(a - b) < 0.01;

/**
 * Fields that do not sit on a drawn mark: a checkbox must BE a drawn square of
 * the same box; any other field's bottom edge must be a drawn line of the same
 * span, or the field must be a drawn box.
 */
export async function readBackFieldErrors(fieldsSchema: EsignFieldsSchema, pdfBytes: Uint8Array): Promise<string[]> {
  const paths = await drawnPaths(pdfBytes);
  const lines = paths
    .filter((path) => path.length === 2 && close(path[0]![1], path[1]![1]))
    .map(([p, q]) => ({ y: p![1], x1: Math.min(p![0], q![0]), x2: Math.max(p![0], q![0]) }));
  const boxes = paths
    .filter((path) => path.length === 4)
    .map((path) => {
      const xs = path.map((point) => point[0]);
      const ys = path.map((point) => point[1]);
      return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    });
  if (lines.length === 0 || boxes.length === 0) return ['read-back found no drawn lines or boxes at all'];

  const errors: string[] = [];
  for (const field of fieldsSchema.fields) {
    const x = (field.x / 100) * PAGE.width;
    const w = (field.width / 100) * PAGE.width;
    const h = (field.height / 100) * PAGE.height;
    const y = PAGE.height - (field.y / 100) * PAGE.height - h;
    const onBox = boxes.some((box) => close(box.x, x) && close(box.y, y) && close(box.w, w) && close(box.h, h));
    const onLine = lines.some((line) => close(line.y, y) && close(line.x1, x) && close(line.x2, x + w));
    if (field.type === 'checkbox' ? !onBox : !onBox && !onLine) errors.push(`no drawn mark under ${field.id}`);
  }
  return errors;
}

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

const describe = (mark: PrintedMark) => `${mark.kind}${mark.text ? ` "${mark.text.slice(0, 30)}"` : ''}`;

/** The layout rules: keep-out, labels, margins, overlaps, field count. */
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
    // The stored percentages turn back into the drawn slot exactly (S1).
    const back = {
      x: (field.x / 100) * PAGE.width,
      y: PAGE.height - ((field.y + field.height) / 100) * PAGE.height,
      w: (field.width / 100) * PAGE.width,
      h: (field.height / 100) * PAGE.height,
    };
    for (const key of ['x', 'y', 'w', 'h'] as const) {
      if (Math.abs(back[key] - slot.rect[key]) > 1e-6) errors.push(`S1 ${field.id}.${key} is ${back[key]}, slot is ${slot.rect[key]}`);
    }
    // Keep-out: grown to the touch floor from its top-left corner, as the signing page grows it.
    const top = slot.rect.y + slot.rect.h;
    const grown = {
      x: slot.rect.x,
      y: top - Math.max(slot.rect.h, TOUCH_FLOOR),
      w: Math.max(slot.rect.w, TOUCH_FLOOR),
      h: Math.max(slot.rect.h, TOUCH_FLOOR),
    };
    for (const mark of printed) {
      if (slot.own.includes(mark)) continue;
      if (overlaps(grown, mark)) errors.push(`keep-out: ${field.id} covers ${describe(mark)}`);
    }
    for (const [otherId, other] of slots) {
      if (otherId !== field.id && overlaps(grown, other.rect)) errors.push(`keep-out: ${field.id} covers field ${otherId}`);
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
    if (mark.x < MARGIN - 0.01 || mark.x + mark.w > PAGE.width - MARGIN + 0.01) errors.push(`margin: ${describe(mark)} runs past a side margin`);
    if (mark.y < MIN_EDGE || mark.y + mark.h > PAGE.height - MIN_EDGE) errors.push(`margin: ${describe(mark)} is inside the top or bottom margin`);
  }
  // No two printed marks overlap. Text inside a drawn box is that box's content, so boxes are skipped.
  const marks = printed.filter((mark) => mark.kind === 'text' || mark.kind === 'rule');
  for (let i = 0; i < marks.length; i++) {
    for (let j = i + 1; j < marks.length; j++) {
      if (overlaps(marks[i]!, marks[j]!)) errors.push(`overlap: ${describe(marks[i]!)} and ${describe(marks[j]!)}`);
    }
  }
  if (rendered.fieldsSchema.fields.length > 8) errors.push(`${rendered.fieldsSchema.fields.length} fields, more than 8`);
  return errors;
}
