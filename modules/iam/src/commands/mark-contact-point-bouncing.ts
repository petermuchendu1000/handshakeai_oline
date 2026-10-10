/**
 * iam.MarkContactPointBouncing (10 §5.1, §5.4 `onMessageBounced`; `35` R-049). 22 reports a bounce by the
 * keyed address hash, because the event payload carries no address (`00` §9.1). The flag is cleared only by
 * re-verifying the contact point, so E-50 can say "We can't reach this address" until the person fixes it.
 * Idempotent: a point already marked changes nothing.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { recordAudit } from '../infra/audit';
import { findContactPointByHash, markContactPointBouncing } from '../infra/contact-points-repo';

export const MarkContactPointBouncing = defineCommand({
  name: 'iam.MarkContactPointBouncing',
  input: z
    .object({
      contactPointId: z.uuid().optional(),
      kind: z.enum(['email', 'phone']).default('email'),
      addressSha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    })
    .refine((v) => v.contactPointId !== undefined || v.addressSha256 !== undefined, { message: 'contact_point_or_hash_required' }),
  output: z.object({ marked: z.boolean(), contactPointId: z.uuid().nullable() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    let contactPointId = input.contactPointId ?? null;
    let userId: string | null = null;
    if (contactPointId === null && input.addressSha256 !== undefined) {
      const found = await findContactPointByHash(ctx.tx, input.kind, input.addressSha256);
      if (found === null) return ok({ marked: false, contactPointId: null });
      contactPointId = found.contactPointId;
      userId = found.userId;
    }
    if (contactPointId === null) return ok({ marked: false, contactPointId: null });
    const id = contactPointId;
    return ctx.asWriter('iam', async (w) => {
      const marked = await markContactPointBouncing(w, id);
      if (marked) {
        await recordAudit(w, {
          action: 'edit',
          objectType: 'contact_point',
          objectId: id,
          correlationId: ctx.actor.correlationId,
          actorKind: 'system',
          actorUserId: null,
          actorJob: ctx.actor.job ?? 'iam.on_message_bounced',
          subjectUserId: userId,
          details: { change: 'bouncing' },
        });
      }
      return ok({ marked, contactPointId: id });
    });
  },
});
