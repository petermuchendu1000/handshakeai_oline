/** staffing.LinkWaitlistSubscriptions (14 §2.2 `converted_practitioner_id`, §5.4 `onUserCreated`): same verified email. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { linkToPractitioner } from '../infra/waitlist-repo';

export const LinkWaitlistSubscriptions = defineCommand({
  name: 'staffing.LinkWaitlistSubscriptions',
  input: z.object({ emailHmac: z.string().regex(/^[0-9a-f]{64}$/), practitionerId: z.uuid() }),
  output: z.object({ linked: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => ctx.asWriter('staffing', async (w) => ok({ linked: await linkToPractitioner(w, input.emailHmac, input.practitionerId) })),
});
