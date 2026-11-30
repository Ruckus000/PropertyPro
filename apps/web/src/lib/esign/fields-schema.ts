/**
 * The field layout as every e-sign route accepts it. One shape serves template
 * create, template update and a one-off send, because the builder produces one
 * layout and either saves it or sends it once.
 */
import { z } from '@propertypro/api-contract';
import { ESIGN_FIELD_TYPES } from '@propertypro/shared';

export const esignFieldsSchemaShape = z.object({
  version: z.literal(1),
  fields: z.array(
    z.object({
      id: z.string(),
      type: z.enum(ESIGN_FIELD_TYPES),
      signerRole: z.string(),
      page: z.number().int().min(0),
      x: z.number().min(0).max(100),
      y: z.number().min(0).max(100),
      width: z.number().gt(0).max(100),
      height: z.number().gt(0).max(100),
      required: z.boolean(),
      label: z.string().optional(),
    }),
  ),
  signerRoles: z.array(z.string().min(1)),
});
