/**
 * The community's own lines a starter form prints under its name. Pure, so the
 * send path and the demo seed join them the same way.
 */
const textOf = (row: Record<string, unknown>, key: string) =>
  typeof row[key] === 'string' ? (row[key] as string).trim() : '';

/** "1200 Ocean Drive, Miami, FL 33139", from whichever parts the community has. */
export function addressLineOf(row: Record<string, unknown>): string {
  const cityLine = [textOf(row, 'city'), [textOf(row, 'state'), textOf(row, 'zipCode')].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ');
  return [textOf(row, 'addressLine1'), textOf(row, 'addressLine2'), cityLine].filter(Boolean).join(', ');
}

/** "Office (305) 555-0142  ·  office@example.com", from whichever the community has. */
export function contactLineOf(row: Record<string, unknown>): string {
  const phone = textOf(row, 'contactPhone');
  return [phone ? `Office ${phone}` : '', textOf(row, 'contactEmail')].filter(Boolean).join('  ·  ');
}
