/**
 * E-sign service: draw a starter form for one community and one resident.
 *
 * The association's name, address and kind come from the community row, never
 * from the request, so a sender cannot print another association's name on a
 * form. The resident's name, the unit and the form's details are what the
 * manager typed, checked by `checkStarterInput`. The attorney gate is applied
 * here, so the preview and the send refuse the same forms.
 */
import { communities, createScopedClient, esignEvents, esignSigners, esignSubmissions } from '@propertypro/db';
import { and, eq } from '@propertypro/db/filters';
import type { CommunityType } from '@propertypro/shared';
import { NotFoundError, UnprocessableEntityError, ValidationError } from '@/lib/api/errors';
import { RateLimitError } from '@/lib/api/errors/RateLimitError';
import { consumeKeyedRateLimit } from '@/lib/api/keyed-rate-limit';
import { starterAvailability, type StarterAvailability } from '@/lib/esign/starters/approvals';
import {
  findStarterForm,
  STARTER_WORDS,
  starterFormsForType,
  type StarterDefinition,
  type StarterDetail,
  type StarterValues,
} from '@/lib/esign/starters/definitions';
import { checkStarterInput, StarterInputError, type StarterRawInput } from '@/lib/esign/starters/input';
import { renderStarter, type StarterRender } from '@/lib/esign/starters/render';
import { starterTextCopy } from '@/lib/esign/starters/text-copy';
import { loadSigningFontBytes } from '@/lib/services/esign-pdf-service';
import type { EsignStarterRecord } from './types';

/** One starter form as a screen lists it. Plain data, safe to pass to a client component. */
export interface StarterFormSummary {
  key: string;
  code: string;
  name: string;
  summary: string;
  /** `approved` or `draft`; forms that are unavailable are not listed. */
  availability: Exclude<StarterAvailability, 'unavailable'>;
  /** The unit's label for this kind of community ("Unit", "Lot or home", "Apartment"). */
  homeLabel: string;
  details: Array<StarterDetail & { defaultValue?: string }>;
}

/** The starter forms this community can send, with what each needs. */
export function listStarterForms(communityType: CommunityType, isDemo: boolean): StarterFormSummary[] {
  const words = STARTER_WORDS[communityType];
  return starterFormsForType(communityType).flatMap((definition) => {
    const availability = starterAvailability(definition, communityType, isDemo);
    if (availability === 'unavailable') return [];
    return [
      {
        key: definition.key,
        code: definition.code,
        name: definition.name(words),
        summary: definition.summary(words),
        availability,
        homeLabel: words.Home,
        details: definition.details.map((detail) =>
          detail.kind === 'text' && detail.defaultFrom ? { ...detail, defaultValue: words[detail.defaultFrom] } : { ...detail },
        ),
      },
    ];
  });
}

export interface RenderedStarter {
  definition: StarterDefinition;
  availability: Exclude<StarterAvailability, 'unavailable'>;
  render: StarterRender;
  /** The values as typed, for the request's records and for "Send again". */
  stored: StarterRawInput;
  printed: StarterValues;
  /** The plain-text copy of the form for the request's message. */
  textCopy: string;
  communityType: CommunityType;
}

