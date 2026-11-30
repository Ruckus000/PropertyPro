/**
 * Owner decision 2026-11-30: a record title that opens its record is ink and is
 * underlined on hover AND keyboard focus. Read from source because the titles live in
 * ten lists that each need their own data; the classes are what the decision is about.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RECORD_TITLE_LINK } from '@propertypro/ui/components/shared/record-row';

const read = (file: string) => readFileSync(resolve(__dirname, '../../src/components', file), 'utf8');

function expectInkTitle(classes: string, name: string) {
  expect(classes, name).toContain('hover:underline');
  expect(classes, name).toContain('focus-visible:underline');
  expect(classes, name).not.toMatch(/text-content-link|text-interactive/);
}

it('the shared title class is ink with both underlines', () => {
  expect(RECORD_TITLE_LINK.split(' ')).toContain('text-content');
  expectInkTitle(RECORD_TITLE_LINK, 'RECORD_TITLE_LINK');
});

describe('lists whose title is the shared class', () => {
  it.each([
    'announcements/announcement-list.tsx',
    'emergency/emergency-list-page.tsx',
    'violations/violations-page-rows.tsx',
    'violations/ArcSubmissionsTab.tsx',
    'board/board-forum-panel.tsx',
    'contracts/contracts-list-page.tsx',
  ])('%s', (file) => {
    expect(read(file)).toContain('className={RECORD_TITLE_LINK}');
  });
});

describe('lists whose title has its own layout', () => {
  it.each([
    ['audit/AuditEntry.tsx', /relative z-10 rounded-sm text-left [^"]*/],
    ['contracts/contracts-list-page.tsx', /min-w-0 font-medium text-content [^`]*/],
    ['documents/documents-table.tsx', /block min-h-11 [^"]*truncate[^"]*/],
    ['esign/request-row.tsx', /block truncate font-medium [^"]*/],
    ['operations/operations-row.tsx', /inline-block max-w-full truncate [^']*/],
    ['directory/residents-table.tsx', /font-medium text-content underline[^']*/],
  ])('%s', (file, pattern) => {
    const match = read(file).match(pattern);
    expect(match, `${file}: the title's class string was not found`).not.toBeNull();
    expectInkTitle(match![0], file);
  });

  it("the resident's name underlines with its whole button", () => {
    const source = read('directory/residents-table.tsx');
    expect(source).toContain('group flex w-full min-w-0');
    expect(source).toContain('group-hover:underline group-focus-visible:underline');
  });
});
