/**
 * `labs.WithdrawStandardRelease` (13 §5.1.4, §4.7): before `effective_at` only, two-person; DR `STD-CHANGE/withdraw`
 * reversing the publish DR; release and version `withdrawn`; every release notice withdrawn with the reason (E-25 keeps
 * them, marked superseded); `SLA-RULE-GRACE` stopped (`withdrawn`); `labs.standard_release.withdrawn`.
 */
import { LabsStandardReleaseWithdrawn } from '@pantheons/contracts/labs';
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { lintReason } from '../domain/lint';
import { stopClock } from '../infra/clocks';
import { noticesForRelease } from '../infra/engagements-repo';
import { guarded } from '../infra/sql';
import { dbNow, getRelease, getStandard, withdrawRelease, withdrawVersion } from '../infra/standards-repo';
import { isStaffWith, staffCan, tid } from './_shared';
import { withdrawInternalNotice } from './_notices';

export const WithdrawStandardRelease = defineCommand({
  name: 'labs.WithdrawStandardRelease',
  input: z.object({ standardReleaseId: z.uuid(), withdrawalReason: z.string().trim().min(10).max(2000), secondApproverUserId: z.uuid(), reasoning: z.string().trim().min(10).max(4000) }),
  output: z.object({ standardReleaseId: z.uuid(), withdrawnNotices: z.number().int() }),
  consequential: true,
  reasonFamily: 'STD-CHANGE',
  errors: labsCodes('RELEASE_ALREADY_EFFECTIVE', 'SAME_PERSON_APPROVAL', 'REASON_LINT_FAILED'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const release = await getRelease(ctx.tx, input.standardReleaseId);
    if (!release) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'standard_releases:write', release.labOrgId))) return labsFail('FORBIDDEN');
    if (input.secondApproverUserId === ctx.actor.userId) return labsFail('SAME_PERSON_APPROVAL');
    if (release.status !== 'published' || Date.parse(await dbNow(ctx.tx)) >= Date.parse(release.effectiveAt)) return labsFail('RELEASE_ALREADY_EFFECTIVE');
    if (lintReason(input.withdrawalReason).length > 0) return labsFail('REASON_LINT_FAILED');
    const standard = await getStandard(ctx.tx, release.standardId);
    return ctx.asWriter('labs', async (w) => {
      const dr = await ctx.recordDecision({
        action: 'STD-CHANGE/withdraw', reasonCode: 'STD-CHANGE/withdraw', reasoning: input.reasoning, subject: { type: 'standard_release', id: release.id }, labOrgId: release.labOrgId,
        secondApproverUserId: input.secondApproverUserId, reversesDrId: release.decisionRecordId, commitments: ['C3'],
      });
      if (!dr.ok) return dr;
      // Every decision-record column in the schema is `uuid`, and the outbox envelope's `decision_record_id` is
      // cast `::uuid` as well, so the id reaches SQL in database form. The typed id (`dcr_…`) would raise
      // `invalid input syntax for type uuid`, abort the transaction, and then be reported as the abort (`25P02`)
      // rather than the type error.
      const decisionRecordId = toUuid(dr.value.decisionRecordId);
      const done = await guarded(w, async () => {
        if (!(await withdrawRelease(w, release.id, input.withdrawalReason, decisionRecordId))) return false;
        return withdrawVersion(w, release.standardVersionId);
      });
      if (!done.ok) return done;
      if (!done.value) return labsFail('RELEASE_ALREADY_EFFECTIVE');
      let withdrawn = 0;
      for (const n of await noticesForRelease(w, release.id)) {
        const r = await withdrawInternalNotice(ctx, w, { noticeId: n.id, engagementId: n.engagementId, labOrgId: n.labOrgId, reason: input.withdrawalReason, decisionRecordId });
        if (!r.ok) return r;
        if (r.value) withdrawn += 1;
      }
      if (release.slaClockId) await stopClock(w, release.slaClockId, 'withdrawn', { kind: 'staff', id: ctx.actor.userId, correlationId: ctx.actor.correlationId });
      const emitted = await ctx.emit(LabsStandardReleaseWithdrawn, { standard_release_id: tid('rel', release.id), standard_version_id: tid('std', release.standardVersionId) }, { aggregateId: release.id, tenantId: release.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'edit', objectType: 'standard_release', objectId: release.id, labOrgId: release.labOrgId, projectId: standard?.projectId ?? null, decisionRecordId, clientVisibility: 'visible', details: { status: 'withdrawn' } });
      return ok({ standardReleaseId: release.id, withdrawnNotices: withdrawn });
    });
  },
});
