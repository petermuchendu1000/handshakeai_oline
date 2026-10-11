/**
 * iam.CheckPermission (10 §5.2). Two halves, deliberately separate:
 *
 *   · **allowed** is `app.staff_can` / `app.has_lab_permission` itself, called through
 *     `iam.permission_check`. Re-implementing the rule in TypeScript is the one thing this query must never
 *     do: a second copy of an authorisation rule drifts, and a page that offers a control the database then
 *     refuses — or hides one it would have allowed — is worse than no query at all.
 *   · **missing** is `permissionGap` in `domain/permission.ts`: pure, unit- and property-tested, and unable to
 *     answer `none` for anything the database refused.
 *
 * A system actor is allowed: `app_system` holds the blanket select policies and a job runs the module's own
 * work (00 §5.2). Saying so here keeps a job from having to special-case the answer.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { CheckPermission } from '@pantheons/contracts/iam';
import { permissionGap } from '../domain/permission';
import { STEP_UP_PATH } from '../domain/step-up';
import { probePermission } from '../infra/staff-directory-repo';

export const checkPermission = defineQuery(CheckPermission, {
  /** Anyone may ask about their own access, including an anonymous caller — the answer is then "not signed in". */
  authorize: () => true,
  handler: async (ctx, input) => {
    if (ctx.actor.kind === 'system') return ok({ allowed: true, missing: 'none' as const, stepUpPath: null });

    const probe = await probePermission(ctx.tx, {
      permission: input.permission,
      labOrgId: input.labOrgId ?? null,
      fieldId: input.fieldId ?? null,
      projectId: input.projectId ?? null,
    });
    const missing = permissionGap({ actorKind: ctx.actor.kind, ...probe });
    return ok({ allowed: probe.allowed, missing, stepUpPath: missing === 'aal2' ? STEP_UP_PATH : null });
  },
});
