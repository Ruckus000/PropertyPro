/**
 * A signer's role is stored as a key (`co_owner`, `signer_2`) or as whatever the
 * author typed. This is how it is said to a person, on screen and in email.
 */
export function signerRoleLabel(role: string): string {
  const words = role.replace(/_/g, ' ').trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : '';
}
