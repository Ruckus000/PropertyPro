/**
 * A plain-text copy of a starter form, added to the request's message so the
 * signing page shows the form's words as real text (study A11Y-1). The PDF
 * itself has no text layer on the signing page yet, so without this a screen
 * reader user would hear only the field labels.
 */
import type { CommunityType } from '@propertypro/shared';
import { STARTER_WORDS, type StarterDefinition, type StarterValues } from './definitions';

export function starterTextCopy(
  definition: StarterDefinition,
  communityType: CommunityType,
  associationName: string,
  values: StarterValues,
): string {
  const words = STARTER_WORDS[communityType];
  const lines: string[] = [
    `The form, as text: ${definition.title(values, words)}, from ${associationName}.`,
    definition.purpose(values, words),
  ];
  for (const note of definition.before(values, words)) lines.push(`${note.head}: ${note.body}`);
  let part = 0;
  for (const block of definition.blocks(values, words)) {
    switch (block.kind) {
      case 'part':
        part += 1;
        lines.push(`Part ${part}, ${block.text}.`);
        break;
      case 'row':
        for (const cell of block.cells) {
          if ('field' in cell) lines.push(`You ${cell.field.required === false ? 'may type' : 'type'}: ${cell.field.label}.`);
          else lines.push(`${cell.label}: ${cell.value}`);
        }
        break;
      case 'table':
        for (const row of block.rows) {
          lines.push(
            block.head
              .map((head, index) => (row[index] ? `${head}: ${row[index]}` : ''))
              .filter(Boolean)
              .join(', '),
          );
        }
        break;
      case 'answerbox':
        lines.push(`You ${block.field.required === false ? 'may type' : 'type'}: ${block.field.label}.`);
        break;
      case 'certify':
        lines.push(`You tick: ${block.text}`);
        break;
      case 'sign':
        lines.push(`You sign, and the date you sign is added. Printed name: ${values.signerName}, ${words.Home} ${values.unit}.`);
        break;
      case 'notice':
        break;
    }
  }
  return lines.join('\n');
}
