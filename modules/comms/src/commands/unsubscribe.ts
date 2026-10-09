/**
 * comms.Unsubscribe (22 §4.9 item 3; RFC 8058 one-click): anonymous with a signed token the route verified. Turns
 * one category and channel off (`source = unsubscribe_link`); rights categories cannot be unsubscribed.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { CATEGORIES } from '../domain/catalogue';
import { isLockedCell } from '../domain/channels';
import { COMMS_ERRORS } from '../domain/errors';
import { allTypes } from '../infra/catalogue-repo';
import { upsertPreference } from '../infra/settings-repo';

export const Unsubscribe = defineCommand({
  name: 'comms.Unsubscribe',
  input: z.object({ userId: z.uuid(), category: z.enum(CATEGORIES), channel: z.enum(['email', 'sms', 'push']) }),
  output: z.object({ category: z.string(), channel: z.string() }),
  consequential: false,
  errors: [COMMS_ERRORS.cannotUnsubscribeRights.code],
  // The token is verified by the flow with the unsubscribe key before this runs; the actor is anonymous.
  authorize: (actor) => actor.kind === 'anonymous' || actor.kind === 'practitioner' || actor.kind === 'lab_member' || actor.kind === 'staff',
  handler: async (ctx, input) => {
    const types = await allTypes(ctx.tx);
    if (isLockedCell(types, input.category, input.channel)) return fail(COMMS_ERRORS.cannotUnsubscribeRights);
    return ctx.asWriter('comms', async (w) => {
      await upsertPreference(w, { userId: input.userId, category: input.category, channel: input.channel, isEnabled: false, digest: 'off', labOrgId: null, projectId: null, source: 'unsubscribe_link' });
      return ok({ category: input.category, channel: input.channel });
    });
  },
});
