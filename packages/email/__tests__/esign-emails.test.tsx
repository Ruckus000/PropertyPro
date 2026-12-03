import { render } from '@react-email/components';
import { describe, expect, it } from 'vitest';
import * as E from '../src/index';
import { association, contact } from './fixtures/template-fixtures';

const doc = '2026 Amended Rules & Regulations';
const base = { branding: association, recipientName: 'Marisol Reyes', documentName: doc };
const text = async (el: React.ReactElement) =>
  (await render(el)).replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').replace(/ ([.,])/g, '$1');

describe('contact line', () => {
  it('names the person and address on every signer email', async () => {
    const line = 'Reply to this email to reach Dana Ruiz (dana@example.com)';
    const els = [
      <E.EsignInvitationEmail key="i" {...base} senderName="Dana" signerName="M" signingUrl="https://x.test/s" contact={contact} />,
      <E.EsignReminderEmail key="r" {...base} signerName="M" signingUrl="https://x.test/s" reminderNumber={1} contact={contact} />,
      <E.EsignCompletedEmail key="c" {...base} completedAt="today" signerCount={2} audience="signer" actionUrl="https://x.test/s" contact={contact} />,
      <E.EsignUpdateEmail key="u" {...base} kind="canceled" audience="signer" contact={contact} />,
    ];
    for (const el of els) expect(await text(el)).toContain(line);
  });

  it('is absent without a contact', async () => {
    const t = await text(<E.EsignUpdateEmail {...base} kind="canceled" audience="signer" />);
    expect(t).not.toContain('Questions?');
  });
});

describe('completed email', () => {
  const props = { ...base, completedAt: 'September 19, 2026', signerCount: 3, actionUrl: 'https://x.test/open' };

  it('signer: download button and the date the link stops working', async () => {
    const t = await text(<E.EsignCompletedEmail {...props} audience="signer" copyAvailableUntil="October 19, 2026" />);
    expect(t).toContain('everyone has signed');
    expect(t).toContain('Download your copy');
    expect(t).toContain('This link works until October 19, 2026. Save the file somewhere safe.');
  });

  it('sender: opens the request, no download wording', async () => {
    const t = await text(<E.EsignCompletedEmail {...props} audience="sender" />);
    expect(t).toContain('Open the request');
    expect(t).not.toContain('Download your copy');
    expect(t).not.toContain('This link works until');
  });

  it('no longer claims a documents portal or repository', async () => {
    const t = await text(<E.EsignCompletedEmail {...props} audience="sender" />);
    expect(t).not.toMatch(/portal|repository/i);
  });
});

