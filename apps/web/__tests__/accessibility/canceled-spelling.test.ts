/**
 * Owner decision 2026-11-30: people see "Canceled", never "Cancelled". Reads the text a
 * person can read (JSX text and string literals) with the TypeScript parser, so stored
 * statuses ('cancelled') and field names (cancelledAt) stay out of it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { humanize } from '@/lib/audit/describe-event';
import { shownSpelling } from '@/lib/utils/shown-spelling';

const ROOT = resolve(__dirname, '../../../..');
const SPELLING = /\bcancell(ed|ing)\b/i;
/** Text no person reads: pdf.js's own exception message, matched by name in its API. */
const NOT_SHOWN = new Set(['apps/web/src/lib/pdfjs/browser.ts']);

function walk(dir: string, accept: (file: string) => boolean): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : walk(path, accept);
    return accept(path) ? [path] : [];
  });
}

function shownText(fileName: string, text: string): string[] {
  const kind = fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      found.push(node.text);
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      // A lone lower-case token is a stored value or a key, not words.
      if (!/^[a-z0-9_.:/-]*$/.test(node.text.trim())) found.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

it('finds the spelling in words and ignores stored values and field names', () => {
  const hits = (code: string) => shownText('a.tsx', code).filter((t) => SPELLING.test(t));
  expect(hits('const a = <p>Request cancelled</p>')).toHaveLength(1);
  expect(hits('const a = <p>cancelled</p>')).toHaveLength(1);
  expect(hits("const a = { label: 'Cancelled' }")).toHaveLength(1);
  expect(hits('const a = `Lease for ${b} cancelled.`')).toHaveLength(1);
  expect(hits("const a = s === 'cancelled' ? b.cancelledAt : 'cancelledReason is required'")).toEqual([]);
});

it('no text people read says "Cancelled" or "Cancelling"', () => {
  const roots = ['apps/web/src', 'apps/admin/src', 'packages/ui/src', 'packages/email/src'].map((r) => join(ROOT, r));
  const files = roots.flatMap((r) => walk(r, (f) => /\.tsx?$/.test(f)));
  expect(files.length).toBeGreaterThan(1500);
  const bad = files
    .map((f) => [relative(ROOT, f), readFileSync(f, 'utf8')] as const)
    .filter(([name, text]) => !NOT_SHOWN.has(name) && SPELLING.test(text))
    .flatMap(([name, text]) => shownText(name, text).filter((t) => SPELLING.test(t)).map((t) => `${name}: ${t.trim()}`));
  expect(bad).toEqual([]);
});

it('words built at runtime from a stored value are spelled the same way', () => {
  expect(shownSpelling('Cancelled, cancelling and CANCELLED')).toBe('Canceled, canceling and CANCELED');
  expect(shownSpelling('cancelledAt cancellation canceled')).toBe('cancelledAt cancellation canceled');
  expect(humanize('cancelled')).toBe('Canceled');
  expect(humanize('cancelledAt')).toBe('Canceled at');
});

it('no help article says it either', () => {
  const articles = walk(join(ROOT, 'apps/web/src/content/help'), (f) => f.endsWith('.mdx'));
  expect(articles.length).toBeGreaterThan(50);
  expect(articles.filter((f) => SPELLING.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f))).toEqual([]);
});
