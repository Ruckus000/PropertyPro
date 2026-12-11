/**
 * Notification dispatch service.
 *
 * Sends immediate emails or enqueues digest items based on user preferences.
 */
import { createElement, type ReactElement } from 'react';
import {
  communities,
  createScopedClient,
  getDocumentAccessCommunitySettings,
  getDocumentWithAccessCheck,
  insertNotifications,
  logAuditEvent,
  notificationPreferences,
  notifications,
  paginate,
  userRoles,
  users,
  type InsertNotificationRow,
  type NotificationCategory,
} from '@propertypro/db';
import { and, desc, eq, inArray, isNull, lt, sql } from '@propertypro/db/filters';
import {
  ComplianceAlertEmail,
  type ComplianceAlertItem,
  DocumentPostedEmail,
  MeetingNoticeEmail,
  MaintenanceUpdateEmail,
  ResidentNoticeEmail,
  sendBulkEmail,
  type SendEmailOptions,
} from '@propertypro/email';
import type { CommunityBranding, MeetingNoticeRule } from '@propertypro/email';
import { operationsHubHref } from '@/lib/operations/routes';
import {
  RESIDENT_NOTICE_TOPICS,
  residentNoticePath,
  type ResidentNoticeTopic,
} from './resident-notice-routes';
import { ADMIN_TIER_DB_ROLES, hasBoardDesignation, isCommunityRole, type CommunityRole } from '@propertypro/shared';
// Note: ADMIN_ROLES and BOARD_ROLES from shared still use legacy role names.
// isRoleMatch below matches user_roles.role against the bilingual tier
// constants (both role generations) during the role-v3 transition window.
import {
  getDefaultPreferences,
  isDigestFrequency,
  isNotificationTypeEnabled,
  type NotificationKind,
  type UserNotificationPreferences,
} from '../utils/email-preferences';
import {
  enqueueDigestItems,
  type EnqueueDigestItemInput,
  type DigestSourceType,
} from './notification-digest-queue';
import { getBaseUrl } from '@/lib/utils/url';
import { loadEmailBranding } from './email-branding';
import { buildCommunityEmailUnsubscribeLinks } from './community-email-unsubscribe-token';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type RecipientFilter =
  | 'all'
  | 'owners_only'
  | 'tenants_only'
  | 'board_only'
  | 'community_admins'
  | { type: 'specific_user'; userId: string }
  /**
   * Every member who can OPEN this document — the same read gate the library,
   * detail and download routes apply (`getDocumentWithAccessCheck`: role x
   * community type x category, the community's tenant inspection-reports
   * opt-in, drafts, source type). Use for anything announcing a document, so
   * nobody is told about a record they cannot read.
   */
  | { type: 'document_readers'; documentId: number };

export type NotificationEvent =
  | MeetingNoticeEvent
  | MaintenanceUpdateEvent
  | ComplianceAlertEvent
  | DocumentPostedEvent
  | ResidentNoticeEvent;

export interface MeetingNoticeEvent {
  type: 'meeting_notice';
  meetingTitle: string;
  meetingDate: string;
  meetingTime: string;
  location: string;
  meetingType: 'board' | 'owner' | 'special';
  /**
   * The statute, lead time and timeliness the email may state, or `null` for a
   * community no notice statute governs. Build it with
   * `buildMeetingNoticeEmailRule` (`@/lib/meetings/notice-email-rule`).
   */
  noticeRule: MeetingNoticeRule | null;
  agendaUrl?: string;
  sourceType?: 'meeting';
  sourceId?: string;
}

export interface MaintenanceUpdateEvent {
  type: 'maintenance_update';
  requestTitle: string;
  previousStatus: string;
  newStatus: string;
  notes?: string;
  requestId: string;
  sourceType?: 'maintenance';
  sourceId?: string;
}

export interface ComplianceAlertEvent {
  type: 'compliance_alert';
  alertTitle: string;
  alertDescription: string;
  dueDate?: string;
  severity: 'info' | 'warning' | 'critical';
  statuteReference?: string;
  /** Optional per-item punch list for the email; only the checklist sweep supplies it. */
  items?: ComplianceAlertItem[];
  sourceType?: 'compliance';
  sourceId?: string;
}

/**
 * A notice to a resident about their own home: a package, a visitor, a
 * violation on their unit, a decision on their ARC request. Not a compliance
 * alert — that one goes to the board and managers, links to the compliance
 * page (which residents cannot open) and cites the statute.
 */
export interface ResidentNoticeEvent {
  type: 'resident_notice';
  topic: ResidentNoticeTopic;
  title: string;
  description: string;
  severity: 'info' | 'warning';
  /** The package, visitor pass, violation or ARC application this is about. */
  recordId: string;
  /**
   * Digest identity (`<id>` or `<id>:<key>`). Omit to keep the notice
   * immediate-only. The digest dedupes on (topic, sourceId), so two different
   * notices about one record need different keys.
   */
  sourceId?: string;
}

export interface DocumentPostedEvent {
  type: 'document_posted';
  documentTitle: string;
  documentCategory?: string;
  uploadedByName: string;
  documentId: string;
  sourceType?: 'document';
  sourceId?: string;
}

interface Recipient {
  userId: string;
  email: string;
  fullName: string;
}

