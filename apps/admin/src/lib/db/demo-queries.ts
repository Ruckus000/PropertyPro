/**
 * Demo instances database query helpers.
 *
 * Follows the same pattern as site-blocks-queries.ts — wraps Supabase REST
 * queries with typed results since demo_instances is not in the auto-generated
 * TypeScript definitions.
 */
import { createAdminClient } from '@propertypro/db/supabase/admin';
import { PLATFORM_LIST_LIMIT } from '@/lib/api/list-limits';
import { allDemoTestPersonaEmails } from '@propertypro/shared';

// ---------------------------------------------------------------------------
// Row types
// ---------------------------------------------------------------------------

export interface DemoInstanceRow {
  id: number;
  template_type: string;
  prospect_name: string;
  slug: string;
  theme: Record<string, unknown>;
  seeded_community_id: number | null;
  demo_resident_user_id: string | null;
  demo_board_user_id: string | null;
  demo_resident_email: string;
  demo_board_email: string;
  auth_token_secret: string;
  external_crm_url: string | null;
  prospect_notes: string | null;
  created_at: string;
  customized_at: string | null;
  /** True when the community's is_demo flag has been cleared (converted to customer). */
  is_converted?: boolean;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function from(table: string): any {
  return createAdminClient().from(table);
}

/** Strip `auth_token_secret` before returning rows to the client. */
export function sanitizeDemoRow<T extends { auth_token_secret?: unknown }>(
  row: T,
): Omit<T, 'auth_token_secret'> {
  const { auth_token_secret: _, ...rest } = row;
  return rest;
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/**
 * List live demo instances with community conversion status, ordered by
 * created_at DESC. Retired demos (soft-deleted by the expire-demos cron or by
 * DELETE) are excluded, as the onboarding pipeline already excludes them.
 */
export async function listDemos(): Promise<{
  data: DemoInstanceRow[] | null;
  error: { message: string } | null;
}> {
  const { data, error } = await from('demo_instances')
    .select('*, communities:seeded_community_id(is_demo)')
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(PLATFORM_LIST_LIMIT);

  if (error || !data) return { data: null, error };

  // Flatten the join: extract is_demo from the nested communities object
  const rows = (data as (DemoInstanceRow & { communities: { is_demo: boolean } | null })[]).map(
    (row) => ({
      ...row,
      is_converted: row.communities ? !row.communities.is_demo : false,
      communities: undefined,
    }),
  );

  return { data: rows as DemoInstanceRow[], error: null };
}

/** Fetch a single demo instance by ID. */
export async function getDemoById(id: number): Promise<{
  data: DemoInstanceRow | null;
  error: { message: string } | null;
}> {
  return from('demo_instances')
    .select('*')
    .eq('id', id)
    .single();
}

/**
 * Fetch a demo instance with the joined community's `is_demo` flag, populating
 * `is_converted`. Used by DELETE to refuse cascading the community when the
 * demo has already been converted to a real customer (is_demo=false).
 */
export async function getDemoByIdWithConversionState(id: number): Promise<{
  data: DemoInstanceRow | null;
  error: { message: string } | null;
}> {
  const { data, error } = await from('demo_instances')
    .select('*, communities:seeded_community_id(is_demo)')
    .eq('id', id)
    .single();

  if (error || !data) {
    return { data: null, error };
  }

  const row = data as DemoInstanceRow & { communities: { is_demo: boolean } | null };
  return {
    data: {
      ...row,
      is_converted: row.communities ? !row.communities.is_demo : false,
      communities: undefined,
    } as DemoInstanceRow,
    error: null,
  };
}

/**
 * User ids of a demo's internal-testing logins (`DEMO_TEST_PERSONAS`). Their
 * emails carry the demo's slug, so this finds only that demo's logins, and
 * none for a prospect demo.
 */
export async function findDemoTestPersonaUserIds(slug: string): Promise<{
  data: string[];
  error: { message: string } | null;
}> {
  const { data, error } = await from('users')
    .select('id')
    .in('email', allDemoTestPersonaEmails(slug))
    .is('deleted_at', null);
  if (error) return { data: [], error };
  return { data: ((data ?? []) as Array<{ id: string }>).map((row) => row.id), error: null };
}

/** Insert a new demo instance row. */
export async function insertDemo(row: {
  template_type: string;
  prospect_name: string;
  slug: string;
  theme: Record<string, unknown>;
  seeded_community_id: number;
  demo_resident_user_id: string;
  demo_board_user_id: string;
  demo_resident_email: string;
  demo_board_email: string;
  auth_token_secret: string;
  external_crm_url?: string;
  prospect_notes?: string;
}): Promise<{ data: DemoInstanceRow | null; error: { message: string } | null }> {
  return from('demo_instances').insert(row).select().single();
}

/**
 * Retire a demo the way the expire-demos cron does: soft-delete its community
 * and its demo row. A hard delete cannot work here: conversion_events
 * references both with NO ACTION foreign keys, so the delete failed after the
 * auth users were already gone, leaving a live, undeletable demo. Soft
 * deletion also keeps that funnel data.
 *
 * Idempotent (each write requires `deleted_at is null`), so a retried DELETE
 * is safe. `is_demo = true` is re-asserted so a community converted since the
 * caller read it is never touched.
 */
export async function softDeleteDemo(
  id: number,
  communityId: number | null,
  now: string,
): Promise<{ error: { message: string } | null }> {
  if (communityId !== null) {
    const { error } = await from('communities')
      .update({ deleted_at: now })
      .eq('id', communityId)
      .eq('is_demo', true)
      .is('deleted_at', null);
    if (error) return { error };
  }
  const { error } = await from('demo_instances')
    .update({ deleted_at: now })
    .eq('id', id)
    .is('deleted_at', null);
  return { error };
}

/**
 * Set `customized_at` to now if not already set.
 * Called on the first edit to mark a demo as customized.
 */
export async function markDemoCustomized(id: number): Promise<{
  error: { message: string } | null;
}> {
  return from('demo_instances')
    .update({ customized_at: new Date().toISOString() })
    .eq('id', id)
    .is('customized_at', null);
}

/**
 * Update mutable prospect-level fields on a demo instance.
 * Called by PATCH /api/admin/demos/:id.
 */
export async function updateDemo(
  id: number,
  fields: {
    prospect_name?: string;
    external_crm_url?: string | null;
    prospect_notes?: string | null;
  },
): Promise<{ data: DemoInstanceRow | null; error: { message: string } | null }> {
  return from('demo_instances')
    .update(fields)
    .eq('id', id)
    .select()
    .single();
}

/**
 * Get the seeded community ID for a demo instance.
 * Returns null if the demo doesn't exist or has no community.
 */
export async function getDemoCommunityId(demoId: number): Promise<number | null> {
  const { data } = await from('demo_instances')
    .select('seeded_community_id')
    .eq('id', demoId)
    .single();
  return (data as { seeded_community_id: number | null } | null)?.seeded_community_id ?? null;
}
