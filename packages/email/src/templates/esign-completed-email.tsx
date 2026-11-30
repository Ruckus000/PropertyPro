import { EmailLayout } from '../components/email-layout';
import { ActionRow, CategoryMark, DataRows, FinePrint, Headline, Paragraph, Strong } from '../components/email-blocks';
import type { BaseEmailProps } from '../types';
import { EsignContactLine, Wrap, type EsignContact } from './esign-invitation-email';

export interface EsignCompletedEmailProps extends BaseEmailProps {
  recipientName: string;
  documentName: string;
  completedAt: string;
  signerCount: number;
  /** `sender` opens the request; `signer` downloads their own copy. */
  audience: 'sender' | 'signer';
  /** Where the button goes: the request for the sender, the signer's own link for a signer. */
  actionUrl: string;
  /** Already-formatted date the signer's download link stops working. Signer audience only. */
  copyAvailableUntil?: string;
  /** Who a reply reaches. */
  contact?: EsignContact;
}

/**
 * Layout A5 · E-sign completed — the invitation's frame in its finished
 * state: a green "Completed" chip. The sender is sent to the request; a signer
 * gets a button to their own copy and the date it stops being available.
 *
 * Called as a plain function by esign-service, so it must stay hook-free.
 */
export function EsignCompletedEmail({
  branding,
  previewText,
  recipientName,
  documentName,
  completedAt,
  signerCount,
  audience,
  actionUrl,
  copyAvailableUntil,
  contact,
}: EsignCompletedEmailProps) {
  const signerLabel = signerCount === 1 ? '1 signer' : `${signerCount} signers`;
  const forSigner = audience === 'signer';

  return (
    <EmailLayout
      branding={branding}
      tone="green"
      previewText={previewText ?? `Everyone has signed "${documentName}"`}
      mastheadContext="Signature request"
      mastheadChip={{ label: 'Completed', tone: 'green' }}
    >
      <CategoryMark icon="pen-violet" label="Signing complete" tone="violet" />
      <Headline
        lede={
          <>
            Hi <Wrap>{recipientName}</Wrap> — everyone has signed <Strong><Wrap>{documentName}</Wrap></Strong>.
          </>
        }
      >
        Everyone has signed
      </Headline>
      <DataRows
        variant="panel"
        rows={[
          { label: 'Document', value: documentName },
          { label: 'Signers', value: signerLabel },
          { label: 'Completed', value: completedAt, tone: 'green' },
        ]}
      />
      <ActionRow href={actionUrl} label={forSigner ? 'Download your copy' : 'Open the request'} variant="violet" />
      {forSigner && copyAvailableUntil && (
        <Paragraph size={15}>This link works until {copyAvailableUntil}. Save the file somewhere safe.</Paragraph>
      )}
      <EsignContactLine contact={contact} />
      <FinePrint>This email was sent for {branding.communityName}.</FinePrint>
    </EmailLayout>
  );
}

export default EsignCompletedEmail;
