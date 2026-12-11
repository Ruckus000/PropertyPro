import { beforeEach, describe, expect, it, vi } from 'vitest';

const { sendEmailMock, getThreadDetailMock, getReplyParentMock, logAdminActionMock } = vi.hoisted(
  () => ({
    sendEmailMock: vi.fn(),
    getThreadDetailMock: vi.fn(),
    getReplyParentMock: vi.fn(),
    logAdminActionMock: vi.fn(),
  }),
);

vi.mock('@/lib/server/inbox', () => ({
  getThreadDetail: getThreadDetailMock,
  getReplyParent: getReplyParentMock,
}));
vi.mock('@/lib/audit/log-admin-action', () => ({ logAdminAction: logAdminActionMock }));
vi.mock('@propertypro/email', () => ({
  sendEmail: sendEmailMock,
  SupportReplyEmail: (props: unknown) => props,
}));
vi.mock('@propertypro/db/supabase/admin', () => ({
  createAdminTypedClient: () => ({
    from: () => ({
      insert: async () => ({ error: null }),
      update: () => ({ eq: async () => ({ error: null }) }),
    }),
  }),
}));

const { sendInboxReply, setThreadStatus, addThreadNote } = await import('@/lib/server/inbox-actions');

const actor = { id: 'actor-1', email: 'agent@x.test' };
const THREAD = {
  id: 42,
  mailbox: 'support' as const,
  subject: 'Question',
  participantEmail: 'jane@example.com',
  status: 'open' as const,
  messageCount: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  getThreadDetailMock.mockResolvedValue({ thread: THREAD, messages: [] });
  getReplyParentMock.mockResolvedValue(null);
  sendEmailMock.mockResolvedValue({ id: 're_abc123' });
  logAdminActionMock.mockResolvedValue(undefined);
});

describe('inbox actions: audit metadata', () => {
  it('sendInboxReply records the caller-supplied audit marker', async () => {
    await sendInboxReply(actor, 42, 'Hello', { via: 'agent_api' });
    expect(logAdminActionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'support_thread_replied',
        metadata: expect.objectContaining({ via: 'agent_api', mailbox: 'support' }),
      }),
    );
  });

  it('setThreadStatus records the caller-supplied audit marker', async () => {
    await setThreadStatus(actor, 42, 'closed', { via: 'agent_api' });
    expect(logAdminActionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'support_thread_status_changed',
        metadata: expect.objectContaining({ via: 'agent_api', mailbox: 'support' }),
      }),
    );
  });

  it('audit is spread last, so it wins over the action’s own keys', async () => {
    await sendInboxReply(actor, 42, 'Hello', { mailbox: 'override' });
    await setThreadStatus(actor, 42, 'closed', { mailbox: 'override' });
    for (const call of logAdminActionMock.mock.calls) {
      expect(call[0].metadata.mailbox).toBe('override');
    }
    expect(logAdminActionMock).toHaveBeenCalledTimes(2);
  });

  it('addThreadNote with an audit marker writes one best-effort support_thread_note_added entry', async () => {
    const res = await addThreadNote(actor, 42, 'Customer asked for a call back.', { via: 'agent_api' });
    expect(res.status).toBe(200);
    expect(logAdminActionMock).toHaveBeenCalledTimes(1);
    // Best-effort: the note is already inserted, so a failed audit write must
    // not turn into a 500 that invites the agent to add the note again.
    expect(logAdminActionMock).toHaveBeenCalledWith({
      admin: actor,
      action: 'support_thread_note_added',
      resourceType: 'support_inbox_thread',
      resourceId: 42,
      communityId: null,
      metadata: { mailbox: 'support', via: 'agent_api' },
      bestEffort: true,
    });
    // The entry records that a note was added, never what it says.
    expect(JSON.stringify(logAdminActionMock.mock.calls)).not.toContain('call back');
  });

  it('addThreadNote without audit (the console) writes no audit entry, as before', async () => {
    const res = await addThreadNote(actor, 42, 'Console note');
    expect(res.status).toBe(200);
    expect(logAdminActionMock).not.toHaveBeenCalled();
  });

  it('without audit the console metadata carries no via key', async () => {
    await sendInboxReply(actor, 42, 'Hello');
    expect(logAdminActionMock.mock.calls[0]?.[0].metadata).not.toHaveProperty('via');
  });
});
