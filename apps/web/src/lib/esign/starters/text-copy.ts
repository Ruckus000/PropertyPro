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
  for (const block of definition.blocks(values, words)) {
    switch (block.kind) {
      case 'facts':
        for (const [label, value] of block.items) lines.push(`${label}: ${value}`);
        break;
      case 'box':
        lines.push(`${block.label}: ${block.text.replace(/\n/g, '; ')}`);
        break;
      case 'input':
        lines.push(`You type: ${block.field.label}.`);
        break;
      case 'answerbox':
        lines.push(`You may type: ${block.field.label.replace(/, optional$/, '')}.`);
        break;
      case 'check':
        lines.push(`You tick: ${block.text}`);
        break;
      case 'signature':
        lines.push('You sign, and the date you sign is added.');
        break;
      case 'section':
      case 'attorney':
        break;
    }
  }
  return lines.join('\n');
}
