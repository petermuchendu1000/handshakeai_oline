/** quality.WithdrawRefereeQualification (16 §5.1, §3.5; E-45): the Referee withdraws; assignments end. */
import { defineCommand, ok } from '@pantheons/kernel';
import { QualityRefereeStatusChanged } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { isPractitioner } from '../infra/access';
import { endAssignmentsOfQualification, qualificationById, setQualificationStatus } from '../infra/referees';
import { guarded } from '../infra/sql';
import { qfail, tid } from './common';

export const WithdrawRefereeQualification = defineCommand({
  name: 'quality.WithdrawRefereeQualification',
  input: z.object({ qualificationId: z.uuid() }),
  output: z.object({ qualificationId: z.uuid(), status: z.literal('withdrawn') }),
  consequential: false,
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const found = await qualificationById(w, input.qualificationId);
      if (!found || found.practitionerId !== ctx.actor.practitionerId) return qfail('notFound');
      return guarded(w, async (sql) => {
        if (!(await setQualificationStatus(sql, found.id, ['proposed', 'active'], 'withdrawn'))) return qfail('invalidTransition');
        await endAssignmentsOfQualification(sql, found.id, 'referee_request', ctx.now);
        const e = await ctx.emit(QualityRefereeStatusChanged, { qualification_id: tid('rfq', found.id), from: found.status, to: 'withdrawn' }, { aggregateId: found.id, subjectPractitionerId: found.practitionerId });
        if (!e.ok) return e;
        return ok({ qualificationId: found.id, status: 'withdrawn' as const });
      });
    }),
});
