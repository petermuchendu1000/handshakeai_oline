/**
 * `labs.SendSow` (13 §5.1.3, §3.7, §4.3 item 2): lint, required sections, the wind-down estimate, notice days at the
 * C2 minimum for the planned length, pay-share disclosure set; then the content hash, the previous open version
 * superseded, `scoping → contracting` on the first send, `SLA-SOW-DRAFT` stopped, `labs.sow.sent`.
 */
import { LabsProjectPhaseChanged, LabsSowSent } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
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
    const threshold = await numberParam(ctx, 'C2.long_engagement_threshold_days');
    if (!threshold.ok) return threshold;
    const t = version.terms;
    // C2's minimum notice is two parameters and the SOW's planned length selects one (13 §4.8 item 1, D-39).
    // Only the selected one is read. `C2.min_notice_days.short` has no decided value and is deliberately not
    // seeded (`docs/founder_decisions_needed.md` §4, §4g item 1), so reading both — as this did, to take the
    // larger as "the conservative reading" — refused EVERY SendSow with `PLATFORM.PARAMETER_MISSING`, whatever
    // the SOW's length. That is the whole contracting path: the phase machine moves `scoping → contracting`
    // only inside SendSow and `contracting → panel_forming` only on full execution (13 §3.4), so no project
    // could reach a phase in which an engagement may be opened, and `OpenEngagement` answered
    // `sow_not_signed` for a SOW that could never have been sent. `DefineEngagement` was corrected the same
    // way (§4g item 1) and this is the same defect one command later.
    //
    // With no planned dates the long-engagement minimum applies: D-39 sets `.long` for engagements over four
    // weeks and says nothing about shorter ones, so an unknown length is read as the longer case rather than
    // assumed to be the shorter. A SOW planned at or under the threshold still fails closed on `.short`, which
    // is the correct answer until the founder sets it.
    const plannedDays = t.planned_start_on && t.planned_end_on ? civilDaysBetween(t.planned_start_on, t.planned_end_on) : null;
    const minimumNotice = await numberParam(ctx, plannedDays === null || plannedDays > threshold.value.value ? 'C2.min_notice_days.long' : 'C2.min_notice_days.short');
    if (!minimumNotice.ok) return minimumNotice;
    const minimum = minimumNotice.value.value;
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
