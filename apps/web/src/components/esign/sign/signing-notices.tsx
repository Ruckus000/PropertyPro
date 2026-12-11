import { Button } from '@/components/ui/button';
import { ESIGN_DISCLOSURE } from '@propertypro/shared';

export function SenderMessage({
  requesterName,
  body,
}: {
  requesterName: string | undefined;
  body: string;
}) {
  return (
    <details open className="mx-auto mt-4 w-full max-w-4xl px-4">
      <summary className="cursor-pointer text-sm font-medium text-content-secondary">
        {requesterName ? `Message from ${requesterName}` : 'Message from the sender'}
      </summary>
      <div className="mt-2 whitespace-pre-wrap rounded-md bg-surface-hover p-3 text-sm text-content-secondary">
        {body}
      </div>
    </details>
  );
}

export function ElectronicSigningNotice({ onSignOnPaper }: { onSignOnPaper: () => void }) {
  return (
    <details open className="mx-auto mt-4 w-full max-w-4xl px-4">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-content md:min-h-0">
        About signing electronically
      </summary>
      <div className="mt-2 rounded-md border bg-surface-card p-4 text-sm text-content-secondary">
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
    <p role="status" className="mx-auto mt-4 w-full max-w-4xl px-4 text-sm text-content-secondary">
      We kept what you filled in.
    </p>
  );
}
