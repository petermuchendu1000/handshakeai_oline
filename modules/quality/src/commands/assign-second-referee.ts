/**
 * quality.AssignSecondReferee (16 §5.1, §4.3; A-14; system or QA lead): picks the eligible, unconflicted Referee
 * (R-CH-1) with the fewest open challenge assignments; a QA lead may name one, who must pass the same checks. Nobody
 * eligible → QUALITY.NO_ELIGIBLE_SECOND_REFEREE (QA alert); the clock keeps running.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isQaLead, staffCan } from '../infra/access';
import { challengeById } from '../infra/challenges';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { tryAssign } from './challenge-common';

export const AssignSecondReferee = defineCommand({
  name: 'quality.AssignSecondReferee',
  input: z.object({ challengeId: z.uuid(), practitionerId: z.uuid().optional() }),
  output: z.object({ challengeId: z.uuid(), secondRefereePractitionerId: z.uuid(), rule: z.string() }),
  consequential: false,
  errors: ['QUALITY.NO_ELIGIBLE_SECOND_REFEREE'],
  authorize: (actor) => isSystem(actor) || isQaLead(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const c = await challengeById(w, input.challengeId);
      if (!c) return qfail('notFound');
      if (!isSystem(ctx.actor) && !(await staffCan(ctx.tx, 'quality:decide', c.labOrgId, c.fieldId))) return qfail('notFound');
      return guarded(w, async (sql) => {
        const r = await tryAssign(ctx, sql, w, c.id, input.practitionerId ?? null);
        if (!r.ok) return r;
        if (!r.value.assigned) return qfail('noEligibleSecondReferee', { reason: r.value.reason });
        return ok({ challengeId: c.id, secondRefereePractitionerId: r.value.practitionerId, rule: r.value.rule });
      });
    }),
});
