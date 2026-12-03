import { EmailLayout, type EmailMastheadChip } from '../components/email-layout';
import type { ReactNode } from 'react';
import { ActionRow, CategoryMark, FinePrint, Headline, Quote, Strong } from '../components/email-blocks';
import type { EmailTone } from '../components/theme';
import type { BaseEmailProps } from '../types';
import { EsignContactLine, Wrap, type EsignContact } from './esign-invitation-email';

export type EsignUpdateKind = 'declined' | 'paper' | 'canceled' | 'finalize_failed' | 'invitation_failed';

export interface EsignUpdateEmailProps extends BaseEmailProps {
  recipientName: string;
  documentName: string;
  /** Sender kinds: declined, paper, finalize_failed, invitation_failed. Signer kinds: declined, paper, canceled. */
  kind: EsignUpdateKind;
  audience: 'sender' | 'signer';
  /** Who declined, or whose invitation failed. Never shown to a signer. */
  actorName?: string;
  /** The decline or paper reason (sender only), or what the sender wrote when they canceled (signers see this one). */
  reason?: string;
  /** Where the button goes (the request, for the sender). */
  actionUrl?: string;
  /** Who a reply reaches. */
  contact?: EsignContact;
  /** For a signer kind `canceled`: this signer had already signed. */
  alreadySigned?: boolean;
}

interface Copy {
  chip: EmailMastheadChip;
  tone: EmailTone;
  mark: string;
  title: string;
}

const COPY: Record<EsignUpdateKind, Copy> = {
  declined: { chip: { label: 'Declined', tone: 'red' }, tone: 'red', mark: 'Signature declined', title: 'The request was declined' },
  paper: { chip: { label: 'Paper', tone: 'amber' }, tone: 'amber', mark: 'Signing on paper', title: 'A signer will sign on paper' },
  canceled: { chip: { label: 'Canceled', tone: 'neutral' }, tone: 'neutral', mark: 'Request canceled', title: 'The request was canceled' },
  finalize_failed: { chip: { label: 'Needs attention', tone: 'amber' }, tone: 'amber', mark: 'Signed copy not created', title: 'The signed copy could not be created' },
  invitation_failed: { chip: { label: 'Not sent', tone: 'amber' }, tone: 'amber', mark: 'Email not sent', title: 'A signer was not emailed' },
};

/**
 * Layout A5 · E-sign update — one template for the four things that happen to
 * a request after it is sent. The sender is told who and why; a signer is told
 * only that the request is closed, never who declined or what they wrote.
 *
 * Called as a plain function by esign-service, so it must stay hook-free.
 */
export function EsignUpdateEmail({
  branding,
  previewText,
  recipientName,
  documentName,
  kind,
  audience,
  actorName,
  reason,
  actionUrl,
  contact,
  alreadySigned,
}: EsignUpdateEmailProps) {
  const copy = COPY[kind];
  const forSender = audience === 'sender';
  const doc = <Strong><Wrap>{documentName}</Wrap></Strong>;

  let lede: ReactNode;
  if (kind === 'declined') {
    lede = forSender ? (
      <>
        {actorName ? <Wrap>{actorName}</Wrap> : 'A signer'} declined to sign {doc}. The request is closed and no one else
        needs to sign.
      </>
    ) : (
      <>Another signer declined to sign {doc}, so the request is closed. Nothing more is needed from you.</>
    );
  } else if (kind === 'paper') {
    lede = forSender ? (
      <>
        {actorName ? <Wrap>{actorName}</Wrap> : 'A signer'} chose to sign {doc} on paper instead. The electronic
        request is closed. Arrange a paper copy with them, and with anyone else who still needs to sign.
      </>
    ) : (
      <>
        The electronic request for {doc} is closed because another signer chose to sign on paper. Nothing more is
        needed from you here. Ask the association if it still needs your signature.
      </>
    );
  } else if (kind === 'canceled') {
    lede = alreadySigned ? (
      <>
        The request for {doc} was canceled, so your signature will not be used.
      </>
    ) : (
      <>The request for {doc} was canceled. Nothing more is needed from you.</>
    );
  } else if (kind === 'finalize_failed') {
    lede = (
      <>
        Everyone has signed {doc} and the signatures are saved, but the signed PDF could not be created. Open the
        request and choose &ldquo;Finish the document&rdquo;. If &ldquo;Finish the document&rdquo; is not shown yet,
        check again in two minutes.
      </>
    );
  } else {
    lede = (
      <>
        {actorName ? <Wrap>{actorName}</Wrap> : 'A signer'} may not have received their link to sign {doc}. Open the
        request to copy the link or send a reminder.
      </>
    );
  }

  return (
    <EmailLayout
      branding={branding}
      tone={copy.tone}
      previewText={previewText ?? `${copy.title}: "${documentName}"`}
      mastheadContext="Signature request"
      mastheadChip={copy.chip}
    >
      <CategoryMark icon="pen-violet" label={copy.mark} tone="violet" />
      <Headline lede={<>Hi <Wrap>{recipientName}</Wrap> — {lede}</>}>{copy.title}</Headline>
      {forSender && (kind === 'declined' || kind === 'paper') && reason && (
        <Quote attribution={actorName ? <>— <Wrap>{actorName}</Wrap></> : undefined}>
          <Wrap>{reason}</Wrap>
        </Quote>
      )}
      {/* Signed by the association: any manager may cancel, and `contact` may be someone standing in. */}
      {!forSender && kind === 'canceled' && reason && (
        <Quote attribution={<>— {branding.communityName}</>}>
          <Wrap>{reason}</Wrap>
        </Quote>
      )}
      {forSender && actionUrl && <ActionRow href={actionUrl} label="Open the request" variant="violet" />}
      <EsignContactLine contact={contact} />
      <FinePrint>This email was sent for {branding.communityName}.</FinePrint>
    </EmailLayout>
  );
}

export default EsignUpdateEmail;
