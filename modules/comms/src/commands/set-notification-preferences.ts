/**
 * comms.SetNotificationPreferences (22 §4.9; E-48, L-27): upserts cells; a locked rights cell can never be switched
 * off (COMMS.CHANNEL_LOCKED, COM-2) and SMS needs a verified phone (COMMS.CHANNEL_UNVERIFIED). Support agents may
 * change cells on request (`source = staff_support`, audited).
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { CATEGORIES, CHANNELS } from '../domain/catalogue';
import { isLockedCell } from '../domain/channels';
import { COMMS_ERRORS } from '../domain/errors';
import { allTypes } from '../infra/catalogue-repo';
import { upsertPreference } from '../infra/settings-repo';
import { GetContactPointConsents } from '../infra/upstream';
import { hasAnyStaffRole, isSignedIn } from './authorize';

export const SetNotificationPreferences = defineCommand({
  name: 'comms.SetNotificationPreferences',
  input: z.object({
    userId: z.uuid().optional(),
    changes: z.array(z.object({ category: z.enum(CATEGORIES), channel: z.enum(CHANNELS), isEnabled: z.boolean(), digest: z.enum(['off', 'daily', 'weekly']).default('off'), projectId: z.uuid().nullable().default(null) })).min(1).max(80),
  }),
  output: z.object({ saved: z.number().int() }),
  consequential: false,
  errors: [COMMS_ERRORS.channelLocked.code, COMMS_ERRORS.channelUnverified.code],
  authorize: (actor, input) => (input.userId === undefined || input.userId === actor.userId ? isSignedIn(actor) : hasAnyStaffRole(actor, ['support_agent'])),
  handler: async (ctx, input) => {
    const userId = input.userId ?? (ctx.actor.userId as string);
    const onBehalf = userId !== ctx.actor.userId;
    const types = await allTypes(ctx.tx);
    for (const c of input.changes) {
      if (!c.isEnabled && isLockedCell(types, c.category, c.channel)) return fail({ ...COMMS_ERRORS.channelLocked, details: { category: c.category, channel: c.channel } });
    }
    if (input.changes.some((c) => c.channel === 'sms' && c.isEnabled)) {
      const consents = await ctx.query(GetContactPointConsents, ctx.tx, { userId });
      if (!consents.ok || !consents.value.smsVerified) return fail(COMMS_ERRORS.channelUnverified);
    }
    const labOrgId = ctx.actor.kind === 'lab_member' ? (ctx.actor.labOrgId ?? null) : null;
    return ctx.asWriter('comms', async (w) => {
      for (const c of input.changes) {
        await upsertPreference(w, { userId, category: c.category, channel: c.channel, isEnabled: c.isEnabled, digest: c.digest, labOrgId: c.projectId ? labOrgId : null, projectId: c.projectId, source: onBehalf ? 'staff_support' : 'settings' });
      }
      if (onBehalf) await ctx.recordAudit({ action: 'edit', objectType: 'notification_preferences', objectId: null, subjectUserId: userId, details: { changes: input.changes.length } });
      return ok({ saved: input.changes.length });
    });
  },
});
