/**
 * Contracts for `/api/v1/esign/sign/[submissionExternalId]/[slug]`.
 *
 * Public token-authenticated signing (no session), so `permission` is
 * omitted. Rate limiting is in middleware (`ESIGN_SIGN_PATH_PREFIX`).
 *
 * GET: params-only; response `z.unknown()` (Date fields on submission, presigned
 * URL assembly in handler).
 *
 * POST: params + body `z.union([decline, submit])` with decline branch first
 * (matches pre-migration `declineSchema.safeParse` before submit schema).
 */
import { defineRoute, z } from '@propertypro/api-contract';

const signParamsSchema = z.object({
  submissionExternalId: z.string().min(1),
  slug: z.string().min(1),
});

const signedFieldSchema = z.object({
  fieldId: z.string(),
  type: z.enum(['signature', 'initials', 'date', 'date_entry', 'text', 'checkbox']),
  // Signature and initials arrive as PNG data URLs; the service enforces the
  // exact limit and format with a sentence the signer can act on.
  value: z.string().max(400_000),
  signedAt: z.string().datetime(),
});

const submitSignatureBodySchema = z.object({
  // May be empty: a layout whose fields are all optional is submitted with
  // nothing but consent, and the service checks every required field.
  signedValues: z.record(z.string(), signedFieldSchema),
  consentGiven: z.literal(true),
  // Optional on the wire so an old page gets the service's sentence, not a bare 400.
  consentVersion: z.string().max(40).optional(),
});

const declineBodySchema = z.object({
  // `paper`: the signer chose to sign on paper instead. It closes the request as a decline does.
  action: z.enum(['decline', 'paper']),
  reason: z.string().max(2000).optional(),
});

export const esignSignGetContract = defineRoute({
  method: 'GET',
  path: '/api/v1/esign/sign/[submissionExternalId]/[slug]',
  request: {
    params: signParamsSchema,
  },
  response: z.unknown(),
});

export const esignSignPostContract = defineRoute({
  method: 'POST',
  path: '/api/v1/esign/sign/[submissionExternalId]/[slug]',
  request: {
    params: signParamsSchema,
    body: z.union([declineBodySchema, submitSignatureBodySchema]),
  },
  response: z.unknown(),
});
