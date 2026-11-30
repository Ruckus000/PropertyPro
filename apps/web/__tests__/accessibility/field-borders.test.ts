/**
 * Hand-built form fields on pages that moved to the page kit carry the control
 * border (`--border-control`), the one edge that meets WCAG 1.4.11's 3:1.
 *
 * The Input, Textarea and SelectTrigger primitives have it built in. A native
 * `<input>`, `<select>` or `<textarea>` does not, and these files kept
 * `border-edge` / `border-edge-strong` after their page moved. Several sit in
 * dialogs that need data to open, so the classes are read from the source.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const COMPONENTS = 'apps/web/src/components';

/** File → how many of its native fields name their own edge colour. */
const FILES: Record<string, number> = {
  'residents/resident-form.tsx': 7,
  'residents/add-resident-dialog.tsx': 1,
  'directory/edit-resident-dialog.tsx': 1,
  'join-requests/admin-review-list.tsx': 1,
  'leases/roster/dialogs/form-kit.tsx': 1,
  'maintenance/StatusUpdateForm.tsx': 1,
  'maintenance/SubmitForm.tsx': 6,
  // The unit field on both sheets is ViolationUnitPicker's select, counted below.
  'operations/ReservationCreateSheet.tsx': 5,
  'operations/WorkOrderCreateSheet.tsx': 7,
  'shared/checklist-stepper.tsx': 1,
  'violations/ViolationUnitPicker.tsx': 1,
};

/** A resting (unprefixed) border colour on the semantic edge family. */
const EDGE_COLOUR = /^border-edge(-[a-z-]+)?$/;

function parse(file: string): ts.SourceFile {
  const text = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

/** Every class named by string literals under `node`, following same-file constants. */
function classNames(node: ts.Node, constants: Map<string, ts.Expression>): string[] {
  if (ts.isStringLiteralLike(node)) return node.text.split(/\s+/).filter(Boolean);
  if (ts.isIdentifier(node)) {
    const value = constants.get(node.text);
    return value ? classNames(value, constants) : [];
  }
  const found: string[] = [];
  ts.forEachChild(node, (child) => {
    found.push(...classNames(child, constants));
  });
  return found;
}

/** Each native field in the file that names an edge colour, with the colours it names. */
function fieldEdges(file: string): Array<{ line: number; edges: string[] }> {
  const source = parse(file);
  const constants = new Map<string, ts.Expression>();
  const fields: Array<{ line: number; edges: string[] }> = [];

  (function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      constants.set(node.name.text, node.initializer);
    }
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      ['input', 'select', 'textarea'].includes(node.tagName.getText(source))
    ) {
      const className = node.attributes.properties.find(
        (p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText(source) === 'className',
      );
      const classes = className?.initializer ? classNames(className.initializer, constants) : [];
      const edges = classes.filter((c) => EDGE_COLOUR.test(c));
      if (edges.length > 0) {
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        fields.push({ line, edges });
      }
    }
    ts.forEachChild(node, visit);
  })(source);

  return fields;
}

describe('form field borders on moved pages', () => {
  it.each(Object.entries(FILES))('%s', (name, expected) => {
    const fields = fieldEdges(`${COMPONENTS}/${name}`);

    // A scan that found nothing would pass the assertion below.
    expect(fields).toHaveLength(expected);
    expect(fields.filter((f) => f.edges.join() !== 'border-edge-control')).toEqual([]);
  });

  it('the rich text editor draws its box with the control border', () => {
    const source = parse('packages/ui/src/editor/Editor.tsx');
    let border: string | undefined;

    (function visit(node: ts.Node) {
      if (
        ts.isVariableDeclaration(node) &&
        node.name.getText(source) === 'surfaceStyle' &&
        node.initializer &&
        ts.isObjectLiteralExpression(node.initializer)
      ) {
        for (const p of node.initializer.properties) {
          if (ts.isPropertyAssignment(p) && p.name.getText(source) === 'border') {
            border = (p.initializer as ts.StringLiteral).text;
          }
        }
      }
      ts.forEachChild(node, visit);
    })(source);

    expect(border).toBe('1px solid var(--border-control)');
  });
});
