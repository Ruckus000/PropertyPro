/**
 * Draws one starter form and its field list together.
 *
 * The page follows the conventions real forms share (HUD-90106, the IRS W-9,
 * housing-authority forms; design review round 2): the issuer at the top left,
 * a form box with the code and edition at the top right, a centered title,
 * "Before you begin", numbered part tabs, answers in ruled boxes with the label
 * in the box's top-left corner, lists as tables, a tick row, then "Sign here".
 *
 * Every box the resident fills is at least 50 pt tall (the signing page's touch
 * floor at phone scale), and the field's rectangle IS that box. So the printed
 * page and the stored field are the same numbers and cannot drift apart
 * (study S1, S2), and a field grown to the touch floor covers only its own box.
 *
 * Measurements are PDF points on a US Letter page. Internally `t` runs down
 * from the top of the page; marks and rectangles are stored PDF-style, with y
 * measured up from the bottom.
 */
import fontkit from '@pdf-lib/fontkit';
import { grayscale, LineCapStyle, PDFDocument, type PDFFont, type PDFPage } from 'pdf-lib';
import type { CommunityType, EsignFieldDefinition, EsignFieldsSchema } from '@propertypro/shared';
import {
  DATE_FIELD,
  FIXED_WORDS,
  SIGNATURE_FIELD,
  STARTER_EDITION,
  STARTER_ROLE,
  STARTER_WORDS,
  type StarterBlock,
  type StarterCell,
  type StarterDefinition,
  type StarterField,
  type StarterValues,
} from './definitions';
import { wordingFingerprint } from './fingerprint';
import { StarterInputError } from './input';

export const PAGE = { width: 612, height: 792 } as const;
/** Side and top margin. */
export const MARGIN = 42;
/** The text measure: twelve 44 pt columns. */
export const MEASURE = PAGE.width - 2 * MARGIN;
const COLUMN = MEASURE / 12;
/** The left stub that holds the tick box and "Sign here". */
const STUB = 50;
/** The smallest a field is drawn on the signing page, in points (24 CSS px at a 360 px phone). */
export const TOUCH_FLOOR = 50;
/** A box the resident fills, and a box that only shows a printed fact. */
const FILL_H = 50;
const FACT_H = 32;
const SIGN_H = 54;
/** Where the footer's rule sits, from the top; the body must end above it. */
const FOOTER_TOP = PAGE.height - 47;
export const BODY_LIMIT = FOOTER_TOP - 11 - 6;

const BLACK = grayscale(0);
const LABEL = grayscale(0.08);
const SOFT = grayscale(0.35);
const PALE = grayscale(0.955);
const SHADE = grayscale(0.9);
const WHITE = grayscale(1);

/** Hebrew, Arabic and neighbours draw backwards in pdf-lib; the flattener refuses them too. */
const RIGHT_TO_LEFT = /[֐-ࣿיִ-﷿ﹰ-﻿]/;

/** The font files, passed as bytes so this module reads no files. */
export interface StarterFontBytes {
  regular: Uint8Array;
  bold: Uint8Array;
  italic: Uint8Array;
  /** DejaVu Sans: draws a whole string Liberation Sans cannot. */
  fallback: Uint8Array;
}

export interface PrintedMark {
  kind: 'text' | 'rule' | 'frame' | 'fill';
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  /** The field whose box this mark is printed in (its label, hint or unit). */
  field?: string;
}

export interface StarterSlot {
  /** The field's rectangle in points: the whole box. */
  rect: { x: number; y: number; w: number; h: number };
}

export interface StarterRenderInput {
  communityType: CommunityType;
  associationName: string;
  /** One line, already joined. Empty when the community has no address. */
  addressLine: string;
  /** Phone, email and office hours, joined. Left out when it cannot be drawn. */
  contactLine: string;
  /** The values the blocks print: details (dates in words, lists as JSON), name and unit. */
  values: StarterValues;
  /** Reserves the attorney's notice space and says so in the footer. */
  draft: boolean;
  /** `R-XXXX-XXXX`, from the request's id; null on a preview, before a request exists. */
  reference: string | null;
}

