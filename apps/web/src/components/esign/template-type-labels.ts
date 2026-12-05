/**
 * What each template type is called on screen. One copy: the list, the
 * template page and the builder used to carry three that disagreed
 * ("Violation Ack" beside "Violation acknowledgment").
 */
import type { EsignTemplateType } from '@propertypro/shared';

export const TEMPLATE_TYPE_LABELS: Readonly<Record<EsignTemplateType, string>> = {
  proxy: 'Proxy',
  consent: 'Consent',
  lease_addendum: 'Lease addendum',
  maintenance_auth: 'Maintenance authorization',
  violation_ack: 'Violation acknowledgment',
  assessment_agreement: 'Assessment agreement',
  custom: 'Custom',
};

/** The label for a stored type, the stored value if it is not one we know, or "Unknown". */
export function templateTypeLabel(type: string | null | undefined): string {
  if (!type) return 'Unknown';
  return (TEMPLATE_TYPE_LABELS as Record<string, string>)[type] ?? type;
}
