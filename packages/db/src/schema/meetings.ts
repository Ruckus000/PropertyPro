/**
 * Meetings table — stores community meetings with UTC timestamps.
 *
 * Meeting types are enforced at the application layer via Zod unions.
 * Dates are stored as UTC and displayed in the community timezone (AGENTS #16-19).
 */
import { sql } from 'drizzle-orm';
import { bigserial, bigint, boolean, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { communities } from './communities';
import { documents } from './documents';

export const meetings = pgTable('meetings', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  communityId: bigint('community_id', { mode: 'number' })
    .notNull()
    .references(() => communities.id, { onDelete: 'cascade' }),
  /** Human-readable title, e.g., "February Board Meeting" */
  title: text('title').notNull(),
  /** Meeting type: board, annual, special, budget, committee */
  meetingType: text('meeting_type').notNull(),
  /** UTC start datetime */
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  /** Optional end datetime; consumers fall back to startsAt + 1hr when null. */
  endsAt: timestamp('ends_at', { withTimezone: true }),
  /** Location string (address or virtual link text) */
  location: text('location').notNull(),
  /**
   * The agenda, as plain text. §718.111(12)(g)2.m–n / §720.303(4)(b)1.l–m
   * require a meeting's agenda to be posted with its notice; the public
   * Meetings block shows it beside the meeting. Null when none was entered.
   */
  agenda: text('agenda'),
  /**
   * Whether the agenda shows on the PUBLIC association website. Default on,
   * because the statute posts it with the notice. A manager turns it off for a
   * meeting whose agenda must not be public (a closed session with the
   * association's attorney, a personnel matter). Signed-in members still see
   * it in the portal; the meeting itself stays listed either way.
   */
  agendaPublished: boolean('agenda_published').notNull().default(true),
  /**
   * The meeting will consider a special assessment. Its notice is then due 14
   * days ahead even for a board meeting (§718.112(2)(c)1, §720.303(2)(c)2), and
   * must say assessments will be considered, with their purpose and estimated
   * cost (§718.112(2)(c)3) or their nature (§720.303(2)(c)2).
   */
  considersSpecialAssessment: boolean('considers_special_assessment').notNull().default(false),
  /**
   * The meeting will consider an amendment to rules about unit (condo) or
   * parcel (HOA) use: notice due 14 days ahead, same citations.
   */
  considersUseRuleChange: boolean('considers_use_rule_change').notNull().default(false),

  /** Optional metadata for operational workflows */
  noticePostedAt: timestamp('notice_posted_at', { withTimezone: true }),
  minutesApprovedAt: timestamp('minutes_approved_at', { withTimezone: true }),
  /**
   * The document that IS this meeting's minutes, set when they are posted (an
   * authored publish, or "Record minutes" on an uploaded file). A meeting can
   * have many attached documents; this says which one is the minutes, so the
   * checklist can read the approval date off it (`documents.received_at`) and
   * see a deleted or un-posted minutes file. NULL for minutes posted before the
   * column existed, which are scored without an approval date.
   */
  minutesDocumentId: bigint('minutes_document_id', { mode: 'number' }).references(
    () => documents.id,
    { onDelete: 'set null' },
  ),

  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (table) => [
  // Deleting a document sets this to NULL through the FK; without an index
  // each delete scans meetings. Partial: almost every meeting names none.
  // Mirrors migration 0102.
  index('meetings_minutes_document_id_idx')
    .on(table.minutesDocumentId)
    .where(sql`${table.minutesDocumentId} IS NOT NULL`),
]);