export interface StarterRender {
  pdfBytes: Uint8Array;
  fieldsSchema: EsignFieldsSchema;
  title: string;
  fingerprint: string;
  /** For tests: what was drawn, where each field sits, and where the body ended (from the top). */
  layout: { printed: PrintedMark[]; slots: Map<string, StarterSlot>; bottom: number };
}

/** Split `text` into lines no wider than `width`; the first line may be shorter by `indent`. */
export function wrapLines(font: PDFFont, text: string, size: number, width: number, indent = 0): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    const room = () => width - (out.length === 0 ? indent : 0);
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const joined = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(joined, size) <= room()) {
        line = joined;
        continue;
      }
      if (line) out.push(line);
      line = '';
      if (font.widthOfTextAtSize(word, size) <= room()) {
        line = word;
        continue;
      }
      for (const char of word) {
        if (line && font.widthOfTextAtSize(line + char, size) > room()) {
          out.push(line);
          line = '';
        }
        line += char;
      }
    }
    out.push(line);
  }
  return out;
}

/** `3FD68168` as `3FD6-8168`, so it is read and quoted in two halves. */
export function groupedFingerprint(fingerprint: string): string {
  return `${fingerprint.slice(0, 4)}-${fingerprint.slice(4)}`;
}

const percent = (value: number, of: number) => (value / of) * 100;

