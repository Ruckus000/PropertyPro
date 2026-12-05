'use client';

/**
 * Step 2 — who signs.
 *
 * The same step in both modes, asking the question each one can actually
 * answer. A send names people: this request goes to Alice and Bob. A template
 * names roles: whoever the owner turns out to be, and whoever witnesses. The
 * mode's own settings ride along here rather than getting a step of their own,
 * because neither set is large enough to stop for.
 */

import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import {
  ESIGN_TEMPLATE_TYPES,
  type EsignSigningOrder,
  type EsignTemplateType,
} from '@propertypro/shared';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ESIGN_FIELD_COLORS } from '@/components/esign/esign-field-colors';
import {
  MAX_RECIPIENTS,
  type BuilderRecipient,
  type BuilderState,
} from '@/lib/esign/builder-state';
import { signerRoleLabel } from '@/lib/esign/signer-role';

const TYPE_LABELS: Record<EsignTemplateType, string> = {
  proxy: 'Proxy',
  consent: 'Consent',
  lease_addendum: 'Lease addendum',
  maintenance_auth: 'Maintenance authorisation',
  violation_ack: 'Violation acknowledgment',
  assessment_agreement: 'Assessment agreement',
  custom: 'Custom',
};

/** What the author calls a row, for the buttons that act on it. */
function recipientName(r: BuilderRecipient, index: number, isTemplate: boolean): string {
  const name = isTemplate ? signerRoleLabel(r.role) : r.name.trim() || r.email.trim();
  return name || `recipient ${index + 1}`;
}

/** A yes-or-no about how the request goes out, with what each answer means. */
function DeliveryChoice({
  id,
  label,
  help,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  help: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start gap-3">
      <Checkbox
        id={id}
        className="mt-0.5"
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
        aria-describedby={`${id}-help`}
      />
      <div className="space-y-1">
        <Label htmlFor={id} className="leading-5">
          {label}
        </Label>
        <p id={`${id}-help`} className="text-sm text-content-secondary">
          {help}
        </p>
      </div>
    </div>
  );
}

export interface StepRecipientsProps {
  state: BuilderState;
  onChange: (next: BuilderState) => void;
  onAdd: () => void;
  onRemove: (recipientId: string) => void;
  onMove: (recipientId: string, direction: 'up' | 'down') => void;
  /**
   * A role is how a template's fields find a person, so it is shown when the
   * roles came from a template and when building one. A one-off send has no use
   * for the word: the person's name is what the author knows them by.
   */
  showRole: boolean;
  onUpdate: (recipientId: string, patch: Partial<Omit<BuilderRecipient, 'id'>>) => void;
}

