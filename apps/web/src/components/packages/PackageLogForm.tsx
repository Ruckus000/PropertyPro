'use client';

import { useState } from 'react';
import { useCreatePackage } from '@/hooks/use-packages';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

interface PackageLogFormProps {
  communityId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const CARRIER_OPTIONS = ['UPS', 'FedEx', 'USPS', 'Amazon', 'DHL', 'Other'] as const;

export function PackageLogForm({
  communityId,
  open,
  onOpenChange,
}: PackageLogFormProps) {
  const createPackage = useCreatePackage(communityId);

  const [unitNumber, setUnitNumber] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [carrier, setCarrier] = useState('');
  // Typed separately from the choice: sharing one value made the first letter
  // replace "Other", which unmounted the box and saved that letter.
  const [otherCarrier, setOtherCarrier] = useState('');
  const [carrierProblem, setCarrierProblem] = useState<string | null>(null);
  const [trackingNumber, setTrackingNumber] = useState('');
  const [notes, setNotes] = useState('');

  function resetForm() {
    setUnitNumber('');
    setRecipientName('');
    setCarrier('');
    setOtherCarrier('');
    setCarrierProblem(null);
    setTrackingNumber('');
    setNotes('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const trimmedUnitNumber = unitNumber.trim();
    if (!trimmedUnitNumber) return;
    if (!recipientName.trim()) return;
    const carrierName = carrier === 'Other' ? otherCarrier.trim() : carrier;
    if (!carrierName) {
      setCarrierProblem(
        carrier === 'Other' ? "Enter the carrier's name." : 'Choose a carrier.',
      );
      return;
    }

    try {
      await createPackage.mutateAsync({
        unitNumber: trimmedUnitNumber,
        recipientName: recipientName.trim(),
        carrier: carrierName,
        trackingNumber: trackingNumber.trim() || null,
        notes: notes.trim() || null,
      });
    } catch {
      return;
    }

    resetForm();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md" resizable>
        <DialogHeader>
          <DialogTitle>Log Package</DialogTitle>
          <DialogDescription>
            Record a new package received at the front desk.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="pkg-unit">Unit</Label>
            <Input
              id="pkg-unit"
              type="text"
              autoComplete="off"
              placeholder="e.g. 4B or 101"
              value={unitNumber}
              onChange={(e) => setUnitNumber(e.target.value)}
              required
            />
            {createPackage.isError && (
              <p
                className="text-xs"
                role="alert"
                style={{ color: 'var(--status-danger)' }}
              >
                {createPackage.error instanceof Error
                  ? createPackage.error.message
                  : 'Failed to log package. Please try again.'}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="pkg-recipient">Recipient Name</Label>
            <Input
              id="pkg-recipient"
              placeholder="Jane Smith"
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              required
            />
          </div>

          <div className="space-y-2">
            <p id="pkg-carrier-label" className="text-sm font-medium leading-none">
              Carrier
            </p>
            <div
              role="group"
              aria-labelledby="pkg-carrier-label"
              aria-describedby={carrierProblem ? 'pkg-carrier-error' : undefined}
              className="flex flex-wrap gap-2"
            >
              {CARRIER_OPTIONS.map((opt) => (
                <Button
                  key={opt}
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn(
                    // Solid subtle token, not `bg-primary` with a slash-opacity
                    // modifier: `primary` is a bare var() with no alpha channel,
                    // so the modifier emitted no CSS and the selected carrier
                    // had no fill at all.
                    carrier === opt &&
                      'border-primary bg-interactive-subtle text-primary',
                  )}
                  aria-pressed={carrier === opt}
                  onClick={() => {
                    setCarrier(opt);
                    setCarrierProblem(null);
                  }}
                >
                  {opt}
                </Button>
              ))}
            </div>
            {carrier === 'Other' && (
              <Input
                aria-label="Carrier name"
                aria-invalid={carrierProblem ? true : undefined}
                aria-describedby={carrierProblem ? 'pkg-carrier-error' : undefined}
                placeholder="Enter carrier name"
                value={otherCarrier}
                onChange={(e) => {
                  setOtherCarrier(e.target.value);
                  setCarrierProblem(null);
                }}
                className="mt-2"
              />
            )}
            {carrierProblem ? (
              <p id="pkg-carrier-error" role="alert" className="text-sm text-status-danger">
                {carrierProblem}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="pkg-tracking">
              Tracking #{' '}
              <span className="text-content-secondary text-xs">(optional)</span>
            </Label>
            <Input
              id="pkg-tracking"
              placeholder="1Z999AA10123456784"
              value={trackingNumber}
              onChange={(e) => setTrackingNumber(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="pkg-notes">Notes</Label>
            <Textarea
              id="pkg-notes"
              placeholder="Optional notes..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createPackage.isPending}>
              {createPackage.isPending ? 'Logging...' : 'Log Package'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
