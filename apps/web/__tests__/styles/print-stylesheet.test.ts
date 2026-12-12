/**
 * Print: one stylesheet for every page (page-kit batch 11, PR 9).
 *
 * jsdom cannot lay a page out, so this reads globals.css and pins the rules that
 * decide whether paper comes out right. The one that matters most: the shell
 * pins itself to the window height with `overflow: hidden`, so without the
 * print override a long page prints only its first screen.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '../../src/app/globals.css'), 'utf8');

function printBlock(): string {
  const start = css.indexOf('@media print');
  expect(start, 'globals.css has an @media print block').toBeGreaterThan(-1);
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1).replace(/\s+/g, ' ');
  }
  throw new Error('unterminated @media print block');
}

describe('@media print in globals.css', () => {
  const block = printBlock();

  it('hides chrome marked data-print-hide', () => {
    expect(block).toMatch(/\[data-print-hide\][^{}]*\{ display: none !important;? \}/);
  });

  it('shows print-only elements in print and hides them on screen', () => {
    expect(block).toMatch(/\[data-print-only\] \{ display: block;? \}/);
    const outside = css.replace(block, '');
    expect(outside.replace(/\s+/g, ' ')).toMatch(/\[data-print-only\] \{ display: none;? \}/);
  });

  it('lets the shell and main grow to the full page instead of clipping the first screen', () => {
    expect(block).toMatch(/\[data-app-shell\][^{}]*\{[^}]*height: auto !important/);
    expect(block).toMatch(/\[data-app-shell\][^{}]*\{[^}]*overflow: visible !important/);
    expect(block).toMatch(/#main-content[^{}]*\{[^}]*overflow: visible !important/);
    expect(block).toMatch(
      /\[data-app-shell\], \[data-print-flow\], #main-content \{ display: block !important; height: auto !important; overflow: visible !important;? \}/,
    );
  });

  it('repeats table headers, keeps rows whole and rules the header in ink', () => {
    expect(block).toMatch(/thead \{ display: table-header-group;? \}/);
    expect(block).toMatch(/tr \{ break-inside: avoid;? \}/);
    expect(block).toMatch(/th \{ border-bottom: 1px solid var\(--text-primary\);? \}/);
  });

  it('prints links in ink, underlined', () => {
    expect(block).toMatch(/a \{ color: var\(--text-primary\) !important; text-decoration: underline;? \}/);
  });

  it('prints status badges as their text alone', () => {
    expect(block).toMatch(/\[data-status-badge\] \{[^}]*background: none !important[^}]*border-color: transparent !important/);
  });

  it('uses only defined tokens, no raw colours', () => {
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    const tokens = readFileSync(join(__dirname, '../../../../packages/ui/src/styles/tokens.css'), 'utf8');
    for (const m of block.matchAll(/var\((--[\w-]+)\)/g)) expect(tokens).toContain(`${m[1]}:`);
  });
});
