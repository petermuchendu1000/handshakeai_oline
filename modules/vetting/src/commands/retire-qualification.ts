/**
 * vetting.RetireQualification (12 §5.1, §3.5; E-11 "Retired, still valid"). qa_lead. Refused while attempts started
 * within the resume window are open. Results stay valid for engagements that accepted them. DR `QUAL-DEF/retire`;
 * emits `vetting.qualification.retired` (15 voids open qualification briefs).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { VettingQualificationRetired } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { addDaysToInstant } from '../domain/dates';
import { listAttempts } from '../infra/attempts-repo';
import { readNumber } from '../infra/parameters';
import { getQualification, retireQualification } from '../infra/qualifications-repo';
import { errorsOf, isStaffWith, staffCan, vfail, lockQualification } from './support';

export const RetireQualification = defineCommand({
  name: 'vetting.RetireQualification',
  input: z.object({ qualificationId: z.uuid(), reasonCode: z.string().regex(/^QUAL-DEF\/[a-z0-9_]+$/), reasoning: z.string().trim().min(1).max(2000) }),
  output: z.object({ qualificationId: z.uuid(), decisionRecordRef: z.string() }),
  consequential: true,
  reasonFamily: 'QUAL-DEF',
  errors: errorsOf('attemptsInFlight', 'notFound', 'invalidState'),
  authorize: (actor) => isStaffWith(actor, ['qa_lead']),
  handler: async (ctx, input) => {
    const qual = await lockQualification(ctx, input.qualificationId);
    if (!qual) return vfail('notFound');
    if (qual.status !== 'active') return vfail('invalidState', { status: qual.status });
    if (!(await staffCan(ctx, 'qualifications:configure', qual.fieldId))) return vfail('invalidState', { reason: 'not_field_scoped' });
    const days = await readNumber(ctx, 'vetting.qualification_resume_days');
    if (!days.ok) return days;
    const cutoff = addDaysToInstant(ctx.now, -days.value);
    const open = (await listAttempts(ctx.tx, { qualificationId: qual.id, statuses: ['in_progress'] })).filter((a) => a.startedAt > cutoff);
    if (open.length > 0) return vfail('attemptsInFlight', { open: open.length });
    const dr = await ctx.recordDecision({ action: 'QUAL-DEF/retire', reasonCode: input.reasonCode, reasoning: input.reasoning, subject: { type: 'qualification', id: qual.id }, commitments: ['C8'], actorFieldId: qual.fieldId });
    if (!dr.ok) return dr;
    return ctx.asWriter('vetting', async (w) => {
      await retireQualification(w, qual.id, ctx.now);
      const emitted = await ctx.emit(VettingQualificationRetired, { qualification_id: qual.id }, { aggregateId: qual.id });
      if (!emitted.ok) return emitted;
      return ok({ qualificationId: qual.id, decisionRecordRef: dr.value.ref });
    });
  },
});
