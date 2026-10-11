/**
 * A-21 and A-22 reads (25 §5.2): signals (reporter identity and report text masked unless the reader may reveal
 * them), open and closed cases, protective locks, rules, one case with its locker, findings, proposals and fraud
 * findings, and the practitioner-notice preview. Staff see a pseudonym and internal id, never a name (Ops §0.8).
 */
import { lintBannedWords } from '@pantheons/lexicon';
import { GetCase, GetProposalPreview, ListSignalsAndCases } from '@pantheons/contracts/ops';
import { defineQuery, ok, type QueryContext } from '@pantheons/kernel';
import { evaluateProposalGuards } from '../domain/proposal-guards';
import { practitionerPseudonym } from '../domain/pseudonym';
import * as cases from '../infra/cases-repo';
import { atReq, commitmentParameter, guarded, sql, staffCan, textOf } from '../infra/db';
import { isExcluded } from '../infra/kernel';
import * as signalsRepo from '../infra/signals-repo';
import { asUpstream, callUpstream, ListRestrictions, RenderPractitionerNotice } from '../infra/upstream';
import * as welfare from '../infra/welfare-repo';
import { guardFacts } from '../commands/proposals';

const isStaff = (actor: QueryContext['actor']) => actor.kind === 'staff' && actor.userId !== null;

type SignalSql = { id: string; source_kind: 'rule' | 'report' | 'staff' | 'module_event'; rule_id: string | null; signal_type: string; severity: 'low' | 'medium' | 'high' | 'critical'; subject_practitioner_id: string; lab_org_id: string | null; status: 'new' | 'triaged_to_case' | 'dismissed' | 'merged'; case_id: string | null; detected_at: Date; report_text: string | null; reporter_kind: string | null };

async function signalRows(ctx: QueryContext, where: string, params: unknown[]) {
  const rows = await sql(ctx.tx).unsafe<(SignalSql & { rule_key: string | null; version_no: number | null; related: number })[]>(
    `select s.id, s.source_kind, s.rule_id, s.signal_type, s.severity, s.subject_practitioner_id, s.lab_org_id, s.status, s.case_id, s.detected_at, s.report_text, s.reporter_kind,
            r.rule_key, r.version_no,
            (select count(*)::int from ops.ts_signals o where o.subject_practitioner_id = s.subject_practitioner_id and o.id <> s.id and o.status = 'new') as related
       from ops.ts_signals_masked s left join ops.ts_rules r on r.id = s.rule_id where ${where} order by s.detected_at desc limit 200`,
    params as never[],
  );
  return rows.map((r) => ({
    id: r.id, sourceKind: r.source_kind, ruleKey: r.rule_key, ruleVersion: r.version_no, signalType: r.signal_type, severity: r.severity, subjectPractitionerId: r.subject_practitioner_id,
    subjectPseudonym: practitionerPseudonym(r.subject_practitioner_id), labOrgId: r.lab_org_id, status: r.status, caseId: r.case_id, relatedSignals: r.related, detectedAt: atReq(r.detected_at),
    reportTextMasked: r.reporter_kind !== null && r.report_text === null, reportText: r.report_text,
  }));
}

async function caseRow(ctx: QueryContext, c: cases.CaseRow) {
  const fraud = await cases.fraudOf(ctx.tx, c.id);
  const proposals = await cases.proposalsOf(ctx.tx, c.id);
  return {
    id: c.id, ref: c.ref, caseType: c.caseType, stage: c.stage, subjectPractitionerId: c.subjectPractitionerId, subjectPseudonym: practitionerPseudonym(c.subjectPractitionerId),
    labOrgId: c.labOrgId, assignedToMe: c.assignedInvestigatorId === ctx.actor.userId, assigned: c.assignedInvestigatorId !== null, practitionerInformed: c.practitionerInformedAt !== null,
    payHeld: proposals.some((p) => p.payEffect === 'hold_lines' && (p.status === 'proposed' || p.status === 'approved')) || fraud.some((f) => f.status === 'proposed' || f.status === 'approved'),
    accountRequestStatus: c.accountRequestStatus, accountResponseDueAt: c.accountResponseDueAt, openedAt: c.createdAt, closedAt: c.closedAt, outcome: c.outcome,
  };
}