export async function renderStarter(
  definition: StarterDefinition,
  input: StarterRenderInput,
  fonts: StarterFontBytes,
): Promise<StarterRender> {
  const words = STARTER_WORDS[input.communityType];
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  const italic = await doc.embedFont(fonts.italic, { subset: true });
  const fallback = await doc.embedFont(fonts.fallback, { subset: true });
  const primarySet = new Set(regular.getCharacterSet());
  const fallbackSet = new Set(fallback.getCharacterSet());
  const drawable = (value: string, set: Set<number>) =>
    [...value].every((char) => char.codePointAt(0)! <= 32 || set.has(char.codePointAt(0)!));
  /** The face a string is drawn in: the asked-for Liberation face, else DejaVu for the whole string. */
  const face = (value: string, wanted: PDFFont) => (drawable(value, primarySet) ? wanted : fallback);
  const printable = (value: string) =>
    !RIGHT_TO_LEFT.test(value) && (drawable(value, primarySet) || drawable(value, fallbackSet));
  assertDrawable(input, printable);

  const title = definition.title(input.values, words);
  const purpose = definition.purpose(input.values, words);
  doc.setTitle(title, { showInWindowTitleBar: true });
  doc.setLanguage('en-US');
  doc.setSubject(purpose);
  doc.setAuthor(input.associationName);
  doc.setProducer('PropertyPro');
  doc.setCreator('PropertyPro starter forms');

  const page = doc.addPage([PAGE.width, PAGE.height]);
  const fields: EsignFieldDefinition[] = [];
  const printed: PrintedMark[] = [];
  const slots = new Map<string, StarterSlot>();
  const Y = (t: number) => PAGE.height - t;
  const columnX = (column: number) => MARGIN + column * COLUMN;

  const text = (
    value: string,
    x: number,
    t: number,
    size: number,
    wanted: PDFFont = regular,
    options: { color?: ReturnType<typeof grayscale>; align?: 'left' | 'center' | 'right'; field?: string } = {},
  ): number => {
    if (!value) return 0;
    const font = face(value, wanted);
    const width = font.widthOfTextAtSize(value, size);
    const left = options.align === 'center' ? x - width / 2 : options.align === 'right' ? x - width : x;
    page.drawText(value, { x: left, y: Y(t), size, font, color: options.color ?? BLACK });
    printed.push({ kind: 'text', text: value, x: left, y: Y(t) - size * 0.22, w: width, h: size, field: options.field });
    return width;
  };
  const wrap = (value: string, size: number, width: number, wanted: PDFFont = regular, indent = 0) =>
    wrapLines(face(value, wanted), value, size, width, indent);
  const fill = (x: number, t: number, w: number, h: number, color: ReturnType<typeof grayscale>) => {
    page.drawRectangle({ x, y: Y(t + h), width: w, height: h, color });
    printed.push({ kind: 'fill', x, y: Y(t + h), w, h });
  };
  const frame = (x: number, t: number, w: number, h: number, thickness: number, dash?: number[]) => {
    page.drawRectangle({ x, y: Y(t + h), width: w, height: h, borderWidth: thickness, borderColor: BLACK, borderDashArray: dash });
    printed.push({ kind: 'frame', x, y: Y(t + h), w, h });
  };
  const hline = (x1: number, x2: number, t: number, thickness = 0.5) => {
    page.drawLine({ start: { x: x1, y: Y(t) }, end: { x: x2, y: Y(t) }, thickness, color: BLACK });
    printed.push({ kind: 'rule', x: x1, y: Y(t) - thickness / 2, w: x2 - x1, h: thickness });
  };
  const vline = (x: number, t: number, h: number, thickness = 0.5) => {
    page.drawLine({ start: { x, y: Y(t) }, end: { x, y: Y(t + h) }, thickness, color: BLACK });
    printed.push({ kind: 'rule', x: x - thickness / 2, y: Y(t + h), w: thickness, h });
  };
  /** The label in a box's top-left corner, and its hint beside it. */
  const label = (value: string, x: number, t: number, hint?: string, field?: string) => {
    const width = text(value, x + 4, t + 9.5, 7.5, regular, { color: LABEL, field });
    if (hint) text(hint, x + 8 + width, t + 9.5, 7, italic, { color: LABEL, field });
  };
  const addField = (field: StarterField, type: EsignFieldDefinition['type'], rect: StarterSlot['rect']) => {
    fields.push({
      id: field.id,
      type,
      signerRole: STARTER_ROLE,
      page: 0,
      x: percent(rect.x, PAGE.width),
      y: percent(PAGE.height - (rect.y + rect.h), PAGE.height),
      width: percent(rect.w, PAGE.width),
      height: percent(rect.h, PAGE.height),
      required: field.required !== false,
      label: field.label,
    });
    slots.set(field.id, { rect });
  };

  // ---- Head: the issuer at the left, the form box at the right, a heavy rule.
  // ponytail: no logo slot; the issuer is the association's name in type.
  // Trigger: a community asks for its logo on the form.
  let t = 36;
  const boxWidth = 3 * COLUMN;
  const boxX = MARGIN + MEASURE - boxWidth;
  const issuerWidth = MEASURE - boxWidth - 12;
  let issuerT = t;
  wrap(input.associationName, 12, issuerWidth, bold).forEach((line, index) => {
    issuerT = t + 12 + index * 14;
    text(line, MARGIN, issuerT, 12, bold);
  });
  // A community's own lines are left out rather than block a send (design review R12).
  const optionalLine = (value: string) => {
    if (!value || !printable(value)) return;
    const lines = wrap(value, 8, issuerWidth);
    if (lines.length > 2) return;
    for (const line of lines) {
      issuerT += 10.5;
      text(line, MARGIN, issuerT + 2.5, 8, regular, { color: LABEL });
    }
  };
  optionalLine(input.addressLine);
  optionalLine(input.contactLine);
  frame(boxX, t, boxWidth, 42, 1);
  text(FIXED_WORDS.form, boxX + 8, t + 11, 7, regular, { color: LABEL });
  text(definition.code, boxX + 8, t + 31, 18, bold);
  text(STARTER_EDITION, boxX + boxWidth - 8, t + 11, 7, regular, { color: LABEL, align: 'right' });
  t = Math.max(t + 50, issuerT + 10);
  fill(MARGIN, t, MEASURE, 2, BLACK);

  // ---- Title and the line under it.
  t += 8;
  for (const line of wrap(title, 16, MEASURE, bold)) {
    t += 16;
    text(line, PAGE.width / 2, t, 16, bold, { align: 'center' });
  }
  for (const line of wrap(purpose, 9, MEASURE)) {
    t += 13;
    text(line, PAGE.width / 2, t, 9, regular, { align: 'center' });
  }
  // ---- Before you begin, in two columns, each note a bold run-in head.
  {
    t += 16;
    const notes = definition.before(input.values, words);
    const gutter = 24;
    const columnWidth = (MEASURE - gutter) / 2;
    const half = Math.ceil(notes.length / 2);
    text(FIXED_WORDS.beforeYouBegin, MARGIN, t + 9, 9, bold);
    let end = t;
    [notes.slice(0, half), notes.slice(half)].forEach((column, index) => {
      let ct = t + 22;
      const x = MARGIN + index * (columnWidth + gutter);
      for (const note of column) {
        const head = `${note.head}.`;
        const headWidth = bold.widthOfTextAtSize(`${head} `, 8);
        wrap(note.body, 8, columnWidth, regular, headWidth).forEach((line, lineIndex) => {
          if (lineIndex === 0) {
            text(head, x, ct, 8, bold);
            text(line, x + headWidth, ct, 8);
          } else {
            text(line, x, ct, 8);
          }
          ct += 10;
        });
        ct += 3;
      }
      end = Math.max(end, ct);
    });
    t = end;
  }

  // ---- The parts. Each part's boxes sit in one frame.
  let part = 0;
  let groupTop = -1;
  const closeGroup = () => {
    if (groupTop >= 0 && t > groupTop) frame(MARGIN, groupTop, MEASURE, t - groupTop, 1);
    groupTop = -1;
  };
  /** The rule between two rows of a part; none above the first row. */
  const rowRule = () => {
    if (groupTop >= 0 && t > groupTop) hline(MARGIN, MARGIN + MEASURE, t);
  };

  const drawRow = (cells: readonly StarterCell[]) => {
    // A printed value wraps to a second line, in a taller box, before it is refused.
    const valueLines = cells.map((cell) => ('field' in cell ? [] : wrap(cell.value, 11, cell.span * COLUMN - 8)));
    const longest = Math.max(1, ...valueLines.map((lines) => lines.length));
    const tooLong = cells.find((_cell, index) => valueLines[index]!.length > 2);
    if (tooLong) {
      throw new StarterInputError(null, `"${tooLong.label}" is too long to fit its box on the form. Shorten it and try again.`);
    }
    const height = cells.some((cell) => 'field' in cell) ? FILL_H : FACT_H + (longest - 1) * 13;
    rowRule();
    let column = 0;
    cells.forEach((cell, index) => {
      const x = columnX(column);
      const width = cell.span * COLUMN;
      if ('field' in cell) {
        label(cell.label, x, t, cell.hint, cell.field.id);
        if (cell.unit) text(cell.unit, x + width - 6, t + 25.5, 9, regular, { color: LABEL, align: 'right', field: cell.field.id });
        addField(cell.field, cell.field.type ?? 'text', { x, y: Y(t + height), w: width, h: height });
      } else {
        // Inside its lines, so the rules around a printed fact stay whole.
        fill(x + 0.25, t + 0.5, width - 0.5, height - 0.75, PALE);
        label(cell.label, x, t, cell.hint);
        valueLines[index]!.forEach((line, lineIndex) => text(line, x + 4, t + 25.5 + lineIndex * 13, 11));
      }
      if (column > 0) vline(x, t, height);
      column += cell.span;
    });
    t += height;
  };

  const drawBlock = (block: StarterBlock) => {
    switch (block.kind) {
      case 'part': {
        closeGroup();
        part += 1;
        t += 10;
        fill(MARGIN, t, 44, 15, BLACK);
        text(`${FIXED_WORDS.part} ${part}`, MARGIN + 22, t + 10.8, 8, bold, { color: WHITE, align: 'center' });
        text(block.text, MARGIN + 52, t + 10.8, 9, bold);
        hline(MARGIN, MARGIN + MEASURE, t + 15, 1);
        t += 15;
        groupTop = t;
        return;
      }
      case 'row':
        drawRow(block.cells);
        return;
      case 'table': {
        rowRule();
        const xs = [MARGIN];
        for (const span of block.spans) xs.push(xs[xs.length - 1]! + span * COLUMN);
        fill(MARGIN, t, MEASURE, 15, SHADE);
        block.head.forEach((head, index) => text(head, xs[index]! + 4, t + 10.5, 7.5, bold));
        for (let index = 1; index < block.head.length; index++) vline(xs[index]!, t, 15);
        t += 15;
        hline(MARGIN, MARGIN + MEASURE, t);
        for (const row of block.rows) {
          const cellLines = block.head.map((_head, index) =>
            wrap(row[index] ?? '', 10, xs[index + 1]! - xs[index]! - 8, index === 0 && block.boldFirst ? bold : regular),
          );
          const lineCount = Math.max(1, ...cellLines.map((lines) => lines.length));
          const height = 10 + lineCount * 12;
          for (let index = 1; index < block.head.length; index++) vline(xs[index]!, t, height);
          cellLines.forEach((lines, index) =>
            lines.forEach((line, lineIndex) =>
              text(line, xs[index]! + 4, t + 14.5 + lineIndex * 12, 10, index === 0 && block.boldFirst ? bold : regular),
            ),
          );
          t += height;
          hline(MARGIN, MARGIN + MEASURE, t);
        }
        return;
      }
      case 'notice': {
        if (!input.draft) return;
        closeGroup();
        t += 10;
        const lines = wrap(block.text, 8, MEASURE - 16, italic);
        const height = 18 + lines.length * 10;
        frame(MARGIN, t, MEASURE, height, 0.75, [3, 2]);
        text(FIXED_WORDS.noticeHead, MARGIN + 8, t + 11, 7.5, bold, { color: SOFT });
        lines.forEach((line, index) => text(line, MARGIN + 8, t + 21 + index * 10, 8, italic, { color: SOFT }));
        t += height;
        return;
      }
      case 'certify': {
        rowRule();
        vline(MARGIN + STUB, t, FILL_H);
        page.drawRectangle({ x: MARGIN + 18, y: Y(t + 32), width: 14, height: 14, borderWidth: 1, borderColor: BLACK });
        printed.push({ kind: 'frame', x: MARGIN + 18, y: Y(t + 32), w: 14, h: 14, field: block.field.id });
        addField(block.field, 'checkbox', { x: MARGIN, y: Y(t + FILL_H), w: STUB, h: FILL_H });
        const lines = wrap(block.text, 10, MEASURE - STUB - 20);
        const top = t + FILL_H / 2 - (lines.length * 13) / 2 + 9.5;
        lines.forEach((line, index) => text(line, MARGIN + STUB + 10, top + index * 13, 10));
        t += FILL_H;
        return;
      }
      case 'answerbox': {
        rowRule();
        label(block.label, MARGIN, t, block.hint, block.field.id);
        addField(block.field, block.field.type ?? 'text', { x: MARGIN, y: Y(t + FILL_H), w: MEASURE, h: FILL_H });
        t += FILL_H;
        return;
      }
      case 'sign': {
        rowRule();
        const dateX = columnX(9);
        vline(MARGIN + STUB, t, SIGN_H + FACT_H);
        text(FIXED_WORDS.signHere[0], MARGIN + 8, t + 24, 10, bold);
        text(FIXED_WORDS.signHere[1], MARGIN + 8, t + 36, 10, bold);
        label(FIXED_WORDS.signature, MARGIN + STUB, t, undefined, SIGNATURE_FIELD.id);
        hline(MARGIN + STUB + 10, dateX - 10, t + SIGN_H - 12, 0.75);
        addField(SIGNATURE_FIELD, 'signature', { x: MARGIN + STUB, y: Y(t + SIGN_H), w: dateX - MARGIN - STUB, h: SIGN_H });
        vline(dateX, t, SIGN_H);
        label(FIXED_WORDS.dateSigned, dateX, t, undefined, DATE_FIELD.id);
        addField(DATE_FIELD, 'date', { x: dateX, y: Y(t + SIGN_H), w: MARGIN + MEASURE - dateX, h: SIGN_H });
        fill(MARGIN + STUB + 0.25, t + SIGN_H + 0.25, MEASURE - STUB - 0.5, FACT_H - 0.5, PALE);
        hline(MARGIN + STUB, MARGIN + MEASURE, t + SIGN_H);
        label(FIXED_WORDS.printedName, MARGIN + STUB, t + SIGN_H);
        // ponytail: an HOA reads "Maria Pena, Lot or home 42", the box's label rather
        // than how a person writes an address. Trigger: the attorney's review of the HOA forms.
        const printedName = `${input.values.signerName}, ${words.Home} ${input.values.unit}`;
        let nameSize = 11;
        while (nameSize > 8 && face(printedName, regular).widthOfTextAtSize(printedName, nameSize) > MEASURE - STUB - 8) nameSize -= 0.5;
        text(printedName, MARGIN + STUB + 4, t + SIGN_H + 25.5, nameSize);
        t += SIGN_H + FACT_H;
        return;
      }
    }
  };

  for (const block of definition.blocks(input.values, words)) drawBlock(block);
  closeGroup();

  if (t > BODY_LIMIT) {
    throw new StarterInputError(
      null,
      'This form would run past one page with these details. Shorten the longest details, or list fewer rows, and try again.',
    );
  }

  // ---- The control footer.
  const fingerprint = wordingFingerprint(definition, input.communityType);
  hline(MARGIN, MARGIN + MEASURE, FOOTER_TOP - 11, 0.75);
  text(`${FIXED_WORDS.form} ${definition.code} (${STARTER_EDITION})`, MARGIN, FOOTER_TOP, 8, bold);
  text(FIXED_WORDS.formPage, PAGE.width / 2, FOOTER_TOP, 8, regular, { color: LABEL, align: 'center' });
  const issuerFooter = wrap(input.associationName, 8, 180)[0] ?? '';
  text(
    issuerFooter === input.associationName ? issuerFooter : `${issuerFooter}…`,
    MARGIN + MEASURE,
    FOOTER_TOP,
    8,
    regular,
    { color: LABEL, align: 'right' },
  );
  const wordingLabel = `${FIXED_WORDS.wording} ${groupedFingerprint(fingerprint)}`;
  const wordingWidth = text(wordingLabel, MARGIN, FOOTER_TOP + 9, 7.5, regular, { color: LABEL });
  if (input.draft) text(FIXED_WORDS.draft, MARGIN + wordingWidth + 8, FOOTER_TOP + 9, 7.5, bold, { color: LABEL });
  text(
    `${FIXED_WORDS.reference} ${input.reference ?? FIXED_WORDS.referencePending}`,
    MARGIN + MEASURE,
    FOOTER_TOP + 9,
    7.5,
    regular,
    { color: LABEL, align: 'right' },
  );

  // Reading order: top to bottom, then left to right (study A11Y-3).
  fields.sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  const pdfBytes = await doc.save();
  return {
    pdfBytes,
    fieldsSchema: { version: 1, signerRoles: [STARTER_ROLE], fields },
    title,
    fingerprint,
    layout: { printed, slots, bottom: t },
  };
}

/** Refuse a value no font can draw, rather than print a box or a question mark. */
function assertDrawable(input: StarterRenderInput, printable: (value: string) => boolean): void {
  const check = (field: string | null, value: string) => {
    if (printable(value)) return;
    const bad = [...value].find((char) => !printable(char)) ?? '';
    throw new StarterInputError(field, `The form cannot print the character "${bad}". Remove it and try again.`);
  };
  check(null, input.associationName);
  for (const [key, value] of Object.entries(input.values)) check(key, value);
}

/** A tick drawn as two strokes, so no font needs a tick glyph. `x`, `y` are the box's bottom-left. */
export function drawTick(page: PDFPage, x: number, y: number, size: number): void {
  const top = y + size;
  const point = (fx: number, fy: number) => ({ x: x + size * fx, y: top - size * fy });
  const thickness = size * 0.12;
  page.drawLine({ start: point(0.2, 0.55), end: point(0.42, 0.78), thickness, color: BLACK, lineCap: LineCapStyle.Round });
  page.drawLine({ start: point(0.42, 0.78), end: point(0.82, 0.2), thickness, color: BLACK, lineCap: LineCapStyle.Round });
}
