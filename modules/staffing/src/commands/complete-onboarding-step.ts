/**
 * staffing.CompleteOnboardingStep (14 §3.11, §4.8; E-20): system, from the owning module's event (identity passed,
 * training completed, calibrated, payout method ready, MFA enrolled, background check clear). The subject must match
 * the placement's engagement where the step names one (a Standard version, a check). Completing a step unlocks the
 * next in the E-20 order, then MarkPlacementReady is re-evaluated. Idempotent: a done step stays done.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { STEP_KINDS, stepSatisfied, unlockedBy } from '../domain/placements';
import { placementsWhere, setStepStatus, stepsOf } from '../infra/placements-repo';
import { markReadyIfDue } from './_ready';

export const CompleteOnboardingStep = defineCommand({
  name: 'staffing.CompleteOnboardingStep',
  input: z.object({
    practitionerId: z.uuid(),
    kind: z.enum(STEP_KINDS),
    /** The Standard version, check or engagement the completion is about; null applies to every open placement. */
    subjectRef: z.string().max(200).nullable().default(null),
    engagementId: z.uuid().nullable().default(null),
    sourceEventId: z.uuid().nullable().default(null),
    /** `in_progress` for a started step (§3.11), `done` for a completed one. */
    to: z.enum(['in_progress', 'done']).default('done'),
  }),
  output: z.object({ completed: z.number().int(), ready: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const placements = (await placementsWhere(ctx.tx, { practitionerId: input.practitionerId, statuses: ['onboarding', 'active'] })).filter((p) => input.engagementId === null || p.engagementId === input.engagementId);
    let completed = 0;
    let ready = 0;
    for (const p of placements) {
      const steps = await stepsOf(ctx.tx, p.id);
      const step = steps.find((s) => s.kind === input.kind);
      if (!step || stepSatisfied(step.status) || step.status === 'locked') continue;
      if (step.subjectRef !== null && input.subjectRef !== null && step.subjectRef !== input.subjectRef && input.kind !== 'pay_setup') continue;
      if (input.to === 'in_progress' && step.status !== 'not_started') continue;
      const changed = await ctx.asWriter('staffing', async (w) => {
        const done = await setStepStatus(w, p.id, input.kind, input.to, ctx.now, input.subjectRef);
        const next = input.to === 'done' ? unlockedBy(input.kind) : null;
        const nextStep = next ? steps.find((s) => s.kind === next) : undefined;
        if (done && nextStep?.status === 'locked') await setStepStatus(w, p.id, nextStep.kind, 'not_started', null);
        return done;
      });
      if (!changed) continue;
      completed += 1;
      const r = await markReadyIfDue(ctx, p.id);
      if (!r.ok) return r;
      if (r.value.ready) ready += 1;
    }
    return ok({ completed, ready });
  },
});
