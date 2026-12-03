/**
 * E-sign service: what the certificate page of a signed PDF says (C23).
 *
 * Everything here is read back from what signing recorded: the signer rows and
 * the request's history (`esign_events`, append-only since 0109). Nothing is
 * inferred. A fact that was not recorded is printed as not recorded.
 */
import { communities, esignEvents, type createScopedClient } from '@propertypro/db';
import { eq } from '@propertypro/db/filters';
import type { CertificateFacts, CertificateSigner } from '../esign-pdf-service';
import { lookUpActorNames } from './views';
import { maskEmail } from './access';

type ScopedClient = ReturnType<typeof createScopedClient>;
type Row = Record<string, unknown>;

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function time(value: unknown): number {
  const t = value instanceof Date ? value.getTime() : new Date(String(value)).getTime();
  return Number.isNaN(t) ? 0 : t;
}

export async function buildCertificateFacts(args: {
  scoped: ScopedClient;
  communityId: number;
  submission: Row;
  signerRows: Row[];
  documentName: string;
  completedAt: Date;
}): Promise<CertificateFacts> {
  const { scoped, communityId, submission, signerRows, documentName, completedAt } = args;
  const [communityRows, eventRows] = await Promise.all([
    scoped.selectFrom(communities, {}, eq(communities.id, communityId)) as unknown as Promise<Row[]>,
    scoped.selectFrom(esignEvents, {}, eq(esignEvents.submissionId, submission.id as number)) as unknown as Promise<Row[]>,
  ]);
  const community = communityRows[0];
  const events = [...eventRows].sort((a, b) => time(a.createdAt) - time(b.createdAt) || Number(a.id) - Number(b.id));

  const lastFor = (signerId: unknown, type: string, before?: number): Row | undefined =>
    events.filter((e) => e.signerId === signerId && e.eventType === type && (before === undefined || time(e.createdAt) <= before)).at(-1);

  // The waiver that let a signer through: the last one before they signed, for
  // those whose signature says they were let through.
  // ponytail: "before" compares the app's clock (completedAt) with the database's
  // (createdAt). Trigger: a certificate names no manager for a signer let through.
  const waivers = new Map<unknown, Row | undefined>();
  for (const signer of signerRows) {
    const identified = text((lastFor(signer.id, 'signer_completed')?.eventData as Row | null)?.identifiedBy);
    if (identified === 'code_waived') waivers.set(signer.id, lastFor(signer.id, 'code_waived', time(signer.completedAt)));
  }
  const waiverIds = [...waivers.values()].map((e) => text((e?.eventData as Row | null)?.by)).filter((id): id is string => id !== null);
  const names = await lookUpActorNames(communityId, [...new Set(waiverIds)]);

  const signers: CertificateSigner[] = [...signerRows]
    .sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder) || Number(a.id) - Number(b.id))
    .map((signer) => {
      const signed = lastFor(signer.id, 'signer_completed');
      const consent = lastFor(signer.id, 'consent_given');
      const consentData = (consent?.eventData ?? {}) as Row;
      const identified = text((signed?.eventData as Row | null)?.identifiedBy);
      const waiverBy = text((waivers.get(signer.id)?.eventData as Row | null)?.by);
      const disclosure = Array.isArray(consentData.disclosure)
        ? (consentData.disclosure as unknown[]).flatMap((item) => {
            const entry = (item ?? {}) as Row;
            const heading = text(entry.heading);
            const body = text(entry.body);
            return heading && body ? [{ heading, body }] : [];
          })
        : null;
      return {
        name: text(signer.name),
        email: maskEmail(String(signer.email ?? '')),
        signedAt: signer.completedAt ? new Date(signer.completedAt as string) : null,
        userAgent: text(signed?.userAgent),
        identifiedBy:
          identified === 'emailed_code' || identified === 'code_waived' || identified === 'link' ? identified : null,
        waivedBy: waiverBy ? (names.get(waiverBy) ?? null) : null,
        consentText: text(consentData.consentText),
        consentVersion: text(consentData.consentVersion),
        disclosure,
      };
    });

  return {
    documentName,
    association: text(community?.name) ?? 'The association',
    timeZone: text(community?.timezone) ?? 'America/New_York',
    requestId: String(submission.externalId ?? submission.id),
    sentAt: submission.createdAt ? new Date(submission.createdAt as string) : null,
    completedAt,
    signers,
  };
}
