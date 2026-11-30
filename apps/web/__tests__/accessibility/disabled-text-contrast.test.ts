/**
 * `text-content-disabled` is 2.4:1 on these pages, below WCAG's 4.5:1 for text.
 * It is for disabled controls and decoration. These files used it for sentences
 * people have to read (signer roles, the ARC denial rule, hearing notice), so in
 * them it may only colour a hidden icon. Read from the source because most of
 * the text needs a particular record state to appear.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const COMPONENTS = path.resolve(__dirname, '../../src/components');

/** File → how many decorative (aria-hidden) elements carry the class. */
const FILES: Record<string, number> = {
  'esign/submission-detail.tsx': 1,
  'violations/ArcDecisionForm.tsx': 0,
  'violations/ArcSubmissionForm.tsx': 0,
  'violations/ViolationStatusTransition.tsx': 0,
};

function usesOfDisabledText(source: ts.SourceFile): Array<{ line: number; decorative: boolean }> {
  const uses: Array<{ line: number; decorative: boolean }> = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) && /(^|\s)text-content-disabled(\s|$)/.test(node.text)) {
      let element: ts.Node = node;
      while (element.parent && !ts.isJsxSelfClosingElement(element) && !ts.isJsxOpeningElement(element)) {
        element = element.parent;
      }
      const decorative =
        ts.isJsxSelfClosingElement(element) &&
        element.attributes.properties.some(
          (p) =>
            ts.isJsxAttribute(p) &&
            p.name.getText(source) === 'aria-hidden' &&
            p.initializer !== undefined &&
            ts.isStringLiteral(p.initializer) &&
            p.initializer.text === 'true',
        );
      uses.push({ line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, decorative });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return uses;
}

const parse = (text: string) =>
  ts.createSourceFile('f.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

describe('text people must read is never in the disabled colour', () => {
  it.each(Object.entries(FILES))('%s', (file, decorative) => {
    const uses = usesOfDisabledText(parse(fs.readFileSync(path.join(COMPONENTS, file), 'utf8')));
    expect(uses.filter((use) => !use.decorative)).toEqual([]);
    expect(uses).toHaveLength(decorative);
  });

  it('probe: the reader tells text from a hidden icon', () => {
    expect(usesOfDisabledText(parse('<p className="text-xs text-content-disabled">Role</p>'))).toEqual([
      { line: 1, decorative: false },
    ]);
    expect(usesOfDisabledText(parse('<Icon aria-hidden="true" className="text-content-disabled" />'))).toEqual([
      { line: 1, decorative: true },
    ]);
  });
});
