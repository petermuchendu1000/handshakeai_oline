import { GetAppealCase } from '@pantheons/contracts/standing';
import { defineQuery, formatTypedId, hasStaffRole, ok } from '@pantheons/kernel';
import { automaticRemedies, OUTCOMES } from '../domain/appeals';
import { accountReview, appeal, attachmentsOf, decisionOf, exclusionsOf, findingsOf, reasonResponses, restrictionsOfReview, staffTexts } from '../infra/case-repo';
import { uuidOf } from '../commands/shared';
import { getDecisionRecord } from './get-decision-record';
import { accountReviewView } from './views';

/** `GetAppealCase` (18 §5.2; A-25): the assigned reviewer or the appeals lead; RLS keeps excluded users out (STD-12). */
export const getAppealCase = defineQuery(GetAppealCase, {
  authorize: (actor) => actor.kind === 'staff' && (hasStaffRole(actor, 'appeals_reviewer') || hasStaffRole(actor, 'appeals_lead')),
  handler: async (ctx, input) => {
    const id = uuidOf(input.appealId);
    const a = id ? await appeal(ctx.tx, id) : null;
    if (!a) return ok(null);
    const mine = a.assigned_reviewer_user_id === ctx.actor.userId;
    if (!mine && !hasStaffRole(ctx.actor, 'appeals_lead')) return ok(null);
    const review = a.account_review_id ? await accountReview(ctx.tx, a.account_review_id) : null;
    const [responses, attachments, exA, exR, decision] = await Promise.all([reasonResponses(ctx.tx, a.id), attachmentsOf(ctx.tx, a.id), exclusionsOf(ctx.tx, 'appeal', a.id), review ? exclusionsOf(ctx.tx, 'account_review', review.id) : Promise.resolve([]), decisionOf(ctx.tx, a.id)]);
    const findings = decision ? await findingsOf(ctx.tx, decision.id) : [];
    const texts = await staffTexts(ctx.tx, [a.statement_sha256, a.late_reason_sha256, decision?.next_steps_sha256 ?? null, ...responses.map((r) => r.response_sha256)]);
    const original = await getDecisionRecord.handler(ctx, { decisionRecord: a.original_dr_id });
    const active = review ? (await restrictionsOfReview(ctx.tx, review.id)).filter((r) => r.status === 'active') : [];
    const auto = Object.fromEntries(OUTCOMES.map((o) => [o, automaticRemedies({ outcome: o, subjectType: a.subject_type as never, subjectId: a.subject_id, activeRestrictions: active, linkedHoldIds: review?.linked_hold_ids ?? [], fraudFindingCoversHolds: false, notUpheldReasonsAffectingRecord: [], narrowedScope: null }).map((p) => ({ effectType: p.effectType, targetRefType: p.targetRefType, targetRefId: p.targetRefId }))]));
    return ok({
      appeal: {
        appealId: formatTypedId('apl', a.id), ref: a.ref, status: a.status, origin: a.origin, reviewLevel: a.review_level, submittedAt: a.submitted_at, decisionDueAt: a.decision_due_at, isLate: a.is_late,
        subjectType: a.subject_type, assignedToMe: mine, requiresFieldQualification: a.requires_field_qualification, statement: a.statement_sha256 ? (texts.get(a.statement_sha256) ?? null) : null,
        lateReason: a.late_reason_sha256 ? (texts.get(a.late_reason_sha256) ?? null) : null, wantsCall: a.wants_call,
      },
      original: original.ok ? original.value : null,
      review: review ? await accountReviewView(ctx.tx, review, 'staff', Date.parse(ctx.now)) : null,
      responses: responses.map((r) => ({ position: r.position, stance: r.stance, text: r.response_sha256 ? (texts.get(r.response_sha256) ?? null) : null })),
      attachments: attachments.map((x) => ({ kind: x.kind, evidenceItemId: x.evidence_item_id ? formatTypedId('evd', x.evidence_item_id) : null, recordType: x.record_type, recordId: x.record_id, captured: x.captured_evidence_item_id !== null })),
      exclusions: [...exA, ...exR].map((x) => ({ userId: x.excluded_user_id, rule: x.rule })),
      draft: decision && decision.status === 'draft' ? { outcome: decision.outcome, grounds: decision.grounds, reasoning: decision.reasoning_text, nextSteps: decision.next_steps_sha256 ? (texts.get(decision.next_steps_sha256) ?? null) : null, lockVersion: decision.lock_version, findings: findings.map((f) => ({ position: f.position, finding: f.finding, reasoning: f.reasoning_text })) } : null,
      published: decision?.status === 'published',
      autoRemedies: auto,
    } as never);
  },
});
