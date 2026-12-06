/**
 * Route contract for `POST /api/v1/esign/starters/[key]/preview`.
 *
 * Draws a starter form exactly as a send would, for the manager to look at
 * before sending, and answers it as base64 inside JSON: nothing is stored, and
 * the route stays on the contract runner (which answers JSON only). POST
 * because the details (condition notes) are too long for a query string.
 */
import { defineRoute, z } from '@propertypro/api-contract';

export const esignStarterPreviewContract = defineRoute({
  method: 'POST',
  path: '/api/v1/esign/starters/[key]/preview',
  request: {
    params: z.object({ key: z.string().trim().min(1).max(60) }),
    body: z.object({
      communityId: z.number().int().positive(),
      signerName: z.string().max(200),
      unit: z.string().max(200),
      details: z
        .record(z.string().max(60), z.string().max(2000))
        .refine((details) => Object.keys(details).length <= 10, 'Too many details'),
    }),
  },
  response: z.object({
    title: z.string(),
    fingerprint: z.string(),
    draft: z.boolean(),
    pdfBase64: z.string(),
  }),
  permission: { resource: 'esign', action: 'write' },
  tenantScope: { in: 'body' },
});
