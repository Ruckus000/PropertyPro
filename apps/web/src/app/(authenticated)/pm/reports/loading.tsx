import { Skeleton } from '@/components/ui/skeleton';

export default function PmReportsLoading() {
  return (
    <section aria-busy="true" aria-label="Loading reports" role="status" className="flex flex-col gap-5">
      <div className="space-y-2 border-b border-edge-strong pb-4">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-4 w-full max-w-2xl" />
      </div>

      <div className="flex flex-wrap gap-3 border-b border-edge-strong pb-2">
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-8 w-24" />
      </div>

      <div className="grid grid-cols-3 gap-x-6 border-b-4 border-double border-edge-strong pb-4">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>

      <Skeleton className="h-80 w-full" />
    </section>
  );
}
