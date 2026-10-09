/**
 * `labs.SendSow` (13 §5.1.3, §3.7, §4.3 item 2): lint, required sections, the wind-down estimate, notice days at the
 * C2 minimum for the planned length, pay-share disclosure set; then the content hash, the previous open version
 * superseded, `scoping → contracting` on the first send, `SLA-SOW-DRAFT` stopped, `labs.sow.sent`.
 */
import { LabsProjectPhaseChanged, LabsSowSent } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { minimumNoticeDays } from '../domain/engagements';
import { labsCodes, labsFail } from '../domain/errors';
import { civilDaysBetween } from '../domain/notices';
import { sendSowErrorReason, sendSowProblems, sowHashInput } from '../domain/sow';
import { stopClock } from '../infra/clocks';
import { sha256Hex } from '../infra/hash';
import { getProject, getScopeForProject, insertPhaseChange, setPhase } from '../infra/projects-repo';
import { getSow, getSowVersion, sendVersion } from '../infra/sow-repo';
import { isStaffWith, numberParam, staffCan, tid } from './_shared';

export const SendSow = defineCommand({
  name: 'labs.SendSow',
  input: z.object({ sowVersionId: z.uuid() }),
  output: z.object({ sowVersionId: z.uuid(), contentSha256: z.string(), versionNo: z.number().int() }),
  consequential: false,
  errors: labsCodes('SOW_LINT_FAILED', 'SOW_REQUIRED_CLAUSE_MISSING', 'WIND_DOWN_ESTIMATE_REQUIRED', 'NOTICE_DAYS_BELOW_MINIMUM', 'SOW_IMMUTABLE'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const version = await getSowVersion(ctx.tx, input.sowVersionId);
    if (!version) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'sow:write', version.labOrgId))) return labsFail('FORBIDDEN');
    if (version.status !== 'draft') return labsFail('SOW_IMMUTABLE', { status: version.status });
    const sow = await getSow(ctx.tx, version.sowId);
    if (!sow) return labsFail('NOT_FOUND');
    const long = await numberParam(ctx, 'C2.min_notice_days.long');
    if (!long.ok) return long;
    const short = await numberParam(ctx, 'C2.min_notice_days.short');
    if (!short.ok) return short;
    const threshold = await numberParam(ctx, 'C2.long_engagement_threshold_days');
    if (!threshold.ok) return threshold;
    const t = version.terms;
    // Without planned dates the longer minimum applies (the conservative reading).
    const minimum = t.planned_start_on && t.planned_end_on
      ? minimumNoticeDays(civilDaysBetween(t.planned_start_on, t.planned_end_on), { long: long.value.value, short: short.value.value, longThresholdDays: threshold.value.value })
      : Math.max(long.value.value, short.value.value);
    const problems = sendSowProblems({ body: version.body, windDownEstimateMinor: t.wind_down_estimate_minor, practitionerNoticeDays: t.practitioner_notice_days, minimumNoticeDays: minimum, payShareDisclosure: t.pay_share_disclosure });
    const reason = sendSowErrorReason(problems);
    if (reason !== null) return labsFail(reason, { problems });
    const contentSha256 = await sha256Hex(sowHashInput(version.body, t as never));
    const project = await getProject(ctx.tx, sow.projectId);
    if (!project) return labsFail('NOT_FOUND');
    const scope = await getScopeForProject(ctx.tx, project.id);
    return ctx.asWriter('labs', async (w) => {
      if (!(await sendVersion(w, sow.id, version.id, contentSha256, ctx.actor.userId))) return labsFail('SOW_IMMUTABLE');
      if (project.phase === 'scoping' && sow.kind === 'initial') {
        if (await setPhase(w, project.id, 'scoping', 'contracting', false)) {
          const phaseChangeId = await insertPhaseChange(w, { labOrgId: project.labOrgId, projectId: project.id, changeKind: 'phase', fromPhase: 'scoping', toPhase: 'contracting', cause: 'sow_sent', causeEventId: null, reasonCode: null, decisionRecordId: null, actorKind: 'staff', recordedBy: ctx.actor.userId });
          const phased = await ctx.emit(LabsProjectPhaseChanged, { project_id: tid('prj', project.id), from_phase: 'scoping', to_phase: 'contracting', cause: 'sow_sent', phase_change_id: tid('phc', phaseChangeId) }, { aggregateId: project.id, tenantId: project.labOrgId });
          if (!phased.ok) return phased;
        }
        if (scope?.slaClockId) await stopClock(w, scope.slaClockId, 'sow_sent', { kind: 'staff', id: ctx.actor.userId, correlationId: ctx.actor.correlationId });
      }
      const sent = await ctx.emit(LabsSowSent, { sow_id: tid('sowd', sow.id), sow_version_id: tid('sow', version.id), version_no: version.versionNo, content_sha256: contentSha256 }, { aggregateId: sow.id, tenantId: sow.labOrgId });
      if (!sent.ok) return sent;
      await ctx.recordAudit({ action: 'publish', objectType: 'sow_version', objectId: version.id, labOrgId: sow.labOrgId, projectId: sow.projectId, clientVisibility: 'visible', details: { version_no: version.versionNo, content_sha256: contentSha256 } });
      return ok({ sowVersionId: version.id, contentSha256, versionNo: version.versionNo });
    });
  },
});
