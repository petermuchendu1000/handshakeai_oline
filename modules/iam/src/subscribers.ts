/**
 * Events IAM consumes (10 §5.4). Normative for the registry (35 R-032): `platform.deliver_event` runs each handler
 * in its own transaction as `systemActor(<consumer>)`, with the consumer receipt as the first statement, so a
 * redelivery is a no-op (PLT-3). Handlers call IAM commands; they never write SQL themselves.
 */
import { executeCommand, subscribe, type CommandEnvironment } from '@pantheons/kernel';
import { ProfilePractitionerCreated } from '@pantheons/contracts/profile';
import { RecordActorKindHeld } from './commands/record-actor-kind-held';

/** `profile.practitioner.created` → add `practitioner` to `users.actor_kinds_held` (10 §5.4 `onPractitionerCreated`). */
export const onPractitionerCreated = subscribe<typeof ProfilePractitionerCreated, CommandEnvironment>(
  ProfilePractitionerCreated,
  'iam.on_practitioner_created',
  { version: 1, ordered: false, maxAttempts: 10 },
  async (env, event) => {
    const result = await executeCommand(RecordActorKindHeld, env, { userId: String(event.payload.user_id), actorKind: 'practitioner' });
    return result.ok ? { ok: true, value: undefined } : result;
  },
);

export const subscribers = [onPractitionerCreated] as const;
