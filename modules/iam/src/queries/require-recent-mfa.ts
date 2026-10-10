/**
 * iam.RequireRecentMfa (10 §5.2; 35 R-081): is this session's two-step check recent enough for a sensitive
 * action — a data export download, an audit export, a Restricted-tier download, scheduling a deletion?
 *
 * Fails closed: a session that never reached `aal2`, or whose step-up moment is unknown, is not recent.
 * `maxAgeSeconds` may only make the window **shorter** than `iam.step_up_max_age_seconds`; a longer value is
 * clamped to the parameter, so no module can widen the platform rule.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { RequireRecentMfa } from '@pantheons/contracts/iam';
import { isSignedIn } from '../commands/authorize';
import { isStepUpRecent, STEP_UP_PATH, stepUpWindowSeconds } from '../domain/step-up';
import { readNumber } from '../infra/parameters';
import { readStepUpAt } from '../infra/staff-directory-repo';

export const requireRecentMfa = defineQuery(RequireRecentMfa, {
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const configured = await readNumber(ctx, 'iam.step_up_max_age_seconds');
    if (!configured.ok) return configured;
    const maxAgeSeconds = stepUpWindowSeconds(configured.value, input.maxAgeSeconds ?? null);
    const session = await readStepUpAt(ctx.tx, ctx.actor.sessionId as string);
    const aal = session?.aal ?? 'aal1';
    const verifiedAt = session?.aal2ReachedAt ?? null;
    return ok({
      ok: aal === 'aal2' && isStepUpRecent(verifiedAt, ctx.now, maxAgeSeconds),
      aal,
      verifiedAt,
      maxAgeSeconds,
      stepUpPath: STEP_UP_PATH,
    });
  },
});
