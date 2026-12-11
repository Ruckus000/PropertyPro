/**
 * Unit tests for the notification dispatch service (P2-41).
 *
 * Tests:
 * - Recipient filtering by role
 * - Notification preferences are respected (opt-out)
 * - Users with no preferences record get defaults (all enabled)
 * - Users with deletedAt set are excluded
 * - Audit logging on send
 * - Each event type renders correct email
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  createScopedClientMock,
  sendEmailMock,
  logAuditEventMock,
  enqueueDigestItemsMock,
  insertNotificationsMock,
  getDocumentAccessCommunitySettingsMock,
  getDocumentWithAccessCheckMock,
  tables,
} = vi.hoisted(() => ({
  createScopedClientMock: vi.fn(),
  sendEmailMock: vi.fn(),
  logAuditEventMock: vi.fn(),
  enqueueDigestItemsMock: vi.fn().mockResolvedValue({ enqueued: 0, duplicates: 0 }),
  insertNotificationsMock: vi.fn(),
  getDocumentAccessCommunitySettingsMock: vi.fn(),
  getDocumentWithAccessCheckMock: vi.fn(),
  tables: {
    userRoles: Symbol('user_roles'),
    // A real column identity, so a lookup's predicate can be asserted.
    users: { __table: 'users', id: Symbol('users.id'), email: Symbol('users.email'), fullName: Symbol('users.fullName') },
    notificationPreferences: Symbol('notification_preferences'),
    communities: Symbol('communities'),
  },
}));

vi.mock('@propertypro/db', () => ({
  createScopedClient: createScopedClientMock,
  logAuditEvent: logAuditEventMock,
  insertNotifications: insertNotificationsMock,
  getDocumentAccessCommunitySettings: getDocumentAccessCommunitySettingsMock,
  getDocumentWithAccessCheck: getDocumentWithAccessCheckMock,
  userRoles: tables.userRoles,
  users: tables.users,
  notificationPreferences: tables.notificationPreferences,
  communities: tables.communities,
}));

vi.mock('@propertypro/db/filters', () => ({
  and: (...args: unknown[]) => ({ _type: 'and', args }),
  desc: (col: unknown) => ({ _type: 'desc', col }),
  eq: (col: unknown, val: unknown) => ({ _type: 'eq', col, val }),
  inArray: (col: unknown, vals: unknown[]) => ({ _type: 'inArray', col, vals }),
  isNull: (col: unknown) => ({ _type: 'isNull', col }),
  lt: (col: unknown, val: unknown) => ({ _type: 'lt', col, val }),
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ _type: 'sql', strings, values }),
}));

// The services hand every message to sendBulkEmail in one call. Route each
// payload through sendEmailMock so per-message assertions still read naturally;
// the "one bulk call" case pins that no per-recipient send comes back.
const { sendBulkEmailMock } = vi.hoisted(() => ({
  sendBulkEmailMock: vi.fn(async (requests: unknown[]) => {
    const results: Array<{ success: boolean; id?: string; error?: string }> = [];
    for (const request of requests) {
      try {
        const sent = (await sendEmailMock(request)) as { id?: string } | undefined;
        results.push({ success: true, id: sent?.id });
      } catch (error) {
        results.push({ success: false, error: (error as Error).message });
      }
    }
    const successCount = results.filter((r) => r.success).length;
    return { results, successCount, failureCount: results.length - successCount };
  }),
}));

vi.mock('@propertypro/email', () => ({
  MeetingNoticeEmail: (props: unknown) => ({ type: 'MeetingNoticeEmail', props }),
  MaintenanceUpdateEmail: (props: unknown) => ({ type: 'MaintenanceUpdateEmail', props }),
  ComplianceAlertEmail: (props: unknown) => ({ type: 'ComplianceAlertEmail', props }),
  DocumentPostedEmail: (props: unknown) => ({ type: 'DocumentPostedEmail', props }),
  ResidentNoticeEmail: (props: unknown) => ({ type: 'ResidentNoticeEmail', props }),
  sendEmail: sendEmailMock,
  sendBulkEmail: sendBulkEmailMock,
}));

vi.mock('@/lib/services/notification-digest-queue', () => ({
  enqueueDigestItems: enqueueDigestItemsMock,
}));

import { canAccessCategory, type CommunityRole, type CommunityType } from '@propertypro/shared';
import {
  createNotificationsForEvent,
  isStatutoryNotice,
  sendNotification,
  resolveRecipients,
} from '../../src/lib/services/notification-service';
import { buildMeetingNoticeEmailRule } from '../../src/lib/meetings/notice-email-rule';
import type {
  MeetingNoticeEvent,
  MaintenanceUpdateEvent,
  ComplianceAlertEvent,
  DocumentPostedEvent,
  ResidentNoticeEvent,
} from '../../src/lib/services/notification-service';

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const COMMUNITY_ID = 5;

const baseRoleRows = [
  { userId: 'u-owner', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner' },
  { userId: 'u-board', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Board Member', designation: 'board_member' },
  { userId: 'u-president', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Board President', designation: 'board_president' },
  { userId: 'u-cam', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Community Manager' },
  { userId: 'u-tenant', role: 'resident', isAdmin: false, isUnitOwner: false, displayTitle: 'Tenant' },
  { userId: 'u-site-mgr', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Site Manager' },
  { userId: 'u-pm-admin', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Property Manager Admin' },
];

const baseUserRows = [
  { id: 'u-owner', email: 'owner@example.com', fullName: 'Owner User', deletedAt: null },
  { id: 'u-board', email: 'board@example.com', fullName: 'Board Member', deletedAt: null },
  { id: 'u-president', email: 'president@example.com', fullName: 'Board President', deletedAt: null },
  { id: 'u-cam', email: 'cam@example.com', fullName: 'CAM User', deletedAt: null },
  { id: 'u-tenant', email: 'tenant@example.com', fullName: 'Tenant User', deletedAt: null },
  { id: 'u-site-mgr', email: 'sitemgr@example.com', fullName: 'Site Manager', deletedAt: null },
  { id: 'u-pm-admin', email: 'pmadmin@example.com', fullName: 'PM Admin', deletedAt: null },
];

const communityRows = [{ id: COMMUNITY_ID, name: 'Palm Gardens Condo' }];

function setupMock(
  roleRows: Array<Record<string, unknown>> = baseRoleRows,
  userRows: Array<Record<string, unknown>> = baseUserRows,
  preferenceRows: Array<Record<string, unknown>> = [],
) {
  const query = vi.fn(async (table: unknown) => {
    if (table === tables.userRoles) return roleRows;
    // Mirrors the scoped client's read guard: `users` is platform-global.
    if (table === tables.users) throw new Error('Unscoped query on table "users"');
    if (table === tables.notificationPreferences) return preferenceRows;
    if (table === tables.communities) return communityRows;
    return [];
  });

  // selectFrom(users, …, eq|inArray on users.id). Like the real scoped client it
  // also drops soft-deleted rows, which is how deleted users are excluded.
  const selectFrom = vi.fn(
    async (table: unknown, _columns: unknown, where?: { _type: string; col: unknown; val?: unknown; vals?: unknown[] }) => {
      if (table !== tables.users || where?.col !== tables.users.id) return [];
      const ids = where._type === 'eq' ? [where.val] : (where.vals ?? []);
      return userRows.filter((row) => row['deletedAt'] == null && ids.includes(row['id']));
    },
  );

  createScopedClientMock.mockReturnValue({ query, selectFrom });
  return { query, selectFrom };
}

function userLookups(selectFrom: ReturnType<typeof vi.fn>) {
  return selectFrom.mock.calls.filter(([table]) => table === tables.users).map(([, , where]) => where);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

// Tests that pin NEXT_PUBLIC_APP_URL with vi.stubEnv must not leak it.
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('notification-service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendEmailMock.mockResolvedValue({ id: 'msg-1' });
    logAuditEventMock.mockResolvedValue(undefined);
    enqueueDigestItemsMock.mockResolvedValue({ enqueued: 0, duplicates: 0 });
  });

  // -------------------------------------------------------------------------
  // Recipient filtering
  // -------------------------------------------------------------------------

  describe('resolveRecipients', () => {
    it('returns all users for filter "all"', async () => {
      setupMock();
      const recipients = await resolveRecipients(COMMUNITY_ID, 'all', 'meeting');
      expect(recipients).toHaveLength(7);
    });

    it('returns only owners for filter "owners_only"', async () => {
      setupMock();
      const recipients = await resolveRecipients(COMMUNITY_ID, 'owners_only', 'meeting');
      expect(recipients).toHaveLength(1);
      expect(recipients[0]?.email).toBe('owner@example.com');
    });

    it('returns only non-owner residents for filter "tenants_only"', async () => {
      // `tenants_only` had no branch here at all, and the announcements route
      // silently downgraded it to `all` — so a renters-only announcement put
      // its title AND body into the notification feed of every owner, board
      // member and manager in the community.
      setupMock();
      const recipients = await resolveRecipients(COMMUNITY_ID, 'tenants_only', 'announcement');
      expect(recipients.map((r) => r.email)).toEqual(['tenant@example.com']);
    });

    it('returns board members and president for filter "board_only"', async () => {
      setupMock();
      const recipients = await resolveRecipients(COMMUNITY_ID, 'board_only', 'meeting');
      expect(recipients).toHaveLength(2);
      const emails = recipients.map((r) => r.email).sort();
      expect(emails).toEqual(['board@example.com', 'president@example.com']);
    });

    // Phase 3.2: board_only sources from designation (role-independent).
    it('board_only matches a property_manager with a board designation and no preset', async () => {
      setupMock(
        [{ userId: 'u-pm-board', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Board President', presetKey: null, designation: 'board_president' }],
        [{ id: 'u-pm-board', email: 'pmboard@example.com', fullName: 'PM Board', deletedAt: null }],
      );
      const recipients = await resolveRecipients(COMMUNITY_ID, 'board_only', 'meeting');
      expect(recipients.map((r) => r.email)).toEqual(['pmboard@example.com']);
    });

    it('board_only matches a resident with a board designation (role-independent)', async () => {
      setupMock(
        [{ userId: 'u-res-board', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner', designation: 'board_member' }],
        [{ id: 'u-res-board', email: 'resboard@example.com', fullName: 'Resident Board', deletedAt: null }],
      );
      const recipients = await resolveRecipients(COMMUNITY_ID, 'board_only', 'meeting');
      expect(recipients.map((r) => r.email)).toEqual(['resboard@example.com']);
    });

    it('board_only does NOT match a board preset without a designation', async () => {
      setupMock(
        [{ userId: 'u-preset-only', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Board President', presetKey: 'board_president', designation: null }],
        [{ id: 'u-preset-only', email: 'presetonly@example.com', fullName: 'Preset Only', deletedAt: null }],
      );
      const recipients = await resolveRecipients(COMMUNITY_ID, 'board_only', 'meeting');
      expect(recipients).toHaveLength(0);
    });

    it('board_only does NOT match a plain property_manager', async () => {
      setupMock(
        [{ userId: 'u-plain-pm', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Property Manager' }],
        [{ id: 'u-plain-pm', email: 'plainpm@example.com', fullName: 'Plain PM', deletedAt: null }],
      );
      const recipients = await resolveRecipients(COMMUNITY_ID, 'board_only', 'meeting');
      expect(recipients).toHaveLength(0);
    });

    it('loads only the users who qualify, never the whole users table', async () => {
      const { selectFrom } = setupMock(baseRoleRows, baseUserRows, [
        { userId: 'u-tenant', emailFrequency: 'never' },
      ]);

      const recipients = await resolveRecipients(COMMUNITY_ID, 'owners_only', 'meeting');

      expect(recipients.map((r) => r.userId)).toEqual(['u-owner']);
      expect(userLookups(selectFrom)).toEqual([
        { _type: 'inArray', col: tables.users.id, vals: ['u-owner'] },
      ]);
    });

    it('resolves a specific_user who holds no role row, by id alone', async () => {
      const { selectFrom } = setupMock(
        baseRoleRows,
        [...baseUserRows, { id: 'u-former', email: 'former@example.com', fullName: 'Former Resident', deletedAt: null }],
      );

      const recipients = await resolveRecipients(
        COMMUNITY_ID,
        { type: 'specific_user', userId: 'u-former' },
        'maintenance',
      );

      expect(recipients).toEqual([
        { userId: 'u-former', email: 'former@example.com', fullName: 'Former Resident' },
      ]);
      expect(userLookups(selectFrom)).toEqual([
        { _type: 'eq', col: tables.users.id, val: 'u-former' },
      ]);
    });

    it('returns admin roles for filter "community_admins"', async () => {
      setupMock();
      const recipients = await resolveRecipients(COMMUNITY_ID, 'community_admins', 'meeting');
      expect(recipients).toHaveLength(5);
      const emails = recipients.map((r) => r.email).sort();
      expect(emails).toEqual([
        'board@example.com',
        'cam@example.com',
        'pmadmin@example.com',
        'president@example.com',
        'sitemgr@example.com',
      ]);
    });
  });

  // -------------------------------------------------------------------------
  // Notification preferences respected
  // -------------------------------------------------------------------------

  describe('preference opt-out', () => {
    it('excludes users who opted out of meeting notifications', async () => {
      setupMock(baseRoleRows, baseUserRows, [
        { userId: 'u-owner', emailFrequency: 'immediate', emailAnnouncements: true, emailMeetings: false, inAppEnabled: true },
        { userId: 'u-board', emailFrequency: 'immediate', emailAnnouncements: true, emailMeetings: true, inAppEnabled: true },
      ]);

      const recipients = await resolveRecipients(COMMUNITY_ID, 'all', 'meeting');
      const emails = recipients.map((r) => r.email);
      expect(emails).not.toContain('owner@example.com');
      expect(emails).toContain('board@example.com');
    });

    it('sends document notifications regardless of per-type toggles (no individual toggle)', async () => {
      setupMock(baseRoleRows, baseUserRows, [
        { userId: 'u-owner', emailFrequency: 'immediate', emailAnnouncements: false, emailMeetings: false, inAppEnabled: true },
      ]);

      const recipients = await resolveRecipients(COMMUNITY_ID, 'all', 'document');
      const emails = recipients.map((r) => r.email);
      expect(emails).toContain('owner@example.com');
    });

    it('suppresses document notifications when frequency is never', async () => {
      setupMock(baseRoleRows, baseUserRows, [
        { userId: 'u-owner', emailFrequency: 'never', emailAnnouncements: true, emailMeetings: true, inAppEnabled: true },
      ]);

      const recipients = await resolveRecipients(COMMUNITY_ID, 'all', 'document');
      const emails = recipients.map((r) => r.email);
      expect(emails).not.toContain('owner@example.com');
    });

    it('sends maintenance notifications regardless of per-type toggles (no individual toggle)', async () => {
      setupMock(baseRoleRows, baseUserRows, [
        { userId: 'u-tenant', emailFrequency: 'immediate', emailAnnouncements: false, emailMeetings: false, inAppEnabled: true },
      ]);

      const recipients = await resolveRecipients(COMMUNITY_ID, 'all', 'maintenance');
      const emails = recipients.map((r) => r.email);
      expect(emails).toContain('tenant@example.com');
    });
  });

  // -------------------------------------------------------------------------
  // Default preferences (no record = all enabled)
  // -------------------------------------------------------------------------

  describe('default preferences', () => {
    it('includes users with no notification preferences record (defaults to all enabled)', async () => {
      setupMock(baseRoleRows, baseUserRows, []);

      const recipients = await resolveRecipients(COMMUNITY_ID, 'all', 'meeting');
      expect(recipients).toHaveLength(7);
    });
  });

  // -------------------------------------------------------------------------
  // Deleted/unverified users excluded
  // -------------------------------------------------------------------------

  describe('deleted users', () => {
    it('excludes users with deletedAt set', async () => {
      const usersWithDeleted = [
        ...baseUserRows,
        { id: 'u-deleted', email: 'deleted@example.com', fullName: 'Deleted User', deletedAt: new Date() },
      ];
      const rolesWithDeleted = [
        ...baseRoleRows,
        { userId: 'u-deleted', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner' },
      ];

      setupMock(rolesWithDeleted, usersWithDeleted, []);
      const recipients = await resolveRecipients(COMMUNITY_ID, 'all', 'meeting');
      const emails = recipients.map((r) => r.email);
      expect(emails).not.toContain('deleted@example.com');
    });
  });

  // -------------------------------------------------------------------------
  // sendNotification — event dispatch
  // -------------------------------------------------------------------------

  describe('sendNotification', () => {
    it('sends meeting notice emails and returns count', async () => {
      setupMock(
        [{ userId: 'u-owner', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner' }],
        [{ id: 'u-owner', email: 'owner@example.com', fullName: 'Owner', deletedAt: null }],
        [],
      );

      const event: MeetingNoticeEvent = {
        type: 'meeting_notice',
        meetingTitle: 'Annual Budget Meeting',
        meetingDate: 'March 15, 2026',
        meetingTime: '7:00 PM EST',
        location: 'Clubhouse',
        meetingType: 'owner',
        noticeRule: { statute: '§718.112(2)(d)', leadDays: 14, givenInTime: true },
      };

      const count = await sendNotification(COMMUNITY_ID, event, 'all', 'actor-1');
      expect(count).toBe(1);
      expect(sendEmailMock).toHaveBeenCalledTimes(1);
      expect(sendEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'owner@example.com',
          subject: expect.stringContaining('Meeting Notice'),
          category: 'non-transactional',
          unsubscribeUrl: expect.any(String),
        }),
      );
    });

    it.each([
      ['condo', { statute: '§718.112(2)(c)', leadDays: 14, givenInTime: false }],
      ['apartment', null],
    ] as const)('hands the %s notice rule to the meeting email unchanged', async (_label, noticeRule) => {
      setupMock(
        [{ userId: 'u-owner', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner' }],
        [{ id: 'u-owner', email: 'owner@example.com', fullName: 'Owner', deletedAt: null }],
        [],
      );

      await sendNotification(
        COMMUNITY_ID,
        {
          type: 'meeting_notice',
          meetingTitle: 'Board Meeting',
          meetingDate: 'March 15, 2026',
          meetingTime: '7:00 PM EST',
          location: 'Clubhouse',
          meetingType: 'board',
          noticeRule,
        },
        'all',
        'actor-1',
      );

      const react = sendEmailMock.mock.calls[0]?.[0]?.react as { props: { noticeRule: unknown } };
      expect(react.props.noticeRule).toEqual(noticeRule);
    });

    it('sends maintenance update emails', async () => {
      setupMock(
        [{ userId: 'u-tenant', role: 'resident', isAdmin: false, isUnitOwner: false, displayTitle: 'Tenant' }],
        [{ id: 'u-tenant', email: 'tenant@example.com', fullName: 'Tenant', deletedAt: null }],
        [],
      );

      const event: MaintenanceUpdateEvent = {
        type: 'maintenance_update',
        requestTitle: 'Leaky Faucet',
        previousStatus: 'open',
        newStatus: 'in_progress',
        requestId: '42',
      };

      const count = await sendNotification(COMMUNITY_ID, event, 'all', 'actor-1');
      expect(count).toBe(1);
      expect(sendEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: expect.stringContaining('Update on your maintenance request'),
        }),
      );

      // Deep-link opens this request's panel in the Operations hub — there is
      // no per-request page.
      const emailArgs = sendEmailMock.mock.calls[0]![0] as {
        react: { props: { portalUrl: string } };
      };
      expect(emailArgs.react.props.portalUrl).toMatch(
        new RegExp(`/communities/${COMMUNITY_ID}/operations\\?tab=requests&request=42$`),
      );
    });

    it('sends compliance alert emails', async () => {
      setupMock(
        [{ userId: 'u-cam', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Community Manager' }],
        [{ id: 'u-cam', email: 'cam@example.com', fullName: 'CAM User', deletedAt: null }],
        [],
      );

      const event: ComplianceAlertEvent = {
        type: 'compliance_alert',
        alertTitle: 'Missing Financial Report',
        alertDescription: 'Q4 report not posted.',
        severity: 'critical',
      };

      const count = await sendNotification(COMMUNITY_ID, event, 'community_admins', 'actor-1');
      expect(count).toBe(1);
      expect(sendEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: expect.stringContaining('Action Required'),
        }),
      );
    });

    // There is no top-level /compliance page; the email used to link
    // `/compliance?communityId=…`, which 404s.
    it('links the compliance alert email to the community compliance page', async () => {
      vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.test');
      setupMock(
        [{ userId: 'u-cam', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Community Manager' }],
        [{ id: 'u-cam', email: 'cam@example.com', fullName: 'CAM User', deletedAt: null }],
        [],
      );

      await sendNotification(
        COMMUNITY_ID,
        { type: 'compliance_alert', alertTitle: 'Missing Financial Report', alertDescription: 'x', severity: 'critical' },
        'community_admins',
        'actor-1',
      );

      const emailArgs = sendEmailMock.mock.calls[0]![0] as { react: { props: { dashboardUrl: string } } };
      expect(emailArgs.react.props.dashboardUrl).toBe(
        `https://app.example.test/communities/${COMMUNITY_ID}/compliance`,
      );
    });

    it('links a digest-queued compliance alert to the community compliance page', async () => {
      vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.test');
      setupMock(
        [{ userId: 'u-cam', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Community Manager' }],
        [{ id: 'u-cam', email: 'cam@example.com', fullName: 'CAM User', deletedAt: null }],
        [{ userId: 'u-cam', emailFrequency: 'daily_digest', emailAnnouncements: true, emailMeetings: true, inAppEnabled: true }],
      );
      enqueueDigestItemsMock.mockResolvedValueOnce({ enqueued: 1, duplicates: 0 });

      await sendNotification(
        COMMUNITY_ID,
        {
          type: 'compliance_alert',
          alertTitle: 'Missing Financial Report',
          alertDescription: 'x',
          severity: 'warning',
          sourceType: 'compliance',
          sourceId: 'checklist-1',
        },
        'community_admins',
        'actor-1',
      );

      expect(sendEmailMock).not.toHaveBeenCalled();
      expect(enqueueDigestItemsMock).toHaveBeenCalledWith([
        expect.objectContaining({
          sourceType: 'compliance',
          sourceId: 'checklist-1',
          actionUrl: `https://app.example.test/communities/${COMMUNITY_ID}/compliance`,
        }),
      ]);
    });

    it('passes the compliance punch list through to the email', async () => {
      setupMock(
        [{ userId: 'u-cam', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Community Manager' }],
        [{ id: 'u-cam', email: 'cam@example.com', fullName: 'CAM User', deletedAt: null }],
        [],
      );

      const items = [
        { label: 'Annual Budget', status: 'missing' as const },
        { label: 'Insurance Policy', status: 'overdue' as const },
      ];
      await sendNotification(
        COMMUNITY_ID,
        { type: 'compliance_alert', alertTitle: '2 compliance items overdue', alertDescription: 'x', severity: 'critical', items },
        'community_admins',
        'actor-1',
      );

      const emailArgs = sendEmailMock.mock.calls[0]![0] as { category: string; react: { props: { items: unknown } } };
      expect(emailArgs.category).toBe('non-transactional');
      expect(emailArgs.react.props.items).toEqual(items);
    });

    // Residents used to receive these as `compliance_alert`: a board-and-manager
    // email titled "Action Required: … is overdue" whose button opened the
    // compliance page, which tenants cannot read and apartments do not have.
    describe('resident notices', () => {
      const residentRoles = [
        { userId: 'u-tenant', role: 'resident', isAdmin: false, isUnitOwner: false, displayTitle: 'Tenant' },
      ];
      const residentUsers = [{ id: 'u-tenant', email: 'tenant@example.com', fullName: 'Tenant User', deletedAt: null }];
      const digestPrefs = [
        { userId: 'u-tenant', emailFrequency: 'daily_digest', emailAnnouncements: true, emailMeetings: true, inAppEnabled: true },
      ];

      const cases: Array<{
        name: string;
        event: ResidentNoticeEvent;
        subject: string;
        url: string;
        actionLabel: string;
        digestSourceType: string;
        /** A statutory notice: never folded into a digest (isStatutoryNotice). */
        statutory: boolean;
      }> = [
        {
          name: 'package',
          event: { type: 'resident_notice', topic: 'package', title: 'New package received', description: 'UPS delivery for Tenant User', severity: 'info', recordId: '31', sourceId: '31' },
          subject: 'Palm Gardens Condo: New package received',
          url: `https://app.example.test/dashboard/packages?communityId=${COMMUNITY_ID}`,
          actionLabel: 'View my packages',
          digestSourceType: 'package',
          statutory: false,
        },
        {
          name: 'visitor',
          event: { type: 'resident_notice', topic: 'visitor', title: 'Ana has checked in', description: 'Your visitor Ana was checked in successfully.', severity: 'info', recordId: '12', sourceId: '12:checked_in' },
          subject: 'Palm Gardens Condo: Ana has checked in',
          url: `https://app.example.test/dashboard/visitors?communityId=${COMMUNITY_ID}`,
          actionLabel: 'View my visitors',
          digestSourceType: 'visitor',
          statutory: false,
        },
        {
          name: 'violation',
          event: { type: 'resident_notice', topic: 'violation', title: 'Violation Notice Issued', description: 'Violation #77 has been marked as noticed.', severity: 'warning', recordId: '77', sourceId: '77' },
          subject: 'Palm Gardens Condo: Violation Notice Issued',
          url: `https://app.example.test/violations/77?communityId=${COMMUNITY_ID}`,
          actionLabel: 'View violation',
          digestSourceType: 'violation',
          statutory: true,
        },
        {
          name: 'ARC decision',
          event: { type: 'resident_notice', topic: 'arc', title: 'ARC Application Approved', description: 'Your ARC application #8 was approved.', severity: 'info', recordId: '8', sourceId: '8' },
          subject: 'Palm Gardens Condo: ARC Application Approved',
          url: `https://app.example.test/arc-requests?communityId=${COMMUNITY_ID}`,
          actionLabel: 'View my ARC requests',
          digestSourceType: 'arc',
          statutory: true,
        },
      ];

      for (const c of cases) {
        it(`emails a ${c.name} notice with its own subject and link`, async () => {
          vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.test');
          setupMock(residentRoles, residentUsers, []);

          await sendNotification(COMMUNITY_ID, c.event, { type: 'specific_user', userId: 'u-tenant' }, 'actor-1');

          const emailArgs = sendEmailMock.mock.calls[0]![0] as {
            subject: string;
            react: { type: { name: string }; props: { actionUrl: string; actionLabel: string } };
          };
          expect(emailArgs.subject).toBe(c.subject);
          expect(emailArgs.react.type.name).toBe('ResidentNoticeEmail');
          expect(emailArgs.react.props.actionUrl).toBe(c.url);
          expect(emailArgs.react.props.actionLabel).toBe(c.actionLabel);
        });

        if (c.statutory) {
          it(`sends a ${c.name} notice on its own, never in a digest`, async () => {
            setupMock(residentRoles, residentUsers, digestPrefs);

            await sendNotification(COMMUNITY_ID, c.event, { type: 'specific_user', userId: 'u-tenant' }, 'actor-1');

            expect(enqueueDigestItemsMock).not.toHaveBeenCalled();
            expect(sendEmailMock).toHaveBeenCalledTimes(1);
          });
          continue;
        }

        it(`queues a ${c.name} digest entry linking to the same page`, async () => {
          vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.test');
          setupMock(residentRoles, residentUsers, digestPrefs);
          enqueueDigestItemsMock.mockResolvedValueOnce({ enqueued: 1, duplicates: 0 });

          await sendNotification(COMMUNITY_ID, c.event, { type: 'specific_user', userId: 'u-tenant' }, 'actor-1');

          expect(sendEmailMock).not.toHaveBeenCalled();
          expect(enqueueDigestItemsMock).toHaveBeenCalledWith([
            expect.objectContaining({
              sourceType: c.digestSourceType,
              sourceId: c.event.sourceId,
              eventType: 'resident_notice',
              eventTitle: c.event.title,
              actionUrl: c.url,
            }),
          ]);
        });
      }

      it('keeps a notice without a sourceId out of the digest', async () => {
        setupMock(residentRoles, residentUsers, digestPrefs);

        await sendNotification(
          COMMUNITY_ID,
          { type: 'resident_notice', topic: 'visitor', title: 'Ana visitor pass expires soon', description: 'x', severity: 'warning', recordId: '12' },
          { type: 'specific_user', userId: 'u-tenant' },
          'actor-1',
        );

        expect(enqueueDigestItemsMock).not.toHaveBeenCalled();
      });

      // R-7 (2026-11-11 empty-state audit): resident notices borrowed the
      // 'meeting' kind, so turning off "Meeting notices" silently stopped
      // package, visitor, violation and ARC emails. They follow email frequency.
      const packageNotice: ResidentNoticeEvent = {
        type: 'resident_notice',
        topic: 'package',
        title: 'New package received',
        description: 'UPS delivery',
        severity: 'info',
        recordId: '31',
      };

      it('still emails a resident notice when the meeting toggle is off', async () => {
        setupMock(residentRoles, residentUsers, [
          { userId: 'u-tenant', emailFrequency: 'immediate', emailAnnouncements: false, emailMeetings: false, inAppEnabled: true },
        ]);

        await sendNotification(COMMUNITY_ID, packageNotice, { type: 'specific_user', userId: 'u-tenant' }, 'actor-1');

        expect(sendEmailMock).toHaveBeenCalledTimes(1);
      });

      it('suppresses a resident notice when email frequency is never', async () => {
        setupMock(residentRoles, residentUsers, [
          { userId: 'u-tenant', emailFrequency: 'never', emailAnnouncements: true, emailMeetings: true, inAppEnabled: true },
        ]);

        await sendNotification(COMMUNITY_ID, packageNotice, { type: 'specific_user', userId: 'u-tenant' }, 'actor-1');

        expect(sendEmailMock).not.toHaveBeenCalled();
      });
    });

    it('sends document posted emails', async () => {
      setupMock(
        [{ userId: 'u-owner', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner' }],
        [{ id: 'u-owner', email: 'owner@example.com', fullName: 'Owner', deletedAt: null }],
        [],
      );

      const event: DocumentPostedEvent = {
        type: 'document_posted',
        documentTitle: 'Q4 2025 Financial Report',
        uploadedByName: 'Board Treasurer',
        documentId: '99',
      };

      const count = await sendNotification(COMMUNITY_ID, event, 'all', 'actor-1');
      expect(count).toBe(1);
      expect(sendEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: expect.stringContaining('New document posted'),
        }),
      );
    });

    it('returns 0 when no eligible recipients', async () => {
      setupMock(
        [{ userId: 'u-owner', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner' }],
        [{ id: 'u-owner', email: 'owner@example.com', fullName: 'Owner', deletedAt: null }],
        [{ userId: 'u-owner', emailFrequency: 'immediate', emailAnnouncements: true, emailMeetings: false, inAppEnabled: true }],
      );

      const event: MeetingNoticeEvent = {
        type: 'meeting_notice',
        meetingTitle: 'Board Meeting',
        meetingDate: 'March 15, 2026',
        meetingTime: '7:00 PM EST',
        location: 'Clubhouse',
        meetingType: 'board',
        noticeRule: { statute: '§718.112(2)(c)', leadDays: 2, givenInTime: true },
      };

      const count = await sendNotification(COMMUNITY_ID, event, 'all', 'actor-1');
      expect(count).toBe(0);
      expect(sendEmailMock).not.toHaveBeenCalled();
    });

    it('queues digest rows instead of sending immediate emails for digest frequency', async () => {
      setupMock(
        [{ userId: 'u-owner', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner' }],
        [{ id: 'u-owner', email: 'owner@example.com', fullName: 'Owner', deletedAt: null }],
        [
          {
            userId: 'u-owner',
            emailFrequency: 'daily_digest',
            emailAnnouncements: true,
            emailMeetings: true,
            inAppEnabled: true,
          },
        ],
      );

      enqueueDigestItemsMock.mockResolvedValueOnce({ enqueued: 1, duplicates: 0 });

      const event: DocumentPostedEvent = {
        type: 'document_posted',
        documentTitle: 'Q4 2025 Financial Report',
        uploadedByName: 'Board Treasurer',
        documentId: '99',
      };

      const count = await sendNotification(COMMUNITY_ID, event, 'all', 'actor-1');
      expect(count).toBe(1);
      expect(sendEmailMock).not.toHaveBeenCalled();
      expect(enqueueDigestItemsMock).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            userId: 'u-owner',
            frequency: 'daily_digest',
            sourceType: 'document',
            sourceId: '99',
          }),
        ]),
      );
    });

    it('suppresses non-critical notifications for frequency=never', async () => {
      setupMock(
        [{ userId: 'u-owner', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner' }],
        [{ id: 'u-owner', email: 'owner@example.com', fullName: 'Owner', deletedAt: null }],
        [
          {
            userId: 'u-owner',
            emailFrequency: 'never',
            emailAnnouncements: true,
            emailMeetings: true,
            inAppEnabled: true,
          },
        ],
      );

      const event: MeetingNoticeEvent = {
        type: 'meeting_notice',
        meetingTitle: 'Board Meeting',
        meetingDate: 'March 15, 2026',
        meetingTime: '7:00 PM EST',
        location: 'Clubhouse',
        meetingType: 'board',
        noticeRule: { statute: '§718.112(2)(c)', leadDays: 2, givenInTime: true },
        sourceType: 'meeting',
        sourceId: 'meeting-1',
      };

      const count = await sendNotification(COMMUNITY_ID, event, 'all', 'actor-1');
      expect(count).toBe(0);
      expect(sendEmailMock).not.toHaveBeenCalled();
      expect(enqueueDigestItemsMock).not.toHaveBeenCalled();
    });

    it('falls back to immediate when digest preference exists but event has no sourceId', async () => {
      setupMock(
        [{ userId: 'u-cam', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Community Manager' }],
        [{ id: 'u-cam', email: 'cam@example.com', fullName: 'CAM User', deletedAt: null }],
        [
          {
            userId: 'u-cam',
            emailFrequency: 'daily_digest',
            emailAnnouncements: true,
            emailMeetings: true,
            inAppEnabled: true,
          },
        ],
      );

      const event: ComplianceAlertEvent = {
        type: 'compliance_alert',
        alertTitle: 'Missing Financial Report',
        alertDescription: 'Q4 report not posted.',
        severity: 'critical',
      };

      const count = await sendNotification(COMMUNITY_ID, event, 'community_admins', 'actor-1');
      expect(count).toBe(1);
      expect(sendEmailMock).toHaveBeenCalledTimes(1);
      expect(enqueueDigestItemsMock).not.toHaveBeenCalled();
    });

    it('logs audit event with notification_sent action after sending', async () => {
      setupMock(
        [{ userId: 'u-owner', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner' }],
        [{ id: 'u-owner', email: 'owner@example.com', fullName: 'Owner', deletedAt: null }],
        [],
      );

      const event: MeetingNoticeEvent = {
        type: 'meeting_notice',
        meetingTitle: 'Board Meeting',
        meetingDate: 'March 15, 2026',
        meetingTime: '7:00 PM EST',
        location: 'Clubhouse',
        meetingType: 'board',
        noticeRule: { statute: '§718.112(2)(c)', leadDays: 2, givenInTime: true },
      };

      await sendNotification(COMMUNITY_ID, event, 'all', 'actor-1');

      expect(logAuditEventMock).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'actor-1',
          action: 'notification_sent',
          resourceType: 'meeting_notice',
          communityId: COMMUNITY_ID,
          metadata: expect.objectContaining({
            eventType: 'meeting_notice',
            recipientFilter: 'all',
            recipientCount: 1,
            sentCount: 1,
          }),
        }),
      );
    });

    it('does not log audit event when no actorUserId provided', async () => {
      setupMock(
        [{ userId: 'u-owner', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner' }],
        [{ id: 'u-owner', email: 'owner@example.com', fullName: 'Owner', deletedAt: null }],
        [],
      );

      const event: DocumentPostedEvent = {
        type: 'document_posted',
        documentTitle: 'Report',
        uploadedByName: 'Admin',
        documentId: '1',
      };

      await sendNotification(COMMUNITY_ID, event, 'all');
      expect(logAuditEventMock).not.toHaveBeenCalled();
    });

    it('includes List-Unsubscribe by passing non-transactional category', async () => {
      setupMock(
        [{ userId: 'u-owner', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner' }],
        [{ id: 'u-owner', email: 'owner@example.com', fullName: 'Owner', deletedAt: null }],
        [],
      );

      const event: MeetingNoticeEvent = {
        type: 'meeting_notice',
        meetingTitle: 'Board Meeting',
        meetingDate: 'March 15, 2026',
        meetingTime: '7:00 PM EST',
        location: 'Clubhouse',
        meetingType: 'board',
        noticeRule: { statute: '§718.112(2)(c)', leadDays: 2, givenInTime: true },
      };

      await sendNotification(COMMUNITY_ID, event, 'all');

      expect(sendEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({
          category: 'non-transactional',
          unsubscribeUrl: expect.stringContaining('/settings?communityId='),
        }),
      );
    });

    it('continues sending when one email fails', async () => {
      setupMock(
        [
          { userId: 'u-owner', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner' },
          { userId: 'u-board', role: 'property_manager', isAdmin: true, isUnitOwner: false, displayTitle: 'Board Member', designation: 'board_member' },
        ],
        [
          { id: 'u-owner', email: 'owner@example.com', fullName: 'Owner', deletedAt: null },
          { id: 'u-board', email: 'board@example.com', fullName: 'Board', deletedAt: null },
        ],
        [],
      );

      // First call fails, second succeeds
      sendEmailMock
        .mockRejectedValueOnce(new Error('Resend rate limit'))
        .mockResolvedValueOnce({ id: 'msg-2' });

      const event: MeetingNoticeEvent = {
        type: 'meeting_notice',
        meetingTitle: 'Board Meeting',
        meetingDate: 'March 15, 2026',
        meetingTime: '7:00 PM EST',
        location: 'Clubhouse',
        meetingType: 'board',
        noticeRule: { statute: '§718.112(2)(c)', leadDays: 2, givenInTime: true },
      };

      const count = await sendNotification(COMMUNITY_ID, event, 'all');
      // One succeeded, one failed
      expect(count).toBe(1);
      expect(sendEmailMock).toHaveBeenCalledTimes(2);
      // Both went out in ONE batch request: a per-recipient Promise.all ran
      // into Resend's rate limit and failed all but ~2 of a community.
      expect(sendBulkEmailMock).toHaveBeenCalledTimes(1);
      expect(sendBulkEmailMock.mock.calls[0]![0]).toHaveLength(2);
    });
  });

  // -------------------------------------------------------------------------
  // createNotificationsForEvent — in-app channel
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Statutory notices and one-click unsubscribe
  // -------------------------------------------------------------------------

  describe('statutory notices', () => {
    const ownerOnly = [{ userId: 'u-owner', role: 'resident', isAdmin: false, isUnitOwner: true, displayTitle: 'Owner' }];
    const ownerUser = [{ id: 'u-owner', email: 'owner@example.com', fullName: 'Owner', deletedAt: null }];
    const prefs = (overrides: Record<string, unknown>) => [
      { userId: 'u-owner', emailFrequency: 'immediate', emailAnnouncements: true, emailMeetings: true, inAppEnabled: true, ...overrides },
    ];
    const boardMeeting: MeetingNoticeEvent = {
      type: 'meeting_notice',
      meetingTitle: 'Board Meeting',
      meetingDate: 'March 15, 2026',
      meetingTime: '7:00 PM EST',
      location: 'Clubhouse',
      meetingType: 'board',
      noticeRule: { statute: '§718.112(2)(c)', leadDays: 2, givenInTime: true },
      sourceType: 'meeting',
      sourceId: 'meeting-1',
    };
    const maintenance: MaintenanceUpdateEvent = {
      type: 'maintenance_update',
      requestTitle: 'Leaky faucet',
      previousStatus: 'open',
      newStatus: 'in_progress',
      requestId: '12',
    };

    beforeEach(() => {
      vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.test');
      vi.stubEnv('COMMUNITY_EMAIL_UNSUBSCRIBE_SECRET', 'statutory-test-secret');
    });

    it('classifies meeting, violation and ARC notices as statutory, and nothing else', () => {
      const resident = (topic: ResidentNoticeEvent['topic']): ResidentNoticeEvent => ({
        type: 'resident_notice', topic, title: 't', description: 'd', severity: 'info', recordId: '1',
      });
      for (const meetingType of ['board', 'owner', 'special'] as const) {
        expect(isStatutoryNotice({ ...boardMeeting, meetingType })).toBe(true);
      }
      expect(isStatutoryNotice(resident('violation'))).toBe(true);
      expect(isStatutoryNotice(resident('arc'))).toBe(true);
      expect(isStatutoryNotice(resident('package'))).toBe(false);
      expect(isStatutoryNotice(resident('visitor'))).toBe(false);
      expect(isStatutoryNotice(maintenance)).toBe(false);
      expect(isStatutoryNotice({ type: 'document_posted', documentTitle: 'x', uploadedByName: 'y', documentId: '1' })).toBe(false);
      expect(isStatutoryNotice({ type: 'compliance_alert', alertTitle: 'x', alertDescription: 'y', severity: 'info' })).toBe(false);
    });

    it('a meeting notice email carries no List-Unsubscribe-Post and a header that acts on nothing', async () => {
      setupMock(ownerOnly, ownerUser, []);

      await sendNotification(COMMUNITY_ID, boardMeeting, 'all', 'actor-1');

      const payload = sendEmailMock.mock.calls[0]![0] as {
        oneClickUnsubscribe?: boolean;
        unsubscribeUrl: string;
        react: { props: { branding: { unsubscribeUrl: string } } };
      };
      expect(payload.oneClickUnsubscribe).toBe(false);
      expect(payload.unsubscribeUrl).toBe(`https://app.example.test/settings?communityId=${COMMUNITY_ID}#notifications`);
      // The visible footer link is still the no-login page a person can use (D3).
      expect(payload.react.props.branding.unsubscribeUrl).toContain('/api/v1/notifications/unsubscribe?token=');
    });

    it('a violation notice email carries no List-Unsubscribe-Post', async () => {
      setupMock(ownerOnly, ownerUser, []);

      await sendNotification(
        COMMUNITY_ID,
        { type: 'resident_notice', topic: 'violation', title: 'Violation Notice Issued', description: 'x', severity: 'warning', recordId: '77', sourceId: '77' },
        { type: 'specific_user', userId: 'u-owner' },
        'actor-1',
      );

      expect(sendEmailMock).toHaveBeenCalledWith(expect.objectContaining({ oneClickUnsubscribe: false }));
    });

    it('sends a meeting notice on its own to a digest reader, so a weekly digest cannot make it late', async () => {
      setupMock(ownerOnly, ownerUser, prefs({ emailFrequency: 'weekly_digest' }));

      await sendNotification(COMMUNITY_ID, boardMeeting, 'all', 'actor-1');

      expect(enqueueDigestItemsMock).not.toHaveBeenCalled();
      expect(sendEmailMock).toHaveBeenCalledTimes(1);
    });

    // Whether a meeting notice is statutory follows the community type, through
    // the same `noticeRule` the email is rendered from: chapter 718 and 720
    // govern condos and HOAs; nothing governs a rental apartment's meeting.
    describe('meeting notices by community type', () => {
      const meetingFor = (communityType: CommunityType): MeetingNoticeEvent => ({
        ...boardMeeting,
        noticeRule: buildMeetingNoticeEmailRule({
          startsAt: new Date('2026-03-15T23:00:00Z'),
          meetingType: 'board',
          communityType,
          flags: { considersSpecialAssessment: false, considersUseRuleChange: false },
          now: new Date('2026-03-01T12:00:00Z'),
        }),
      });
      const statutoryTypes = ['condo_718', 'hoa_720'] as const;

      it('is statutory for a condo and an HOA, and not for an apartment', () => {
        expect(isStatutoryNotice(meetingFor('condo_718'))).toBe(true);
        expect(isStatutoryNotice(meetingFor('hoa_720'))).toBe(true);
        expect(isStatutoryNotice(meetingFor('apartment'))).toBe(false);
      });

      for (const communityType of statutoryTypes) {
        it(`${communityType}: a digest reader still gets the meeting notice on its own`, async () => {
          setupMock(ownerOnly, ownerUser, prefs({ emailFrequency: 'weekly_digest' }));

          await sendNotification(COMMUNITY_ID, meetingFor(communityType), 'all', 'actor-1');

          expect(enqueueDigestItemsMock).not.toHaveBeenCalled();
          expect(sendEmailMock).toHaveBeenCalledTimes(1);
        });
      }

      it('apartment: a digest reader gets the meeting in their digest, not a separate email', async () => {
        setupMock(ownerOnly, ownerUser, prefs({ emailFrequency: 'weekly_digest' }));

        await sendNotification(COMMUNITY_ID, meetingFor('apartment'), 'all', 'actor-1');

        expect(sendEmailMock).not.toHaveBeenCalled();
        expect(enqueueDigestItemsMock).toHaveBeenCalledWith([
          expect.objectContaining({
            userId: 'u-owner',
            frequency: 'weekly_digest',
            sourceType: 'meeting',
            sourceId: 'meeting-1',
            eventType: 'meeting_notice',
            eventTitle: 'Board Meeting',
          }),
        ]);
      });

      // The `notifications` topic never offers one-click (its opt-out also
      // stops statutory notices elsewhere), so an apartment meeting email gets
      // exactly the unsubscribe headers a maintenance email gets.
      it('apartment: an immediate reader gets the same unsubscribe headers as any non-statutory email', async () => {
        setupMock(ownerOnly, ownerUser, []);
        await sendNotification(COMMUNITY_ID, meetingFor('apartment'), 'all', 'actor-1');
        setupMock(ownerOnly, ownerUser, []);
        await sendNotification(COMMUNITY_ID, maintenance, 'all', 'actor-1');

        const headers = sendEmailMock.mock.calls.map((call) => {
          const payload = call[0] as { oneClickUnsubscribe?: boolean; unsubscribeUrl: string };
          return { oneClick: payload.oneClickUnsubscribe, url: payload.unsubscribeUrl };
        });
        expect(headers).toHaveLength(2);
        expect(headers[0]).toEqual(headers[1]);
      });
    });

    // A maintenance email's unsubscribe would set email_frequency to 'never',
    // which would also stop meeting notices, so it offers a provider nothing
    // to one-click: meeting notices keep flowing whatever the mail app does.
    it('a maintenance email offers no one-click either, so a provider button cannot stop meeting notices', async () => {
      setupMock(ownerOnly, ownerUser, []);

      await sendNotification(COMMUNITY_ID, maintenance, 'all', 'actor-1');

      expect(sendEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({
          oneClickUnsubscribe: false,
          unsubscribeUrl: `https://app.example.test/settings?communityId=${COMMUNITY_ID}#notifications`,
        }),
      );
    });

    // The announcements one-click writes email_announcements = false and
    // nothing else (pinned in community-email-unsubscribe.test.ts).
    it('meeting notices still send after a one-click unsubscribe from an announcement email', async () => {
      setupMock(ownerOnly, ownerUser, prefs({ emailAnnouncements: false }));

      await sendNotification(COMMUNITY_ID, boardMeeting, 'all', 'actor-1');

      expect(sendEmailMock).toHaveBeenCalledTimes(1);
    });

    // D3: the confirmation page a PERSON opens writes email_frequency 'never',
    // and that does stop statutory notices.
    it('the human opt-out (frequency never) stops meeting and violation notices', async () => {
      setupMock(ownerOnly, ownerUser, prefs({ emailFrequency: 'never' }));

      await sendNotification(COMMUNITY_ID, boardMeeting, 'all', 'actor-1');
      await sendNotification(
        COMMUNITY_ID,
        { type: 'resident_notice', topic: 'violation', title: 'Violation Notice Issued', description: 'x', severity: 'warning', recordId: '77' },
        { type: 'specific_user', userId: 'u-owner' },
        'actor-1',
      );

      expect(sendEmailMock).not.toHaveBeenCalled();
    });
  });

  describe('createNotificationsForEvent', () => {
    const inAppEvent = {
      category: 'announcement' as const,
      title: 'Pool closed',
      sourceType: 'announcement',
      sourceId: '1',
    };

    beforeEach(() => {
      insertNotificationsMock.mockImplementation(async (rows: unknown[]) => ({ created: rows.length }));
    });

    // This path swallows recipient-resolution errors (logs, returns created: 0),
    // so a read the scoped client refuses would silently stop in-app delivery.
    it('notifies live matched users, reading only their ids from users', async () => {
      const { selectFrom } = setupMock(
        [
          { userId: 'u-owner', role: 'resident', isUnitOwner: true },
          { userId: 'u-tenant', role: 'resident', isUnitOwner: false },
          { userId: 'u-gone', role: 'resident', isUnitOwner: true },
        ],
        [
          { id: 'u-owner', email: 'owner@example.com', fullName: 'Owner', deletedAt: null },
          { id: 'u-tenant', email: 'tenant@example.com', fullName: 'Tenant', deletedAt: null },
          { id: 'u-gone', email: 'gone@example.com', fullName: 'Gone', deletedAt: new Date() },
        ],
      );

      const result = await createNotificationsForEvent(COMMUNITY_ID, inAppEvent, 'owners_only');

      expect(result).toEqual({ created: 1, skipped: 0 });
      expect(insertNotificationsMock).toHaveBeenCalledWith([
        expect.objectContaining({ userId: 'u-owner', title: 'Pool closed' }),
      ]);
      expect(userLookups(selectFrom)).toEqual([
        { _type: 'inArray', col: tables.users.id, vals: ['u-owner', 'u-gone'] },
      ]);
    });

    it('notifies a specific_user who holds no role row', async () => {
      const { selectFrom } = setupMock(
        [],
        [{ id: 'u-submitter', email: 's@example.com', fullName: 'Submitter', deletedAt: null }],
      );

      const result = await createNotificationsForEvent(
        COMMUNITY_ID,
        inAppEvent,
        { type: 'specific_user', userId: 'u-submitter' },
      );

      expect(result).toEqual({ created: 1, skipped: 0 });
      expect(userLookups(selectFrom)).toEqual([
        { _type: 'inArray', col: tables.users.id, vals: ['u-submitter'] },
      ]);
    });

    it('says when a database error, not an empty audience, is why nobody was told', async () => {
      const audience = { type: 'specific_user', userId: 'u-submitter' } as const;
      const user = { id: 'u-submitter', email: 's@example.com', fullName: 'Submitter', deletedAt: null };

      setupMock([], [user]);
      insertNotificationsMock.mockRejectedValueOnce(new Error('insert failed'));
      const insertFailed = await createNotificationsForEvent(COMMUNITY_ID, inAppEvent, audience);
      expect(insertFailed).toMatchObject({ created: 0, failed: true });

      createScopedClientMock.mockImplementationOnce(() => {
        throw new Error('connection lost');
      });
      const lookupFailed = await createNotificationsForEvent(COMMUNITY_ID, inAppEvent, audience);
      expect(lookupFailed).toMatchObject({ created: 0, failed: true });

      setupMock([], []);
      const nobody = await createNotificationsForEvent(COMMUNITY_ID, inAppEvent, audience);
      expect(nobody.failed).toBeUndefined();
    });
  });

  // -------------------------------------------------------------------------
  // document_readers — announce a document only to members who can open it
  // -------------------------------------------------------------------------

  describe('document_readers filter', () => {
    const DOC_ID = 42;
    const readerRoleRows = [
      { userId: 'u-owner', role: 'resident', isUnitOwner: true },
      { userId: 'u-tenant', role: 'resident', isUnitOwner: false },
      { userId: 'u-tenant-2', role: 'resident', isUnitOwner: false },
      { userId: 'u-pm', role: 'property_manager', isUnitOwner: false },
    ];
    const readerUserRows = readerRoleRows.map((r) => ({
      id: r.userId,
      email: `${r.userId}@example.com`,
      fullName: r.userId,
      deletedAt: null,
    }));

    // Stand-in for the real read gate: an Inspection Reports document, judged
    // by the real shared policy with whatever context the service passes.
    function inspectionReportGate() {
      getDocumentWithAccessCheckMock.mockImplementation(
        async (ctx: {
          role: CommunityRole;
          communityType: CommunityType;
          isUnitOwner?: boolean;
          tenantsCanViewInspectionReports: boolean;
        }) =>
          canAccessCategory(ctx.role, ctx.communityType, 'inspection_reports', ctx)
            ? { id: DOC_ID }
            : null,
      );
    }

    const postedEvent: DocumentPostedEvent = {
      type: 'document_posted',
      documentTitle: 'Milestone Inspection',
      uploadedByName: 'Community Team',
      documentId: String(DOC_ID),
    };

    it('does not email condo tenants about an inspection report by default', async () => {
      setupMock(readerRoleRows, readerUserRows);
      getDocumentAccessCommunitySettingsMock.mockResolvedValue({
        communityType: 'condo_718',
        tenantsCanViewInspectionReports: false,
      });
      inspectionReportGate();

      const count = await sendNotification(
        COMMUNITY_ID,
        postedEvent,
        { type: 'document_readers', documentId: DOC_ID },
      );

      expect(count).toBe(2);
      const recipients = sendEmailMock.mock.calls.map(([args]) => (args as { to: string }).to).sort();
      expect(recipients).toEqual(['u-owner@example.com', 'u-pm@example.com']);
      // One probe per distinct (role, isUnitOwner) pair, not per user.
      expect(getDocumentWithAccessCheckMock).toHaveBeenCalledTimes(3);
      expect(getDocumentWithAccessCheckMock).toHaveBeenCalledWith(
        expect.objectContaining({ communityId: COMMUNITY_ID, tenantsCanViewInspectionReports: false }),
        DOC_ID,
      );
    });

    it('emails tenants too once the community opts in', async () => {
      setupMock(readerRoleRows, readerUserRows);
      getDocumentAccessCommunitySettingsMock.mockResolvedValue({
        communityType: 'hoa_720',
        tenantsCanViewInspectionReports: true,
      });
      inspectionReportGate();

      const count = await sendNotification(
        COMMUNITY_ID,
        postedEvent,
        { type: 'document_readers', documentId: DOC_ID },
      );
      expect(count).toBe(4);
    });

    it('creates in-app notifications only for readers', async () => {
      insertNotificationsMock.mockImplementation(async (rows: unknown[]) => ({ created: rows.length }));
      setupMock(readerRoleRows, readerUserRows);
      getDocumentAccessCommunitySettingsMock.mockResolvedValue({
        communityType: 'condo_718',
        tenantsCanViewInspectionReports: false,
      });
      inspectionReportGate();

      const result = await createNotificationsForEvent(
        COMMUNITY_ID,
        { category: 'document', title: 'New Document', sourceType: 'document', sourceId: String(DOC_ID) },
        { type: 'document_readers', documentId: DOC_ID },
      );

      expect(result).toEqual({ created: 2, skipped: 0 });
      const rows = insertNotificationsMock.mock.calls[0]![0] as Array<{ userId: string }>;
      expect(rows.map((r) => r.userId).sort()).toEqual(['u-owner', 'u-pm']);
    });

    it('notifies nobody when the community cannot be read (fails closed)', async () => {
      setupMock(readerRoleRows, readerUserRows);
      getDocumentAccessCommunitySettingsMock.mockResolvedValue(null);

      const count = await sendNotification(
        COMMUNITY_ID,
        postedEvent,
        { type: 'document_readers', documentId: DOC_ID },
      );
      expect(count).toBe(0);
      expect(sendEmailMock).not.toHaveBeenCalled();
      expect(getDocumentWithAccessCheckMock).not.toHaveBeenCalled();
    });
  });
});
