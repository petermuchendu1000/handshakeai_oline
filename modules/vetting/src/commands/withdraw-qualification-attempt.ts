/**
 * vetting.WithdrawQualificationAttempt and vetting.ExpireQualificationAttempt (12 §5.1, §3.3; E-11). An open attempt
 * ends without a result and does not count toward `max_attempts`; logged time is already paid by 15/17 (C1). The
 * expiry job ends attempts past `resume_by`. Emits `.withdrawn` / `.expired` (15 returns briefs; 22 notifies).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { VettingQualificationAttemptExpired, VettingQualificationAttemptWithdrawn } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { attemptsDue, getAttempt, updateAttempt } from '../infra/attempts-repo';
import { refreshOpenChecklists } from './qualification-support';
import { errorsOf, inSavepoint, isPractitioner, isSystemFor, vfail, lockAttempt } from './support';

export const WithdrawQualificationAttempt = defineCommand({
  name: 'vetting.WithdrawQualificationAttempt',
  input: z.object({ attemptId: z.uuid() }),
  output: z.object({ attemptId: z.uuid(), status: z.literal('withdrawn') }),
  consequential: false,
  errors: errorsOf('invalidState', 'notFound'),
  authorize: (actor) => isPractitioner(actor) || isSystemFor(actor, ['vetting.on_practitioner_closed']),
  handler: async (ctx, input) => {
    const attempt = ctx.actor.kind === 'system' ? await lockAttempt(ctx, input.attemptId) : await getAttempt(ctx.tx, input.attemptId);
    if (!attempt || (ctx.actor.kind === 'practitioner' && attempt.practitionerId !== ctx.actor.practitionerId)) return vfail('notFound');
    if (attempt.status !== 'in_progress') return vfail('invalidState', { status: attempt.status });
    return ctx.asWriter('vetting', async (w) => {
      await updateAttempt(w, attempt.id, { status: 'withdrawn', countsTowardLimit: false });
      const emitted = await ctx.emit(VettingQualificationAttemptWithdrawn, { attempt_id: attempt.id, counts_toward_limit: false }, { aggregateId: attempt.id, subjectPractitionerId: attempt.practitionerId });
      if (!emitted.ok) return emitted;
      return ok({ attemptId: attempt.id, status: 'withdrawn' as const });
    }).then(async (r) => {
      if (r.ok) await refreshOpenChecklists(ctx, attempt.practitionerId);
      return r;
    });
  },
});

export const EXPIRE_ATTEMPTS_JOB = 'vetting.expire_qualification_attempts';

export const ExpireQualificationAttempt = defineCommand({
  name: 'vetting.ExpireQualificationAttempt',
  input: z.object({ attemptId: z.uuid().optional(), batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ expired: z.number().int() }),
  consequential: false,
  errors: [],
  authorize: (actor) => isSystemFor(actor, [EXPIRE_ATTEMPTS_JOB]),
  handler: async (ctx, input) => {
    const due = input.attemptId ? [await lockAttempt(ctx, input.attemptId)].filter((a) => a !== null && a.status === 'in_progress' && a.resumeBy < ctx.now) : await attemptsDue(ctx.tx, 'expire', ctx.now, input.batchSize);
    let expired = 0;
    for (const a of due) {
      if (!a) continue;
      const r = await inSavepoint(ctx, () =>
        ctx.asWriter('vetting', async (w) => {
          await updateAttempt(w, a.id, { status: 'expired', countsTowardLimit: false });
          const emitted = await ctx.emit(VettingQualificationAttemptExpired, { attempt_id: a.id, counts_toward_limit: false }, { aggregateId: a.id, subjectPractitionerId: a.practitionerId });
          return emitted.ok ? ok(undefined) : emitted;
        }),
      );
      if (r.ok) expired += 1;
    }
    return ok({ expired });
  },
});
