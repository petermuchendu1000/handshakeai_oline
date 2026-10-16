/**
 * quality.DecidePilot (16 §5.1, §3.9, §4.7 step 6; L-10; lab member with `pilots:decide`): go / revise / stop with a
 * note of ≥ 20 characters; DR `PILOT/<decision>`; `quality.pilot.decided` (13 changes phase; `stop` → 14 wind-down per
 * SOW; the pilot is paid in full, C1, C2).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { QualityPilotDecided } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { PILOT_DECISIONS } from '../domain/pilot';
import { isLabMember, labCan } from '../infra/access';
import { pilotById, setPilotStatus } from '../infra/pilots';
import { guarded } from '../infra/sql';
import { plain, qfail, reasonIn, tid } from './common';

export const DecidePilot = defineCommand({
  name: 'quality.DecidePilot',
  input: z.object({ pilotRoundId: z.uuid(), decision: z.enum(PILOT_DECISIONS), note: z.string().trim().min(20).max(5000) }),
  output: z.object({ pilotRoundId: z.uuid(), decision: z.string(), decisionRecordId: z.string() }),
  consequential: true,
  reasonFamily: 'PILOT',
  commitments: ['C1', 'C2'],
  errors: ['QUALITY.PILOT_NOT_READY'],
  authorize: isLabMember,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const p = await pilotById(w, input.pilotRoundId, true);
      if (!p || p.labOrgId !== ctx.actor.labOrgId) return qfail('notFound');
      if (!(await labCan(ctx.tx, p.labOrgId, 'pilots:decide', p.projectId))) return qfail('notFound');
      if (p.status !== 'results_ready') return qfail('pilotNotReady', { status: p.status });
      const dr = await ctx.recordDecision({ action: `PILOT/${input.decision}` as `${string}/${string}`, reasonCode: reasonIn(`PILOT/${input.decision}`, input.decision), reasoning: input.note, subject: { type: 'pilot_round', id: tid('plt', p.id) }, labOrgId: p.labOrgId, commitments: ['C1', 'C2'] });
      if (!dr.ok) return dr;
      const drId = plain(dr.value.decisionRecordId);
      return guarded(w, async (sql) => {
        if (!(await setPilotStatus(sql, p.id, ['results_ready'], 'decided', { decision: input.decision, decisionNote: input.note, decidedByUserId: ctx.actor.userId as string, decisionRecordId: drId, decidedAt: ctx.now }))) return qfail('invalidTransition');
        const e = await ctx.emit(QualityPilotDecided, { pilot_round_id: tid('plt', p.id), project_id: tid('prj', p.projectId), decision: input.decision, decision_record_id: tid('dcr', drId) }, { aggregateId: p.id, tenantId: p.labOrgId });
        if (!e.ok) return e;
        return ok({ pilotRoundId: p.id, decision: input.decision, decisionRecordId: drId });
      });
    }),
});
