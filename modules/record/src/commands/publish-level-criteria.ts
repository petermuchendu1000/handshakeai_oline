/**
 * record.PublishLevelCriteria (19 §3.9, §4.12; C17, C18): two-person (data_owner actor, finance_approver second). The
 * pay step must resolve to a rate card at this level in 17's published method (`pay.GetPublicPaySheet`); the
 * previous version is superseded; in-flight applications keep the version they applied under. DR
 * `LEVEL/publish_criteria`.
 */
import { RecordCriteriaPublished } from '@pantheons/contracts/record';
import { compareInstants, defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { staffCan } from '../infra/authz';
import { findCriteria, publishCriteria } from '../infra/levels';
import { PayGetPublicPaySheet } from '../infra/upstream';
import { decide } from './_ops/decisions';
import { fail, isStaffWith, typed } from './_support';

export const PublishLevelCriteria = defineCommand({
  name: 'record.PublishLevelCriteria',
  input: z.object({ criteriaVersionId: z.uuid(), effectiveFrom: z.iso.datetime({ offset: true }), secondApproverUserId: z.uuid(), reasoning: z.string().min(40).max(2000) }),
  output: z.object({ criteriaVersionId: z.uuid() }),
  consequential: true,
  reasonFamily: 'LEVEL',
  commitments: ['C17', 'C18'],
  errors: ['RECORD.PAY_STEP_MISSING', 'RECORD.DECISION_MODE_NOT_ALLOWED', 'RECORD.SECOND_APPROVER_REQUIRED', 'RECORD.LINT_FAILED'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'levels:configure'))) return fail(RECORD_ERRORS.forbidden);
    if (input.secondApproverUserId === ctx.actor.userId) return fail(RECORD_ERRORS.secondApproverRequired);
    const row = await findCriteria(ctx.tx, input.criteriaVersionId);
    if (!row) return fail(RECORD_ERRORS.notFound);
    if (row.status !== 'draft') return fail(RECORD_ERRORS.conflict);
    const effectiveFrom = new Date(input.effectiveFrom).toISOString();
    if (compareInstants(effectiveFrom as never, ctx.now) < 0) return fail({ ...RECORD_ERRORS.lintFailed, details: { reason: 'effective_from_in_past' } });
    if (row.pay_step_key !== null) {
      const sheet = await ctx.query(PayGetPublicPaySheet, ctx.tx, {});
      if (!sheet.ok) return fail({ ...RECORD_ERRORS.payStepMissing, details: { cause: sheet.error.code } });
      const found = sheet.value.rateMethodVersionId === row.pay_rate_method_version_id && sheet.value.steps.some((s) => s.levelCode === row.level_code && s.stepKey === row.pay_step_key);
      if (!found) return fail(RECORD_ERRORS.payStepMissing);
    } else if (row.level_code !== 'practitioner') {
      return fail(RECORD_ERRORS.payStepMissing);
    }
    return ctx.asWriter('record', async (w) => {
      const dr = await decide(ctx, {
        action: 'LEVEL/publish_criteria',
        reasonCode: 'LEVEL/criteria_published',
        reasoning: input.reasoning,
        subject: { type: 'level_criteria_version', id: row.id },
        commitments: ['C17', 'C18'],
        secondApproverUserId: input.secondApproverUserId,
      });
      if (!dr.ok) return dr;
      if (!(await publishCriteria(w, row.id, row.level_code, effectiveFrom, dr.value.decisionRecordId))) return fail(RECORD_ERRORS.conflict);
      const emitted = await ctx.emit(
        RecordCriteriaPublished,
        { criteria_version_id: typed.criteria(row.id), level_code: row.level_code, version_no: row.version_no, effective_from: effectiveFrom },
        { aggregateId: row.id },
      );
      if (!emitted.ok) return emitted;
      return ok({ criteriaVersionId: row.id });
    });
  },
});
