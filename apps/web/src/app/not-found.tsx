import Link from 'next/link';
import { BareFrame } from '@/components/shared/bare-frame';

export const dynamic = 'force-dynamic';

export default function NotFound() {
  return (
    <BareFrame name="PropertyPro" width="narrow">
      <div className="flex flex-col items-center py-12 text-center">
        <h1 className="font-display text-3xl font-medium text-content">Page not found</h1>
        <p className="mt-3 text-sm text-content-secondary">
          The page you were looking for doesn&apos;t exist or has moved.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex rounded-md bg-interactive px-4 py-2 text-sm font-medium text-content-inverse hover:bg-interactive-hover"
        >
          Return Home
        </Link>
      </div>
    </BareFrame>
  );
}