interface RecipientDelivery extends Recipient {
  preferences: UserNotificationPreferences;
  mode: 'immediate' | 'digest';
}

export interface NotificationDispatchResult {
  recipientsCount: number;
  sentCount: number;
  queuedCount: number;
  failedCount: number;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const EVENT_TO_KIND: Record<NotificationEvent['type'], NotificationKind> = {
  meeting_notice: 'meeting',
  maintenance_update: 'maintenance',
  compliance_alert: 'meeting',
  document_posted: 'document',
  // A notice about the resident's own home (package, visitor, violation, ARC
  // decision) is the same shape as a maintenance update: personal, no per-type
  // toggle, governed by email frequency. It used to borrow 'meeting', so the
  // "Meeting notices" checkbox silently switched off package and violation
  // emails. Frequency is also what the email's one-click unsubscribe sets
  // (topic `notifications`), so the gate and the opt-out now agree.
  // Mirrored in notification-digest-processor.ts `mapEventTypeToKind`.
  resident_notice: 'maintenance',
};

/**
 * A statutory notice: one Florida law requires the association to give, so a
 * mail client or provider must never be able to stop it on its own.
 *
 * - `meeting_notice` — every meeting type in a condominium or HOA. Board
 *   meetings need 48 hours' notice and owner meetings 14 days
 *   (§718.112(2)(c)-(d), §720.303(2)); a special meeting is one or the other.
 *   Not in a rental apartment community, which neither chapter governs: its
 *   event's `noticeRule` is `null` (`buildMeetingNoticeEmailRule`), and that
 *   null is the test here, so the email and this classification cannot
 *   disagree. Its meeting email follows the resident's digest choice like any
 *   other notice.
 * - `resident_notice` / `violation` — the written notice of a violation, and
 *   with it the opportunity for a hearing, that §718.303(3)(b) and
 *   §720.305(2)(b) require before a fine or suspension.
 * - `resident_notice` / `arc` — the decision on an owner's ARC application. A
 *   denial must give its written reasons and cite the rule or covenant
 *   (HB 1203, §720.3035); an approval is the same decision record.
 *
 * Not statutory: maintenance updates, document-posted notices (the statute
 * requires POSTING to the website, not an email), package and visitor
 * notices, and compliance alerts (an internal reminder to the board and
 * managers that something is overdue, not a notice to owners).
 *
 * A statutory notice is sent on its own, never folded into a digest: a weekly
 * digest could deliver a 48-hour board meeting notice after the meeting. Its
 * email never advertises one-click unsubscribe.
 *
 * Both tables are exhaustive `Record`s (like `EVENT_TO_KIND`), so a new event
 * type or resident-notice topic does not compile until someone decides
 * whether it is statutory — there is no default to fall through to.
 */
const STATUTORY_EVENT_TYPES: Record<
  Exclude<NotificationEvent['type'], 'resident_notice' | 'meeting_notice'>,
  boolean
> = {
  maintenance_update: false,
  compliance_alert: false,
  document_posted: false,
};

const STATUTORY_RESIDENT_NOTICE_TOPICS: Record<ResidentNoticeTopic, boolean> = {
  violation: true,
  arc: true,
  package: false,
  visitor: false,
  payment: false,
};

export function isStatutoryNotice(event: NotificationEvent): boolean {
  if (event.type === 'resident_notice') return STATUTORY_RESIDENT_NOTICE_TOPICS[event.topic];
  if (event.type === 'meeting_notice') return event.noticeRule !== null;
  return STATUTORY_EVENT_TYPES[event.type];
}

export interface InAppNotificationEvent {
  category: NotificationCategory;
  title: string;
  body?: string;
  actionUrl?: string;
  sourceType: string;
  sourceId: string;
  priority?: 'low' | 'normal' | 'high' | 'urgent';
}

export interface CreateNotificationsResult {
  created: number;
  skipped: number;
  /** A database error stopped it, so `created: 0` does not mean "no recipients". */
  failed?: true;
}

const CATEGORY_TO_IN_APP_PREF_KEY: Record<
  NotificationCategory,
  keyof UserNotificationPreferences | null
> = {
  announcement: 'inAppAnnouncements',
  document: 'inAppDocuments',
  meeting: 'inAppMeetings',
  maintenance: 'inAppMaintenance',
  violation: 'inAppViolations',
  election: 'inAppElections',
  system: null,
};

/** Map in-app category to the closest email NotificationKind for recipient resolution. */
const CATEGORY_TO_EMAIL_KIND: Partial<Record<NotificationCategory, NotificationKind>> = {
  announcement: 'announcement',
  document: 'document',
  meeting: 'meeting',
  maintenance: 'maintenance',
};

function isInAppEnabled(
  prefs: UserNotificationPreferences,
  category: NotificationCategory,
): boolean {
  if (!prefs.inAppEnabled) return false;
  const prefKey = CATEGORY_TO_IN_APP_PREF_KEY[category];
  if (prefKey === null) return true;
  return (prefs[prefKey] as boolean | undefined) !== false;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isRoleMatch(
  role: string,
  filter: RecipientFilter,
  userId: string,
  opts?: { isUnitOwner?: boolean; designation?: string | null; canReadDocument?: boolean },
): boolean {
  if (filter === 'all') return true;
  if (filter === 'owners_only') return role === 'resident' && opts?.isUnitOwner === true;
  // Mirrors `isAudienceMatch` in announcement-delivery.ts and
  // `canReadAnnouncement` in announcements/read-visibility.ts — a "tenant" is a
  // resident who does not own their unit.
  if (filter === 'tenants_only') return role === 'resident' && opts?.isUnitOwner !== true;
  if (filter === 'board_only') {
    // Phase 3.2: board targeting sources from designation (role-independent, §3.2).
    return hasBoardDesignation(opts?.designation);
  }
  if (filter === 'community_admins') {
    // Admin roles: the management tier.
    // role-v3: this role set is v3-only — ['property_manager','root_manager'].
    return (ADMIN_TIER_DB_ROLES as readonly string[]).includes(role);
  }
  if (typeof filter === 'object' && filter.type === 'specific_user') return userId === filter.userId;
  if (typeof filter === 'object' && filter.type === 'document_readers') return opts?.canReadDocument === true;
  return false;
}

function documentReaderKey(role: string, isUnitOwner: boolean): string {
  return `${role}:${isUnitOwner}`;
}

/**
 * For a `document_readers` filter: the `(role, isUnitOwner)` pairs that can
 * open the document. Access depends only on that pair within one community, so
 * each distinct pair is probed once (serially — at most a handful). Fails
 * closed: an unknown community or role reads nothing. Returns null for any
 * other filter.
 */
async function resolveDocumentReaderKeys(
  communityId: number,
  filter: RecipientFilter,
  roleRows: Array<Record<string, unknown>>,
): Promise<Set<string> | null> {
  if (typeof filter !== 'object' || filter.type !== 'document_readers') return null;
  const allowed = new Set<string>();
  const settings = await getDocumentAccessCommunitySettings(communityId);
  if (!settings) return allowed;

  const pairs = new Map<string, { role: CommunityRole; isUnitOwner: boolean }>();
  for (const row of roleRows) {
    const role = row['role'];
    if (!isCommunityRole(role)) continue;
    const isUnitOwner = row['isUnitOwner'] === true;
    pairs.set(documentReaderKey(role, isUnitOwner), { role, isUnitOwner });
  }

  for (const [key, pair] of pairs) {
    const readable = await getDocumentWithAccessCheck(
      {
        communityId,
        role: pair.role,
        communityType: settings.communityType,
        isUnitOwner: pair.isUnitOwner,
        tenantsCanViewInspectionReports: settings.tenantsCanViewInspectionReports,
      },
      filter.documentId,
    );
    if (readable) allowed.add(key);
  }
  return allowed;
}

function resolveDigestSource(event: NotificationEvent): {
  sourceType: DigestSourceType;
  sourceId: string;
} | null {
  if (event.type === 'meeting_notice') {
    if (!event.sourceId) return null;
    return {
      sourceType: event.sourceType ?? 'meeting',
      sourceId: event.sourceId,
    };
  }

  if (event.type === 'maintenance_update') {
    return {
      sourceType: event.sourceType ?? 'maintenance',
      sourceId: event.sourceId ?? event.requestId,
    };
  }

  if (event.type === 'document_posted') {
    return {
      sourceType: event.sourceType ?? 'document',
      sourceId: event.sourceId ?? event.documentId,
    };
  }

  if (event.type === 'compliance_alert') {
    if (!event.sourceId) return null;
    return {
      sourceType: event.sourceType ?? 'compliance',
      sourceId: event.sourceId,
    };
  }

  if (event.type === 'resident_notice') {
    if (!event.sourceId) return null;
    return { sourceType: event.topic, sourceId: event.sourceId };
  }

  return null;
}

function buildDigestPayload(
  event: NotificationEvent,
  communityId: number,
): {
  sourceType: DigestSourceType;
  sourceId: string;
  eventType: string;
  eventTitle: string;
  eventSummary?: string;
  actionUrl?: string;
} | null {
  const source = resolveDigestSource(event);
  if (!source) return null;

  const baseUrl = getBaseUrl();
  if (event.type === 'meeting_notice') {
    return {
      ...source,
      eventType: event.type,
      eventTitle: event.meetingTitle,
      eventSummary: `${event.meetingDate} at ${event.meetingTime} · ${event.location}`,
      actionUrl: event.agendaUrl ?? `${baseUrl}/meetings?communityId=${communityId}`,
    };
  }

  if (event.type === 'maintenance_update') {
    return {
      ...source,
      eventType: event.type,
      eventTitle: event.requestTitle,
      eventSummary: `${event.previousStatus} -> ${event.newStatus}`,
      actionUrl: `${baseUrl}${operationsHubHref(communityId, 'requests', { request: Number(event.requestId) })}`,
    };
  }

  if (event.type === 'document_posted') {
    return {
      ...source,
      eventType: event.type,
      eventTitle: event.documentTitle,
      eventSummary: event.documentCategory
        ? `${event.documentCategory} · Uploaded by ${event.uploadedByName}`
        : `Uploaded by ${event.uploadedByName}`,
      actionUrl: `${baseUrl}/documents/${event.documentId}?communityId=${communityId}`,
    };
  }

  if (event.type === 'resident_notice') {
    return {
      ...source,
      eventType: event.type,
      eventTitle: event.title,
      eventSummary: event.description,
      actionUrl: `${baseUrl}${residentNoticePath(event.topic, communityId, event.recordId)}`,
    };
  }

  return {
    ...source,
    eventType: event.type,
    eventTitle: event.alertTitle,
    eventSummary: event.alertDescription,
    actionUrl: `${baseUrl}/communities/${communityId}/compliance`,
  };
}

async function resolveRecipientDeliveries(
  communityId: number,
  filter: RecipientFilter,
  notificationKind: NotificationKind,
  supportsDigest: boolean,
): Promise<RecipientDelivery[]> {
  const scoped = createScopedClient(communityId);

  const [roleRows, preferenceRows] = await Promise.all([
    scoped.query(userRoles),
    scoped.query(notificationPreferences),
  ]);
  const documentReaderKeys = await resolveDocumentReaderKeys(communityId, filter, roleRows);

  const preferencesByUserId = new Map<string, UserNotificationPreferences>();
  for (const row of preferenceRows) {
    const userId = row['userId'];
    if (typeof userId === 'string') {
      const rawFrequency = row['emailFrequency'];
      const defaults = getDefaultPreferences();
      preferencesByUserId.set(userId, {
        emailFrequency:
          rawFrequency === 'immediate' ||
          rawFrequency === 'daily_digest' ||
          rawFrequency === 'weekly_digest' ||
          rawFrequency === 'never'
            ? rawFrequency
            : defaults.emailFrequency,
        emailAnnouncements:
          (row['emailAnnouncements'] as boolean | undefined) ?? defaults.emailAnnouncements,
        emailMeetings:
          (row['emailMeetings'] as boolean | undefined) ?? defaults.emailMeetings,
        calendarReminderPreset:
          (row['calendarReminderPreset'] as UserNotificationPreferences['calendarReminderPreset'] | undefined)
          ?? defaults.calendarReminderPreset,
        calendarReminderMeetings:
          (row['calendarReminderMeetings'] as boolean | undefined)
          ?? defaults.calendarReminderMeetings,
        calendarReminderPersonalAssessments:
          (row['calendarReminderPersonalAssessments'] as boolean | undefined)
          ?? defaults.calendarReminderPersonalAssessments,
        calendarReminderCommunityAssessments:
          (row['calendarReminderCommunityAssessments'] as boolean | undefined)
          ?? defaults.calendarReminderCommunityAssessments,
        inAppEnabled: (row['inAppEnabled'] as boolean | undefined) ?? defaults.inAppEnabled,
        inAppAnnouncements:
          (row['inAppAnnouncements'] as boolean | undefined) ?? defaults.inAppAnnouncements,
        inAppDocuments:
          (row['inAppDocuments'] as boolean | undefined) ?? defaults.inAppDocuments,
        inAppMeetings:
          (row['inAppMeetings'] as boolean | undefined) ?? defaults.inAppMeetings,
        inAppMaintenance:
          (row['inAppMaintenance'] as boolean | undefined) ?? defaults.inAppMaintenance,
        inAppViolations:
          (row['inAppViolations'] as boolean | undefined) ?? defaults.inAppViolations,
        inAppElections:
          (row['inAppElections'] as boolean | undefined) ?? defaults.inAppElections,
      });
    }
  }

  // Short-circuit: specific_user filter bypasses the role-based loop.
  // The role loop is skipped entirely — submitter may have no userRoles row in edge cases.
  if (typeof filter === 'object' && filter.type === 'specific_user') {
    const prefs = preferencesByUserId.get(filter.userId) ?? getDefaultPreferences();
    if (!isNotificationTypeEnabled(notificationKind, prefs) || prefs.emailFrequency === 'never') {
      return [];
    }
    const [user] = await scoped.selectFrom<{ email: string; fullName: string }>(
      users,
      { email: users.email, fullName: users.fullName },
      eq(users.id, filter.userId),
    );
    if (!user) return [];
    const mode = supportsDigest && isDigestFrequency(prefs.emailFrequency) ? 'digest' : 'immediate';
    return [{ userId: filter.userId, email: user.email, fullName: user.fullName, preferences: prefs, mode }];
  }

  // Decide who qualifies from roles + preferences first, then load only those
  // users: `users` is platform-global, so it is never read wholesale.
  const candidates: Array<Omit<RecipientDelivery, 'email' | 'fullName'>> = [];
  for (const row of roleRows) {
    const userId = row['userId'];
    const role = row['role'];
    const isUnitOwner = row['isUnitOwner'] === true;
    const designation = row['designation'] as string | null | undefined;
    if (typeof userId !== 'string' || typeof role !== 'string') continue;
    const canReadDocument = documentReaderKeys?.has(documentReaderKey(role, isUnitOwner)) === true;
    if (!isRoleMatch(role, filter, userId, { isUnitOwner, designation, canReadDocument })) continue;

    const prefs = preferencesByUserId.get(userId) ?? getDefaultPreferences();

    let mode: 'immediate' | 'digest' | 'skip';
    if (!isNotificationTypeEnabled(notificationKind, prefs)) {
      mode = 'skip';
    } else if (prefs.emailFrequency === 'never') {
      mode = 'skip';
    } else if (supportsDigest && isDigestFrequency(prefs.emailFrequency)) {
      mode = 'digest';
    } else {
      mode = 'immediate';
    }
    if (mode === 'skip') continue;

    candidates.push({ userId, preferences: prefs, mode });
  }

  const userRows = await scoped.selectFrom<{ id: string; email: string; fullName: string }>(
    users,
    { id: users.id, email: users.email, fullName: users.fullName },
    inArray(users.id, candidates.map((c) => c.userId)),
  );
  const usersById = new Map(userRows.map((user) => [user.id, user]));

  const recipients: RecipientDelivery[] = [];
  for (const candidate of candidates) {
    const user = usersById.get(candidate.userId);
    if (!user) continue;
    recipients.push({ ...candidate, email: user.email, fullName: user.fullName });
  }

  return recipients;
}

// ---------------------------------------------------------------------------
// Public recipient resolver (immediate-only)
// ---------------------------------------------------------------------------

export async function resolveRecipients(
  communityId: number,
  filter: RecipientFilter,
  notificationKind: NotificationKind,
): Promise<Recipient[]> {
  const deliveries = await resolveRecipientDeliveries(
    communityId,
    filter,
    notificationKind,
    false,
  );

  return deliveries
    .filter((delivery) => delivery.mode === 'immediate')
    .map(({ userId, email, fullName }) => ({ userId, email, fullName }));
}

// `loadBranding` now lives in `email-branding.ts`, shared with
// announcement-delivery, and additionally carries the association's postal
// address for the CAN-SPAM footer (F-11).

// ---------------------------------------------------------------------------
// Email rendering
// ---------------------------------------------------------------------------

function renderEmailForEvent(
  event: NotificationEvent,
  recipient: Recipient,
  branding: CommunityBranding,
  communityId: number,
): { subject: string; react: ReactElement } {
  const baseUrl = getBaseUrl();

  switch (event.type) {
    case 'meeting_notice': {
      return {
        subject: `Meeting Notice: ${event.meetingTitle} on ${event.meetingDate}`,
        react: createElement(MeetingNoticeEmail, {
          branding,
          recipientName: recipient.fullName,
          meetingTitle: event.meetingTitle,
          meetingDate: event.meetingDate,
          meetingTime: event.meetingTime,
          location: event.location,
          meetingType: event.meetingType,
          noticeRule: event.noticeRule,
          agendaUrl: event.agendaUrl,
        }),
      };
    }
    case 'maintenance_update': {
      return {
        subject: `Update on your maintenance request: ${event.requestTitle}`,
        react: createElement(MaintenanceUpdateEmail, {
          branding,
          recipientName: recipient.fullName,
          requestTitle: event.requestTitle,
          previousStatus: event.previousStatus,
          newStatus: event.newStatus,
          notes: event.notes,
          portalUrl: `${baseUrl}${operationsHubHref(communityId, 'requests', { request: Number(event.requestId) })}`,
        }),
      };
    }
    case 'compliance_alert': {
      return {
        subject: `Action Required: ${event.alertTitle} is overdue`,
        react: createElement(ComplianceAlertEmail, {
          branding,
          recipientName: recipient.fullName,
          alertTitle: event.alertTitle,
          alertDescription: event.alertDescription,
          dueDate: event.dueDate,
          dashboardUrl: `${baseUrl}/communities/${communityId}/compliance`,
          severity: event.severity,
          items: event.items,
        }),
      };
    }
    case 'resident_notice': {
      const topic = RESIDENT_NOTICE_TOPICS[event.topic];
      return {
        subject: `${branding.communityName}: ${event.title}`,
        react: createElement(ResidentNoticeEmail, {
          branding,
          recipientName: recipient.fullName,
          category: topic.category,
          title: event.title,
          description: event.description,
          actionUrl: `${baseUrl}${residentNoticePath(event.topic, communityId, event.recordId)}`,
          actionLabel: topic.actionLabel,
          severity: event.severity,
        }),
      };
    }
    case 'document_posted': {
      return {
        subject: `${branding.communityName}: New document posted`,
        react: createElement(DocumentPostedEmail, {
          branding,
          recipientName: recipient.fullName,
          documentTitle: event.documentTitle,
          documentCategory: event.documentCategory,
          uploadedByName: event.uploadedByName,
          portalUrl: `${baseUrl}/documents/${event.documentId}?communityId=${communityId}`,
        }),
      };
    }
  }
}

// ---------------------------------------------------------------------------
// Main dispatch function
// ---------------------------------------------------------------------------

/**
 * Send a notification to eligible recipients in a community.
 *
 * Immediate recipients receive an email now.
 * Digest recipients receive a queued digest item when source identity is available.
 *
 * @returns Number of recipients processed (immediate sends + newly queued digest rows)
 */
async function dispatchNotification(
  communityId: number,
  event: NotificationEvent,
  recipientFilter: RecipientFilter,
  actorUserId?: string,
): Promise<NotificationDispatchResult> {
  const notificationKind = EVENT_TO_KIND[event.type];
  const statutory = isStatutoryNotice(event);
  const digestPayload = statutory ? null : buildDigestPayload(event, communityId);
  const deliveries = await resolveRecipientDeliveries(
    communityId,
    recipientFilter,
    notificationKind,
    digestPayload != null,
  );

  if (deliveries.length === 0) {
    return {
      recipientsCount: 0,
      sentCount: 0,
      queuedCount: 0,
      failedCount: 0,
    };
  }

  const immediateRecipients = deliveries.filter((delivery) => delivery.mode === 'immediate');
  const digestRecipients =
    digestPayload == null
      ? []
      : deliveries.filter((delivery) => delivery.mode === 'digest');

  let queuedCount = 0;
  if (digestPayload && digestRecipients.length > 0) {
    const queueItems: EnqueueDigestItemInput[] = [];
    for (const delivery of digestRecipients) {
      if (!isDigestFrequency(delivery.preferences.emailFrequency)) continue;
      queueItems.push({
        communityId,
        userId: delivery.userId,
        frequency: delivery.preferences.emailFrequency,
        sourceType: digestPayload.sourceType,
        sourceId: digestPayload.sourceId,
        eventType: digestPayload.eventType,
        eventTitle: digestPayload.eventTitle,
        eventSummary: digestPayload.eventSummary,
        actionUrl: digestPayload.actionUrl,
      });
    }

    if (queueItems.length > 0) {
      const queueResult = await enqueueDigestItems(queueItems);
      queuedCount = queueResult.enqueued;
    }
  }

  let sentCount = 0;
  let failedCount = 0;
  if (immediateRecipients.length > 0) {
    const branding = await loadEmailBranding(communityId);
    const baseUrl = getBaseUrl();

    const logFailure = (userId: string, error: unknown) => {
      failedCount += 1;
      // eslint-disable-next-line no-console
      console.error('[notification-service] email send failed', {
        communityId,
        userId,
        eventType: event.type,
        error: error instanceof Error ? error.message : String(error),
      });
    };

    const outgoing: Array<{ userId: string; payload: SendEmailOptions }> = [];
    for (const recipient of immediateRecipients) {
      try {
        // The footer link is per-recipient and reachable with no session (the
        // old `/settings?communityId=` URL was login-walled, F-11). The header
        // never offers one-click: this topic's opt-out also stops statutory
        // notices, and a statutory notice never offers it at all.
        const links = buildCommunityEmailUnsubscribeLinks({
          baseUrl,
          communityId,
          userId: recipient.userId,
          topic: 'notifications',
          statutory,
        });

        const { subject, react } = renderEmailForEvent(
          event,
          recipient,
          {
            ...branding,
            unsubscribeUrl: links.linkUrl,
            unsubscribeLabel: 'Unsubscribe from these emails',
          },
          communityId,
        );

        outgoing.push({
          userId: recipient.userId,
          payload: {
            to: recipient.email,
            subject,
            category: 'non-transactional',
            unsubscribeUrl: links.headerUrl,
            oneClickUnsubscribe: links.oneClick,
            react,
          },
        });
      } catch (error) {
        logFailure(recipient.userId, error);
      }
    }

    // One batch request per 100 recipients. One sendEmail per recipient, all at
    // once, hit Resend's per-second rate limit and failed all but a couple.
    if (outgoing.length > 0) {
      try {
        const { results } = await sendBulkEmail(outgoing.map((o) => o.payload));
        outgoing.forEach((o, i) => {
          const result = results[i];
          if (result?.success) sentCount += 1;
          else logFailure(o.userId, result?.error ?? 'No result from email provider');
        });
      } catch (error) {
        for (const o of outgoing) logFailure(o.userId, error);
      }
    }
  }

  if (actorUserId) {
    await logAuditEvent({
      userId: actorUserId,
      action: 'notification_sent',
      resourceType: event.type,
      resourceId: `${communityId}:${event.type}`,
      communityId,
      metadata: {
        eventType: event.type,
        recipientFilter,
        recipientCount: deliveries.length,
        immediateRecipientCount: immediateRecipients.length,
        digestRecipientCount: digestRecipients.length,
        sentCount,
        queuedCount,
        failedCount,
      },
    });
  }

  return {
    recipientsCount: deliveries.length,
    sentCount,
    queuedCount,
    failedCount,
  };
}

export async function sendNotification(
  communityId: number,
  event: NotificationEvent,
  recipientFilter: RecipientFilter,
  actorUserId?: string,
): Promise<number> {
  const result = await dispatchNotification(communityId, event, recipientFilter, actorUserId);
  return result.sentCount + result.queuedCount;
}

/**
 * Queue-style wrapper retained for API call sites.
 *
 * Unlike the previous fire-and-forget behavior, this function is async so
 * route handlers can await digest enqueue durability.
 */
export async function queueNotification(
  communityId: number,
  event: NotificationEvent,
  recipientFilter: RecipientFilter,
  actorUserId?: string,
): Promise<number> {
  const result = await dispatchNotification(communityId, event, recipientFilter, actorUserId);
  return result.sentCount + result.queuedCount;
}

export async function queueNotificationDetailed(
  communityId: number,
  event: NotificationEvent,
  recipientFilter: RecipientFilter,
  actorUserId?: string,
): Promise<NotificationDispatchResult> {
  return dispatchNotification(communityId, event, recipientFilter, actorUserId);
}

// ---------------------------------------------------------------------------
// In-app recipient resolution (bypasses email preference checks)
// ---------------------------------------------------------------------------

interface InAppRecipient {
  userId: string;
  preferences: UserNotificationPreferences;
}

/**
 * Resolve recipients eligible for in-app notifications.
 *
 * Unlike resolveRecipientDeliveries (which filters by email preferences),
 * this only resolves users + roles and returns ALL community members matching
 * the filter. Email preference checks are NOT applied — only in-app preferences
 * are checked by the caller.
 */
async function resolveInAppRecipients(
  communityId: number,
  filter: RecipientFilter,
): Promise<InAppRecipient[]> {
  const scoped = createScopedClient(communityId);

  const [roleRows, preferenceRows] = await Promise.all([
    scoped.query(userRoles),
    scoped.query(notificationPreferences),
  ]);
  const documentReaderKeys = await resolveDocumentReaderKeys(communityId, filter, roleRows);

  const preferencesByUserId = new Map<string, UserNotificationPreferences>();
  for (const row of preferenceRows) {
    const userId = row['userId'];
    if (typeof userId === 'string') {
      const rawFrequency = row['emailFrequency'];
      const defaults = getDefaultPreferences();
      preferencesByUserId.set(userId, {
        emailFrequency:
          rawFrequency === 'immediate' ||
          rawFrequency === 'daily_digest' ||
          rawFrequency === 'weekly_digest' ||
          rawFrequency === 'never'
            ? rawFrequency
            : defaults.emailFrequency,
        emailAnnouncements:
          (row['emailAnnouncements'] as boolean | undefined) ?? defaults.emailAnnouncements,
        emailMeetings:
          (row['emailMeetings'] as boolean | undefined) ?? defaults.emailMeetings,
        calendarReminderPreset:
          (row['calendarReminderPreset'] as UserNotificationPreferences['calendarReminderPreset'] | undefined)
          ?? defaults.calendarReminderPreset,
        calendarReminderMeetings:
          (row['calendarReminderMeetings'] as boolean | undefined)
          ?? defaults.calendarReminderMeetings,
        calendarReminderPersonalAssessments:
          (row['calendarReminderPersonalAssessments'] as boolean | undefined)
          ?? defaults.calendarReminderPersonalAssessments,
        calendarReminderCommunityAssessments:
          (row['calendarReminderCommunityAssessments'] as boolean | undefined)
          ?? defaults.calendarReminderCommunityAssessments,
        inAppEnabled: (row['inAppEnabled'] as boolean | undefined) ?? defaults.inAppEnabled,
        inAppAnnouncements:
          (row['inAppAnnouncements'] as boolean | undefined) ?? defaults.inAppAnnouncements,
        inAppDocuments:
          (row['inAppDocuments'] as boolean | undefined) ?? defaults.inAppDocuments,
        inAppMeetings:
          (row['inAppMeetings'] as boolean | undefined) ?? defaults.inAppMeetings,
        inAppMaintenance:
          (row['inAppMaintenance'] as boolean | undefined) ?? defaults.inAppMaintenance,
        inAppViolations:
          (row['inAppViolations'] as boolean | undefined) ?? defaults.inAppViolations,
        inAppElections:
          (row['inAppElections'] as boolean | undefined) ?? defaults.inAppElections,
      });
    }
  }

  // specific_user bypasses the role match — the target may hold no role row.
  const matchedUserIds: string[] = [];
  if (typeof filter === 'object' && filter.type === 'specific_user') {
    matchedUserIds.push(filter.userId);
  } else {
    for (const row of roleRows) {
      const userId = row['userId'];
      const role = row['role'];
      const isUnitOwner = row['isUnitOwner'] === true;
      const designation = row['designation'] as string | null | undefined;
      if (typeof userId !== 'string' || typeof role !== 'string') continue;
      const canReadDocument = documentReaderKeys?.has(documentReaderKey(role, isUnitOwner)) === true;
      if (!isRoleMatch(role, filter, userId, { isUnitOwner, designation, canReadDocument })) continue;
      matchedUserIds.push(userId);
    }
  }

  // Only a live `users` row is needed, so read just the matched ids.
  const liveUsers = await scoped.selectFrom<{ id: string }>(
    users,
    { id: users.id },
    inArray(users.id, matchedUserIds),
  );
  const liveUserIds = new Set(liveUsers.map((user) => user.id));

  return matchedUserIds
    .filter((userId) => liveUserIds.has(userId))
    .map((userId) => ({
      userId,
      preferences: preferencesByUserId.get(userId) ?? getDefaultPreferences(),
    }));
}

/**
 * Create in-app notification rows for all eligible recipients.
 *
 * Called alongside queueNotification/email calls — operates as an independent
 * channel. Uses its own recipient resolution that does NOT filter by email
 * preferences (a user may disable email but still want in-app notifications).
 * Failures are logged and do not propagate to callers.
 */
export async function createNotificationsForEvent(
  communityId: number,
  event: InAppNotificationEvent,
  recipientFilter: RecipientFilter,
  actorUserId?: string,
): Promise<CreateNotificationsResult> {
  let allRecipients: InAppRecipient[];
  try {
    allRecipients = await resolveInAppRecipients(communityId, recipientFilter);
  } catch (error) {
    console.error('[notification-service] createNotificationsForEvent: recipient resolution failed', {
      communityId,
      category: event.category,
      error: error instanceof Error ? error.message : String(error),
    });
    return { created: 0, skipped: 0, failed: true };
  }

  const eligible = allRecipients.filter((d) => {
    if (actorUserId && d.userId === actorUserId) return false;
    return isInAppEnabled(d.preferences, event.category);
  });

  if (eligible.length === 0) return { created: 0, skipped: allRecipients.length };

  const rows: InsertNotificationRow[] = eligible.map((d) => ({
    communityId,
    userId: d.userId,
    category: event.category,
    title: event.title,
    body: event.body,
    actionUrl: event.actionUrl,
    sourceType: event.sourceType,
    sourceId: event.sourceId,
    priority: event.priority ?? 'normal',
  }));

  let created = 0;
  try {
    const result = await insertNotifications(rows);
    created = result.created;
  } catch (error) {
    console.error('[notification-service] createNotificationsForEvent: insert failed', {
      communityId,
      category: event.category,
      recipientCount: rows.length,
      error: error instanceof Error ? error.message : String(error),
    });
    return { created: 0, skipped: eligible.length, failed: true };
  }

  return { created, skipped: allRecipients.length - eligible.length };
}

// ---------------------------------------------------------------------------
// In-app notification list helpers (used by /api/v1/notifications)
// ---------------------------------------------------------------------------

export interface PaginatedNotifications {
  data: Record<string, unknown>[];
  pagination: {
    nextCursor: string | null;
    hasMore: boolean;
    pageSize: number;
  };
}

/**
 * Cursor-paginated list of in-app notifications for a single user within a
 * community. Excludes archived rows; soft-deleted rows are filtered by the
 * scoped client. Optional `category` and `unreadOnly` filter further.
 *
 * AUTHZ: tenant-scoped — caller MUST have already verified the actor's
 * community membership and that the actor's id matches `userId`.
 */
export async function paginateNotificationsForUser(params: {
  communityId: number;
  userId: string;
  cursor?: string;
  pageSize?: number;
  category?: NotificationCategory;
  unreadOnly?: boolean;
}): Promise<PaginatedNotifications> {
  const conditions = [
    eq(notifications.userId, params.userId),
    isNull(notifications.archivedAt),
  ];
  if (params.category != null) {
    conditions.push(eq(notifications.category, params.category));
  }
  if (params.unreadOnly) {
    conditions.push(isNull(notifications.readAt));
  }
  const where = and(...conditions);

  const scoped = createScopedClient(params.communityId);
  const result = await paginate(
    scoped,
    notifications,
    { cursor: params.cursor, pageSize: params.pageSize },
    { where },
  );
  return { data: result.data, pagination: result.pagination };
}

// ---------------------------------------------------------------------------
// Cross-community notification feed helpers (used by /api/v1/notifications/all)
// ---------------------------------------------------------------------------

export interface CrossCommunityNotificationListItem {
  [key: string]: unknown;
  id: number;
  category: string;
  title: string;
  body: string | null;
  actionUrl: string | null;
  sourceType: string;
  sourceId: string;
  priority: string;
  readAt: Date | null;
  createdAt: Date;
  communityId: number;
}

/**
 * List + unread-count one community's slice of the cross-community feed.
 * Uses numeric `lt(id)` cursor (NOT paginate's opaque cursor) because the
 * feed merges across communities and needs a globally-comparable cursor;
 * see drain #222 notes for the format split.
 *
 * The route does the cross-community orchestration (`Promise.all` over
 * communities, merge, sort, page-cap), the unread-count summing, and the
 * result projection — this helper just owns the per-community SQL.
 *
 * AUTHZ: tenant-scoped — caller MUST have already verified `userId` is
 * a member of `communityId` (typically via `findUserCommunitiesUnscoped`).
 */
export async function listCrossCommunityNotificationsForUser(params: {
  communityId: number;
  userId: string;
  /** Numeric `id` cursor — fetch rows with `id < cursor`. */
  cursor?: number;
  /** Page-size CAP (route requests `limit + 1` to detect hasMore). */
  limitPlusOne: number;
  unreadOnly?: boolean;
}): Promise<{
  list: CrossCommunityNotificationListItem[];
  unread: number;
}> {
  const { communityId, userId, cursor, limitPlusOne, unreadOnly } = params;
  const scoped = createScopedClient(communityId);

  const listFilters = [
    eq(notifications.userId, userId),
    isNull(notifications.archivedAt),
  ];
  if (cursor != null) listFilters.push(lt(notifications.id, cursor));
  if (unreadOnly) listFilters.push(isNull(notifications.readAt));

  const listPromise = scoped
    .selectFrom<CrossCommunityNotificationListItem>(
      notifications,
      {
        id: notifications.id,
        category: notifications.category,
        title: notifications.title,
        body: notifications.body,
        actionUrl: notifications.actionUrl,
        sourceType: notifications.sourceType,
        sourceId: notifications.sourceId,
        priority: notifications.priority,
        readAt: notifications.readAt,
        createdAt: notifications.createdAt,
        communityId: notifications.communityId,
      },
      and(...listFilters),
    )
    .orderBy(desc(notifications.id))
    .limit(limitPlusOne);

  const countPromise = scoped
    .selectFrom<{ count: number }>(
      notifications,
      { count: sql<number>`count(*)::int` },
      and(
        eq(notifications.userId, userId),
        isNull(notifications.readAt),
        isNull(notifications.archivedAt),
      ),
    )
    .then((rows) => rows[0]?.count ?? 0);

  const [list, unread] = await Promise.all([listPromise, countPromise]);
  return { list, unread };
}
