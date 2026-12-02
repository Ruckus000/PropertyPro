'use client';

import { useMemo, useState } from 'react';
import type { ColumnDef } from '@/components/shared/data-table-types';
import { format, parseISO } from 'date-fns';
import { failureMessage } from '@/lib/api/failure-message';
import { toast } from 'sonner';
import { PageAsOf, useReadAt } from '@/components/layout/page-as-of';
import { Section, SectionError } from '@propertypro/ui/components/shared/section';
import {
  useDeleteDeniedVisitor,
  useDeniedVisitors,
  useUpdateDeniedVisitor,
  type DeniedVisitorListItem,
} from '@/hooks/use-denied-visitors';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/shared/data-table';
import { DeniedVisitorForm } from './DeniedVisitorForm';

interface DeniedVisitorsTabProps {
  communityId: number;
}

function formatDate(value: string): string {
  try {
    return format(parseISO(value), 'MMM d, yyyy');
  } catch {
    return value;
  }
}

function formatUserId(value: string | null): string {
  if (!value) return '\u2014';
  return `${value.slice(0, 8)}...`;
}

function toastError(fallback: string) {
  return (error: unknown) => toast.error(failureMessage(error, fallback));
}

export function DeniedVisitorsTab({ communityId }: DeniedVisitorsTabProps) {
  const { data, dataUpdatedAt, isLoading, isError, refetch } = useDeniedVisitors(communityId);
  // Conservative: with cached rows an error keeps them on screen, but the read is then in doubt.
  const readAt = useReadAt({ data, dataUpdatedAt, isError });
  const updateDeniedVisitor = useUpdateDeniedVisitor(communityId);
  const deleteDeniedVisitor = useDeleteDeniedVisitor(communityId);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DeniedVisitorListItem | null>(null);

  const columns = useMemo<ColumnDef<DeniedVisitorListItem, unknown>[]>(() => [
    {
      accessorKey: 'fullName',
      header: 'Full Name',
      cell: ({ row }) => <span className="font-medium">{row.original.fullName}</span>,
    },
    {
      accessorKey: 'reason',
      header: 'Reason',
      cell: ({ row }) => (
        <span className="text-sm text-content-secondary">{row.original.reason}</span>
      ),
    },
    {
      accessorKey: 'vehiclePlate',
      header: 'Vehicle Plate',
      cell: ({ row }) => row.original.vehiclePlate ?? '\u2014',
    },
    {
      accessorKey: 'deniedByUserId',
      header: 'Added By',
      cell: ({ row }) => formatUserId(row.original.deniedByUserId),
    },
    {
      accessorKey: 'createdAt',
      header: 'Date Added',
      cell: ({ row }) => formatDate(row.original.createdAt),
    },
    {
      accessorKey: 'isActive',
      header: 'Status',
      cell: ({ row }) => (
        <Badge variant="outline" className={row.original.isActive ? 'border-status-success text-status-success' : ''}>
          {row.original.isActive ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditing(row.original);
              setFormOpen(true);
            }}
          >
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              // The promise, not mutate()'s onError: acting on a second row
              // before the first answers would drop the first row's onError.
              updateDeniedVisitor
                .mutateAsync({
                  deniedId: row.original.id,
                  isActive: !row.original.isActive,
                })
                .catch(
                  toastError(`We couldn't update ${row.original.fullName}. Please try again.`),
                )
            }
          >
            {row.original.isActive ? 'Deactivate' : 'Reactivate'}
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="text-status-danger hover:text-status-danger"
              >
                Delete
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete denied-entry record?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will remove {row.original.fullName} from the denied list.
                  They will no longer be flagged during check-in.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() =>
                    deleteDeniedVisitor
                      .mutateAsync(row.original.id)
                      .catch(
                        toastError(
                          `We couldn't remove ${row.original.fullName} from the denied list. Please try again.`,
                        ),
                      )
                  }
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      ),
    },
  ], [deleteDeniedVisitor, updateDeniedVisitor]);

  return (
    <div className="space-y-4">
      <PageAsOf at={readAt} />
      <div className="flex items-center justify-end">
        <Button
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
        >
          Add to Denied List
        </Button>
      </div>

      {/* A failed read also leaves no rows. At a gate, "nobody is denied" is a claim
          only a successful read may make. */}
      {isError && (data ?? []).length === 0 ? (
        <Section>
          <SectionError
            message="We couldn't load the denied list, so don't treat it as empty. Please try again."
            onRetry={() => void refetch()}
          />
        </Section>
      ) : (
        <DataTable
          columns={columns}
          data={data ?? []}
          isLoading={isLoading}
          emptyMessage="No denied-entry records yet."
        />
      )}

      <DeniedVisitorForm
        communityId={communityId}
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editing}
      />
    </div>
  );
}
