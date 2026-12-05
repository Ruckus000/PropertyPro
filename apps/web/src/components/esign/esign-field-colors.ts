/**
 * ESIGN_FIELD_COLORS — the single source for the signer/field annotation
 * colors painted onto PDF field overlays and signer role chips in the e-sign
 * template builder and detail views.
 *
 * These are rendered directly into PDF-coordinate overlays (field borders,
 * fills, and signer swatches positioned in percentage-of-page space), so
 * they are literal hex by design, not design-system tokens — each entry
 * carries its own design-tokens:exempt marker for scripts/verify-design-tokens.ts.
 *
 * Consumers (template-builder-client.tsx, template-detail-client.tsx) index
 * into this array by signer-role order, cycling with `% ESIGN_FIELD_COLORS.length`.
 *
 * They say whose field it is and nothing else, so none of them is a red,
 * orange, amber or green, which this app reads as danger, warning and success.
 *
 * Every entry must be plain 6-digit #rrggbb hex — field-overlay.tsx appends
 * 2-digit alpha suffixes (`${color}20`) directly onto these strings, so CSS
 * variables, 3-digit shorthand, or already-alpha'd values will break.
 */
export const ESIGN_FIELD_COLORS = [
  '#2563eb', // blue — design-tokens:exempt — PDF field-overlay palette (single source)
  '#9333ea', // purple — design-tokens:exempt — PDF field-overlay palette (single source)
  '#0891b2', // cyan — design-tokens:exempt — PDF field-overlay palette (single source)
  '#be185d', // pink — design-tokens:exempt — PDF field-overlay palette (single source)
  '#475569', // slate — design-tokens:exempt — PDF field-overlay palette (single source)
  '#4338ca', // indigo — design-tokens:exempt — PDF field-overlay palette (single source)
  '#c026d3', // fuchsia — design-tokens:exempt — PDF field-overlay palette (single source)
  '#0c4a6e', // navy — design-tokens:exempt — PDF field-overlay palette (single source)
] as const;

export type EsignFieldColor = (typeof ESIGN_FIELD_COLORS)[number];
