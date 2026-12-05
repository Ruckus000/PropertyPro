/**
 * The fingerprint of a starter form's wording: every word of the page for one
 * kind of community, with the values a manager types left as named holes
 * (`{documents}`, `{unit}`). An attorney approves a fingerprint, not a form, so
 * any change to the words changes the fingerprint and needs a new approval
 * (study PROS-4). A choice (move in or out) changes the words, so every option
 * is included.
 */
import { createHash } from 'node:crypto';
import type { CommunityType } from '@propertypro/shared';
import {
  DATE_CAPTION,
  DATE_FIELD,
  SIGNATURE_CAPTION,
  SIGNATURE_FIELD,
  STARTER_WORDS,
  type StarterDefinition,
  type StarterValues,
} from './definitions';

/** The footer words that are printed on every form. */
export const FOOTER_WORDS = 'Form page 1 of 1';

function holes(fixed: Record<string, string>): StarterValues {
  return new Proxy(fixed, {
    get: (target, key) => (typeof key === 'string' ? (key in target ? target[key] : `{${key}}`) : undefined),
  }) as unknown as StarterValues;
}

/** Every combination of the form's choices, each as a fixed value. */
function choiceCombinations(definition: StarterDefinition): Array<Record<string, string>> {
  let combinations: Array<Record<string, string>> = [{}];
  for (const detail of definition.details) {
    if (detail.kind !== 'choice') continue;
    combinations = combinations.flatMap((combination) =>
      detail.options.map((option) => ({ ...combination, [detail.key]: option.value })),
    );
  }
  return combinations;
}

export function wordingText(definition: StarterDefinition, communityType: CommunityType): string {
  const words = STARTER_WORDS[communityType];
  const frames = choiceCombinations(definition).map((fixed) => {
    const values = holes(fixed);
    return {
      fixed,
      title: definition.title(values, words),
      purpose: definition.purpose(values, words),
      blocks: definition.blocks(values, words),
    };
  });
  return JSON.stringify({
    code: definition.code,
    communityType,
    frames,
    signature: [SIGNATURE_CAPTION, SIGNATURE_FIELD.label, DATE_CAPTION, DATE_FIELD.label],
    footer: FOOTER_WORDS,
  });
}

/** The full SHA-256 of the wording. Approvals are checked against this. */
export function wordingHash(definition: StarterDefinition, communityType: CommunityType): string {
  return createHash('sha256').update(wordingText(definition, communityType)).digest('hex');
}

/**
 * The short form printed in the footer, for people to read and quote. Eight
 * characters are enough to name a version, not to prove one: an approval
 * records the full hash.
 */
export function wordingFingerprint(definition: StarterDefinition, communityType: CommunityType): string {
  return wordingHash(definition, communityType).slice(0, 8).toUpperCase();
}
