/**
 * The emailed code: what is stored, what is emailed, how guessing is bounded,
 * and what the code's route does with the result. The database is a one-row
 * stand-in that applies updates, so counters behave as they would.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  events: [] as Array<Record<string, unknown>>,
  locked: 0,
  sendWithDeadline: vi.fn(async () => true),
  email: vi.fn((props: Record<string, unknown>) => props),
  context: null as unknown,
  copyState: 'none',
  canAct: true,
  cookieSet: vi.fn(),
}));

vi.mock('@propertypro/db', () => {
  const client = {
    selectFrom: () => ({ for: async (strength: string) => {
      if (strength === 'no key update') h.locked += 1;
      return h.row.id ? [{ ...h.row }] : [];
    } }),
    update: async (_t: unknown, data: Record<string, unknown>, where: { parts?: Array<{ column: string; value: unknown }> }) => {
      const wantedHash = where.parts?.find((part) => part.column === 'codeHash');
      if (wantedHash && wantedHash.value !== h.row.codeHash) return [];
      Object.assign(h.row, data);
      return [h.row];
    },
    insert: async (_t: unknown, data: Record<string, unknown>) => { h.events.push(data); return [data]; },
  };
  return {
    createScopedClient: () => ({ ...client, transaction: (fn: (tx: unknown) => unknown) => fn(client) }),
    esignEvents: {}, esignSigners: { id: 'id', codeHash: 'codeHash' },
  };
});
vi.mock('@propertypro/db/filters', () => ({
  eq: (column: string, value: unknown) => ({ column, value }),
  and: (...parts: unknown[]) => ({ parts }),
}));
vi.mock('@propertypro/email', () => ({ EsignCodeEmail: h.email }));
vi.mock('../../src/lib/services/esign/notifications', () => ({
  sendWithDeadline: h.sendWithDeadline,
  cleanSubject: (text: string) => text,
}));
vi.mock('../../src/lib/services/esign/signing', () => ({
  getSignerContext: vi.fn(async () => h.context),
  signerContextCanAct: () => h.canAct,
}));
vi.mock('../../src/lib/services/esign/signed-copy', () => ({ signedCopyState: () => ({ state: h.copyState }) }));
vi.mock('@/lib/services/esign-service', async () => import('../../src/lib/services/esign/code'));
vi.mock('next/headers', () => ({ cookies: async () => ({ set: h.cookieSet }), headers: async () => new Headers() }));

import { describeCode, hasAccess, issueCode, maskEmail, redeemCode } from '../../src/lib/services/esign/access';
import { enterSigningCode, getCodeState, requestSigningCode } from '../../src/lib/services/esign/code';
import { POST } from '../../src/app/api/v1/esign/sign/[submissionExternalId]/[slug]/code/route';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const meta = { ipAddress: '203.0.113.5', userAgent: 'UA' };
const at = { communityName: 'Sunset Condos', documentName: 'Balcony agreement' };
const asSigner = { kind: 'signer', ...meta } as const;
const me = { id: 1, communityId: 7, submissionId: 10 };
const ask = () => issueCode(me, at, asSigner);
const enter = (code: string) => redeemCode(me, code, meta);
const emailed = () => h.email.mock.calls.at(-1)![0].code as string;
const wrongFor = (code: string) => (code === '000000' ? '000001' : '000000');
const advance = (seconds: number) => vi.setSystemTime(new Date(Date.now() + seconds * 1000));
const types = () => h.events.map((event) => event.eventType);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  h.sendWithDeadline.mockResolvedValue(true);
  h.events = [];
  h.locked = 0;
  h.canAct = true;
  h.copyState = 'none';
  h.row = {
    ...me, externalId: 'sg-1', slug: 'slug-1', email: 'ann@example.com', name: 'Ann', status: 'opened', codeWaivedAt: null,
    codeHash: null, codeExpiresAt: null, codeSentAt: null, codeAttempts: 0, codeSends: 0, codeFailures: 0,
    accessTokenHash: null, accessExpiresAt: null,
  };
  h.context = {
    signer: h.row, submission: { externalId: 'ext-1', requireCode: true }, community: { name: 'Sunset Condos' },
    documentName: 'Balcony agreement', locked: true,
  };
});

describe('asking for a code', () => {
  it('emails six digits to the signer, stores only a hash, and puts the code nowhere else', async () => {
    expect(await ask()).toEqual({ sentTo: 'a•••@example.com' });
    const code = emailed();
    expect(code).toMatch(/^\d{6}$/);
    expect(h.sendWithDeadline).toHaveBeenCalledWith(expect.objectContaining({ to: 'ann@example.com' }));
    const sent = h.sendWithDeadline.mock.calls[0] as unknown as [{ subject: string }];
    expect(sent[0].subject).not.toContain(code);
    expect(JSON.stringify(h.row)).not.toContain(code);
    expect(JSON.stringify(h.events)).not.toContain(code);
    expect(h.locked).toBe(1);
    expect(h.events).toEqual([expect.objectContaining({ eventType: 'code_sent', signerId: 1, ipAddress: '203.0.113.5' })]);
  });

  it('refuses a second within 60 seconds and says how long, then allows it', async () => {
    await ask();
    advance(20);
    await expect(ask()).rejects.toMatchObject({ code: 'ESIGN_CODE_TOO_SOON', message: expect.stringContaining('40 seconds') });
    advance(40);
    await ask();
    expect(h.sendWithDeadline).toHaveBeenCalledTimes(2);
  });

  it('a new code kills the old one', async () => {
    await ask();
    const old = emailed();
    advance(60);
    await ask();
    if (emailed() !== old) await expect(enter(old)).rejects.toThrow('That code is not right');
    await enter(emailed());
  });

  it('stops after ten, and only a manager can send the next, which clears the count', async () => {
    for (let i = 0; i < 10; i++) { await ask(); advance(61); }
    await expect(ask()).rejects.toMatchObject({ code: 'ESIGN_CODE_LOCKED' });
    await issueCode(me, at, { kind: 'manager', userId: 'mgr' });
    expect(h.row).toMatchObject({ codeSends: 0, codeFailures: 0 });
    expect(h.events.at(-1)).toMatchObject({ eventType: 'code_sent', eventData: { by: 'mgr' }, ipAddress: null });
  });

  it('a code that could not be emailed is withdrawn and not counted, but the minute still applies', async () => {
    h.sendWithDeadline.mockResolvedValueOnce(false);
    await expect(ask()).rejects.toMatchObject({ statusCode: 502, code: 'ESIGN_CODE_NOT_SENT' });
    expect(h.row).toMatchObject({ codeHash: null, codeSends: 0 });
    // A slow provider may still deliver it, so a failure is no way around the wait.
    expect(h.row.codeSentAt).not.toBeNull();
    expect(types()).toEqual(['code_send_failed']);
    await expect(ask()).rejects.toMatchObject({ code: 'ESIGN_CODE_TOO_SOON' });
    advance(61);
    await ask();
  });

  it('checks again under the lock, on the row as it is now', async () => {
    const refuse = () => { throw new Error('corrected'); };
    await expect(issueCode(me, at, asSigner, refuse)).rejects.toThrow('corrected');
    expect(h.row.codeHash).toBeNull();
    expect(h.sendWithDeadline).not.toHaveBeenCalled();
  });
});

describe('entering a code', () => {
  it('gives this browser a token, stores only its hash, and the code is spent', async () => {
    await ask();
    const code = emailed();
    const { token, expiresAt } = await enter(code);
    expect(JSON.stringify(h.row)).not.toContain(token);
    expect(expiresAt.getTime() - Date.now()).toBe(12 * 3_600_000);
    expect(hasAccess(h.row, token)).toBe(true);
    expect(hasAccess(h.row, `${token}x`)).toBe(false);
    expect(types()).toContain('code_verified');
    await expect(enter(code)).rejects.toMatchObject({ code: 'ESIGN_CODE_DEAD' });
  });

  it('a second browser replaces the first', async () => {
    await ask();
    const first = await enter(emailed());
    await ask();
    const second = await enter(emailed());
    expect(hasAccess(h.row, first.token)).toBe(false);
    expect(hasAccess(h.row, second.token)).toBe(true);
  });

  it('dies at ten minutes exactly', async () => {
    await ask();
    const code = emailed();
    advance(600);
    await expect(enter(code)).rejects.toMatchObject({ code: 'ESIGN_CODE_DEAD' });
  });

  it('still works one second before ten minutes', async () => {
    await ask();
    advance(599);
    await enter(emailed());
  });

  it('the fifth wrong try kills the code; the right one no longer works', async () => {
    await ask();
    const code = emailed();
    for (let i = 0; i < 4; i++) await expect(enter(wrongFor(code))).rejects.toThrow('That code is not right');
    await expect(enter(wrongFor(code))).rejects.toMatchObject({ code: 'ESIGN_CODE_DEAD' });
    await expect(enter(code)).rejects.toMatchObject({ code: 'ESIGN_CODE_DEAD' });
    expect(types().filter((type) => type === 'code_failed')).toHaveLength(5);
  });

  it('fifteen wrong tries across codes lock it, even for the right code; asking again does not help', async () => {
    for (let round = 0; round < 3; round++) {
      await ask();
      const code = emailed();
      for (let i = 0; i < 5; i++) await expect(enter(wrongFor(code))).rejects.toThrow();
      advance(61);
    }
    expect(h.row.codeFailures).toBe(15);
    await expect(ask()).rejects.toMatchObject({ code: 'ESIGN_CODE_LOCKED' });
    expect(describeCode(h.row as never, true).lockedOut).toBe(true);
    await issueCode(me, at, { kind: 'manager', userId: 'mgr' });
    await enter(emailed());
  });

  it('locks on the fifteenth wrong try even when the code in hand has tries left', async () => {
    h.row.codeFailures = 14;
    await ask();
    const code = emailed();
    await expect(enter(wrongFor(code))).rejects.toMatchObject({ code: 'ESIGN_CODE_LOCKED' });
    expect(h.row.codeAttempts).toBe(1);
    await expect(enter(code)).rejects.toMatchObject({ code: 'ESIGN_CODE_LOCKED' });
    expect(h.row.accessTokenHash).toBeNull();
  });

  it('gives no token on a link that was replaced while the code was being typed', async () => {
    await requestSigningCode('slug-1', 'ext-1', meta);
    const code = emailed();
    h.context = { ...(h.context as object), signer: { ...h.row } };
    h.row.slug = 'slug-2';
    await expect(enterSigningCode('slug-1', 'ext-1', code, meta)).rejects.toThrow('nothing here that needs a code');
    expect(h.row.accessTokenHash).toBeNull();
  });

  it('the right answer clears the failures that came before it', async () => {
    await ask();
    const code = emailed();
    await expect(enter(wrongFor(code))).rejects.toThrow();
    await enter(code);
    expect(h.row).toMatchObject({ codeFailures: 0, codeSends: 0, codeHash: null });
  });

  it('with no code out, nothing can be right', async () => {
    await expect(enter('000000')).rejects.toMatchObject({ code: 'ESIGN_CODE_DEAD' });
    expect(types()).toEqual([]);
  });
});

describe('from the link', () => {
  it.each([
    ['the request asks no code', () => { (h.context as { submission: { requireCode: boolean } }).submission.requireCode = false; }],
    ['the person was let through', () => { h.row.codeWaivedAt = NOW; }],
    ['the link can do nothing', () => { h.canAct = false; }],
  ])('emails nothing and accepts nothing when %s', async (_name, change) => {
    change();
    await expect(requestSigningCode('slug-1', 'ext-1', meta)).rejects.toThrow('nothing here that needs a code');
    await expect(enterSigningCode('slug-1', 'ext-1', '123456', meta)).rejects.toThrow('nothing here that needs a code');
    expect(h.sendWithDeadline).not.toHaveBeenCalled();
  });

  it('opens the signed copy of someone who can no longer act', async () => {
    h.canAct = false;
    h.copyState = 'available';
    await requestSigningCode('slug-1', 'ext-1', meta);
    expect(getCodeState(h.context as never).required).toBe(true);
  });

  it('does not email the old address once the link was replaced', async () => {
    h.context = { ...(h.context as object), signer: { ...h.row } };
    h.row.slug = 'slug-2';
    h.row.email = 'new@example.com';
    await expect(requestSigningCode('slug-1', 'ext-1', meta)).rejects.toThrow('nothing here that needs a code');
    expect(h.sendWithDeadline).not.toHaveBeenCalled();
  });

  it('asks for a code only from a browser that has not entered one', () => {
    expect(getCodeState(h.context as never)).toEqual({ required: true, sentTo: 'a•••@example.com', codeOut: false, resendIn: 0, lockedOut: false });
    expect(getCodeState({ ...(h.context as object), locked: false } as never).required).toBe(false);
  });

  it.each([['ann@example.com', 'a•••@example.com'], ['a@example.com', '•••@example.com'], ['@x', '•••'], ['nope', '•••'], ['a@b@example.com', 'a•••@example.com']])(
    'masks %s', (email, masked) => expect(maskEmail(email)).toBe(masked),
  );
});

describe('POST …/code', () => {
  const post = (body: unknown, headers: Record<string, string> = {}, host = 'https://app.example.test') =>
    POST(
      new NextRequest(`${host}/api/v1/esign/sign/ext-1/slug-1/code`, { method: 'POST', headers, body: JSON.stringify(body) }),
      { params: Promise.resolve({ submissionExternalId: 'ext-1', slug: 'slug-1' }) },
    );

  it('sets an httpOnly cookie for this link only, and never returns the token', async () => {
    expect((await post({ action: 'send' })).status).toBe(200);
    const code = emailed();
    const response = await post({ action: 'enter', code: ` ${code.slice(0, 3)}-${code.slice(3)} ` });
    expect(await response.json()).toEqual({ data: { sentTo: null } });
    const [name, token, options] = h.cookieSet.mock.calls[0]!;
    expect(name).toBe('esign_access');
    expect(hasAccess(h.row, token)).toBe(true);
    expect(options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/api/v1/esign/sign/ext-1/slug-1' });
  });

  it('is Secure everywhere but this machine', async () => {
    await post({ action: 'send' });
    await post({ action: 'enter', code: emailed() }, {}, 'http://localhost:3000');
    expect(h.cookieSet.mock.calls[0]![2].secure).toBe(false);
  });

  it.each(['12345', '1234567', 'abcdef', '', '١٢٣٤٥٦'])('refuses %j without spending a try', async (code) => {
    await post({ action: 'send' });
    expect((await post({ action: 'enter', code })).status).toBe(422);
    expect(h.row.codeAttempts).toBe(0);
    expect(h.cookieSet).not.toHaveBeenCalled();
  });

  it('a wrong code sets no cookie', async () => {
    await post({ action: 'send' });
    expect((await post({ action: 'enter', code: wrongFor(emailed()) })).status).toBe(422);
    expect(h.cookieSet).not.toHaveBeenCalled();
  });

  it('refuses a support session', async () => {
    expect((await post({ action: 'send' }, { 'x-support-session-id': '4' })).status).toBe(403);
    expect(h.sendWithDeadline).not.toHaveBeenCalled();
  });
});
