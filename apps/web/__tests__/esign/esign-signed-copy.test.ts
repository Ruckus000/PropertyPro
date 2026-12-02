/**
 * A signer's own copy of the signed document: who gets it, until when, and what
 * every other case is told. `getSignerContext` is the real gate for a bad link
 * and is stubbed here; this file is about what is decided after it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  getSignerContext: vi.fn(),
  presign: vi.fn(),
  insert: vi.fn(),
  events: [] as Array<Record<string, unknown>>,
  order: [] as string[],
  select: vi.fn(),
}));

vi.mock('../../src/lib/services/esign/signing', () => ({ getSignerContext: h.getSignerContext }));
vi.mock('@propertypro/db', () => ({
  esignEvents: {
    signerId: 'events.signerId',
    eventType: 'events.eventType',
    createdAt: 'events.createdAt',
  },
  createPresignedDownloadUrl: h.presign,
  createScopedClient: () => ({ insert: h.insert, selectFrom: h.select }),
}));
vi.mock('@propertypro/db/filters', () => ({
  and: (...a: unknown[]) => ({ and: a }),
  eq: (...a: unknown[]) => ({ eq: a }),
  gte: (...a: unknown[]) => ({ gte: a }),
}));

import {
  createSignedCopyLink,
  getSignedCopyInfo,
  signedCopyState,
} from '../../src/lib/services/esign/signed-copy';

const COMPLETED_AT = new Date('2026-11-01T12:00:00.000Z');
const DAY = 24 * 3600 * 1000;
const META = { ipAddress: '203.0.113.7', userAgent: 'UA/9' };
const SAME_503 = 'We could not prepare your download. Try again in a moment.';

function context(signerStatus: string, submissionOver: Record<string, unknown> = {}) {
  return {
    signer: { id: 4, communityId: 7, submissionId: 10, status: signerStatus },
    submission: {
      id: 10,
      status: 'completed',
      effectiveStatus: 'completed',
      completedAt: COMPLETED_AT,
      signedDocumentPath: 'communities/7/esign-signed/10/doc.pdf',
      sendEmail: true,
      ...submissionOver,
    },
  };
}

type Where = { and?: Where[]; eq?: [string, unknown]; gte?: [string, Date] };

/** Whether a stored event satisfies the filter the service asked for, so a test reads behavior and not the shape of the filter. */
function satisfies(where: Where | undefined, row: Record<string, unknown>): boolean {
  if (!where) return true;
  const field = (column: string) => column.split('.')[1]!;
  if (where.and) return where.and.every((part) => satisfies(part, row));
  if (where.eq) return row[field(where.eq[0])] === where.eq[1];
  if (where.gte) return (row[field(where.gte[0])] as Date).getTime() >= where.gte[1].getTime();
  return true;
}

/** Stored events, newest facts a test cares about: the select answers from these. */
function givenEvents(rows: Array<Record<string, unknown>>) {
  h.select.mockImplementation(async (_table: unknown, _opts: unknown, where?: Where) =>
    rows.filter((row) => satisfies(where, row)),
  );
}

function at(ms: number) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(ms));
}

beforeEach(() => {
  vi.clearAllMocks();
  h.events.length = 0;
  h.order.length = 0;
  h.insert.mockImplementation(async (_t: unknown, data: Record<string, unknown>) => {
    h.order.push('event');
    h.events.push(data);
    return [];
  });
  h.presign.mockImplementation(async () => {
    h.order.push('presign');
    return 'https://storage.example.test/signed?token=t%2Fk';
  });
  h.select.mockResolvedValue([]);
  h.getSignerContext.mockResolvedValue(context('completed'));
  at(COMPLETED_AT.getTime() + 2 * DAY);
});

afterEach(() => vi.useRealTimers());