export const listSignalsAndCases = defineQuery(ListSignalsAndCases, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    const signals = await signalRows(ctx, `s.status = 'new'`, []);
    const open = await cases.listCases(ctx.tx, { open: true, limit: input.limit });
    const closed = await cases.listCases(ctx.tx, { open: false, limit: input.limit, closedSinceDays: 90 });
    // 18's `ListActiveRestrictions` is active by definition and takes a page limit.
    const restrictions = await callUpstream(ctx.query, ctx.tx, ListRestrictions, { limit: input.limit });
    const locks = await welfare.listLocks(ctx.tx, input.limit);
    const reviewDue = new Map<string, string | null>();
    for (const l of locks) {
      const r = await guarded(ctx.tx, (s) => s<{ due_at: Date | null }[]>`select due_at from platform.sla_clocks where id = ${l.reviewClockId}`);
      reviewDue.set(l.id, r.ok && r.value[0]?.due_at ? r.value[0].due_at.toISOString() : null);
    }
    const rules = await signalsRepo.listRules(ctx.tx);
    return ok({
      signals,
      openCases: await Promise.all(open.map((c) => caseRow(ctx, c))),
      closedCases: await Promise.all(closed.map((c) => caseRow(ctx, c))),
      restrictions: asUpstream(restrictions.available ? { available: true as const, value: restrictions.value.map((r) => ({ restrictionId: r.restrictionId, scope: r.scope, kind: r.kind, reviewOn: r.reviewOn, caseRef: r.accountReviewRef })) } : restrictions, ctx.now),
      locks: locks.map((l) => ({ id: l.id, subjectPseudonym: practitionerPseudonym(l.practitionerId), practitionerId: l.practitionerId, trigger: l.trigger, status: l.status, appliedAt: l.appliedAt, appliedByMe: l.appliedBy === ctx.actor.userId, reviewDueAt: reviewDue.get(l.id) ?? null, notified: l.notifiedMessageId !== null, recoveryRequirements: l.recoveryRequirements })),
      rules: rules.map((r) => ({ id: r.id, ruleKey: r.ruleKey, versionNo: r.versionNo, status: r.status, signalType: r.signalType, detectorKind: r.detectorKind, inputs: r.inputs, evaluationMode: r.evaluationMode })),
    } as never);
  },
});

