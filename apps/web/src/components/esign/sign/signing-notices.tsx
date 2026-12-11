'use client';

/** The margin's who-asked block, the sender's message, the electronic-signing disclosure and the restored-answers line. */

import { Button } from '@/components/ui/button';
import { ESIGN_DISCLOSURE } from '@propertypro/shared';

/** Who asked: the sender and community, then their message. A section with a heading, not a card. */
export function SigningRequester({
  senderName,
  association,
  requesterName,
  messageBody,
}: {
  senderName: string | undefined;
  association: string | undefined;
  requesterName: string | undefined;
  messageBody: string | null | undefined;
}) {
  const from = senderName
    ? `${senderName}${association ? `, ${association}` : ''}`
    : association;
  return (
    <section aria-label="Who asked" className="order-1 pb-4">
      <h2 className="text-sm font-semibold text-content">Who asked</h2>
      {from && <p className="mt-1 text-sm text-content-secondary">{from}</p>}
      {messageBody && <SenderMessage requesterName={requesterName} body={messageBody} />}
    </section>
  );
}

/** A message longer than this starts closed, so the margin keeps Finish and the fields near. */
const MESSAGE_OPEN_MAX = 300;

export function SenderMessage({
  requesterName,
  body,
}: {
  requesterName: string | undefined;
  body: string;
}) {
  return (
    <details open={body.length <= MESSAGE_OPEN_MAX} className="mt-3">
      <summary className="cursor-pointer text-sm font-medium text-content-secondary">
        {requesterName ? `Message from ${requesterName}` : 'Message from the sender'}
      </summary>
      <p className="mt-2 whitespace-pre-wrap text-sm text-content-secondary">{body}</p>
    </details>
  );
}

export function ElectronicSigningNotice({ onSignOnPaper }: { onSignOnPaper: () => void }) {
  return (
    <details open className="order-4 border-t border-edge pt-2">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-content md:min-h-0">
        About signing electronically
      </summary>
      <div className="mt-2 text-sm text-content-secondary">
        <dl className="space-y-2">
          {ESIGN_DISCLOSURE.map((item) => (
            <div key={item.heading}>
              <dt className="font-medium text-content">{item.heading}</dt>
              <dd>{item.body}</dd>
            </div>
          ))}
        </dl>
        <Button variant="outline" className="mt-3" onClick={onSignOnPaper}>
          Sign on paper instead
        </Button>
      </div>
    </details>
  );
}

export function RestoredNotice() {
  return (
    <p role="status" className="order-1 pb-4 text-sm text-content-secondary">
      We kept what you filled in.
    </p>
  );
}
