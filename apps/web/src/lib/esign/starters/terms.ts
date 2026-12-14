/**
 * What a manager agrees to before sending a starter form.
 *
 * The forms are offered to every community of the kinds they are written for,
 * with no attorney review first (owner decision, 2026-12-08). Instead, each send
 * asks the manager to accept these words, and the request records the version
 * accepted: the server refuses a starter send that names any other version, so
 * the words on screen and the words recorded are always the same.
 *
 * Changing any word here: change `STARTER_TERMS_VERSION` in the same edit.
 */
export const STARTER_TERMS_VERSION = '2026-12-08';

export const STARTER_TERMS = {
  title: 'Use this form at your own risk',
  paragraphs: [
    'PropertyPro wrote this form as a general starting point. It is not legal advice, and no attorney has reviewed it for your association.',
    'Have your association’s attorney review it before you rely on it.',
    'By sending it, you agree that your association uses it at its own risk, and that PropertyPro is not liable for its wording or for how it is used.',
  ],
  agree: 'Agree and Send',
} as const;
