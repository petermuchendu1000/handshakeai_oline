/**
 * `standing.AssignAppealReviewer` (18 §3.3, §4.4; A-24 "Take next eligible" or the appeals lead's assignment). The
 * reviewer must hold `appeals:decide`, not be in the appeal's or its account review's exclusions (recomputed now from
 * this schema and from 10's reporting lines and declared conflicts, which fail closed when unavailable), hold the
 * field when the original decision rested on reviews (C10), be a person (X6) and have capacity
 * (`standing.reviewer_max_open_appeals`). Order: held pay first, then the earliest decision due.
 */
import { StandingAppealAssigned } from '@pantheons/contracts/standing';
import { defineCommand, fail, hasStaffRole, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { queueOrder, reviewerEligibility } from '../domain/appeals';
import { STANDING_ERRORS } from '../domain/errors';
import { appeal, computeExclusions, openAppeals, openAppealsAssignedTo, setAppealStatus, type AppealRow } from '../infra/case-repo';
import { readNumber } from '../infra/parameters';
import { isAdvocateFor, staffCan } from '../infra/staff-repo';
import { isSignedIn } from './authorize';
import { excludedUsers, upstreamFacts } from './conflict-facts';
import { apl, uuidOf } from './shared';

/** Recomputes the appeal's exclusions for one candidate and tells whether they may take it. */
export async function eligibilityFor(ctx: CommandContext, a: AppealRow, reviewerUserId: string, maxOpen: number, selfCheck: boolean): Promise<Result<'eligible' | 'excluded' | 'field' | 'capacity'>> {
  const facts = await upstreamFacts(ctx, { practitionerId: a.practitioner_id, originalDrId: a.original_dr_id, reviewerUserId });
  if (!facts.ok) return facts;
  if (selfCheck && (await isAdvocateFor(ctx.tx, a.practitioner_id))) facts.value.push({ userId: reviewerUserId, rule: 'practitioner_advocate_for_subject' });
  await ctx.asWriter('standing', async (w) => {
    await computeExclusions(w, 'appeal', a.id, facts.value, 'standing.assign_appeal_reviewer');
    if (a.account_review_id) await computeExclusions(w, 'account_review', a.account_review_id, [], 'standing.assign_appeal_reviewer');
  });
  const excluded = await ctx.asWriter('standing', () => excludedUsers(ctx, a.id, a.account_review_id));
  const open = (await openAppealsAssignedTo(ctx.tx, reviewerUserId)).length;
  // The field gate is checked on the reviewer's own grant (app.staff_can with the field) when they act themselves;
  // a lead's assignment is re-checked at publish, where the reviewer's grant must cover the field (C10).
  const fieldScope = selfCheck && a.requires_field_qualification ? ((await staffCan(ctx.tx, 'appeals:decide', null, a.field_id)) ? (a.field_id ? [a.field_id] : []) : []) : null;
  return ok(reviewerEligibility({ reviewerUserId, excludedUserIds: excluded, requiresFieldQualification: a.requires_field_qualification, appealFieldId: a.field_id, reviewerFieldScope: fieldScope, openAssigned: open, maxOpen }));
}

export const AssignAppealReviewer = defineCommand({
  name: 'standing.AssignAppealReviewer',
  consequential: false,
  input: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('take_next') }),
    z.object({ mode: z.literal('assign'), appealId: z.string().min(1), reviewerUserId: z.uuid() }),
  ]),
  output: z.object({ appealId: z.string(), ref: z.string() }),
  errors: ['STANDING.NO_ELIGIBLE_APPEAL', 'STANDING.REVIEWER_EXCLUDED', 'STANDING.FIELD_QUALIFICATION_REQUIRED', 'STANDING.REVIEWER_AT_CAPACITY', 'STANDING.AUTOMATED_ACTOR_NOT_ALLOWED'],
  authorize: (actor, input) => isSignedIn(actor) && (input.mode === 'take_next' ? hasStaffRole(actor, 'appeals_reviewer') || hasStaffRole(actor, 'appeals_lead') : hasStaffRole(actor, 'appeals_lead')),
  handler: async (ctx, input) => {
    const max = await readNumber(ctx, 'standing.reviewer_max_open_appeals');
    if (!max.ok) return max;
    if (!(await staffCan(ctx.tx, input.mode === 'take_next' ? 'appeals:decide' : 'appeals:approve'))) return fail({ code: 'STANDING.FORBIDDEN', category: 'forbidden' });
    let chosen: AppealRow | null = null;
    let reviewer: string;
    if (input.mode === 'take_next') {
      reviewer = ctx.actor.userId as string;
      const candidates = queueOrder((await openAppeals(ctx.tx, 200)).filter((a) => a.status !== 'assigned'));
      for (const a of candidates) {
        const e = await eligibilityFor(ctx, a, reviewer, max.value, true);
        if (!e.ok) return e;
        if (e.value === 'capacity') return fail(STANDING_ERRORS.reviewerAtCapacity);
        if (e.value === 'eligible') {
          chosen = a;
          break;
        }
      }
      if (!chosen) return fail(STANDING_ERRORS.noEligibleAppeal);
    } else {
      reviewer = input.reviewerUserId;
      const id = uuidOf(input.appealId);
      const a = id ? await appeal(ctx.tx, id) : null;
      if (!a || !['submitted', 'escalated', 'assigned'].includes(a.status)) return fail(STANDING_ERRORS.notFound);
      const e = await eligibilityFor(ctx, a, reviewer, max.value, reviewer === ctx.actor.userId);
      if (!e.ok) return e;
      if (e.value === 'excluded') return fail(STANDING_ERRORS.reviewerExcluded);
      if (e.value === 'field') return fail(STANDING_ERRORS.fieldQualificationRequired);
      if (e.value === 'capacity') return fail(STANDING_ERRORS.reviewerAtCapacity);
      chosen = a;
    }
    const a = chosen;
    return ctx.asWriter('standing', async (w) => {
      if (!(await setAppealStatus(w, a.id, ['submitted', 'escalated', 'assigned'], 'assigned', { reviewerUserId: reviewer }))) return fail(STANDING_ERRORS.conflict);
      await ctx.recordAudit({ action: 'edit', objectType: 'appeal', objectId: a.id, details: { change: 'reviewer_assigned', mode: input.mode } });
      // 10 does not yet expose the external-reviewer flag to 18 (K4, D-73); `internal` until it does (reported).
      const emitted = await ctx.emit(StandingAppealAssigned, { appeal_id: apl(a.id), reviewer_kind: 'internal' }, { aggregateId: a.id, subjectPractitionerId: a.practitioner_id });
      if (!emitted.ok) return emitted;
      return ok({ appealId: apl(a.id), ref: a.ref });
    });
  },
});