describe('signedCopyState', () => {
  const state = (c: ReturnType<typeof context>) => signedCopyState(c as never, new Date());

  it("is 'none' for a signer who has not signed", () => {
    for (const status of ['pending', 'opened', 'declined']) {
      expect(state(context(status))).toEqual({ state: 'none', until: null });
    }
  });

  it("is 'none' once the request is declined, canceled or expired, even for a signer who signed", () => {
    for (const status of ['declined', 'cancelled', 'expired']) {
      expect(state(context('completed', { status, effectiveStatus: status }))).toEqual({ state: 'none', until: null });
    }
  });

  it("is 'pending', not 'none', for a signer when everyone has signed but the request is still open past its expiry", () => {
    const over = { status: 'pending', effectiveStatus: 'expired', completedAt: null, signedDocumentPath: null };
    expect(signedCopyState({ ...context('completed', over), unsignedCount: 0 } as never, new Date())).toEqual({
      state: 'pending',
      until: null,
    });
  });

  it("is still 'none' when it expired with someone unsigned, or when that count was not read", () => {
    const over = { status: 'pending', effectiveStatus: 'expired', completedAt: null, signedDocumentPath: null };
    expect(signedCopyState({ ...context('completed', over), unsignedCount: 1 } as never, new Date()).state).toBe('none');
    expect(signedCopyState(context('completed', over) as never, new Date()).state).toBe('none');
  });

  it("is still 'none' when the request was closed by someone, whatever the signers' count", () => {
    const over = { status: 'cancelled', effectiveStatus: 'cancelled', completedAt: null };
    expect(signedCopyState({ ...context('completed', over), unsignedCount: 0 } as never, new Date()).state).toBe('none');
  });

  it("is 'pending' while the request is not completed", () => {
    for (const status of ['pending', 'processing', 'processing_failed']) {
      expect(state(context('completed', { status, effectiveStatus: status }))).toEqual({ state: 'pending', until: null });
    }
  });

  it("is 'pending', never available, when a completed request has no stored PDF", () => {
    expect(state(context('completed', { signedDocumentPath: null })).state).toBe('pending');
  });

  it("is 'available' inside the window, with the closing instant", () => {
    expect(state(context('completed'))).toEqual({
      state: 'available',
      until: new Date(COMPLETED_AT.getTime() + 30 * DAY).toISOString(),
    });
  });

  it('closes at exactly thirty days: one millisecond before is available, the instant itself is expired', () => {
    vi.setSystemTime(new Date(COMPLETED_AT.getTime() + 30 * DAY - 1));
    expect(state(context('completed')).state).toBe('available');
    vi.setSystemTime(new Date(COMPLETED_AT.getTime() + 30 * DAY));
    expect(state(context('completed')).state).toBe('expired');
  });
});

describe('getSignedCopyInfo', () => {
  it('says whether this signer was emailed the completion notice, and whether the app emails at all', async () => {
    h.select.mockResolvedValueOnce([{ eventData: { kind: 'completed' } }]);
    expect(await getSignedCopyInfo(context('completed') as never)).toMatchObject({
      state: 'available',
      emailed: true,
      willEmail: true,
    });
  });

  it('counts only this signer\'s own completion email, not a sibling\'s', async () => {
    givenEvents([
      { signerId: 9, eventType: 'notice_sent', eventData: { kind: 'completed' } },
      { signerId: 4, eventType: 'notice_failed', eventData: { kind: 'completed' } },
    ]);
    expect((await getSignedCopyInfo(context('completed') as never)).emailed).toBe(false);
    givenEvents([{ signerId: 4, eventType: 'notice_sent', eventData: { kind: 'completed' } }]);
    expect((await getSignedCopyInfo(context('completed') as never)).emailed).toBe(true);
  });

  it('does not count another kind of notice as the completion email', async () => {
    h.select.mockResolvedValueOnce([{ eventData: { kind: 'declined' } }]);
    expect((await getSignedCopyInfo(context('completed') as never)).emailed).toBe(false);
  });

  it('reports willEmail false when links are shared by hand', async () => {
    const info = await getSignedCopyInfo(context('completed', { sendEmail: false }) as never);
    expect(info.willEmail).toBe(false);
    expect(info.emailed).toBe(false);
  });

  it('reads no history for a signer with no copy', async () => {
    expect(await getSignedCopyInfo(context('pending') as never)).toEqual({
      state: 'none',
      until: null,
      emailed: false,
      willEmail: true,
    });
    expect(h.select).not.toHaveBeenCalled();
  });

  it('says not emailed, rather than guessing, when the history cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    h.select.mockRejectedValueOnce(new Error('down'));
    expect((await getSignedCopyInfo(context('completed') as never)).emailed).toBe(false);
  });
});

