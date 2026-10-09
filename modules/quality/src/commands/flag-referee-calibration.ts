/**
 * quality.FlagRefereeCalibration (16 §5.1, §4.12; system job `quality.scan_referee_calibration`, or a QA lead for
 * `comment_reported` / `self_requested`): records a calibration flag — a signal, never a sanction (C4).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { QualityRefereeCalibrationFlagged } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { FLAG_RULE_VERSION } from '../domain/referee-flags';
import { isPractitioner, isQaLead } from '../infra/access';
import { insertFlag, qualificationById } from '../infra/referees';
import { guarded } from '../infra/sql';
import { qfail, tid } from './common';

export const FlagRefereeCalibration = defineCommand({
  name: 'quality.FlagRefereeCalibration',
  input: z.object({
    qualificationId: z.uuid(),
    kind: z.enum(['reversal_burst', 'reversal_rate_high', 'gold_accuracy_low', 'double_review_disagreement', 'comment_reported', 'self_requested']),
    metricValueBps: z.number().int().nullable().default(null),
    comparisonValueBps: z.number().int().nullable().default(null),
    n: z.number().int().nonnegative().nullable().default(null),
    windowStart: z.iso.datetime({ offset: true }).nullable().default(null),
    windowEnd: z.iso.datetime({ offset: true }).nullable().default(null),
  }),
  output: z.object({ flagId: z.uuid().nullable(), existing: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor) || isQaLead(actor) || isPractitioner(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const qual = await qualificationById(w, input.qualificationId);
      if (!qual) return qfail('notFound');
      if (isPractitioner(ctx.actor) && (input.kind !== 'self_requested' || qual.practitionerId !== ctx.actor.practitionerId)) return qfail('notFound');
      if (!isSystem(ctx.actor) && !isPractitioner(ctx.actor) && !['comment_reported', 'self_requested'].includes(input.kind)) return qfail('invalidDecision');
      return guarded(w, async (sql) => {
        const windowEnd = input.windowEnd ?? ctx.now;
        const id = await insertFlag(sql, { qualificationId: qual.id, practitionerId: qual.practitionerId, kind: input.kind, metricValueBps: input.metricValueBps, comparisonValueBps: input.comparisonValueBps, n: input.n, windowStart: input.windowStart, windowEnd, ruleVersion: FLAG_RULE_VERSION });
        if (!id) return ok({ flagId: null as string | null, existing: true });
        const e = await ctx.emit(QualityRefereeCalibrationFlagged, { flag_id: tid('rfl', id), qualification_id: tid('rfq', qual.id), kind: input.kind }, { aggregateId: id, subjectPractitionerId: qual.practitionerId });
        if (!e.ok) return e;
        return ok({ flagId: id, existing: false });
      });
    }),
});
