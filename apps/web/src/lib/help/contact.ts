/**
 * The tel: target for a free-text phone: cut at an extension ("x12", "ext. 4"),
 * keep digits and a leading plus. Null when fewer than 7 digits remain ("N/A"),
 * so the page shows it as plain text rather than a dead link.
 */
export function telHref(phone: string): string | null {
  const main = phone.split(/x|ext/i)[0] ?? '';
  const dialable = main.replace(/[^\d+]/g, '');
  return dialable.replace(/\D/g, '').length >= 7 ? `tel:${dialable}` : null;
}
