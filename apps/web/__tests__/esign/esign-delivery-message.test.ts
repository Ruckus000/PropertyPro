import { describe, expect, it } from 'vitest';
import { describeDelivery } from '../../src/lib/esign/delivery-message';

type Result = Parameters<typeof describeDelivery>[0];
const delivery = (over: Record<string, unknown> = {}) => ({
  requested: true,
  sent: 0,
  waiting: 0,
  failed: [] as Array<{ signerId: number; name: string }>,
  ...over,
});
const signers = (...ids: number[]) =>
  ids.map((id, i) => ({ id, sortOrder: i })) as unknown as NonNullable<Result['signers']>;

describe('describeDelivery: a replayed request', () => {
  const replay = (submission: Record<string, unknown>): Result =>
    ({ delivery: null, replayed: true, submission }) as unknown as Result;

  it('says to copy the links when the request sends no email', () => {
    const m = describeDelivery(replay({ sendEmail: false, signingOrder: 'parallel', status: 'pending' }), ['Ann']);
    expect(m.text).toBe('This request was already created. Copy the links to share it.');
  });

  it('asks only about the signers whose turn it is when the request goes one after another', () => {
    const m = describeDelivery(replay({ sendEmail: true, signingOrder: 'sequential', status: 'pending' }), ['Ann', 'Bo']);
    expect(m.text).toBe('This request was already created. Check below that each signer whose turn it is was emailed.');
  });

  it('asks about every signer otherwise', () => {
    const m = describeDelivery(replay({ sendEmail: true, signingOrder: 'parallel', status: 'pending' }), ['Ann']);
    expect(m.text).toBe('This request was already created. Check below that each signer was emailed.');
  });

  it.each(['cancelled', 'declined', 'completed'])('claims only that the request exists when it is %s', (status) => {
    const m = describeDelivery(replay({ sendEmail: true, signingOrder: 'sequential', status }), ['Ann']);
    expect(m.text).toBe('This request was already created.');
  });
});

describe('describeDelivery: who may not have the link', () => {
  it('says "may not have received", never "could not email"', () => {
    const m = describeDelivery(
      { delivery: delivery({ sent: 1, failed: [{ signerId: 12, name: 'Bo' }] }), signers: signers(11, 12) } as Result,
      ['Ann', 'Bo'],
    );
    expect(m.tone).toBe('warning');
    expect(m.text).toBe('Sent to Ann. Bo may not have received their link. Open the request to copy their link or send a reminder.');
    expect(m.text).not.toMatch(/could not email/);
  });

  it('uses the plural for several people', () => {
    const m = describeDelivery(
      { delivery: delivery({ failed: [{ signerId: 1, name: 'Ann' }, { signerId: 2, name: 'Bo' }] }), signers: signers(1, 2) } as Result,
      ['Ann', 'Bo'],
    );
    expect(m.text).toContain('Ann and Bo may not have received their links.');
  });

  it('tells two people with one name apart by who failed, not by the name', () => {
    const m = describeDelivery(
      { delivery: delivery({ sent: 1, failed: [{ signerId: 22, name: 'Pat Lee' }] }), signers: signers(21, 22) } as Result,
      ['Pat Lee', 'Pat Lee'],
    );
    // One of the two was accepted; "Sent to" still names exactly one person.
    expect(m.text).toMatch(/^Sent to Pat Lee\. Pat Lee may not have received their link\./);
    expect(m.text).not.toMatch(/Sent to Pat Lee and Pat Lee/);
  });
});
