/**
 * iam.RecordActorKindHeld (10 §5.4 `onPractitionerCreated`, §2.2 `users.actor_kinds_held`): maintained from
 * `profile.practitioner.created`, membership activation and staff-member creation. System actor only; idempotent
 * (adding a kind already held changes nothing).
 * [decided in build: 10 §5.4 names the handler effect but no command.]
 */
import { defineCommand, isSystem, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { addActorKindHeld } from '../infra/sign-in-repo';

export const RecordActorKindHeld = defineCommand({
  name: 'iam.RecordActorKindHeld',
  input: z.object({ userId: z.string().min(1).transform((v) => toUuid(v)), actorKind: z.enum(['practitioner', 'lab_member', 'staff']) }),
  output: z.object({ changed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => ok({ changed: await ctx.asWriter('iam', (w) => addActorKindHeld(w, input.userId, input.actorKind)) }),
});
