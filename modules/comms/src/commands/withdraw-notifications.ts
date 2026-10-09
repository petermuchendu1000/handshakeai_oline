/**
 * comms.WithdrawNotifications (22 §3.3 unread/read → withdrawn): an offer revised before it was opened, or a lab
 * member who may no longer see items (`iam.lab_member.suspended`, `.role_changed`). System only.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { withdrawByKey } from '../infra/messages-repo';
import { isCommsSystem } from './authorize';

export const WithdrawNotifications = defineCommand({
  name: 'comms.WithdrawNotifications',
  input: z.union([
    z.object({ resolveKey: z.string().min(1), reason: z.enum(['target_deleted', 'superseded', 'recipient_role_removed']) }),
    z.object({ recipientUserId: z.uuid(), labOrgId: z.uuid(), reason: z.literal('recipient_role_removed') }),
  ]),
  output: z.object({ withdrawn: z.number().int() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('comms', async (w) => {
      if ('resolveKey' in input) return ok({ withdrawn: await withdrawByKey(w, input.resolveKey, input.reason) });
      const r = await sqlOf(w)`
        update comms.in_app_notifications n set status = 'withdrawn', withdrawn_reason = 'recipient_role_removed'
          from comms.messages m
         where m.id = n.message_id and n.recipient_user_id = ${input.recipientUserId} and m.recipient_lab_org_id = ${input.labOrgId}
           and n.status in ('unread','read')`;
      return ok({ withdrawn: r.count });
    }),
});
