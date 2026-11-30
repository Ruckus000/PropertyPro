import { clearTestInbox } from '@propertypro/email';
import { beforeEach, vi } from 'vitest';
import { getTestAuthUserId } from './providers/test-auth-provider';
import {
  authAdminCreateUserDouble,
  authAdminUpdateUserByIdDouble,
  clearCapturedAuthCreateUsers,
} from './providers/test-auth-admin-provider';
import {
  areInAppNoticesFailing,
  captureAnnouncementDelivery,
  captureNotification,
  clearCapturedAnnouncementDeliveries,
  clearCapturedNotifications,
  setInAppNoticesFailing,
} from './providers/test-capture-sinks';
import {
  createPresignedDownloadUrlDouble,
  createPresignedUploadUrlDouble,
  deleteStorageObjectDouble,
  clearCapturedStorageOps,
  downloadStorageObjectDouble,
  listStorageObjectsDouble,
  uploadStorageObjectDouble,
} from './providers/test-storage-provider';
import { clearTestStripe, getTestStripeClient } from './providers/test-stripe-provider';
import {
  clearCapturedPdfExtractions,
  queuePdfExtractionDouble,
} from './providers/test-pdf-double';

vi.mock('@/lib/api/auth', () => ({
  requireAuthenticatedUserId: async () => getTestAuthUserId(),
}));

vi.mock('@/lib/services/notification-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/services/notification-service')>();

  return {
    ...actual,
    sendNotification: async (
      communityId: number,
      event: import('@/lib/services/notification-service').NotificationEvent,
      recipientFilter: import('@/lib/services/notification-service').RecipientFilter,
      actorUserId?: string,
    ) => {
      captureNotification({ communityId, event, recipientFilter, actorUserId });
      return 1;
    },
    queueNotification: async (
      communityId: number,
      event: import('@/lib/services/notification-service').NotificationEvent,
      recipientFilter: import('@/lib/services/notification-service').RecipientFilter,
      actorUserId?: string,
    ) => {
      captureNotification({ communityId, event, recipientFilter, actorUserId });
      return 1;
    },
    // Real, unless a test asked for the database failure it reports.
    createNotificationsForEvent: async (
      ...args: Parameters<typeof actual.createNotificationsForEvent>
    ) =>
      areInAppNoticesFailing()
        ? { created: 0, skipped: 0, failed: true as const }
        : actual.createNotificationsForEvent(...args),
  };
});

// Stripe has no local test mode. The real client answers unless a test installs
// the in-memory one (providers/test-stripe-provider).
vi.mock('@/lib/services/stripe-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/services/stripe-service')>();
  return {
    ...actual,
    getStripeClient: () => getTestStripeClient() ?? actual.getStripeClient(),
  };
});

vi.mock('@/lib/services/announcement-delivery', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/services/announcement-delivery')>();
  return {
    ...actual,
    queueAnnouncementDelivery: async (
      params: Parameters<typeof actual.queueAnnouncementDelivery>[0],
    ) => {
      captureAnnouncementDelivery(params);
      return 1;
    },
  };
});

vi.mock('@/lib/workers/pdf-extraction', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/workers/pdf-extraction')>();
  return {
    ...actual,
    queuePdfExtraction: queuePdfExtractionDouble,
  };
});

vi.mock('@propertypro/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@propertypro/db')>();
  return {
    ...actual,
    createPresignedUploadUrl: createPresignedUploadUrlDouble,
    createPresignedDownloadUrl: createPresignedDownloadUrlDouble,
    deleteStorageObject: deleteStorageObjectDouble,
  };
});

vi.mock('@propertypro/db/supabase/admin', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@propertypro/db/supabase/admin')>();
  return {
    ...actual,
    createAdminClient: () => ({
      auth: {
        admin: {
          // Echo the requested id back, as real GoTrue does when `id` is
          // supplied, and mint a UUID otherwise. The invitation accept path
          // passes the pre-provisioned user id and verifies the created
          // account adopted it, so a stub hard-coding a different id would
          // fail a check that production passes. See the provider for the
          // call log and the fail-once hook.
          createUser: authAdminCreateUserDouble,
          // Succeeds unless a test injected a failure for that id. The
          // account-deletion purge rewrites auth.users through it.
          updateUserById: authAdminUpdateUserByIdDouble,
        },
      },
      storage: {
        from: (bucket: string) => ({
          createSignedUploadUrl: async (path: string) => ({
            data: await createPresignedUploadUrlDouble(bucket, path),
            error: null,
          }),
          createSignedUrl: async (path: string) => ({
            data: { signedUrl: await createPresignedDownloadUrlDouble(bucket, path) },
            error: null,
          }),
          // Reads what a test put in the in-memory bucket; a path nobody put
          // anything at fails like storage does (see the provider).
          download: async (path: string) => downloadStorageObjectDouble(bucket, path),
          upload: async (path: string, body: Uint8Array, options?: Record<string, unknown>) =>
            uploadStorageObjectDouble(bucket, path, body, options),
          // Always empty; a test can hook one call (see the provider).
          list: async (prefix: string) => listStorageObjectsDouble(bucket, prefix),
          remove: async (paths: string[]) => {
            await Promise.all(paths.map((path) => deleteStorageObjectDouble(bucket, path)));
            return { data: null, error: null };
          },
        }),
      },
    }),
  };
});

beforeEach(() => {
  delete process.env.RESEND_API_KEY;
  clearTestInbox();
  clearCapturedNotifications();
  clearCapturedAnnouncementDeliveries();
  clearCapturedStorageOps();
  clearCapturedPdfExtractions();
  clearCapturedAuthCreateUsers();
  clearTestStripe();
  setInAppNoticesFailing(false);
});
