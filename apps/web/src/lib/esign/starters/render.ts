/**
 * Draws one starter form and its field list together.
 *
 * The rectangle each field is stored with IS the slot the layout draws: the
 * line a typed answer sits on, the square a tick goes in, the signature line.
 * So the printed page and the stored field are the same numbers and cannot
 * drift apart (study S1, S2). Every printed mark is recorded as well, so a test
 * can prove that no field, grown to the signing page's touch floor, lands on
 * printed words.
 *
 * Measurements are PDF points on a US Letter page, y measured from the bottom.
 * The font is the one the flattener already ships (DejaVu Sans), passed in as
 * bytes so this module reads no files.
 */
import fontkit from '@pdf-lib/fontkit';
import { grayscale, PDFDocument, type PDFFont } from 'pdf-lib';
import type { CommunityType, EsignFieldDefinition, EsignFieldsSchema, EsignFieldType } from '@propertypro/shared';
import {
  DATE_CAPTION,
  DATE_FIELD,
  SIGNATURE_CAPTION,
  SIGNATURE_FIELD,
  STARTER_ROLE,
  STARTER_WORDS,
  type StarterBlock,
  type StarterDefinition,
  type StarterField,
  type StarterValues,
} from './definitions';
import { FOOTER_WORDS, wordingFingerprint } from './fingerprint';
import { StarterInputError } from './input';

export const PAGE = { width: 612, height: 792 } as const;
/** Side and top margin. */
export const MARGIN = 54;
/**
 * The smallest a field is drawn on the signing page, in points: 24 CSS px at a
 * 360 px phone, where the page is drawn at about half size. Every field is
 * given this much clear paper below and to its right (the keep-out rule).
 */
export const TOUCH_FLOOR = 50;
/** Nothing is printed closer to the edge than this (study S6). */
export const MIN_EDGE = 36;
/** The body stops here; the footer sits below it. */
export const CONTENT_BOTTOM = 72;

const SIZE = { assoc: 14, addr: 9.5, title: 20, body: 12, lead: 16, caption: 9, section: 9, footer: 7.5 } as const;
const SLOT = 24;
const SIGNATURE_HEIGHT = 48;
const SIGNATURE_WIDTH = 300;
const CHECK = 24;
const GAP = 18;

const INK = grayscale(0.07);
/** About 9.7:1 on white. */
const SOFT = grayscale(0.27);
const RULE = grayscale(0.1);
const HAIR = grayscale(0.6);

/** Hebrew, Arabic and neighbours draw backwards in pdf-lib; the flattener refuses them too. */
const RIGHT_TO_LEFT = /[֐-ࣿיִ-﷿ﹰ-﻿]/;

export interface PrintedMark {
  kind: 'text' | 'rule' | 'box' | 'square' | 'answerbox' | 'attorney';
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
}

export interface StarterSlot {
  /** The field's rectangle in points. */
  rect: { x: number; y: number; w: number; h: number };
  /** The marks that ARE this field (its line or its box). */
  own: PrintedMark[];
}

export interface StarterRenderInput {
  communityType: CommunityType;
  associationName: string;
  /** One line, already joined. Empty when the community has no address. */
  addressLine: string;
  /** The values the blocks print: details (dates in words), name and unit. */
  values: StarterValues;
  /** Draws the attorney's reserved space and says so in the footer. */
  draft: boolean;
}

export interface StarterRender {
  pdfBytes: Uint8Array;
  fieldsSchema: EsignFieldsSchema;
  title: string;
  fingerprint: string;
  /** For tests: what was drawn, where each field sits, and where the body ended. */
  layout: { printed: PrintedMark[]; slots: Map<string, StarterSlot>; bottom: number };
}

