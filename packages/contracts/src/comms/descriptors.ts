/**
 * Typed query descriptors for module 22 (33 §2.4 step 1), hand-written beside the generated names.
 *
 * `comms.RenderAuthEmail` (22 §5.2, 35 R-165): IAM's Send Email Hook calls it through the query registry, never by
 * importing 22; 22 registers the implementation (`defineQuery(RenderAuthEmail, …)`). The shape follows the 22 §5.2
 * row: subject, text and HTML with the token placed, `template_version_id`, token-redacted `body_sha256`, p0
 * capacity state. Until 22 registers it, callers get `<MODULE>.QUERY_NOT_REGISTERED` and IAM falls back to its
 * compiled-in template.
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
