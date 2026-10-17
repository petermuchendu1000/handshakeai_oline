/**
 * The commands 25 §5.4's consumers call. Each authorises only its consumer's system actor (`ops.on_*`), is
 * idempotent (receipts in 26 make redelivery a no-op; the commands also check state), and never writes SQL from the
 * subscriber itself (37 §6). Signals from other modules' events are created through RecordSignal: rules and events
 * raise signals only; no consumer restricts, locks, dismisses or finds fraud (AP4).
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { RULE_PARAM_SCHEMAS, sharedDestination } from '../domain/rules';
import * as cases from '../infra/cases-repo';
import { numberConfig, sql } from '../infra/db';
import * as register from '../infra/register-repo';
import * as signalsRepo from '../infra/signals-repo';
import { callUpstream, GetPayoutFingerprintMatches } from '../infra/upstream';
import * as welfare from '../infra/welfare-repo';
import { closeCase, OpenCase } from './cases';
import { openWelfareRequest } from './welfare';
import { reverseFraud } from './fraud';
import { recordExposure } from './protected';
import { recomputeClaimability } from './register';
import { recordSignal } from './signals';
import { audit, isSystemFor } from './support';

const uuid = z.uuid();

/** Signals raised from other modules' events (25 §5.4). `dedupe_key` is the source event id (idempotent intake). */
export const RecordModuleSignal = defineCommand({
  name: 'ops.RecordModuleSignal',
  consequential: false,
  input: z.object({
    sourceEventId: uuid,
    sourceEventType: z.string(),
    subjectPractitionerId: uuid,
    signalType: z.enum(['identity_mismatch', 'credential_forgery', 'takeover_suspected', 'other_report', 'payout_anomaly', 'authenticity_escalation']),
    severity: z.enum(['low', 'medium', 'high', 'critical']),
    sourceRef: z.string().max(120).optional(),
    labOrgId: uuid.optional(),
    facts: z.record(z.string(), z.unknown()).default({}),
  }),
  output: z.object({ signalId: uuid.nullable(), isExisting: z.boolean() }),
  authorize: (actor) => actor.kind === 'system' && (actor.job ?? '').startsWith('ops.on_'),
  handler: async (ctx, input) => {
    const r = await recordSignal(ctx, {
      sourceKind: 'module_event', signalType: input.signalType, severity: input.severity, subjectPractitionerId: input.subjectPractitionerId,
      ...(input.labOrgId ? { labOrgId: input.labOrgId } : {}), facts: { ...input.facts, source_event_type: input.sourceEventType },
      dedupeKey: `event:${input.sourceEventId}`, sourceEventId: input.sourceEventId, ...(input.sourceRef ? { sourceRef: input.sourceRef } : {}),
    });
    return r.ok ? ok({ signalId: r.value.signalId, isExisting: r.value.isExisting }) : r;
  },
});

