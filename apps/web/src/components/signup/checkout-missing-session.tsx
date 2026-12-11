import { AuthFrame } from '@/components/auth/auth-frame';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function CheckoutMissingSession() {
  return (
    <AuthFrame
      title={"Let's restart checkout"}
      description="We couldn't find your signup session. Return to sign up to continue — your community details can be entered again."
    >
      <a href="/signup" className={cn(buttonVariants(), 'w-full md:w-full')}>
        &larr; Back to sign up
      </a>
    </AuthFrame>
  );
}
