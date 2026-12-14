/**
 * Route contracts for `GET` and `POST /api/v1/esign/submissions`.
 *
 * GET: a page of requests, newest first, in the canonical `{ data, pagination }`
 * envelope. `status` is parsed in the handler so a bad value answers with the
 * field-level validation shape. A signing link is never in a row except the
 * caller's own, as `ownSlug`.
 *
 * POST: sends a request. Answers the request, its signers (as the detail shows
 * them, never with a link) and how the invitations went.
 *
 * Both answer loosely typed rows: they carry `Date` values the runner would
 * refuse in a string schema before they are serialized.
 */
import { defineRoute, z } from '@propertypro/api-contract';
import { esignFieldsSchemaShape } from '@/lib/esign/fields-schema';
import { STARTER_TERMS_VERSION } from '@/lib/esign/starters/terms';

const createSubmissionBodySchema = z.object({
  communityId: z.number().int().positive(),
  /** Send from a saved template. Exactly one of this, `document` or `starter`. */
  templateId: z.number().int().positive().optional(),
  /**
   * Send a document with no template. The PDF is uploaded through the same
   * presigned route a template's is, so the path and the bytes are re-checked
   * server-side in the handler.
   */
  document: z
    .object({
      name: z.string().trim().min(1).max(200),
      sourceDocumentPath: z.string().trim().min(1),
      fieldsSchema: esignFieldsSchemaShape,
    })
    .optional(),
  /**
   * Send a starter form. The server draws the PDF from the form's definition,
   * the community's own name and address, the signer's name and these values,
   * so neither a path nor a layout comes from the browser. Every value is
   * checked again against the form's own limits in the handler.
   *
   * `termsAccepted` is the version of the starter terms the sender agreed to in
   * the pop-up before sending. Only the current version is accepted, so a page
   * showing older words cannot send.
   */
  starter: z
    .object({
      key: z.string().trim().min(1).max(60),
      termsAccepted: z.literal(STARTER_TERMS_VERSION, { error: 'Agree to the starter form terms before sending.' }),
      unit: z.string().max(200),
      details: z
        .record(z.string().max(60), z.string().max(2000))
        .refine((details) => Object.keys(details).length <= 10, 'Too many details'),
    })
    .optional(),
  signers: z.array(
    z.object({
      email: z.string().email(),
      name: z.string().trim().min(1).max(200),
      role: z.string().trim().min(1),
      sortOrder: z.number().int().min(0),
      userId: z.string().uuid().optional(),
      prefilledFields: z.record(z.string(), z.unknown()).optional(),
    }),
  ).min(1).max(50),
  signingOrder: z.enum(['parallel', 'sequential']),
  sendEmail: z.boolean(),
  /** Ask every signer for a code emailed to their own address. */
  requireCode: z.boolean().optional(),
  expiresAt: z.string().datetime().optional(),
  messageSubject: z.string().trim().max(200).optional(),
  messageBody: z.string().trim().max(4000).optional(),
  /** One per press of Send; a repeat of the same key returns the request already made. */
  requestKey: z.string().uuid().optional(),
}).refine(
  (body) =>
    [body.templateId, body.document, body.starter].filter((source) => source !== undefined).length === 1,
  {
    message: 'Provide exactly one of templateId, document or starter',
    path: ['templateId'],
  },
);

export type CreateSubmissionBody = z.infer<typeof createSubmissionBodySchema>;

export const esignSubmissionsListContract = defineRoute({
  method: 'GET',
  path: '/api/v1/esign/submissions',
  request: {
    query: z.object({
      communityId: z.coerce.number().int().positive(),
      cursor: z.string().max(256).optional(),
      pageSize: z.string().max(10).optional(),
      status: z.string().max(40).optional(),
    }),
  },
  /** One row of the page. */
  response: z.unknown(),
  paginated: true,
  permission: { resource: 'esign', action: 'write' },
});

export const esignSubmissionsCreateContract = defineRoute({
  method: 'POST',
  path: '/api/v1/esign/submissions',
  request: {
    body: createSubmissionBodySchema,
  },
  response: z.unknown(),
  permission: { resource: 'esign', action: 'write' },
});