export function StepRecipients({
  state,
  onChange,
  onAdd,
  onRemove,
  onMove,
  showRole,
  onUpdate,
}: StepRecipientsProps) {
  const isTemplate = state.mode === 'template';

  return (
    <div className="space-y-6">
      {isTemplate && (
        <section className="space-y-4 rounded-lg border border-edge-subtle bg-surface-card p-6">
          <h2 className="text-base font-semibold text-content">About this template</h2>

          <div className="space-y-1">
            <Label htmlFor="builder-template-name">
              Name <span className="text-status-danger">*</span>
            </Label>
            <Input
              id="builder-template-name"
              value={state.templateName}
              placeholder="Limited proxy"
              onChange={(e) => onChange({ ...state, templateName: e.target.value })}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="builder-template-type">Type</Label>
              <Select
                value={state.templateType}
                onValueChange={(v) => onChange({ ...state, templateType: v as EsignTemplateType })}
              >
                <SelectTrigger id="builder-template-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ESIGN_TEMPLATE_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="builder-template-description">Description</Label>
              <Input
                id="builder-template-description"
                value={state.templateDescription}
                placeholder="When to use it"
                onChange={(e) => onChange({ ...state, templateDescription: e.target.value })}
              />
            </div>
          </div>
        </section>
      )}

      <section className="space-y-4 rounded-lg border border-edge-subtle bg-surface-card p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-content">
            {isTemplate ? 'Signer roles' : 'Recipients'}
          </h2>
          <span className="text-xs text-content-tertiary tabular-nums">
            {state.recipients.length} of {MAX_RECIPIENTS}
          </span>
        </div>

        <p className="text-sm text-content-secondary">
          {isTemplate
            ? 'Name the parts people play. Whoever is sent this template is matched to one of them.'
            : 'Each person gets their own link, and only the fields you give them.'}
        </p>

        <ul className="space-y-3">
          {state.recipients.map((recipient, index) => (
            <li
              key={recipient.id}
              className="rounded-md border border-edge-subtle bg-surface-page p-4"
            >
              <div className="mb-3 flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="size-3 shrink-0 rounded-full"
                  style={{
                    backgroundColor:
                      ESIGN_FIELD_COLORS[index % ESIGN_FIELD_COLORS.length] as string,
                  }}
                />
                <span className="text-sm font-medium text-content">
                  {isTemplate
                    ? signerRoleLabel(recipient.role) || `Role ${index + 1}`
                    : recipient.name.trim() || `Recipient ${index + 1}`}
                </span>
                <div className="ml-auto flex items-center gap-1">
                  {state.recipients.length > 1 && (
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onMove(recipient.id, 'up')}
                        disabled={index === 0}
                        aria-label={`Move ${recipientName(recipient, index, isTemplate)} up`}
                      >
                        <ChevronUp className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onMove(recipient.id, 'down')}
                        disabled={index === state.recipients.length - 1}
                        aria-label={`Move ${recipientName(recipient, index, isTemplate)} down`}
                      >
                        <ChevronDown className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onRemove(recipient.id)}
                        aria-label={`Remove ${recipientName(recipient, index, isTemplate)}`}
                        className="hover:text-status-danger"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </>
                  )}
                </div>
              </div>

              <div className={cn('grid gap-3', isTemplate ? '' : showRole ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
                {!isTemplate && (
                  <>
                    <div className="space-y-1">
                      <Label htmlFor={`recipient-name-${recipient.id}`}>
                        Name <span className="text-status-danger">*</span>
                      </Label>
                      <Input
                        id={`recipient-name-${recipient.id}`}
                        value={recipient.name}
                        placeholder="Alice Alvarez"
                        onChange={(e) => onUpdate(recipient.id, { name: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`recipient-email-${recipient.id}`}>
                        Email <span className="text-status-danger">*</span>
                      </Label>
                      <Input
                        id={`recipient-email-${recipient.id}`}
                        type="email"
                        value={recipient.email}
                        placeholder="alice@example.com"
                        onChange={(e) => onUpdate(recipient.id, { email: e.target.value })}
                      />
                    </div>
                  </>
                )}

                {showRole && (
                  <div className="space-y-1">
                    <Label htmlFor={`recipient-role-${recipient.id}`}>
                      Role <span className="text-status-danger">*</span>
                    </Label>
                    <Input
                      id={`recipient-role-${recipient.id}`}
                      value={recipient.role}
                      placeholder="owner"
                      onChange={(e) => onUpdate(recipient.id, { role: e.target.value })}
                    />
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>

        {state.recipients.length < MAX_RECIPIENTS && (
          <Button type="button" variant="outline" onClick={onAdd}>
            <Plus className="size-4" aria-hidden="true" />
            {isTemplate ? 'Add Role' : 'Add Recipient'}
          </Button>
        )}
      </section>

      {!isTemplate && (
        <section className="space-y-4 rounded-lg border border-edge-subtle bg-surface-card p-6">
          <h2 className="text-base font-semibold text-content">How it goes out</h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="builder-signing-order">Order</Label>
              <Select
                value={state.signingOrder}
                onValueChange={(v) => onChange({ ...state, signingOrder: v as EsignSigningOrder })}
              >
                <SelectTrigger id="builder-signing-order">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="parallel">Everyone at once</SelectItem>
                  <SelectItem value="sequential">One after another, in order</SelectItem>
                </SelectContent>
              </Select>
              {state.signingOrder === 'sequential' && state.sendEmail && (
                <p className="mt-1 text-sm text-content-secondary">
                  Each person is emailed when it is their turn.
                </p>
              )}
            </div>

            <div className="space-y-1">
              <Label htmlFor="builder-expiry">Expires after</Label>
              <Select
                value={String(state.expiryDays)}
                onValueChange={(v) => onChange({ ...state, expiryDays: Number(v) })}
              >
                <SelectTrigger id="builder-expiry">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7">7 days</SelectItem>
                  <SelectItem value="14">14 days</SelectItem>
                  <SelectItem value="30">30 days</SelectItem>
                  <SelectItem value="0">Does not expire</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="builder-subject">Email subject</Label>
            <Input
              id="builder-subject"
              value={state.messageSubject}
              placeholder="Leave blank to use the document name"
              onChange={(e) => onChange({ ...state, messageSubject: e.target.value })}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="builder-message">Message</Label>
            <Textarea
              id="builder-message"
              rows={3}
              value={state.messageBody}
              placeholder="Anything the signers should know first"
              onChange={(e) => onChange({ ...state, messageBody: e.target.value })}
            />
          </div>

          <DeliveryChoice
            id="builder-send-email"
            label="Email each recipient their link"
            help={
              state.sendEmail
                ? 'Clear this box to copy the links yourself from the request.'
                : 'No signer will be emailed about this request unless you send a reminder. Copy the links from the request to share them.'
            }
            checked={state.sendEmail}
            onChange={(sendEmail) => onChange({ ...state, sendEmail })}
          />
          <DeliveryChoice
            id="builder-require-code"
            label="Ask each signer for a code we email them"
            help={`A link alone will not open the document. Each person enters a code sent to their own email address. You can turn this off, or let one person through, later.${
              state.sendEmail ? '' : ' Codes are still emailed when a signer asks for one.'
            }`}
            checked={state.requireCode}
            onChange={(requireCode) => onChange({ ...state, requireCode })}
          />
        </section>
      )}
    </div>
  );
}
