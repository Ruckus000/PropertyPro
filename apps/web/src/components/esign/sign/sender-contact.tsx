import { mailtoHref, usableAddress } from '@/lib/esign/sender-contact';

/** ": pat@example.com." as a mailto link when the address is usable; a bare period when it is not. Nothing is invented. */
export function AddressTail({
  email,
  documentName,
}: {
  email: string | null | undefined;
  documentName: string;
}) {
  const address = usableAddress(email);
  if (!address) return <>.</>;
  return (
    <>
      :{' '}
      <a
        href={mailtoHref(address, `Question about ${documentName}`)}
        className="text-content-link underline"
      >
        {address}
      </a>
      .
    </>
  );
}

/** "Contact Pat at Sunset Condos if you have questions", with the address linked when one exists. */
export function SenderContact({
  senderName,
  senderEmail,
  association,
  documentName,
}: {
  senderName: string | undefined;
  senderEmail: string | null | undefined;
  association: string | undefined;
  documentName: string;
}) {
  return (
    <>
      Contact {senderName ?? 'the sender'}
      {association ? ` at ${association}` : ''} if you have questions
      <AddressTail email={senderEmail} documentName={documentName} />
    </>
  );
}
