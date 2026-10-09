/**
 * quality.StartPilotRound (16 §5.1, §3.9, §4.7; A-07, L-10; delivery lead): project phase `pilot`; the engagement's
 * active policy must be the pilot policy (full overlap, ≥ 3 authors). Exit criteria are copied from the SOW.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isDeliveryLead, staffCan } from '../infra/access';
import { activePolicy } from '../infra/assessments';
import { insertPilot, upsertCriterion } from '../infra/pilots';
import { guarded } from '../infra/sql';
import { callUpstream, LabsGetProject, LabsGetSow } from '../infra/upstream';
import { qfail } from './common';

const METRICS = ['agreement', 'ceiling_fraction', 'gold_accuracy', 'referee_reversal_rate', 'minutes_per_item', 'realism_share', 'manual'] as const;

export const StartPilotRound = defineCommand({
  name: 'quality.StartPilotRound',
  input: z.object({ labOrgId: z.uuid(), projectId: z.uuid(), engagementId: z.uuid(), standardVersionId: z.uuid(), goldSetVersionId: z.uuid().nullable().default(null), plannedItemCount: z.number().int().positive(), practitionerCount: z.number().int().nonnegative(), refereeCount: z.number().int().nonnegative() }),
  output: z.object({ pilotRoundId: z.uuid(), roundNo: z.number().int(), criteria: z.number().int() }),
  consequential: false,
  errors: ['QUALITY.PHASE_NOT_PILOT'],
  authorize: isDeliveryLead,
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'quality:read', input.labOrgId))) return qfail('notFound');
    const project = await callUpstream(ctx.query, ctx.tx, LabsGetProject, { projectId: input.projectId });
    if (!project.ok) return project;
    if (project.value.phase !== 'pilot') return qfail('phaseNotPilot', { phase: project.value.phase });
    const sow = await callUpstream(ctx.query, ctx.tx, LabsGetSow, { projectId: input.projectId });
    if (!sow.ok) return sow;
    return ctx.asWriter('quality', async (w) => {
      const policy = await activePolicy(w, input.engagementId);
      if (!policy || policy.dualAuthorRateBps !== 10000 || policy.authorsPerOverlapItem < 3) return qfail('policyOutOfRange', { reason: 'pilot_policy_required' });
      return guarded(w, async (sql) => {
        const p = await insertPilot(sql, input);
        let n = 0;
        for (const c of sow.value.exitCriteria) {
          const metric = (METRICS as readonly string[]).includes(c.metric) ? c.metric : 'manual';
          await upsertCriterion(sql, { labOrgId: input.labOrgId, pilotRoundId: p.id, sowVersionId: sow.value.sowVersionId, criterionKey: c.key, criterionText: c.text, metric, target: { op: c.op, value: c.value }, observed: null, evidenceSnapshotId: null, status: 'not_measurable' });
          n += 1;
        }
        return ok({ pilotRoundId: p.id, roundNo: p.roundNo, criteria: n });
      });
    });
  },
});