/** Split `text` into lines no wider than `width`; a word wider than a line is cut. */
export function wrapLines(font: PDFFont, text: string, size: number, width: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const joined = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(joined, size) <= width) {
        line = joined;
        continue;
      }
      if (line) out.push(line);
      line = '';
      if (font.widthOfTextAtSize(word, size) <= width) {
        line = word;
        continue;
      }
      for (const char of word) {
        if (line && font.widthOfTextAtSize(line + char, size) > width) {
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

const percent = (value: number, of: number) => (value / of) * 100;

export async function renderStarter(
  definition: StarterDefinition,
  input: StarterRenderInput,
  fontBytes: Uint8Array,
): Promise<StarterRender> {
  const words = STARTER_WORDS[input.communityType];
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes, { subset: true });
  assertDrawable(font, input);

  const title = definition.title(input.values, words);
  doc.setTitle(title, { showInWindowTitleBar: true });
  doc.setLanguage('en-US');
  doc.setSubject(definition.purpose(input.values, words));
  doc.setProducer('PropertyPro');
  doc.setCreator('PropertyPro starter forms');

  const page = doc.addPage([PAGE.width, PAGE.height]);
  const width = PAGE.width - 2 * MARGIN;
  const fields: EsignFieldDefinition[] = [];
  const printed: PrintedMark[] = [];
  const slots = new Map<string, StarterSlot>();
  let y = PAGE.height - MARGIN;

  const text = (value: string, x: number, base: number, size: number, color = INK) => {
    if (!value) return;
    page.drawText(value, { x, y: base, size, font, color });
    printed.push({ kind: 'text', text: value, x, y: base - size * 0.22, w: font.widthOfTextAtSize(value, size), h: size });
  };
  const rule = (x1: number, x2: number, at: number, thickness: number, color = RULE): PrintedMark => {
    page.drawLine({ start: { x: x1, y: at }, end: { x: x2, y: at }, thickness, color });
    const mark: PrintedMark = { kind: 'rule', x: x1, y: at - thickness / 2, w: x2 - x1, h: thickness };
    printed.push(mark);
    return mark;
  };
  const addField = (field: StarterField, type: EsignFieldType, rect: StarterSlot['rect'], own: PrintedMark[]) => {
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
    slots.set(field.id, { rect, own });
  };

  // Letterhead: the association's name and address, then a rule.
  wrapLines(font, input.associationName, SIZE.assoc, width).forEach((line, index) => {
    y -= index ? 18 : SIZE.assoc;
    text(line, MARGIN, y, SIZE.assoc);
  });
  if (input.addressLine) {
    for (const line of wrapLines(font, input.addressLine, SIZE.addr, width)) {
      y -= 13;
      text(line, MARGIN, y, SIZE.addr, SOFT);
    }
  }
  y -= 10;
  rule(MARGIN, PAGE.width - MARGIN, y, 0.75);
  y -= 34;
  for (const line of wrapLines(font, title, SIZE.title, width)) {
    text(line, MARGIN, y, SIZE.title);
    y -= 24;
  }
  y += 20;
  for (const line of wrapLines(font, definition.purpose(input.values, words), SIZE.body, width)) {
    y -= SIZE.lead;
    text(line, MARGIN, y + (SIZE.lead - SIZE.body) * 0.5, SIZE.body, SOFT);
  }

  for (const block of definition.blocks(input.values, words)) {
    y = drawBlock(block, y);
  }

  function drawBlock(block: StarterBlock, top: number): number {
    let at = top;
    switch (block.kind) {
      case 'section': {
        at -= 18;
        text(block.text.toUpperCase(), MARGIN, at, SIZE.section, SOFT);
        at -= 6;
        rule(MARGIN, PAGE.width - MARGIN, at, 0.5, HAIR);
        return at - 8;
      }
      case 'facts': {
        at -= 8;
        const cols = block.cols ?? 2;
        const colWidth = (width - GAP * (cols - 1)) / cols;
        for (let i = 0; i < block.items.length; i += cols) {
          const row = block.items.slice(i, i + cols);
          let rowBottom = at;
          row.forEach(([label, value], j) => {
            const x = MARGIN + j * (colWidth + GAP);
            let line = at - 12;
            text(label, x, line, SIZE.caption, SOFT);
            for (const part of wrapLines(font, value, SIZE.body, colWidth)) {
              line -= SIZE.lead;
              text(part, x, line + 2, SIZE.body);
            }
            rowBottom = Math.min(rowBottom, line - 6);
          });
          at = rowBottom;
        }
        return at;
      }
      case 'box': {
        at -= 14;
        text(block.label, MARGIN, at, SIZE.caption, SOFT);
        const lines = wrapLines(font, block.text, 11, width - 16);
        const height = 12 + lines.length * 15;
        at -= 6;
        page.drawRectangle({ x: MARGIN, y: at - height, width, height, borderColor: HAIR, borderWidth: 0.75 });
        printed.push({ kind: 'box', x: MARGIN, y: at - height, w: width, h: height });
        let line = at - 16;
        for (const part of lines) {
          text(part, MARGIN + 8, line, 11);
          line -= 15;
        }
        return at - height;
      }
      case 'input': {
        at -= 6;
        const captionBase = at;
        const slotTop = captionBase - 5;
        const lineAt = slotTop - SLOT;
        text(block.caption, MARGIN, captionBase, SIZE.caption, SOFT);
        const own = rule(MARGIN, MARGIN + width, lineAt, 0.75);
        addField(block.field, 'text', { x: MARGIN, y: lineAt, w: width, h: SLOT }, [own]);
        // Clear paper below, so a field drawn at the touch floor covers nothing.
        return slotTop - TOUCH_FLOOR - 4;
      }
      case 'answerbox': {
        at -= 14;
        text(block.caption, MARGIN, at, SIZE.caption, SOFT);
        const boxTop = at - 5;
        const rect = { x: MARGIN, y: boxTop - block.height, w: width, h: block.height };
        page.drawRectangle({ x: rect.x, y: rect.y, width: rect.w, height: rect.h, borderColor: RULE, borderWidth: 0.75 });
        const own: PrintedMark = { kind: 'answerbox', ...rect };
        printed.push(own);
        addField(block.field, 'text', rect, [own]);
        return boxTop - Math.max(block.height, TOUCH_FLOOR) - 4;
      }
      case 'attorney': {
        if (!input.draft) return at;
        at -= 10;
        const lines = wrapLines(font, block.text, 10, width - 16);
        const height = 10 + lines.length * 13;
        page.drawRectangle({
          x: MARGIN,
          y: at - height,
          width,
          height,
          borderColor: HAIR,
          borderWidth: 0.75,
          borderDashArray: [3, 2],
          color: grayscale(0.96),
        });
        printed.push({ kind: 'attorney', x: MARGIN, y: at - height, w: width, h: height });
        let line = at - 14;
        for (const part of lines) {
          text(part, MARGIN + 8, line, 10, SOFT);
          line -= 13;
        }
        return at - height;
      }
      case 'check': {
        at -= 12;
        const boxTop = at;
        const rect = { x: MARGIN, y: boxTop - CHECK, w: CHECK, h: CHECK };
        page.drawRectangle({ x: rect.x, y: rect.y, width: rect.w, height: rect.h, borderColor: RULE, borderWidth: 1 });
        const own: PrintedMark = { kind: 'square', ...rect };
        printed.push(own);
        addField(block.field, 'checkbox', rect, [own]);
        // The sentence starts past the touch floor, so a grown box never covers it.
        const textX = MARGIN + TOUCH_FLOOR + 8;
        let line = boxTop - 16;
        for (const part of wrapLines(font, block.text, SIZE.body, width - (TOUCH_FLOOR + 8))) {
          text(part, textX, line, SIZE.body);
          line -= SIZE.lead;
        }
        return Math.min(boxTop - TOUCH_FLOOR, line + SIZE.lead - 6) - 4;
      }
      case 'signature': {
        at -= 18;
        const captionBase = at;
        const lineTop = captionBase - 5;
        const signatureLine = lineTop - SIGNATURE_HEIGHT;
        text(SIGNATURE_CAPTION, MARGIN, captionBase, SIZE.caption, SOFT);
        const signatureRule = rule(MARGIN, MARGIN + SIGNATURE_WIDTH, signatureLine, 1, INK);
        addField(SIGNATURE_FIELD, 'signature', { x: MARGIN, y: signatureLine, w: SIGNATURE_WIDTH, h: SIGNATURE_HEIGHT }, [signatureRule]);
        const dateX = MARGIN + SIGNATURE_WIDTH + 2 * GAP;
        const dateWidth = width - SIGNATURE_WIDTH - 2 * GAP;
        text(DATE_CAPTION, dateX, captionBase, SIZE.caption, SOFT);
        const dateRule = rule(dateX, dateX + dateWidth, lineTop - SLOT, 0.75);
        addField(DATE_FIELD, 'date', { x: dateX, y: lineTop - SLOT, w: dateWidth, h: SLOT }, [dateRule]);
        return signatureLine - 10;
      }
    }
  }

  if (y < CONTENT_BOTTOM) {
    throw new StarterInputError(
      null,
      'This form would run past one page with these details. Shorten the longest detail and try again.',
    );
  }

  const fingerprint = wordingFingerprint(definition, input.communityType);
  text(`${title}  ·  ${FOOTER_WORDS}`, MARGIN, 50, SIZE.footer, SOFT);
  text(
    `Form ${definition.code}, wording ${fingerprint}${input.draft ? '  ·  DRAFT: wording not yet reviewed by an attorney' : ''}`,
    MARGIN,
    40,
    SIZE.footer,
    SOFT,
  );

  // Reading order: top to bottom, then left to right (study A11Y-3).
  fields.sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  const pdfBytes = await doc.save();
  return {
    pdfBytes,
    fieldsSchema: { version: 1, signerRoles: [STARTER_ROLE], fields },
    title,
    fingerprint,
    layout: { printed, slots, bottom: y },
  };
}

/** Refuse a value the font cannot draw, rather than print a box or a question mark. */
function assertDrawable(font: PDFFont, input: StarterRenderInput): void {
  const supported = new Set(font.getCharacterSet());
  const check = (field: string | null, value: string) => {
    for (const char of value) {
      const code = char.codePointAt(0)!;
      if (code <= 32) continue;
      if (!supported.has(code) || RIGHT_TO_LEFT.test(char)) {
        throw new StarterInputError(field, `The form cannot print the character "${char}". Remove it and try again.`);
      }
    }
  };
  check(null, input.associationName);
  check(null, input.addressLine);
  for (const [key, value] of Object.entries(input.values)) check(key, value);
}

