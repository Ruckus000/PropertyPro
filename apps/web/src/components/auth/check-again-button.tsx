'use client';

import { Button } from '@/components/ui/button';

/** Re-runs the verification check by reloading the page, as "Refresh this page" asked the person to. */
export function CheckAgainButton() {
  return (
    <Button type="button" className="w-full md:w-full" onClick={() => window.location.reload()}>
      Check again
    </Button>
  );
}
