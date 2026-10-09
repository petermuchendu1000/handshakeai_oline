/**
 * `comms.RenderAuthEmail` (22 §5.2, 35 R-165) as IAM calls it: through the query registry, never by importing 22.
 * 22 owns the implementation; until `@pantheons/contracts/comms` publishes a typed descriptor this one mirrors the
 * documented signature (22 §5.2 row: subject, text and HTML with the token placed, `template_version_id`,
 * token-redacted `body_sha256`, p0 capacity state). The registry resolves by name.
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

export const RenderAuthEmail = queryDescriptor({
  name: 'comms.RenderAuthEmail',
  input: z.object({
    actionType: z.enum(['magic_link', 'otp', 'email_change', 'reauthentication']),
    locale: z.string().default('en'),
    code: z.string(),
    link: z.string().url(),
  }),
  output: z.object({
    subject: z.string(),
    text: z.string(),
    html: z.string(),
    templateVersionId: z.uuid(),
    bodySha256: z.string().regex(/^[0-9a-f]{64}$/),
    capacity: z.enum(['ok', 'reserve_only', 'exhausted']),
  }),
});