/** `pay.payout_method.changed` → evaluate `shared_payout_destination` (active rule only; fingerprint equality from 17). */
export const EvaluatePayoutDestination = defineCommand({
  name: 'ops.EvaluatePayoutDestination',
  consequential: false,
  input: z.object({ sourceEventId: uuid, payoutMethodId: z.string().min(1), subjectPractitionerId: uuid }),
  output: z.object({ outcome: z.enum(['rule_inactive', 'input_unavailable', 'no_hit', 'signal']), signalId: uuid.nullable() }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_payout_method_changed']),
  handler: async (ctx, input) => {
    const rule = await signalsRepo.activeRuleByKey(ctx.tx, 'shared_payout_destination');
    if (!rule) return ok({ outcome: 'rule_inactive' as const, signalId: null });
    const params = RULE_PARAM_SCHEMAS.shared_payout_destination.safeParse(rule.params);
    const matches = await callUpstream(ctx.query, ctx.tx, GetPayoutFingerprintMatches, { payoutMethodId: input.payoutMethodId });
    if (!matches.available || !params.success) return ok({ outcome: 'input_unavailable' as const, signalId: null });
    if (!sharedDestination(matches.value.matchingPractitionerIds, input.subjectPractitionerId, params.data.min_practitioners)) return ok({ outcome: 'no_hit' as const, signalId: null });
    const r = await recordSignal(ctx, {
      sourceKind: 'rule', ruleId: rule.id, signalType: 'payout_anomaly', severity: (rule.severityDefault as 'low' | 'medium' | 'high' | 'critical') ?? 'medium',
      subjectPractitionerId: input.subjectPractitionerId, facts: { matching_practitioners: matches.value.matchingPractitionerIds.length }, dedupeKey: `shared_payout_destination:${input.subjectPractitionerId}:${input.sourceEventId}`, sourceEventId: input.sourceEventId,
    });
    return r.ok ? ok({ outcome: 'signal' as const, signalId: r.value.signalId }) : r;
  },
});

/** `quality.investigation.finding_recorded` with `restriction_proposed`: a signal and an unassigned case with the evidence linked. */
export const OpenCaseFromAuthenticityFinding = defineCommand({
  name: 'ops.OpenCaseFromAuthenticityFinding',
  consequential: true,
  reasonFamily: 'TS-CASE',
  input: z.object({ sourceEventId: uuid, investigationId: z.string().min(1), subjectPractitionerId: uuid, evidenceItemIds: z.array(z.string()).max(50), decisionRecordId: z.string().optional() }),
  output: z.object({ caseId: uuid.nullable(), signalId: uuid }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_authenticity_finding']),
  handler: async (ctx, input) => {
    const s = await recordSignal(ctx, {
      sourceKind: 'module_event', signalType: 'authenticity_escalation', severity: 'high', subjectPractitionerId: input.subjectPractitionerId,
      facts: { investigation: input.investigationId }, dedupeKey: `event:${input.sourceEventId}`, sourceEventId: input.sourceEventId, sourceRef: input.investigationId,
    });
    if (!s.ok) return s;
    const signal = await signalsRepo.findSignal(ctx.tx, s.value.signalId);
    if (!signal || signal.status !== 'new') return ok({ caseId: signal?.caseId ?? null, signalId: s.value.signalId });
    const opened = await OpenCase.handler(ctx, {
      caseType: 'undisclosed_ai_use', signalIds: [signal.id], subjectPractitionerId: input.subjectPractitionerId, origin: 'quality_investigation', originRef: input.investigationId,
      reasoning: 'Opened from a human authenticity finding (A-15) that proposed a restriction; a T&S investigator reviews the evidence before anything else happens.',
      assignToMe: false, evidence: input.evidenceItemIds.map((id) => ({ evidenceItemId: toUuid(id), role: 'analysis' as const, isDetectorOutput: false })),
    });
    return opened.ok ? ok({ caseId: opened.value.caseId, signalId: s.value.signalId }) : opened;
  },
});

/** `work.problem_report.submitted` (harmful content) → welfare request, idempotent on `problem_report_id`. */
export const OpenWelfareFromProblemReport = defineCommand({
  name: 'ops.OpenWelfareFromProblemReport',
  consequential: false,
  input: z.object({ problemReportId: uuid, practitionerId: uuid, briefId: uuid.optional(), labOrgId: uuid.optional() }),
  output: z.object({ welfareRequestId: uuid, isExisting: z.boolean() }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_problem_report']),
  handler: async (ctx, input) => {
    const r = await openWelfareRequest(ctx, { practitionerId: input.practitionerId, kind: 'harmful_content_report', sourcePageId: 'W-08', problemReportId: input.problemReportId, ...(input.briefId ? { briefId: input.briefId } : {}), ...(input.labOrgId ? { labOrgId: input.labOrgId } : {}), origin: { module: 'work', ref: input.problemReportId } });
    return r.ok ? ok({ welfareRequestId: r.value.welfareRequestId, isExisting: r.value.isExisting }) : r;
  },
});

/** `work.time_correction.decided`: a correcting exposure entry (never an update). */
export const CorrectExposure = defineCommand({
  name: 'ops.CorrectExposure',
  consequential: false,
  input: z.object({ workSessionId: uuid, deltaSeconds: z.number().int(), outcome: z.string() }),
  output: z.object({ corrected: z.boolean() }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_time_correction']),
  handler: async (ctx, input) => {
    if (!['approved', 'accepted', 'granted', 'partly_approved'].includes(input.outcome)) return ok({ corrected: false });
    const entry = await welfare.entryForSession(ctx.tx, input.workSessionId);
    if (!entry) return ok({ corrected: false });
    const rows = await sql(ctx.tx)<{ lab_org_id: string; engagement_id: string; brief_id: string | null; category_keys: string[] }[]>`select lab_org_id, engagement_id, brief_id, category_keys from ops.exposure_session_entries where id = ${entry.id}`;
    const e = rows[0];
    if (!e) return ok({ corrected: false });
    const r = await recordExposure(ctx, { workSessionId: input.workSessionId, practitionerId: entry.practitionerId, engagementId: e.engagement_id, labOrgId: e.lab_org_id, ...(e.brief_id ? { briefId: e.brief_id } : {}), categoryKeys: e.category_keys, focusedSeconds: Math.max(0, entry.latestSeconds + input.deltaSeconds), startedAt: `${entry.exposureOn}T12:00:00.000Z`, correction: true });
    return r.ok ? ok({ corrected: !r.value.isExisting }) : r;
  },
});

// ---- Appeals flowing back into the case (25 §4.4) ----------------------------------------------------------------

export const ApplyAppealSubmitted = defineCommand({
  name: 'ops.ApplyAppealSubmitted',
  consequential: false,
  input: z.object({ originalDrId: z.string().min(1), appealId: z.string().min(1) }),
  output: z.object({ caseId: uuid.nullable() }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_appeal_submitted']),
  handler: async (ctx, input) => {
    const c = await cases.caseByDecision(ctx.tx, toUuid(input.originalDrId));
    if (!c || c.stage !== 'notice_sent') return ok({ caseId: null });
    return ctx.asWriter('ops', async (w) => {
      const u = await cases.updateCase(w, c.id, 'notice_sent', { stage: 'under_review' });
      if (!u.ok) return u;
      await audit(ctx, 'appeal_submitted', 'ts_case', c.id, { appeal: input.appealId });
      return ok({ caseId: c.id });
    });
  },
});

export const ApplyAppealDecided = defineCommand({
  name: 'ops.ApplyAppealDecided',
  consequential: true,
  reasonFamily: 'TS-CASE',
  input: z.object({ originalDrId: z.string().min(1), appealDrId: z.string().min(1), outcome: z.string(), fraudReasonRemoved: z.boolean().default(false) }),
  output: z.object({ caseId: uuid.nullable(), outcome: z.string().nullable(), reversed: z.array(uuid) }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_appeal_decided']),
  handler: async (ctx, input) => {
    const c = await cases.caseByDecision(ctx.tx, toUuid(input.originalDrId));
    if (!c || c.stage === 'closed') return ok({ caseId: null, outcome: null, reversed: [] });
    const approvedFraud = (await cases.fraudOf(ctx.tx, c.id)).filter((f) => f.status === 'approved');
    const reverse = input.outcome === 'overturned' || (input.outcome === 'partly_upheld' && input.fraudReasonRemoved);
    const reversed: string[] = [];
    if (reverse) {
      for (const f of approvedFraud) {
        const r = await reverseFraud(ctx, { fraudFindingId: f.id, reasoning: 'The independent review overturned the decision that cited this fraud finding, so the finding is reversed and held pay is restored.', causeDrId: input.appealDrId, secondApproverRoles: [] });
        if (!r.ok) return r;
        reversed.push(f.id);
      }
    }
    const outcome = input.outcome === 'overturned' ? 'restriction_overturned' : approvedFraud.length > 0 && !reverse ? 'fraud_finding_upheld' : 'restriction_upheld';
    if (c.stage === 'notice_sent') {
      const u = await ctx.asWriter('ops', (w) => cases.updateCase(w, c.id, 'notice_sent', { stage: 'under_review' }));
      if (!u.ok) return u;
    }
    const closed = await closeCase(ctx, { caseId: c.id, outcome, reasoning: `Closed on the independent review's decision (${input.outcome}); the review's Decision Record is the cause.`, causeDrId: input.appealDrId });
    if (!closed.ok) return closed;
    return ok({ caseId: c.id, outcome, reversed });
  },
});

export const ApplyRestrictionLifted = defineCommand({
  name: 'ops.ApplyRestrictionLifted',
  consequential: true,
  reasonFamily: 'TS-CASE',
  input: z.object({ restrictionId: z.string().min(1), reason: z.string() }),
  output: z.object({ caseId: uuid.nullable() }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_restriction_lifted']),
  handler: async (ctx, input) => {
    if (input.reason === 'superseded') return ok({ caseId: null });
    const c = await cases.caseByRestriction(ctx.tx, toUuid(input.restrictionId));
    if (!c || c.stage !== 'notice_sent') return ok({ caseId: null });
    const closed = await closeCase(ctx, { caseId: c.id, outcome: 'restriction_lifted', reasoning: 'Closed because the restriction this case led to was lifted at its review date or by decision.' });
    return closed.ok ? ok({ caseId: c.id }) : closed;
  },
});

/** `standing.account_review.*`, `standing.restriction.imposed`, `standing.appeal.escalated|withdrawn` (only when a case links). */
export const SyncCaseStage = defineCommand({
  name: 'ops.SyncCaseStage',
  consequential: false,
  input: z.object({ eventType: z.string(), accountReviewId: z.string().optional(), restrictionId: z.string().optional() }),
  output: z.object({ caseId: uuid.nullable() }),
  authorize: (actor) => isSystemFor(actor, ['ops.sync_case_stage']),
  handler: async (ctx, input) => {
    const c = input.accountReviewId ? await cases.caseByAccountReview(ctx.tx, toUuid(input.accountReviewId)) : input.restrictionId ? await cases.caseByRestriction(ctx.tx, toUuid(input.restrictionId)) : null;
    if (!c || c.stage === 'closed') return ok({ caseId: null });
    return ctx.asWriter('ops', async (w) => {
      if (c.practitionerInformedAt === null && (input.eventType === 'standing.account_review.opened' || input.eventType === 'standing.restriction.imposed')) {
        const u = await cases.updateCase(w, c.id, null, { practitioner_informed_at: ctx.now });
        if (!u.ok) return u;
      }
      await audit(ctx, 'sync_stage', 'ts_case', c.id, { event: input.eventType });
      return ok({ caseId: c.id });
    });
  },
});

// ---- Register consumers ------------------------------------------------------------------------------------------

/** `content.copy_gate.changed` → `commitment_claims` upsert; never moves claimability (35 R-116). */
export const UpsertCommitmentClaim = defineCommand({
  name: 'ops.UpsertCommitmentClaim',
  consequential: false,
  input: z.object({ commitment: z.string().min(1), copyGateKey: z.string().min(1).max(200), pageIds: z.array(z.string().regex(/^[MEWLAS]-[0-9]{2,3}$/)).default([]), isLiveVariant: z.boolean(), observedAt: z.iso.datetime({ offset: true }) }),
  output: z.object({ claimed: z.boolean() }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_copy_gate_changed']),
  handler: async (ctx, input) => {
    const c = /^C\d+$/.test(input.commitment) ? await register.findCommitment(ctx.tx, { code: input.commitment }) : await register.findCommitment(ctx.tx, { id: toUuid(input.commitment) });
    if (!c) return ok({ claimed: false });
    return ctx.asWriter('ops', async (w) => {
      const u = await register.upsertClaim(w, { commitmentId: c.id, copyGateKey: input.copyGateKey, pageIds: input.pageIds, isLiveVariant: input.isLiveVariant, observedAt: input.observedAt });
      if (!u.ok) return u;
      return ok({ claimed: true });
    });
  },
});

/**
 * `ledger.metric_computation.completed`: a breach rate over the threshold records `breach_threshold_alert`
 * (revoking stays human).
 *
 * INERT TODAY, and the reason is a gap, not a bug in this file: the first line returns on an absent
 * `breachRateBps`, and 20's event carries no figure at all — not `breach_rate_bps`, not any value — because a
 * computation's figures live in `ledger.metric_values`, one row per scope and component. So this command has never
 * written an alert, and `ops.claim_breach_alert_threshold_bps` reads as a live control while nothing consults it.
 * Which metric key counts as a commitment's breach rate, at which scope and in which unit, is the decision that
 * has to land first: 25 §11 Q-25-18 and 20 §11 Q-20.14. It is left wired, because the day that figure arrives this
 * is what consumes it — but it is said here so the next reader does not take the subscription for an alert.
 */
export const RecordMetricComputed = defineCommand({
  name: 'ops.RecordMetricComputed',
  consequential: false,
  input: z.object({ metricKey: z.string(), computationId: z.string(), breachRateBps: z.number().int().nonnegative().optional() }),
  output: z.object({ alerted: z.array(z.string()) }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_metric_computed']),
  handler: async (ctx, input) => {
    if (input.breachRateBps === undefined) return ok({ alerted: [] });
    const threshold = await numberConfig(ctx.tx, 'ops.claim_breach_alert_threshold_bps', ctx.now);
    if (threshold === null || input.breachRateBps <= threshold) return ok({ alerted: [] });
    const alerted: string[] = [];
    for (const c of await register.listCommitments(ctx.tx)) {
      if (c.claimability !== 'claimed' && c.claimability !== 'claimable') continue;
      const v = (await register.versionsOf(ctx.tx, c.id)).find((x) => x.status === 'effective');
      if (!v?.metricKeys.includes(input.metricKey)) continue;
      const r = await ctx.asWriter('ops', async (w) => {
        const ev = await register.insertStatusEvent(w, { commitmentId: c.id, from: c.claimability, to: c.claimability, kind: 'breach_threshold_alert', causeRef: input.computationId, drId: null });
        if (!ev.ok) return ev;
        return register.updateCommitment(w, c.id, { last_breach_at: ctx.now });
      });
      if (!r.ok) return r;
      alerted.push(c.code);
    }
    return ok({ alerted });
  },
});

/** `iam.staff_access.*` → recompute the two-person commitments (staffing sufficiency, K4, D-73). */
export const RecomputeTwoPersonCommitments = defineCommand({
  name: 'ops.RecomputeTwoPersonCommitments',
  consequential: false,
  input: z.object({ cause: z.string().max(200) }),
  output: z.object({ results: z.array(z.object({ code: z.string(), to: z.string() })) }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_staff_access_changed']),
  handler: async (ctx, input) => {
    const results: { code: string; to: string }[] = [];
    for (const c of (await register.listCommitments(ctx.tx)).filter((x) => x.requiresTwoPerson)) {
      const r = await recomputeClaimability(ctx, c.id, input.cause);
      if (!r.ok) return r;
      results.push({ code: r.value.code, to: r.value.to });
    }
    return ok({ results });
  },
});

