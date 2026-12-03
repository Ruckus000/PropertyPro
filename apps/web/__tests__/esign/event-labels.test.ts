/**
 * The activity timeline's words for what a sender did to a request that is out.
 * Each line names the person it was done to and, where there is one, the
 * manager who did it.
 */
import { describe, expect, it } from 'vitest';
import { declineReason, describeEvent, invitationFailed, signersThen, sinceLastNewLink, type TimelineEvent } from '@/lib/esign/event-labels';

const ann = { id: 1, name: 'Ann', email: 'ann@example.com' };
let n = 0;
function event(eventType: string, eventData: Record<string, unknown> | null, over: Partial<TimelineEvent> = {}): TimelineEvent {
  n += 1;
  return { id: n, signerId: 1, eventType, eventData, createdAt: '2026-11-01T12:00:00Z', actorName: 'Pat Lee', ...over };
}

describe('describeEvent, the emailed code', () => {
  it.each([
    [event('code_required', { by: 'u' }, { signerId: null }), 'Pat Lee turned on the emailed code'],
    [event('code_not_required', { by: 'u' }, { signerId: null }), 'Pat Lee turned off the emailed code'],
    [event('code_sent', { by: 'u' }), 'Pat Lee sent a new code to Ann'],
    [event('code_sent', {}, { actorName: null }), 'Code sent to Ann'],
    [event('code_send_failed', {}, { actorName: null }), 'A code to Ann may not have been sent'],
    [event('code_failed', {}, { actorName: null }), 'Wrong code entered for Ann'],
    [event('code_verified', {}, { actorName: null }), 'Ann entered the emailed code'],
    [event('code_waived', { by: 'u', reason: 'x' }), 'Pat Lee let Ann through without a code'],
    [event('code_waiver_removed', { by: 'u' }), 'Pat Lee asked Ann for a code again'],
  ])('%#', (e, line) => {
    expect(describeEvent(e, [ann])).toBe(line);
  });
});

describe('describeEvent, changes a sender made', () => {
  it('says what changed in a signer, and that they got a new link', () => {
    const e = event('signer_corrected', {
      from: { name: 'Ann', email: 'a@x.com' },
      to: { name: 'Ann', email: 'b@y.com' },
      newLink: true,
    });
    expect(describeEvent(e, [ann])).toBe("Pat Lee changed Ann's email from a@x.com to b@y.com and gave them a new link");
  });

  it('names a changed name, and both together, without a new link when none was made', () => {
    const name = event('signer_corrected', {
      from: { name: 'Ann', email: 'a@x.com' },
      to: { name: 'Anne', email: 'a@x.com' },
      newLink: false,
    });
    expect(describeEvent(name, [ann])).toBe("Pat Lee changed Ann's name to Anne");
    const both = event('signer_corrected', {
      from: { name: 'Ann', email: 'a@x.com' },
      to: { name: 'Anne', email: 'b@y.com' },
      newLink: false,
    });
    expect(describeEvent(both, [ann])).toBe("Pat Lee changed Ann's name to Anne and email from a@x.com to b@y.com");
  });

  it('reads an expiration that moved, was set, or was removed', () => {
    const moved = describeEvent(
      event('expiry_changed', { from: '2026-12-01T12:00:00Z', to: '2026-12-20T12:00:00Z' }, { signerId: null }),
      [],
    );
    expect(moved).toMatch(/^Pat Lee changed the expiration from Dec 1, 2026 to Dec 20, 2026$/);
    expect(describeEvent(event('expiry_changed', { from: null, to: '2026-12-20T12:00:00Z' }, { signerId: null }), [])).toMatch(
      /^Pat Lee set the expiration to Dec 20, 2026$/,
    );
    expect(describeEvent(event('expiry_changed', { from: '2026-12-20T12:00:00Z', to: null }, { signerId: null }), [])).toBe(
      'Pat Lee removed the expiration',
    );
  });

  it("says a link was gotten, never copied: getting it is not copying it", () => {
    expect(describeEvent(event('link_revealed', { by: 'u' }), [ann])).toBe("Pat Lee got Ann's signing link");
  });

  it('says who canceled, and falls back to plain words with no actor', () => {
    expect(describeEvent(event('cancelled', { cancelledBy: 'u', reason: 'x' }, { signerId: null }), [])).toBe(
      'Pat Lee canceled the request',
    );
    expect(describeEvent(event('cancelled', null, { signerId: null, actorName: null }), [])).toBe('Request canceled');
  });
});

describe('describeEvent, how a signer was identified', () => {
  it.each([
    ['emailed_code', 'Signed by Ann after entering an emailed code'],
    ['code_waived', 'Signed by Ann without a code, let through by a manager'],
    ['link', 'Signed by Ann'],
  ])('%s', (identifiedBy, line) => {
    expect(describeEvent(event('signer_completed', { identifiedBy }, { actorName: null }), [ann])).toBe(line);
  });

  it('adds nothing when the row has no way recorded', () => {
    expect(describeEvent(event('signer_completed', null, { actorName: null }), [ann])).toBe('Signed by Ann');
  });
});

