/**
 * E-sign service — My-pending: user-scoped pending signers (dashboard widget / non-admin view).
 *
 * Moved verbatim from `esign-service.ts` (SVC-08), which remains the public
 * entry point and re-exports this module's public names. Import from
 * `@/lib/services/esign-service`, not from here.
 */
import {
  createScopedClient,
  esignSigners,
  esignSubmissions,
  esignTemplates,
  users,
} from '@propertypro/db';
import {
  and,
  eq,
  gte,
  inArray,
  isNull,
  or,
  sql,
} from '@propertypro/db/filters';
import { findBlockingPriorSigner } from '@/lib/esign/submission-status';
import { type EsignSubmissionRecord } from './types';

// ---------------------------------------------------------------------------
// My-pending: user-scoped pending signers (for dashboard widget / non-admin view)
// ---------------------------------------------------------------------------

export interface MyPendingSignerRecord {
  signerId: number;
  signerStatus: string;
  submissionId: number;
  submissionExternalId: string;
  messageSubject: string | null;
  /** What to call it: the sender's subject, else the template's name, else a plain label. */
  title: string;
  templateType: string | null;
  expiresAt: Date | null;
  createdAt: Date;
  /** Their signing link; null when it is not their turn, or under a support session. */
  slug: string | null;
  /** Nobody ahead of them is unfinished. */
  canSign: boolean;
  /** Who they are waiting for, when `canSign` is false. */
  waitingFor: string | null;
}

type Row = Record<string, unknown>;

/**
 * Returns the open signing requests waiting on a specific user (by userId or
 * email), newest first, at most ten. Used by the dashboard "Documents to Sign"
 * widget and the /api/v1/esign/my-pending endpoint.
 *
 * `support` is a support session acting as this person: it may see that a
 * request exists, never the link.
 */
