/**
 * quality.ComputeAgreement (16 §5.1, §3.12, §4.8; A-11, L-11; system jobs and events, QA lead, data owner): one run
 * over the observations frozen at `asOf` with the active method version (C6): input hash, seeded intervals,
 * snapshots for every scope, pilot criteria and alerts. One open run per (project, trigger) (QUALITY.RUN_IN_PROGRESS).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { runSeedHex } from '../domain/agreement';
import { isDataOwner, isQaLead, staffCan } from '../infra/access';
import { activeMethod, insertRun, openRun } from '../infra/measurement';
import { guarded, q } from '../infra/sql';
import { qfail } from './common';
import { computeRun } from './compute-core';

export const COMPUTE_TRIGGERS = ['schedule_daily', 'schedule_weekly', 'batch_prepared', 'pilot_results', 'ceiling_measurement', 'gold_change', 'manual_recompute', 'ledger_freeze'] as const;

export const ComputeAgreement = defineCommand({
  name: 'quality.ComputeAgreement',
  input: z.object({
    projectId: z.uuid().nullable(),
    labOrgId: z.uuid().nullable().default(null),
    trigger: z.enum(COMPUTE_TRIGGERS),
    asOf: z.iso.datetime({ offset: true }).optional(),
    batchId: z.uuid().nullable().default(null),
    batchItemIds: z.array(z.uuid()).max(50000).nullable().default(null),
    pilotRoundId: z.uuid().nullable().default(null),
  }),
  output: z.object({ runId: z.uuid(), snapshots: z.number().int(), observationCount: z.number().int() }),
  consequential: false,
  errors: ['QUALITY.RUN_IN_PROGRESS', 'QUALITY.METHOD_NOT_ACTIVE'],
  authorize: (a) => isSystem(a) || isQaLead(a) || isDataOwner(a),
  handler: async (ctx, input) => {
    if (!isSystem(ctx.actor) && !(await staffCan(ctx.tx, 'quality:read', input.labOrgId))) return qfail('notFound');
    return ctx.asWriter('quality', async (w) => {
      const method = await activeMethod(w, 'AGR');
      if (!method) return qfail('methodNotActive');
      if (await openRun(w, input.projectId, input.trigger)) return qfail('runInProgress');
      let labOrgId = input.labOrgId;
      if (input.projectId && !labOrgId) {
        const rows = await q(w)<{ lab_org_id: string }[]>`select lab_org_id from quality.review_policies where project_id = ${input.projectId} limit 1`;
        labOrgId = rows[0]?.lab_org_id ?? null;
      }
      if (input.projectId && !labOrgId) return qfail('notFound', { reason: 'project_unknown_to_quality' });
      const asOf = input.asOf ?? ctx.now;
      return guarded(w, async (sql) => {
        const runId = crypto.randomUUID();
        await insertRun(sql, { id: runId, labOrgId, projectId: input.projectId, trigger: input.trigger, methodVersionId: method.id, asOf, seedHex: runSeedHex(runId, method.specSha256) });
        const result = await computeRun(ctx, sql, w, { runId, labOrgId, projectId: input.projectId, trigger: input.trigger, asOf, batchId: input.batchId, batchItemIds: input.batchItemIds, pilotRoundId: input.pilotRoundId }, method);
        if (!result.ok) return result;
        return ok({ runId, ...result.value });
      });
    });
  },
});
