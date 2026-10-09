/**
 * comms.ResolveActionNotification (22 §3.3, §5.1): a resolving event resolves the open items of its key (system), or
 * the owner resolves one item where the type allows manual resolution. Emits comms.notification.resolved.
 */
import { CommsNotificationResolved } from '@pantheons/contracts/comms';
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { resolveById, resolveByKey } from '../infra/messages-repo';
import { isCommsSystem, isSignedIn } from './authorize';

/** Types an owner may resolve by hand (22 §3.3: "dismiss payout-setup reminder after setup elsewhere"). */
export const MANUALLY_RESOLVABLE: ReadonlySet<string> = new Set(['pay.payout_setup_needed', 'vetting.step_needs_action', 'profile.credential_needs_attention']);

export const ResolveActionNotification = defineCommand({
  name: 'comms.ResolveActionNotification',
  input: z.union([
    z.object({ resolveKey: z.string().min(1).max(200), eventId: z.uuid().nullable() }),
    z.object({ notificationId: z.uuid() }),
  ]),
  output: z.object({ resolved: z.number().int() }),
  consequential: false,
  errors: [COMMS_ERRORS.notManuallyResolvable.code, COMMS_ERRORS.notFound.code],
  authorize: (actor, input) => ('resolveKey' in input ? isCommsSystem(actor) : isSignedIn(actor)),
  handler: async (ctx, input) =>
    ctx.asWriter('comms', async (w) => {
      if ('resolveKey' in input) {
        const rows = await resolveByKey(w, input.resolveKey, input.eventId);
        for (const row of rows) {
          const e = await ctx.emit(CommsNotificationResolved, { notification_id: formatTypedId('ntf', row.id), resolve_key: input.resolveKey, resolved_by_event_id: input.eventId ?? row.id }, { aggregateId: row.id });
          if (!e.ok) return e;
        }
        return ok({ resolved: rows.length });
      }
      const typeKey = await ownTypeKey(w, input.notificationId, ctx.actor.userId as string);
      if (typeKey === null) return fail(COMMS_ERRORS.notFound);
      if (!MANUALLY_RESOLVABLE.has(typeKey)) return fail(COMMS_ERRORS.notManuallyResolvable);
      const row = await resolveById(w, input.notificationId, ctx.actor.userId as string);
      if (row === null) return ok({ resolved: 0 });
      const e = await ctx.emit(CommsNotificationResolved, { notification_id: formatTypedId('ntf', input.notificationId), resolve_key: row.resolveKey ?? '', resolved_by_event_id: input.notificationId }, { aggregateId: input.notificationId });
      return e.ok ? ok({ resolved: 1 }) : e;
    }),
});

import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
async function ownTypeKey(w: DbTransaction, id: string, userId: string): Promise<string | null> {
  const rows = await sqlOf(w)<{ key: string }[]>`
    select nt.key from comms.in_app_notifications n join comms.messages m on m.id = n.message_id
      join comms.notification_types nt on nt.id = m.notification_type_id where n.id = ${id} and n.recipient_user_id = ${userId}`;
  return rows[0]?.key ?? null;
}
