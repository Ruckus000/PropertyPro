/**
 * The help dialog is the only help surface: the flag that once chose between it
 * and the side panel is gone, so no source file may read it. Reads files only;
 * a test must never write inside the repo.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
// Split so this file does not match itself.
const FLAG = ['NEXT_PUBLIC_HELP_DOCS', 'MODAL_ENABLED'].join('_');

function walk(dir: string, out: string[]): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx?|mjs|cjs|json)$/.test(name)) out.push(full);
  }
  return out;
}

describe('help dialog flag', () => {
  it('is read by no source, test or config file', () => {
    const files = [
      ...walk(join(WEB, 'src'), []),
      ...walk(join(WEB, '__tests__'), []),
      join(WEB, 'next.config.ts'),
    ];
    expect(files.length).toBeGreaterThan(100);
    const offenders = files.filter((f) => readFileSync(f, 'utf8').includes(FLAG));
    expect(offenders).toEqual([]);
  });
});
