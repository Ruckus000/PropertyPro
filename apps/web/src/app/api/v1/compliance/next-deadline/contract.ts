/**
 * Route contract for `GET /api/v1/compliance/next-deadline`.
 *
 * The top bar's "Next deadline": one statutory deadline (title, state, date and
 * a link) for a manager or a board-designated unit owner of a condo or HOA.
 * Its own route because `GET /api/v1/compliance` completes the board's
 * `check_compliance` onboarding step as a side effect, and a request made on
 * every page must not tick a person's setup list. Read-only: no writes, no
 * audit entry.
 *
 * Query: `{ communityId }`, resolved by the runner (`tenantScope: query`).
 * Gates, in order: the runner resolves the effective community first (404 when
 * the `x-community-id` header disagrees with the query), then the handler runs
 *   requireAuthenticatedUserId
 *     → requireCommunityMembership
 *     → hasCompliance for the community type (403)
 *     → requirePermission('compliance', 'read')
 *     → 403 unless a manager, or a unit owner with a board designation
 *     → requireEntitledForAdminRead
 *
 * Response: `applies` is false below the statute's size threshold, with
 * `state: 'quiet'` and no item. `item.href` is built server-side: a record goes
 * to the Compliance page, a meeting notice to the meeting. Tight schema: it is
 * a small plain object with no Date fields.
 */
import { defineRoute, z } from '@propertypro/api-contract';

export const nextDeadlineItemSchema = z
  .object({
    kind: z.enum(['record', 'meeting_notice']),
    id: z.number().int(),
    title: z.string(),
    state: z.enum(['overdue', 'owed_now', 'due']),
    dueAt: z.string().nullable(),
    href: z.string(),
  })
  .strict();

export const nextDeadlineResponseSchema = z
  .object({
    applies: z.boolean(),
    state: z.enum(['item', 'nothing_due', 'quiet']),
    more: z.number().int().nonnegative(),
    item: nextDeadlineItemSchema.nullable(),
  })
  .strict();

export const nextDeadlineContract = defineRoute({
  method: 'GET',
  path: '/api/v1/compliance/next-deadline',
  request: {
    query: z.object({
      communityId: z.coerce.number().int().positive(),
    }),
  },
  response: nextDeadlineResponseSchema,
  tenantScope: { in: 'query' },
  permission: { resource: 'compliance', action: 'read' },
});
