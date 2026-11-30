/**
 * Partial-batch sending: results[i] must always describe requests[i], however
 * Resend answers. A refused address in the middle must not shift the ids of
 * the messages after it, and anything Resend does not account for is a failure.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';

const { batchSendMock } = vi.hoisted(() => ({ batchSendMock: vi.fn() }));

vi.mock('resend', () => ({
  Resend: class {
    emails = { send: vi.fn() };
    batch = { send: batchSendMock };
  },
}));

import { clearTestInbox, sendBulkEmail } from '../src/send';

const msgs = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    to: `p${i}@example.com`,
    subject: `s${i}`,
    react: createElement('div', null, 'x'),
    category: 'transactional' as const,
  }));
const ids = (...v: string[]) => v.map((id) => ({ id }));
const ok = (data: { id: string }[], errors: { index: number; message: string }[] = []) => ({
  data: { data, errors },
  error: null,
});

const saved = { ...process.env };
beforeEach(() => {
  process.env.RESEND_API_KEY = 're_live_key';
  delete process.env.EMAIL_DRY_RUN;
  batchSendMock.mockReset();
  clearTestInbox();
});
afterEach(() => {
  process.env = { ...saved };
});

describe('sendBulkEmail partial', () => {
  it('all accepted', async () => {
    batchSendMock.mockResolvedValue(ok(ids('a', 'b', 'c')));
    const r = await sendBulkEmail(msgs(3), { partial: true });
    expect(r.results.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(r.successCount).toBe(3);
    expect(r.failureCount).toBe(0);
    expect(batchSendMock.mock.calls[0]![1]).toEqual({ batchValidation: 'permissive' });
  });

  it('first refused keeps the later ids in their own slots', async () => {
    batchSendMock.mockResolvedValue(ok(ids('b', 'c'), [{ index: 0, message: 'bad' }]));
    const r = await sendBulkEmail(msgs(3), { partial: true });
    expect(r.results.map((x) => [x.success, x.id])).toEqual([[false, undefined], [true, 'b'], [true, 'c']]);
    expect(r.results[0]!.error).toBe('bad');
    expect([r.successCount, r.failureCount]).toEqual([2, 1]);
  });

  it('middle refused', async () => {
    batchSendMock.mockResolvedValue(ok(ids('a', 'c'), [{ index: 1, message: 'bad' }]));
    const r = await sendBulkEmail(msgs(3), { partial: true });
    expect(r.results.map((x) => [x.success, x.id])).toEqual([[true, 'a'], [false, undefined], [true, 'c']]);
  });

  it('last refused', async () => {
    batchSendMock.mockResolvedValue(ok(ids('a', 'b'), [{ index: 2, message: 'bad' }]));
    const r = await sendBulkEmail(msgs(3), { partial: true });
    expect(r.results.map((x) => [x.success, x.id])).toEqual([[true, 'a'], [true, 'b'], [false, undefined]]);
  });

  it('all refused', async () => {
    batchSendMock.mockResolvedValue(
      ok([], [{ index: 0, message: 'x' }, { index: 1, message: 'y' }]),
    );
    const r = await sendBulkEmail(msgs(2), { partial: true });
    expect(r.results.every((x) => !x.success)).toBe(true);
    expect([r.successCount, r.failureCount]).toEqual([0, 2]);
  });

  it('a whole-request error fails every message', async () => {
    batchSendMock.mockResolvedValue({ data: null, error: { message: 'down' } });
    const r = await sendBulkEmail(msgs(3), { partial: true });
    expect(r.results.map((x) => [x.success, x.error])).toEqual([
      [false, 'down'], [false, 'down'], [false, 'down'],
    ]);
  });

  it('a thrown request fails every message instead of throwing', async () => {
    batchSendMock.mockRejectedValue(new Error('network'));
    const r = await sendBulkEmail(msgs(2), { partial: true });
    expect(r.failureCount).toBe(2);
  });

  it('fewer ids than expected never attributes an id to a guessed slot', async () => {
    batchSendMock.mockResolvedValue(ok(ids('a'), [{ index: 1, message: 'bad' }]));
    const r = await sendBulkEmail(msgs(4), { partial: true });
    expect(r.results[1]!.error).toBe('bad');
    expect(r.results.filter((x) => x.success)).toEqual([]);
    expect(r.failureCount).toBe(4);
  });

  it('more ids than expected is also a failure', async () => {
    batchSendMock.mockResolvedValue(ok(ids('a', 'b', 'c')));
    const r = await sendBulkEmail(msgs(2), { partial: true });
    expect(r.successCount).toBe(0);
    expect(r.failureCount).toBe(2);
  });

  it('indexes are per chunk past 100 messages', async () => {
    batchSendMock
      .mockResolvedValueOnce(
        ok(Array.from({ length: 99 }, (_, i) => ({ id: `c1-${i}` })), [{ index: 0, message: 'bad' }]),
      )
      .mockResolvedValueOnce(ok(ids('d0', 'd2'), [{ index: 1, message: 'bad2' }]));
    const r = await sendBulkEmail(msgs(103), { partial: true });
    expect(r.results).toHaveLength(103);
    expect(r.results[0]!.success).toBe(false);
    expect(r.results[1]!.id).toBe('c1-0');
    expect(r.results[99]!.id).toBe('c1-98');
    expect(r.results[100]!.id).toBe('d0');
    expect(r.results[101]!.error).toBe('bad2');
    expect(r.results[102]!.id).toBe('d2');
  });

  it('without the option sends no options argument', async () => {
    batchSendMock.mockResolvedValue({ data: { data: ids('a') }, error: null });
    await sendBulkEmail(msgs(1));
    expect(batchSendMock.mock.calls[0]).toHaveLength(1);
  });
});