export const getCase = defineQuery(GetCase, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    const c = await cases.findCase(ctx.tx, input.caseId);
    if (!c) return ok(null);
    const [findings, locker, caseSignals, proposals, fraud, prior] = await Promise.all([
      cases.findings(ctx.tx, c.id), cases.locker(ctx.tx, c.id), cases.caseSignals(ctx.tx, c.id), cases.proposalsOf(ctx.tx, c.id), cases.fraudOf(ctx.tx, c.id), cases.casesOfSubject(ctx.tx, c.subjectPractitionerId, c.id),
    ]);
    const signals = (await signalRows(ctx, `s.case_id = $1`, [c.id])).map((s) => ({ ...s, isIndependent: caseSignals.find((x) => x.signalId === s.id)?.isIndependent ?? true }));
    const findingRows = await Promise.all(
      findings.map(async (f) => ({
        id: f.id, findingNo: f.findingNo, category: f.category, ruleRefKind: f.ruleRefKind, ruleRef: f.ruleRef, statement: await textOf(ctx.tx, f.statementSha256), withdrawn: f.withdrawn, recordedAt: f.recordedAt,
        evidenceCount: locker.filter((e) => e.findingId === f.id).length, nonRuleOutputEvidenceCount: locker.filter((e) => e.findingId === f.id && e.role !== 'rule_output').length,
      })),
    );
    const proposalRows = await Promise.all(
      proposals.map(async (p) => ({
        id: p.id, versionNo: p.versionNo, status: p.status, scope: p.scope, engagementId: p.engagementId, isInterim: p.isInterim, reviewOn: p.reviewOn, reasonCode: p.reasonCode,
        reasoning: await textOf(ctx.tx, p.reasoningSha256), payEffect: p.payEffect, holdIds: p.holdIds, evidenceItemIds: p.evidenceItemIds, previewChecklist: p.previewChecklist,
        proposedByMe: p.proposedBy === ctx.actor.userId, proposedAt: p.proposedAt, approvedAt: p.approvedAt, decisionDrId: p.decisionDrId, restrictionId: p.restrictionId, accountReviewId: p.accountReviewId,
      })),
    );
    const standard = await commitmentParameter<string>(ctx.tx, 'C5.fraud_standard_of_proof', ctx.now);
    const draft = proposals.find((p) => p.status === 'draft');
    const missing = draft
      ? evaluateProposalGuards(await guardFacts(ctx as never, c, draft, false, { reason_specific: true, evidence_visible_or_redacted: true, review_route_shown: true, pay_effect_stated: true, no_banned_words: true, dr_id_placeholder: true })).map((f) => `${f.guard}:${f.error}`)
      : ['no_draft'];
    const excluded = await isExcluded(ctx.tx, c.id, ctx.actor.userId);
    return ok({
      header: { ...(await caseRow(ctx, c)), caseGroupId: c.caseGroupId, origin: c.origin, originRef: c.originRef, accountReviewId: c.accountReviewId, assigneeIsMe: c.assignedInvestigatorId === ctx.actor.userId },
      // 18 exposes the exclusion set to writer roles only; the viewer's own exclusion is known from the RLS helper.
      exclusions: { available: false as const, since: ctx.now },
      signals,
      findings: findingRows,
      evidence: locker.map((e) => ({ evidenceItemId: e.evidenceItemId, findingId: e.findingId, role: e.role, isDetectorOutput: e.isDetectorOutput, isPractitionerVisible: e.isPractitionerVisible, redactionReasonCode: e.redactionReasonCode, linkedAt: e.linkedAt })),
      proposals: proposalRows,
      fraudFindings: fraud.map((f) => ({ id: f.id, status: f.status, amountMinor: f.amountMinor, currency: f.currency, payLineCount: f.affectedPayLineIds.length, standardOfProof: typeof standard?.value === 'string' ? standard.value : null, proposedByMe: f.proposedBy === ctx.actor.userId, proposedAt: f.proposedAt, approvedAt: f.approvedAt, approverRole: f.approverRole, drId: f.drId, reversedAt: f.reversedAt })),
      priorCases: prior.map((p) => ({ id: p.id, ref: p.ref, caseType: p.caseType, outcome: p.outcome, closedAt: p.closedAt })),
      guards: { canPropose: missing.length === 0, missing },
      viewer: { excluded, canApprove: await staffCan(ctx.tx, 'ts_cases:approve', c.labOrgId), isAppealsReviewer: (ctx.actor.staffRoles ?? []).includes('appeals_reviewer') },
    } as never);
  },
});

export const getProposalPreview = defineQuery(GetProposalPreview, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    const p = await cases.findProposal(ctx.tx, input.proposalId);
    if (!p) return ok({ proposalId: input.proposalId, preview: { available: false as const, since: ctx.now }, checklist: {}, bannedTerms: [], appealSlaBusinessDays: null } as never);
    const reasoning = (await textOf(ctx.tx, p.reasoningSha256)) ?? '';
    const sla = await commitmentParameter<number>(ctx.tx, 'C4.appeal_sla_business_days', ctx.now);
    const notice = await callUpstream(ctx.query, ctx.tx, RenderPractitionerNotice, {
      typeKey: 'standing.restriction_imposed',
      facts: { reason_text: reasoning, scope: p.scope, review_on: p.reviewOn, pay_effect: p.payEffect, appeal_sla_business_days: sla?.value ?? null, dr_id: 'DR-…' } as never,
      locale: ctx.actor.locale,
      timeZone: ctx.actor.timeZone,
    });
    const text = notice.available ? notice.value.textBody : '';
    const banned = text ? lintBannedWords(text, { audience: 'practitioner', standing: true }).map((f) => f.termId) : [];
    return ok({
      proposalId: p.id,
      preview: asUpstream(notice.available ? { available: true as const, value: { templateVersionId: notice.value.templateVersionId, subject: notice.value.subject, textBody: notice.value.textBody, bodySha256: notice.value.bodySha256 } } : notice, ctx.now),
      checklist: p.previewChecklist,
      bannedTerms: [...new Set(banned)],
      appealSlaBusinessDays: typeof sla?.value === 'number' ? sla.value : null,
    } as never);
  },
});