describe('createSignedCopyLink', () => {
  const link = () => createSignedCopyLink('slug-4', 'ext-10', META);

  it('gives the signer a link that lives five minutes, and records the download once it has the link', async () => {
    const result = await link();
    // Saved as a file, with the signing token kept.
    const url = new URL(result.downloadUrl);
    expect(url.searchParams.get('download')).toBe('doc.pdf');
    expect(url.searchParams.get('token')).toBe('t/k');
    expect(h.presign).toHaveBeenCalledWith('documents', 'communities/7/esign-signed/10/doc.pdf', 300);
    expect(h.order).toEqual(['presign', 'event']);
    expect(h.events).toEqual([
      expect.objectContaining({
        communityId: 7,
        submissionId: 10,
        signerId: 4,
        eventType: 'signed_copy_downloaded',
        ipAddress: '203.0.113.7',
        userAgent: 'UA/9',
      }),
    ]);
  });

  it('works on the last second of day 30 and refuses from the next', async () => {
    vi.setSystemTime(new Date(COMPLETED_AT.getTime() + 30 * DAY - 1));
    await expect(link()).resolves.toHaveProperty('downloadUrl');
    h.presign.mockClear();
    vi.setSystemTime(new Date(COMPLETED_AT.getTime() + 30 * DAY));
    await expect(link()).rejects.toThrow(/no longer downloads the signed copy/);
    expect(h.presign).not.toHaveBeenCalled();
  });

  it.each([
    ['a signer who has not signed', context('pending'), /Only a person who has signed/],
    ['a signer who declined', context('declined'), /Only a person who has signed/],
    ['a declined request', context('completed', { status: 'declined', effectiveStatus: 'declined' }), /was declined/],
    ['a canceled request', context('completed', { status: 'cancelled', effectiveStatus: 'cancelled' }), /was canceled/],
    ['an expired request', context('completed', { status: 'pending', effectiveStatus: 'expired' }), /expired/],
    ['a request still being finalized', context('completed', { status: 'processing', effectiveStatus: 'processing' }), /not ready yet/],
    ['a request whose signed copy failed', context('completed', { status: 'processing_failed', effectiveStatus: 'processing_failed' }), /not ready yet/],
    ['a request still open', context('completed', { status: 'pending', effectiveStatus: 'pending' }), /not ready yet/],
    ['a completed request with no stored PDF', context('completed', { signedDocumentPath: null }), /not ready yet/],
  ])('refuses %s in a sentence a signer can read, and records nothing', async (_name, ctx, sentence) => {
    h.getSignerContext.mockResolvedValue(ctx);
    await expect(link()).rejects.toMatchObject({ statusCode: 422, message: expect.stringMatching(sentence) });
    expect(h.insert).not.toHaveBeenCalled();
    expect(h.presign).not.toHaveBeenCalled();
  });

  it('passes the slug and the external id to the gate, so a wrong pair is the gate\'s 404', async () => {
    h.getSignerContext.mockRejectedValue(Object.assign(new Error('Invalid or expired signing link'), { statusCode: 404 }));
    await expect(createSignedCopyLink('slug-of-someone-else', 'wrong-ext', META)).rejects.toMatchObject({ statusCode: 404 });
    expect(h.getSignerContext).toHaveBeenCalledWith('slug-of-someone-else', 'wrong-ext', expect.any(Object));
    expect(h.presign).not.toHaveBeenCalled();
  });

  it('refuses, and hands out no link, when the download cannot be recorded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    h.insert.mockRejectedValueOnce(new Error('events table down'));
    await expect(link()).rejects.toMatchObject({ statusCode: 503, message: SAME_503 });
  });

  it('refuses the same way, recording nothing, when the link cannot be made', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    h.presign.mockRejectedValueOnce(new Error('storage down'));
    await expect(link()).rejects.toMatchObject({ statusCode: 503, message: SAME_503 });
    expect(h.insert).not.toHaveBeenCalled();
  });

  it('refuses, failing closed, when the recent downloads cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    h.select.mockRejectedValueOnce(new Error('events table down'));
    await expect(link()).rejects.toMatchObject({ statusCode: 503, message: SAME_503 });
    expect(h.insert).not.toHaveBeenCalled();
  });

  describe('asking again', () => {
    const MIN = 60_000;
    const download = (agoMs: number, signerId = 4) => ({
      signerId,
      eventType: 'signed_copy_downloaded',
      createdAt: new Date(Date.now() - agoMs),
    });

    it('within five minutes is the same download: a link again, and no second record', async () => {
      givenEvents([download(5 * MIN - 1)]);
      await expect(link()).resolves.toHaveProperty('downloadUrl');
      expect(h.insert).not.toHaveBeenCalled();
    });

    it('after five minutes is a new download and is recorded', async () => {
      givenEvents([download(5 * MIN + 1)]);
      await link();
      expect(h.insert).toHaveBeenCalledTimes(1);
    });

    it('does not count another signer\'s download, nor another kind of event, as this one', async () => {
      givenEvents([download(MIN, 9), { ...download(MIN), eventType: 'opened' }]);
      await link();
      expect(h.insert).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps at most 300 characters of the browser\'s user agent, never cutting a character in two', async () => {
    await createSignedCopyLink('slug-4', 'ext-10', { ...META, userAgent: 'u'.repeat(8000) });
    expect(h.events[0]!.userAgent).toBe('u'.repeat(300));
    h.events.length = 0;
    await createSignedCopyLink('slug-4', 'ext-10', { ...META, userAgent: 'a'.repeat(299) + '\u{1F600}\u{1F600}' });
    const kept = h.events[0]!.userAgent as string;
    expect(Array.from(kept)).toHaveLength(300);
    expect(kept.endsWith('\u{1F600}')).toBe(true);
    expect(() => encodeURIComponent(kept)).not.toThrow(); // throws on half an emoji
  });

  it('says a deleted association cannot give the copy, never that the document cannot be signed', async () => {
    await link();
    const options = h.getSignerContext.mock.calls[0]![2] as { inactiveMessage: string };
    expect(options.inactiveMessage).toMatch(/no longer active/);
    expect(options.inactiveMessage).toMatch(/signed copy/);
    expect(options.inactiveMessage).not.toMatch(/cannot be signed/);
  });

  it('refuses a signer of a request that expired with everyone signed, as not ready, not as expired unfinished', async () => {
    h.getSignerContext.mockResolvedValue({
      ...context('completed', { status: 'pending', effectiveStatus: 'expired', completedAt: null, signedDocumentPath: null }),
      unsignedCount: 0,
    });
    await expect(link()).rejects.toMatchObject({ message: expect.stringMatching(/not ready yet/) });
    h.getSignerContext.mockResolvedValue({
      ...context('completed', { status: 'pending', effectiveStatus: 'expired', completedAt: null, signedDocumentPath: null }),
      unsignedCount: 2,
    });
    await expect(link()).rejects.toMatchObject({ message: expect.stringMatching(/expired before everyone signed/) });
  });

  it('puts nothing about the signer in the event but their id, address and agent', async () => {
    await link();
    expect(h.events[0]!.eventData).toEqual({});
  });
});

describe('the emailed code', () => {
  it('hands over nothing, and records nothing, to a browser that has not entered it', async () => {
    h.getSignerContext.mockResolvedValue({ ...context('completed'), locked: true });
    await expect(createSignedCopyLink('slug-4', 'ext-10', META, 'tok')).rejects.toMatchObject({
      statusCode: 403,
      code: 'ESIGN_CODE_REQUIRED',
    });
    expect(h.order).toEqual([]);
    expect(h.getSignerContext.mock.calls[0]![2]).toMatchObject({ accessToken: 'tok' });
  });
});
