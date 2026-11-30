/**
 * The one writer for `communities.community_settings` in the web app.
 *
 * The column is a JSONB blob shared by unrelated features (fee policy, visitor
 * revoke, write levels, legal gates, …). Writers MERGE in SQL —
 * `coalesce(col, '{}') || patch` — so a write can only ever touch the keys it
 * names, and two concurrent writers of different keys cannot erase each
 * other (a read-modify-write in JS could).
 */
import { communities, createScopedClient, type ScopedClient } from '@propertypro/db';
import { eq, sql } from '@propertypro/db/filters';
import { readTenantsCanViewInspectionReports } from '@propertypro/shared';

/**
 * AUTHZ: caller MUST have verified the actor may change these settings for
 * `communityId` (each key has its own gate — e.g. finance admin for the fee policy).
 */
export async function mergeCommunitySettings(
  communityId: number,
  patch: Record<string, unknown>,
): Promise<void> {
  const scoped = createScopedClient(communityId);
  await scoped.update(
    communities,
    {
      communitySettings: sql`coalesce(${communities.communitySettings}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb`,
    },
    eq(communities.id, communityId),
  );
}

export interface PastDueRule {
  /** Overdue amount must EXCEED this (cents). 0 = any overdue amount. */
  minCents: number;
  /** Oldest unpaid charge must be MORE than this many days late. */
  minDays: number;
}

/** Default: any overdue charge counts, which is what the Directory showed before a rule existed. */
export const DEFAULT_PAST_DUE_RULE: PastDueRule = { minCents: 0, minDays: 0 };

function nonNegativeInt(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : fallback;
}

/** AUTHZ: caller MUST have verified finance read access for `communityId`. */
export async function getPastDueRule(communityId: number): Promise<PastDueRule> {
  const scoped = createScopedClient(communityId);
  const rows = await scoped.selectFrom<{ communitySettings: Record<string, unknown> | null }>(
    communities,
    { communitySettings: communities.communitySettings },
    eq(communities.id, communityId),
  );
  const settings = rows[0]?.communitySettings ?? {};
  return {
    minCents: nonNegativeInt(settings['pastDueMinCents'], DEFAULT_PAST_DUE_RULE.minCents),
    minDays: nonNegativeInt(settings['pastDueMinDays'], DEFAULT_PAST_DUE_RULE.minDays),
  };
}

/** AUTHZ: caller MUST have verified finance admin write for `communityId`. Returns the previous rule for audit. */
export async function setPastDueRule(communityId: number, rule: PastDueRule): Promise<PastDueRule> {
  const previous = await getPastDueRule(communityId);
  await mergeCommunitySettings(communityId, { pastDueMinCents: rule.minCents, pastDueMinDays: rule.minDays });
  return previous;
}

const AUTO_REFUND_KEY = 'autoRefundDuplicatePayments';

/**
 * Whether a duplicate payment is refunded without anyone asking. Off unless the
 * community's root manager turned it on. Takes a scoped client so the webhook
 * can read it in the transaction that records the payment.
 */
export async function readAutoRefundDuplicates(scoped: ScopedClient, communityId: number): Promise<boolean> {
  const rows = await scoped.selectFrom<{ communitySettings: Record<string, unknown> | null }>(
    communities,
    { communitySettings: communities.communitySettings },
    eq(communities.id, communityId),
  );
  return rows[0]?.communitySettings?.[AUTO_REFUND_KEY] === true;
}

/** AUTHZ: caller MUST have verified the manager tier for `communityId`. */
export async function getAutoRefundDuplicates(communityId: number): Promise<boolean> {
  return readAutoRefundDuplicates(createScopedClient(communityId), communityId);
}

/** AUTHZ: caller MUST have verified the root manager of `communityId`. Returns the previous value for audit. */
export async function setAutoRefundDuplicates(communityId: number, enabled: boolean): Promise<boolean> {
  const previous = await getAutoRefundDuplicates(communityId);
  await mergeCommunitySettings(communityId, { [AUTO_REFUND_KEY]: enabled });
  return previous;
}

export interface CommunityAccessSettings {
  tenantsCanViewInspectionReports: boolean;
}

/** AUTHZ: caller MUST have verified settings:write for `communityId`. */
export async function getCommunityAccessSettings(communityId: number): Promise<CommunityAccessSettings> {
  const scoped = createScopedClient(communityId);
  const rows = await scoped.selectFrom<{ communitySettings: Record<string, unknown> | null }>(
    communities,
    { communitySettings: communities.communitySettings },
    eq(communities.id, communityId),
  );
  return { tenantsCanViewInspectionReports: readTenantsCanViewInspectionReports(rows[0]?.communitySettings) };
}

/**
 * AUTHZ: caller MUST have verified settings:write for `communityId`.
 * Returns the previous settings for the audit entry.
 */
export async function setCommunityAccessSettings(
  communityId: number,
  next: CommunityAccessSettings,
): Promise<CommunityAccessSettings> {
  const previous = await getCommunityAccessSettings(communityId);
  await mergeCommunitySettings(communityId, { tenantsCanViewInspectionReports: next.tenantsCanViewInspectionReports });
  return previous;
}
