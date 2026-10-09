/**
 * `standing.ReassignAppealReviewer` (18 §3.3; A-24): the appeals lead, or the system when the reviewer's access ended
 * (`iam.staff_access.revoked`/`expired`) or a new exclusion appeared, unassigns; the appeal goes to the lead's
 * attention as `escalated` (the clock continues). The reviewer's draft stays with the appeal, labelled as written by
 * a reviewer who is no longer assigned (§4.5 failure paths).
 */
import { StandingAppealEscalated } from '@pantheons/contracts/standing';
import { defineCommand, fail, hasStaffRole, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { STANDING_ERRORS } from '../domain/errors';
import { appeal, setAppealStatus } from '../infra/case-repo';
import { isSignedIn } from './authorize';
import { apl, uuidOf } from './shared';

export const ON_STAFF_ACCESS_ENDED = 'standing.on_staff_access_ended';

export const ReassignAppealReviewer = defineCommand({
  name: 'standing.ReassignAppealReviewer',
  consequential: false,
  input: z.object({ appealId: z.string().min(1), reason: z.enum(['reviewer_unavailable', 'newly_excluded', 'access_ended', 'lead_decision']) }),
  output: z.object({ appealId: z.string(), status: z.literal('escalated') }),
  authorize: (actor) => isSystem(actor, ON_STAFF_ACCESS_ENDED) || (isSignedIn(actor) && hasStaffRole(actor, 'appeals_lead')),
  handler: async (ctx, input) => {
    const id = uuidOf(input.appealId);
    const a = id ? await appeal(ctx.tx, id) : null;
    if (!a) return fail(STANDING_ERRORS.notFound);
    if (a.status !== 'assigned') return fail(STANDING_ERRORS.conflict);
    return ctx.asWriter('standing', async (w) => {
      await setAppealStatus(w, a.id, ['assigned'], 'escalated');
      await ctx.recordAudit({ action: 'edit', objectType: 'appeal', objectId: a.id, details: { change: 'reviewer_unassigned', reason: input.reason } });
      const e = await ctx.emit(StandingAppealEscalated, { appeal_id: apl(a.id), reason: input.reason }, { aggregateId: a.id, subjectPractitionerId: a.practitioner_id });
      if (!e.ok) return e;
      return ok({ appealId: apl(a.id), status: 'escalated' as const });
    });
  },
});
