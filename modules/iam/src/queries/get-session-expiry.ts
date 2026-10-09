/** iam.GetSessionExpiry (10 §5.2, §4.10; S-10): when the session ends and when to warn (`iam.session_warning_minutes`). */
import { addSeconds, compareInstants, defineQuery, fail, ok } from '@pantheons/kernel';
import { isSignedIn } from '../commands/authorize';
import { IAM_ERRORS } from '../domain/errors';
import { readNumbers } from '../infra/parameters';
import { resolveSession } from '../infra/actor-repo';
import { GetSessionExpiry } from '@pantheons/contracts/iam';

export const getSessionExpiry = defineQuery(GetSessionExpiry, {
  authorize: isSignedIn,
  handler: async (ctx) => {
    const row = await resolveSession(ctx.tx, ctx.actor.sessionId as string);
    if (row === null || row.actorKind === 'anonymous') return fail(IAM_ERRORS.reauthRequired);
    const params = await readNumbers(ctx, ['iam.session_warning_minutes']);
    if (!params.ok) return params;
    const ends = compareInstants(row.idleExpiresAt, row.absoluteExpiresAt) <= 0 ? row.idleExpiresAt : row.absoluteExpiresAt;
    return ok({
      idleExpiresAt: row.idleExpiresAt,
      absoluteExpiresAt: row.absoluteExpiresAt,
      extendable: ctx.actor.kind === 'practitioner' && compareInstants(row.idleExpiresAt, row.absoluteExpiresAt) < 0,
      warnAt: addSeconds(ends, -60 * params.value['iam.session_warning_minutes']),
    });
  },
});
