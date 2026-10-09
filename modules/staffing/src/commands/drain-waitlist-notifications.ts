/**
 * staffing.DrainWaitlistNotifications, job `staffing.notify_waitlist` drain (daily, 14 §7): every open panel's
 * current opening is offered again to subscribers who confirmed since; the unique (subscription, trigger) row makes
 * it a no-op for anyone already told.
 */
import { defineCommand, executeCommand, formatTypedId, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { listPanels } from '../infra/panels-repo';
import { envOf } from './_env';
import { NotifyWaitlist } from './notify-waitlist';

export const DrainWaitlistNotifications = defineCommand({
  name: 'staffing.DrainWaitlistNotifications',
  input: z.object({}),
  output: z.object({ scheduled: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) => {
    let scheduled = 0;
    for (const p of (await listPanels(ctx.tx)).filter((x) => x.intakeStatus === 'open' && x.currentIntakeSettingId !== null)) {
      const r = await executeCommand(NotifyWaitlist, envOf(ctx), { triggerType: 'intake_opened', triggerRef: formatTypedId('ins', p.currentIntakeSettingId as string), panelId: p.id, countryCodes: null });
      if (!r.ok) return r;
      scheduled += r.value.scheduled;
    }
    return ok({ scheduled });
  },
});