describe('update email', () => {
  it('sender declined: name and quoted reason', async () => {
    const t = await text(<E.EsignUpdateEmail {...base} kind="declined" audience="sender" actorName="Priya Raman" reason="Wrong pet section" actionUrl="https://x.test/o" />);
    expect(t).toContain('Priya Raman declined to sign');
    expect(t).toContain('Wrong pet section');
  });

  it('sender paper: names who will sign on paper, quotes their note, says the request is closed', async () => {
    const t = await text(<E.EsignUpdateEmail {...base} kind="paper" audience="sender" actorName="Priya Raman" reason="Mail it to unit 4" actionUrl="https://x.test/o" />);
    expect(t).toContain('Priya Raman chose to sign');
    expect(t).toContain('on paper instead. The electronic request is closed.');
    expect(t).toContain('Mail it to unit 4');
  });

  it('signer paper: says why it closed, never who or what they wrote', async () => {
    const t = await text(<E.EsignUpdateEmail {...base} kind="paper" audience="signer" actorName="Priya Raman" reason="Mail it to unit 4" />);
    expect(t).toContain('because another signer chose to sign on paper');
    expect(t).not.toContain('Priya');
    expect(t).not.toContain('Mail it to unit 4');
  });

  it('signer declined: never shows who or why even when passed', async () => {
    const t = await text(<E.EsignUpdateEmail {...base} kind="declined" audience="signer" actorName="Priya Raman" reason="Wrong pet section" actionUrl="https://x.test/o" />);
    expect(t).toContain('Another signer declined');
    expect(t).not.toContain('Priya');
    expect(t).not.toContain('Wrong pet section');
    expect(t).not.toContain('https://x.test/o');
  });

  it('canceled: signed signers are told their signature will not be used', async () => {
    const signed = await text(<E.EsignUpdateEmail {...base} kind="canceled" audience="signer" alreadySigned />);
    expect(signed).toContain('was canceled, so your signature will not be used');
    const other = await text(<E.EsignUpdateEmail {...base} kind="canceled" audience="signer" />);
    expect(other).toContain('Nothing more is needed from you');
    expect(other).not.toContain('signature will not be used');
  });

  it('canceled: a signer sees the sender reason, attributed; no reason, no quote', async () => {
    const withReason = await text(
      <E.EsignUpdateEmail {...base} kind="canceled" audience="signer" reason="Wrong unit listed" contact={contact} />,
    );
    expect(withReason).toContain('Wrong unit listed');
    // The association's words: whoever canceled may not be the person a reply reaches.
    expect(withReason).toContain(`— ${association.communityName}`);
    expect(withReason).not.toMatch(/Wrong unit listed\W+— Dana Ruiz/);
    const without = await text(<E.EsignUpdateEmail {...base} kind="canceled" audience="signer" contact={contact} />);
    expect(without).not.toContain(`— ${association.communityName}`);
    // A decline reason still never reaches a signer.
    const declined = await text(
      <E.EsignUpdateEmail {...base} kind="declined" audience="signer" reason="Wrong unit listed" />,
    );
    expect(declined).not.toContain('Wrong unit listed');
  });

  it('finalize_failed and invitation_failed tell the sender what to do', async () => {
    const f = await text(<E.EsignUpdateEmail {...base} kind="finalize_failed" audience="sender" actionUrl="https://x.test/o" />);
    expect(f).toContain('signatures are saved, but the signed PDF could not be created');
    expect(f).toContain('Finish the document');
    expect(f).toContain('If \u201cFinish the document\u201d is not shown yet, check again in two minutes.');
    const i = await text(<E.EsignUpdateEmail {...base} kind="invitation_failed" audience="sender" actorName="Priya Raman" actionUrl="https://x.test/o" />);
    expect(i).toContain('Priya Raman may not have received their link');
    expect(i).not.toContain('We could not email');
    expect(i).toContain('Open the request to copy the link or send a reminder');
  });

  it('renders user text as text and lets long words wrap', async () => {
    const html = await render(
      <E.EsignUpdateEmail {...base} documentName={'<script>x</script>' + 'W'.repeat(80)} kind="declined" audience="sender" actorName="<b>Bad</b>" reason="<img src=x>" actionUrl="https://x.test/o" />,
    );
    expect(html).not.toContain('<script>x');
    expect(html).not.toContain('<img src=x>');
    expect(html).not.toContain('<b>Bad');
    expect(html).toContain('overflow-wrap:anywhere');
  });
});

describe('invitation and reminder expiry', () => {
  it('says only that the request expires, and the reminder names its sender', async () => {
    const r = await text(<E.EsignReminderEmail {...base} signerName="M" signingUrl="https://x.test/s" reminderNumber={1} expiresAt="October 3, 2026" senderName="Dana Ruiz" />);
    expect(r).toContain('This signing request expires on October 3, 2026.');
    expect(r).not.toContain('avoid delays');
    expect(r).toContain('Dana Ruiz from Sunset Palms HOA');
  });
});

describe('who an invitation or reminder says it is from', () => {
  const invite = { ...base, signerName: 'M', signingUrl: 'https://x.test/s' };

  it('names the person and the association when the sender is a person', async () => {
    const t = await text(<E.EsignInvitationEmail {...invite} senderName="Dana Ruiz" messageBody="Please sign" />);
    expect(t).toContain('Dana Ruiz from Sunset Palms HOA has asked you to sign');
    expect(t).toContain('— Dana Ruiz');
  });

  it('never reads "Sunset Palms HOA from Sunset Palms HOA" when the association is the sender', async () => {
    const t = await text(<E.EsignInvitationEmail {...invite} senderName="Sunset Palms HOA" messageBody="Please sign" />);
    expect(t).toContain('Sunset Palms HOA has asked you to sign');
    expect(t).not.toContain('Sunset Palms HOA from Sunset Palms HOA');
  });

  it('the reminder reads the same way', async () => {
    const t = await text(<E.EsignReminderEmail {...invite} reminderNumber={1} senderName="Sunset Palms HOA" />);
    expect(t).not.toContain('Sunset Palms HOA from Sunset Palms HOA');
    expect(t).toContain('Sunset Palms HOA is still waiting for your signature');
  });
});
