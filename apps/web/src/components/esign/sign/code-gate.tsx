'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { ESIGN_CODE_MINUTES, ESIGN_CODE_RESEND_SECONDS } from '@propertypro/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiRequestError } from '@/lib/api/request-json';
import { failureMessage } from '@/lib/api/failure-message';
import {
  useEnterSigningCode,
  useSendSigningCode,
  type SigningAccess,
} from '@/hooks/use-esign-signing';
import { SigningShell, StateCard } from './state-card';
import { SenderContact } from './sender-contact';

const SEND_FAILED = 'We could not send a code. Check your connection and try again.';
const ENTER_FAILED = 'We could not check that code. Check your connection and try again.';

/**
 * The page a signer sees when an emailed code stands between the link and the
 * document. Until the code is entered the server hides who the signer is and
 * what the document is, so this screen never says either.
 *
 * Nothing is emailed by opening the page: the first step is a button. The code
 * lives only in the input; it is never put in a URL, storage or a log.
 */
export function CodeGate({
  submissionExternalId,
  slug,
  access,
  association,
  senderName,
  senderEmail,
  signed,
  interrupted = false,
  onUnlocked,
}: {
  submissionExternalId: string;
  slug: string;
  access: SigningAccess;
  association: string | undefined;
  senderName: string | undefined;
  senderEmail: string | null | undefined;
  /** The signer was filling in the page when a code was asked for. */
  interrupted?: boolean;
  /** This signer already signed; the code opens their copy, not the document. */
  signed: boolean;
  /** The code was accepted. The page refetches; a sentence comes back when that did not open it. */
  onUnlocked: () => Promise<string | null>;
}) {
  const send = useSendSigningCode(submissionExternalId, slug);
  const enter = useEnterSigningCode(submissionExternalId, slug);
  const [sent, setSent] = useState(access.codeOut);
  const [sentTo, setSentTo] = useState(access.sentTo);
  const [secondsLeft, setSecondsLeft] = useState(access.resendIn);
  const [lockedOut, setLockedOut] = useState(access.lockedOut);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);

  // Whole seconds, and the button's name never changes, so a screen reader is
  // not interrupted every second.
  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [secondsLeft > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (access.lockedOut) setLockedOut(true);
  }, [access.lockedOut]);

  const address = sentTo ?? 'your email address';
  const waiting = secondsLeft > 0;

  const handleSend = async () => {
    if (send.isPending || (sent && waiting)) return;
    setProblem(null);
    try {
      const result = await send.mutateAsync();
      if (result.sentTo) setSentTo(result.sentTo);
      setResent(sent);
      setSent(true);
      setSecondsLeft(ESIGN_CODE_RESEND_SECONDS);
      // The first send reveals the form; the signer's next move is typing.
      requestAnimationFrame(() => inputRef.current?.focus());
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'ESIGN_CODE_LOCKED') {
        setLockedOut(true);
        return;
      }
      setProblem(failureMessage(error, SEND_FAILED));
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (enter.isPending) return;
    const typed = code.trim();
    if (!typed) {
      setProblem('Enter the 6 digits from the email.');
      inputRef.current?.focus();
      return;
    }
    setProblem(null);
    try {
      await enter.mutateAsync(typed);
    } catch (error) {
      const refusal = error instanceof ApiRequestError ? error.code : undefined;
      if (refusal === 'ESIGN_CODE_LOCKED') {
        setLockedOut(true);
        return;
      }
      setProblem(failureMessage(error, ENTER_FAILED));
      if (refusal === 'ESIGN_CODE_DEAD') {
        // That code can no longer work; the way forward is a new one, once the
        // wait for it is over.
        setCode('');
        (waiting ? inputRef : sendRef).current?.focus();
      } else {
        inputRef.current?.focus();
        inputRef.current?.select();
      }
      return;
    }
    setProblem(await onUnlocked());
  };

  const title = signed ? 'You have already signed this document' : "Confirm it's you";
  const icon = <Lock className="h-12 w-12 text-interactive" aria-hidden="true" />;

  const contact = (
    <SenderContact
      senderName={senderName}
      senderEmail={senderEmail}
      association={association}
      documentName="this document"
    />
  );
  const kept = interrupted ? ' Your answers are kept.' : '';
  if (lockedOut) {
    return (
      <SigningShell>
        <StateCard
          icon={icon}
          title={title}
          description={`Too many tries, so this link is locked. Ask ${senderName ?? 'the sender'} to send you a new code, then reload this page.${kept}`}
          detail={contact}
        />
      </SigningShell>
    );
  }

  const asks = association ? `${association} asks` : 'The sender asks';
  const description = signed
    ? `Enter a code to download your signed copy. ${asks} for a code first. We email it to ${address}.`
    : `${asks} for a code before you can open this document. We email it to ${address}.${kept}`;

  return (
    <SigningShell>
      <StateCard
        icon={icon}
        title={title}
        description={description}
        detail={contact}
        extra={
          <div className="mt-6 space-y-3 text-left">
            {sent ? (
              <>
                <form onSubmit={handleSubmit} className="space-y-3" noValidate>
                  <div className="space-y-1">
                    <label htmlFor="signing-code" className="text-sm font-medium text-content">
                      6-digit code
                    </label>
                    <Input
                      ref={inputRef}
                      id="signing-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={16}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      aria-invalid={problem ? true : undefined}
                      aria-describedby={problem ? 'signing-code-problem signing-code-help' : 'signing-code-help'}
                      className="text-base"
                    />
                  </div>
                  <p id="signing-code-help" role="status" className="text-sm text-content-secondary">
                    We sent a {resent ? 'new code' : 'code'} to {address}. It works for {ESIGN_CODE_MINUTES} minutes. Check
                    your spam folder if it is not there.
                  </p>
                  {problem && (
                    <p id="signing-code-problem" role="alert" className="text-sm text-status-danger">
                      {problem}
                    </p>
                  )}
                  <div className="flex flex-col gap-2 sm:flex-row-reverse">
                    <Button type="submit" className="sm:flex-1" loading={enter.isPending}>
                      Continue
                    </Button>
                    {/* aria-disabled, not disabled: it can still take focus after a dead code. */}
                    <Button
                      ref={sendRef}
                      type="button"
                      variant="outline"
                      aria-disabled={waiting || send.isPending}
                      aria-describedby={waiting ? 'signing-code-wait' : undefined}
                      className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                      onClick={() => void handleSend()}
                    >
                      Send a New Code
                      {waiting && <span aria-hidden="true">({secondsLeft}s)</span>}
                    </Button>
                  </div>
                  {waiting && (
                    <p id="signing-code-wait" className="text-sm text-content-secondary">
                      You can ask for another code within a minute.
                    </p>
                  )}
                </form>
              </>
            ) : (
              <>
                {problem && (
                  <p role="alert" className="text-sm text-status-danger">
                    {problem}
                  </p>
                )}
                <div className="flex justify-center">
                  <Button ref={sendRef} type="button" loading={send.isPending} onClick={() => void handleSend()}>
                    Email Me a Code
                  </Button>
                </div>
              </>
            )}
          </div>
        }
      />
    </SigningShell>
  );
}