describe('declineReason', () => {
  it('returns the reason on a decline, a cancel and a waiver, and nowhere else', () => {
    for (const type of ['declined', 'cancelled', 'code_waived']) {
      expect(declineReason(event(type, { reason: '  Wrong unit ' }))).toBe('Wrong unit');
    }
    expect(declineReason(event('reminder_sent', { reason: 'x' }))).toBeNull();
    expect(declineReason(event('cancelled', { reason: '   ' }))).toBeNull();
  });
});

describe('who a row was about when it happened', () => {
  const bob = { id: 1, name: 'Bob', email: 'bob@example.com' };
  const corrected = (from: { name: string | null; email: string }, newLink: boolean) =>
    event('signer_corrected', { from, to: { name: 'Bob', email: 'bob@example.com' }, newLink });
  const lines = (events: TimelineEvent[]) => {
    const then = signersThen(events);
    return events.map((e, i) => describeEvent({ ...e, signerThen: then[i] ?? null }, [bob]));
  };

  it('never credits the old person\'s acts to the new one', () => {
    expect(
      lines([
        event('code_verified', {}, { actorName: null }),
        event('opened', {}, { actorName: null }),
        corrected({ name: 'Ann', email: 'ann@example.com' }, true),
        event('opened', {}, { actorName: null }),
      ]),
    ).toEqual([
      'Ann (ann@example.com) entered the emailed code',
      'Opened by Ann (ann@example.com)',
      "Pat Lee changed Ann's name to Bob and email from ann@example.com to bob@example.com and gave them a new link",
      'Opened by Bob',
    ]);
  });

  it('follows more than one correction, and leaves other signers alone', () => {
    const second = event('signer_corrected', { from: { name: 'Anna', email: 'ann@example.com' }, to: { name: 'Bob', email: 'bob@example.com' }, newLink: true });
    const first = event('signer_corrected', { from: { name: 'Ann', email: 'ann@example.com' }, to: { name: 'Anna', email: 'ann@example.com' }, newLink: false });
    const other = event('opened', {}, { signerId: 2 });
    expect(signersThen([event('opened', {}), first, event('opened', {}), other, second, event('opened', {})])).toEqual([
      'Ann', 'Anna (ann@example.com)', 'Anna (ann@example.com)', null, null, null,
    ]);
  });

  it('a failed invitation to an address since replaced is not a warning about the new one', () => {
    const failed = event('invitation_failed', {}, { createdAt: '2026-11-01T12:00:00Z' });
    const fix = { ...corrected({ name: 'Ann', email: 'ann@example.com' }, true), createdAt: '2026-11-01T12:05:00Z' };
    const renamed = { ...fix, eventData: { ...fix.eventData, newLink: false } };
    expect(invitationFailed(1, [failed])).toBe(true);
    expect(invitationFailed(1, [failed, fix])).toBe(false);
    expect(invitationFailed(1, [failed, renamed])).toBe(true);
    expect(sinceLastNewLink(1, [failed, fix])).toEqual([]);
  });
});

describe('describeEvent, filing in Documents', () => {
  it('says where the signed document went, and who can see it', () => {
    expect(describeEvent(event('filed_in_documents', { documentId: 5 }, { signerId: null, actorName: null }), [ann])).toBe(
      'Filed in Documents. Only managers can see it until it is posted',
    );
    expect(describeEvent(event('filing_failed', {}, { signerId: null, actorName: null }), [ann])).toBe(
      'Could not be filed in Documents',
    );
  });
});

describe('describeEvent, proof (C23) and paper (C22)', () => {
  it.each([
    [event('declined', { reason: 'x', paper: true }, { actorName: null }), 'Ann chose to sign on paper instead'],
    [event('declined', { reason: 'x' }, { actorName: null }), 'Declined by Ann'],
    [event('consent_given', {}, { actorName: null }), 'Ann agreed to sign electronically'],
    [event('submission_completed', {}, { signerId: null, actorName: null }), 'Everyone signed, and the signed document was created'],
    [event('submission_processing_failed', {}, { signerId: null, actorName: null }), 'The signed document could not be created'],
    [event('notice_sent', { kind: 'sender_paper' }, { signerId: null, actorName: null }), 'Email about signing on paper sent to the sender'],
    [event('notice_sent', { kind: 'paper' }, { actorName: null }), 'Email that the request closed for paper signing sent to Ann'],
  ])('%#', (e, line) => {
    expect(describeEvent(e, [ann])).toBe(line);
  });

  it('quotes what a signer wrote when they chose paper', () => {
    expect(declineReason(event('declined', { reason: 'Call me at home', paper: true }))).toBe('Call me at home');
  });
});