function addressLineOf(row: Record<string, unknown>): string {
  const text = (key: string) => (typeof row[key] === 'string' ? (row[key] as string).trim() : '');
  const cityLine = [text('city'), [text('state'), text('zipCode')].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [text('addressLine1'), text('addressLine2'), cityLine].filter(Boolean).join(', ');
}

/**
 * Check the values and draw the form. Refuses a form this community may not
 * send (wrong kind, or waiting for an attorney and not a demo) and any value
 * the form cannot take, naming the field.
 */
export async function renderStarterForCommunity(
  communityId: number,
  isDemo: boolean,
  key: string,
  raw: StarterRawInput,
): Promise<RenderedStarter> {
  const definition = findStarterForm(key);
  if (!definition) throw new NotFoundError('Starter form not found');

  const scoped = createScopedClient(communityId);
  const row = (await scoped.selectFrom(communities, {}, eq(communities.id, communityId)))[0] as
    | Record<string, unknown>
    | undefined;
  if (!row) throw new NotFoundError('Community not found');
  const communityType = row.communityType as CommunityType;
  const associationName = String(row.name ?? '').trim();

  const availability = starterAvailability(definition, communityType, isDemo);
  if (availability === 'unavailable') {
    throw new UnprocessableEntityError(
      definition.types.includes(communityType)
        ? "This form is waiting for an attorney's review and can't be sent yet."
        : 'This form is not offered to this kind of community.',
    );
  }

  try {
    const { stored, printed } = checkStarterInput(definition, communityType, raw);
    const render = await renderStarter(
      definition,
      { communityType, associationName, addressLine: addressLineOf(row), values: printed, draft: availability === 'draft' },
      loadSigningFontBytes(),
    );
    return {
      definition,
      availability,
      render,
      stored,
      printed,
      textCopy: starterTextCopy(definition, communityType, associationName, printed),
      communityType,
    };
  } catch (error) {
    if (error instanceof StarterInputError) {
      throw new ValidationError(error.message, {
        fields: [{ field: error.field ?? 'starter', message: error.message }],
      });
    }
    throw error;
  }
}

/** The subject a starter request gets unless the manager typed one: "Pet registration, Maria Pena, Unit 304". */
export function defaultStarterSubject(rendered: RenderedStarter): string {
  const words = STARTER_WORDS[rendered.communityType];
  return `${rendered.render.title}, ${rendered.stored.signerName}, ${words.Home} ${rendered.stored.unit}`.slice(0, 200);
}

/** Drawing a form costs a font parse; this many per person per minute is far past any real use. */
const STARTER_RENDERS_PER_MINUTE = 30;

/** Refuse a person who draws starter forms (preview or send) faster than anyone fills one in. */
export async function consumeStarterRenderBudget(userId: string): Promise<void> {
  const verdict = await consumeKeyedRateLimit(`rl:esign-starter:user:${userId}`, STARTER_RENDERS_PER_MINUTE, 60_000);
  if (!verdict.allowed) {
    throw new RateLimitError(`Too many forms drawn at once. Try again in ${verdict.retryAfter} seconds.`);
  }
}

/** The record a request's `created` event keeps of the starter form it sent, if it sent one. */
function starterRecordOf(eventData: unknown): EsignStarterRecord | null {
  if (!eventData || typeof eventData !== 'object') return null;
  const starter = (eventData as Record<string, unknown>).starter;
  if (!starter || typeof starter !== 'object') return null;
  const record = starter as Record<string, unknown>;
  if (typeof record.key !== 'string' || typeof record.unit !== 'string') return null;
  const details = record.details && typeof record.details === 'object' ? (record.details as Record<string, unknown>) : {};
  return {
    key: record.key,
    code: typeof record.code === 'string' ? record.code : '',
    communityType: typeof record.communityType === 'string' ? record.communityType : '',
    fingerprint: typeof record.fingerprint === 'string' ? record.fingerprint : '',
    draft: record.draft === true,
    unit: record.unit,
    details: Object.fromEntries(Object.entries(details).filter((entry): entry is [string, string] => typeof entry[1] === 'string')),
  };
}

/** The starter form a request in this community sent, or null (a template, an upload, or no such request). */
export async function findStarterOfRequest(communityId: number, submissionId: number): Promise<EsignStarterRecord | null> {
  const scoped = createScopedClient(communityId);
  const rows = (await scoped.selectFrom(
    esignEvents,
    { eventData: esignEvents.eventData },
    and(eq(esignEvents.submissionId, submissionId), eq(esignEvents.eventType, 'created')),
  )) as Array<{ eventData: unknown }>;
  return starterRecordOf(rows[0]?.eventData);
}

/** What "Send again" on a starter request reopens the form with. */
export interface StarterSendAgain {
  key: string;
  signerName: string;
  signerEmail: string;
  unit: string;
  details: Record<string, string>;
}

/**
 * The values a starter request in this community was sent with, to send the
 * form again. Never the old PDF: the form is drawn anew, with the words of
 * today. Null for a request that did not send a starter form.
 */
export async function findStarterSendAgain(communityId: number, submissionId: number): Promise<StarterSendAgain | null> {
  const record = await findStarterOfRequest(communityId, submissionId);
  if (!record) return null;
  const scoped = createScopedClient(communityId);
  const signer = (await scoped.selectFrom(
    esignSigners,
    { name: esignSigners.name, email: esignSigners.email },
    eq(esignSigners.submissionId, submissionId),
  ))[0] as { name: string | null; email: string | null } | undefined;
  return {
    key: record.key,
    signerName: signer?.name ?? '',
    signerEmail: signer?.email ?? '',
    unit: record.unit,
    details: record.details,
  };
}

/**
 * Whether a request in this community points at this stored form. Read before
 * taking a file back after a failed send; a failed read counts as in use, so a
 * file is never deleted on a guess.
 */
export async function isStarterDocumentInUse(communityId: number, storagePath: string): Promise<boolean> {
  try {
    const rows = await createScopedClient(communityId).selectFrom(
      esignSubmissions,
      { id: esignSubmissions.id },
      eq(esignSubmissions.sourceDocumentPath, storagePath),
    );
    return rows.length > 0;
  } catch {
    return true;
  }
}
