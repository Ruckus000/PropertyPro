import { EmailLayout } from '../components/email-layout';
import { CategoryMark, CodeBlock, FinePrint, Headline, Strong } from '../components/email-blocks';
import type { BaseEmailProps } from '../types';
import { Wrap } from './esign-invitation-email';

export interface EsignCodeEmailProps extends BaseEmailProps {
  signerName: string;
  documentName: string;
  code: string;
  /** How long the code works. */
  minutes: number;
}

/**
 * Layout A5 · E-sign code. Carries no link and no button: someone who did not
 * ask for a code must have nothing here to press. The preview text leaves the
 * code out, because it shows on a locked phone.
 *
 * Called as a plain function by esign-service, so it must stay hook-free.
 */
export function EsignCodeEmail({ branding, previewText, signerName, documentName, code, minutes }: EsignCodeEmailProps) {
  return (
    <EmailLayout
      branding={branding}
      tone="violet"
      previewText={previewText ?? `Your code to open "${documentName}"`}
      mastheadContext="Signature request"
    >
      <CategoryMark icon="pen-violet" label="Signing code" tone="violet" />
      <Headline
        lede={
          <>
            Hi <Wrap>{signerName}</Wrap> — enter this code on the signing page to open{' '}
            <Strong><Wrap>{documentName}</Wrap></Strong> from {branding.communityName}.
          </>
        }
      >
        Your signing code
      </Headline>
      <CodeBlock code={code} caption={<>Works for {minutes} minutes, for you only.</>} />
      <FinePrint>
        Never give this code to anyone, including {branding.communityName}: whoever has it can sign as you. If you did
        not ask for it, you can ignore this email. Nothing is signed without it.
      </FinePrint>
    </EmailLayout>
  );
}

export default EsignCodeEmail;
