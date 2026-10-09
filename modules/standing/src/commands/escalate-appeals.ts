/**
 * `standing.EscalateAppeal` (18 §3.3; job `standing.escalate_unassigned_appeals` every 15 min): appeals unassigned
 * longer than `standing.appeal_unassigned_escalation_hours` go to the appeals lead (A-01, A-24); the clock continues.
 */
import { StandingAppealEscalated } from '@pantheons/contracts/standing';
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { openAppeals, setAppealStatus } from '../infra/case-repo';
import { readNumber } from '../infra/parameters';
import { apl } from './shared';

export const ESCALATE_UNASSIGNED_JOB = 'standing.escalate_unassigned_appeals';

export const EscalateAppeal = defineCommand({
  name: 'standing.EscalateAppeal',
  consequential: false,
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(200) }),
  output: z.object({ escalated: z.array(z.string()) }),
  authorize: (actor) => isSystem(actor, ESCALATE_UNASSIGNED_JOB),
  handler: async (ctx, input) => {
    const hours = await readNumber(ctx, 'standing.appeal_unassigned_escalation_hours');
    if (!hours.ok) return hours;
    const cutoff = Date.parse(ctx.now) - hours.value * 3_600_000;
    const due = (await openAppeals(ctx.tx, input.batchSize)).filter((a) => a.status === 'submitted' && Date.parse(a.submitted_at) <= cutoff);
    return ctx.asWriter('standing', async (w) => {
      const escalated: string[] = [];
      for (const a of due) {
        if (!(await setAppealStatus(w, a.id, ['submitted'], 'escalated'))) continue;
        const e = await ctx.emit(StandingAppealEscalated, { appeal_id: apl(a.id), reason: 'unassigned_too_long' }, { aggregateId: a.id, subjectPractitionerId: a.practitioner_id });
        if (!e.ok) return e;
        escalated.push(a.ref);
      }
      return ok({ escalated });
    });
  },
});
