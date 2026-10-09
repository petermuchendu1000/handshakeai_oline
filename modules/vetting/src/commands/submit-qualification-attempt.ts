/**
 * vetting.SubmitQualificationAttempt (12 §5.1, §3.3; E-12 final screen; C16). Every brief is submitted, set aside or
 * voided (15 `GetQualificationRun`, fail closed), and the authenticity attestation is given. Starts
 * `SLA-QUAL-RESULT` and emits `vetting.qualification_attempt.submitted` with the result date.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { VettingQualificationAttemptSubmitted } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { getAttempt, updateAttempt } from '../infra/attempts-repo';
import { clockDefinition, startClock } from '../infra/kernel';
import { readNumberWithVersion } from '../infra/parameters';
import { callUpstream, GetQualificationRun } from '../infra/upstream';
import { refreshOpenChecklists } from './qualification-support';
import { errorsOf, isPractitioner, isSystemFor, vfail } from './support';

const SETTLED = new Set(['submitted', 'set_aside', 'voided', 'accepted', 'returned_unsubmitted']);

export const SubmitQualificationAttempt = defineCommand({
  name: 'vetting.SubmitQualificationAttempt',
  input: z.object({ attemptId: z.uuid(), attestationCopySha256: z.string().regex(/^[0-9a-f]{64}$/), attested: z.literal(true) }),
  output: z.object({ attemptId: z.uuid(), resultDueOn: z.string() }),
  consequential: false,
  errors: errorsOf('briefsOutstanding', 'attestationRequired', 'invalidState', 'notFound', 'dependencyUnavailable'),
  authorize: (actor) => isPractitioner(actor) || isSystemFor(actor, ['vetting.on_screening_completed']),
  handler: async (ctx, input) => {
    const attempt = await getAttempt(ctx.tx, input.attemptId, ctx.actor.kind === 'system');
    if (!attempt || (ctx.actor.kind === 'practitioner' && attempt.practitionerId !== ctx.actor.practitionerId)) return vfail('notFound');
    if (attempt.status !== 'in_progress') return vfail('invalidState', { status: attempt.status });
    const run = await callUpstream(ctx.query, ctx.tx, GetQualificationRun, { attemptId: attempt.id });
    if (!run.available) return vfail('dependencyUnavailable', { query: 'work.GetQualificationRun', code: run.code });
    const outstanding = run.value.briefs.filter((b) => !SETTLED.has(b.status));
    if (outstanding.length > 0) return vfail('briefsOutstanding', { outstanding: outstanding.length });
    const def = await clockDefinition(ctx.tx, 'SLA-QUAL-RESULT');
    return ctx.asWriter('vetting', async (w) => {
      if (def === null) return vfail('dependencyUnavailable', { reason: 'clock_definition_missing', clock: 'SLA-QUAL-RESULT' });
      const target = await readNumberWithVersion(ctx, def.targetParameterKey);
      if (!target.ok) return target;
      const clock = await startClock(w, { clockCode: 'SLA-QUAL-RESULT', subjectType: 'qualification_attempt', subjectId: attempt.id, targetValue: target.value.value, parameterVersionRef: target.value.ref, practitionerId: attempt.practitionerId, actor: ctx.actor });
      const resultDueOn = clock.dueAt.slice(0, 10);
      await updateAttempt(w, attempt.id, { status: 'submitted', submittedAt: ctx.now, authenticityAttestedAt: ctx.now, slaClockId: clock.clockId, resultDueOn });
      await ctx.recordAudit({ action: 'edit', objectType: 'qualification_attempt', objectId: attempt.id, subjectPractitionerId: attempt.practitionerId, details: { attestation_copy_sha256: input.attestationCopySha256 } });
      const emitted = await ctx.emit(VettingQualificationAttemptSubmitted, { attempt_id: attempt.id, result_due_on: resultDueOn }, { aggregateId: attempt.id, subjectPractitionerId: attempt.practitionerId });
      if (!emitted.ok) return emitted;
      return ok({ attemptId: attempt.id, resultDueOn });
    }).then(async (r) => {
      if (r.ok) await refreshOpenChecklists(ctx, attempt.practitionerId);
      return r;
    });
  },
});