export async function listMyPendingSigners(
  communityId: number,
  userId: string,
  userEmail: string,
  options: { support?: boolean } = {},
): Promise<MyPendingSignerRecord[]> {
  const scoped = createScopedClient(communityId);
  const email = userEmail.trim().toLowerCase();

  // 1. Signers matching the user that are still pending/opened. The address is
  //    compared lowercased on both sides, so a row written in another case still matches.
  const signerRows = (await scoped.selectFrom(
    esignSigners,
    {
      id: esignSigners.id,
      submissionId: esignSigners.submissionId,
      status: esignSigners.status,
      slug: esignSigners.slug,
      sortOrder: esignSigners.sortOrder,
      createdAt: esignSigners.createdAt,
    },
    and(
      email
        ? or(eq(esignSigners.userId, userId), eq(sql`lower(${esignSigners.email})`, email))
        : eq(esignSigners.userId, userId),
      or(eq(esignSigners.status, 'pending'), eq(esignSigners.status, 'opened')),
      isNull(esignSigners.deletedAt),
    ),
  )) as Row[];

  if (signerRows.length === 0) return [];

  // 2. Their submissions that are still open and not expired
  const submissionIds = [...new Set(signerRows.map((r) => r['submissionId'] as number))];
  const subRows = await scoped.selectFrom(
    esignSubmissions,
    {},
    and(
      inArray(esignSubmissions.id, submissionIds),
      eq(esignSubmissions.status, 'pending'),
      or(
        isNull(esignSubmissions.expiresAt),
        gte(esignSubmissions.expiresAt, new Date()),
      ),
      isNull(esignSubmissions.deletedAt),
    ),
  );

  if (subRows.length === 0) return [];

  const subsById = new Map(
    subRows.map((r) => [r['id'] as number, r as EsignSubmissionRecord]),
  );

  // 3. Template names, for requests sent from a template
  const templateIds = [
    ...new Set(
      subRows
        .map((r) => r['templateId'])
        .filter((id): id is number => typeof id === 'number'),
    ),
  ];
  const templatesById = new Map<number, Row>();
  if (templateIds.length > 0) {
    const templateRows = (await scoped.selectFrom(
      esignTemplates,
      { id: esignTemplates.id, name: esignTemplates.name, templateType: esignTemplates.templateType },
      inArray(esignTemplates.id, templateIds),
    )) as Row[];
    for (const row of templateRows) templatesById.set(row['id'] as number, row);
  }

  // 4. Everyone on those requests, in one read: whose turn it is
  const siblings = (await scoped.selectFrom(
    esignSigners,
    {
      id: esignSigners.id,
      submissionId: esignSigners.submissionId,
      sortOrder: esignSigners.sortOrder,
      status: esignSigners.status,
      name: esignSigners.name,
    },
    inArray(esignSigners.submissionId, [...subsById.keys()]),
  )) as Array<{ id: number; submissionId: number; sortOrder: number; status: string; name: string | null }>;
  const siblingsBySubmission = new Map<number, typeof siblings>();
  for (const sibling of siblings) {
    const list = siblingsBySubmission.get(sibling.submissionId) ?? [];
    list.push(sibling);
    siblingsBySubmission.set(sibling.submissionId, list);
  }

  // 5. Map, sort, limit
  const results: MyPendingSignerRecord[] = [];
  for (const signer of signerRows) {
    const subId = signer['submissionId'] as number;
    const sub = subsById.get(subId);
    if (!sub) continue; // submission was filtered out (expired/cancelled/deleted)

    const template = sub.templateId != null ? templatesById.get(sub.templateId) : undefined;
    const group = siblingsBySubmission.get(subId) ?? [];
    const self = group.find((candidate) => candidate.id === signer['id']);
    const blocking = self ? findBlockingPriorSigner(sub.signingOrder, group, self) : null;
    const canSign = blocking === null;
    results.push({
      signerId: signer['id'] as number,
      signerStatus: signer['status'] as string,
      submissionId: subId,
      submissionExternalId: sub.externalId,
      messageSubject: sub.messageSubject,
      title:
        sub.messageSubject?.trim() ||
        (typeof template?.['name'] === 'string' ? template['name'] : '') ||
        'Document for signature',
      templateType: (template?.['templateType'] as string | undefined) ?? null,
      expiresAt: sub.expiresAt ? new Date(sub.expiresAt as unknown as string) : null,
      createdAt: new Date(signer['createdAt'] as unknown as string),
      slug: canSign && !options.support ? ((signer['slug'] as string) ?? null) : null,
      canSign,
      waitingFor: canSign ? null : blocking?.name?.trim() || 'another signer',
    });
  }

  // Sort by createdAt descending, limit to 10
  results.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return results.slice(0, 10);
}

/**
 * Convenience wrapper for the `/api/v1/esign/my-pending` route: looks up the
 * actor's email from the users table, then delegates to
 * `listMyPendingSigners`. Lets the route avoid importing the `users` table
 * directly (Plan A3 third-boundary-guard compliance).
 *
 * The email lookup falls through to an empty string if the user has no
 * email on file (rare — a few legacy accounts predate email-required
 * onboarding). `listMyPendingSigners` then matches no signer rows on email
 * and returns the userId-only matches (or empty if none).
 */
export async function listMyPendingForActor(
  communityId: number,
  actorUserId: string,
  options: { support?: boolean } = {},
): Promise<MyPendingSignerRecord[]> {
  const scoped = createScopedClient(communityId);
  // Targeted single-row lookup (eq on PK + limit 1). Pre-#244 this was
  // `scoped.query(users)` + JS `.find()` — a global-table scan that loaded
  // every user in the platform into memory just to read one email.
  const userRows = await scoped
    .selectFrom<{ id: string; email: string | null }>(
      users,
      {},
      eq(users.id, actorUserId),
    )
    .limit(1);
  const userEmail = typeof userRows[0]?.email === 'string' ? userRows[0].email : '';

  return listMyPendingSigners(communityId, actorUserId, userEmail, options);
}
