/**
 * Read models shared by Standing's queries: the account review as the practitioner (visible evidence and messages,
 * own texts only) or as staff (everything, minus conflict-excluded cases which RLS already hides), appeal summaries
 * and decision views.
 */
import type { accountReviewViewSchema } from '@pantheons/contracts/standing';
import type { z } from 'zod';

type AccountReviewView = z.input<typeof accountReviewViewSchema>;
import { formatTypedId, type DbTransaction } from '@pantheons/kernel';
import { isLate } from '../domain/appeals';
import { reviewTimeline } from '../domain/timeline';
import {
  appealsOfSubject, decisionOf, feedbackOf, findingsOf, messagesOf, practitionerTexts, remediesOf, restrictionsOfReview, reviewReasons, staffTexts,
  type AccountReviewRow, type AppealRow, type MessageRow,
} from '../infra/case-repo';
import { citationsOf } from '../infra/decision-repo';
import { sqlOf } from '@pantheons/db';

export type Audience = 'practitioner' | 'staff' | 'system';

export async function readTexts(tx: DbTransaction, audience: Audience, hashes: readonly (string | null)[]): Promise<Map<string, string>> {
  // Jobs never read free text (decision_record_texts is not granted to app_system); they get the structure only.
  if (audience === 'system') return new Map();
  return audience === 'practitioner' ? practitionerTexts(tx, hashes) : staffTexts(tx, hashes);
}

export function appealSummaryOf(a: AppealRow) {
  return { appealId: formatTypedId('apl', a.id), ref: a.ref, status: a.status, origin: a.origin, reviewLevel: a.review_level, submittedAt: a.submitted_at, decisionDueAt: a.decision_due_at, isLate: a.is_late } as never;
}

function messageViews(rows: readonly MessageRow[], texts: Map<string, string>) {
  return rows.map((m) => ({
    id: m.id, kind: m.kind, authorKind: m.author_kind, visibility: m.visibility as 'practitioner_visible' | 'internal', at: m.recorded_at, body: texts.get(m.body_sha256) ?? null,
    addressedTo: m.addressed_to, dueAt: m.due_at, inReplyToId: m.in_reply_to_id, extensionBusinessDays: m.extension_business_days,
    answered: rows.some((r) => r.in_reply_to_id === m.id),
  }));
}

async function drRef(tx: DbTransaction, audience: Audience, drId: string): Promise<string | null> {
  const rows = audience === 'practitioner'
    ? await sqlOf(tx)<{ ref: string }[]>`select ref from standing.practitioner_decision_records() where id = ${drId}`
    : await sqlOf(tx)<{ ref: string }[]>`select ref from standing.decision_records where id = ${drId}`;
  return rows[0]?.ref ?? null;
}

export async function accountReviewView(tx: DbTransaction, review: AccountReviewRow, audience: Audience, nowMs: number): Promise<AccountReviewView> {
  const [reasons, restrictions, appeals] = await Promise.all([reviewReasons(tx, review.id), restrictionsOfReview(tx, review.id), appealsOfSubject(tx, 'account_review', review.id)]);
  const live = appeals.find((a) => a.status !== 'withdrawn' && a.review_level === 1) ?? null;
  const decided = appeals.filter((a) => a.status === 'decided').sort((a, b) => b.review_level - a.review_level)[0] ?? null;
  const messages = await messagesOf(tx, { reviewId: review.id, appealIds: appeals.map((a) => a.id) });
  const visibleMessages = audience === 'practitioner' ? messages.filter((m) => m.visibility === 'practitioner_visible') : messages;
  const citations = await Promise.all(reasons.map((r) => citationsOf(tx, 'account_review_reason', r.id, audience === 'practitioner')));
  const texts = await readTexts(tx, audience, [...reasons.flatMap((r) => [r.sentence_sha256, r.method_sha256, r.resolution_hint_sha256]), ...visibleMessages.map((m) => m.body_sha256)]);
  return {
    accountReviewId: formatTypedId('arv', review.id), ref: review.ref, kind: review.kind, category: review.category, status: review.status,
    openedAt: review.opened_at, openedByRole: review.opened_by_role, respondByAt: review.respond_by_at, decisionPromisedOn: review.decision_promised_on,
    isPastWindow: isLate(nowMs, review.respond_by_at), acceptedFindingAt: review.accepted_finding_at, outcome: review.outcome, decidedAt: review.decided_at,
    openedDrRef: await drRef(tx, audience, review.opened_dr_id),
    timeline: reviewTimeline({ openedAt: review.opened_at, respondByAt: review.respond_by_at, decisionPromisedOn: review.decision_promised_on, status: review.status, decidedAt: review.decided_at, appealSubmitted: live !== null }),
    restrictions: restrictions.map((r) => ({ restrictionId: formatTypedId('rst', r.id), scope: r.scope, kind: r.kind, status: r.status, effectiveFrom: r.effective_from, reviewOn: r.review_on, inFlightPolicy: r.in_flight_policy })),
    reasons: reasons.map((r, i) => ({
      position: r.position, reasonCode: `${r.family}/${r.code}`, labelKey: r.practitioner_label_key, sentence: texts.get(r.sentence_sha256) ?? null, clauseRef: r.clause_ref,
      method: r.method_sha256 ? (texts.get(r.method_sha256) ?? null) : null, resolutionHint: texts.get(r.resolution_hint_sha256) ?? null, affectsRecord: r.affects_record,
      evidence: (citations[i] ?? []).map((c) => ({ evidenceItemId: formatTypedId('evd', c.evidence_item_id), position: c.position, visible: c.is_practitioner_visible, redactionReasonCode: c.redaction_reason_code, mediaKind: audience === 'practitioner' && !c.is_practitioner_visible ? null : c.media_kind, source: audience === 'practitioner' && !c.is_practitioner_visible ? null : c.source, description: null })),
    })),
    linkedHoldCount: review.linked_hold_ids.length,
    pausesNewRecordSharing: review.pauses_new_record_sharing,
    appeal: live ? appealSummaryOf(live) : null,
    decidedAppealId: decided ? formatTypedId('apl', decided.id) : null,
    thread: messageViews(visibleMessages, texts),
  };
}

export async function decisionView(tx: DbTransaction, audience: Audience, a: AppealRow) {
  const d = await decisionOf(tx, a.id);
  if (!d || d.status !== 'published') return null;
  const [findings, remedies, reasons, feedback] = await Promise.all([findingsOf(tx, d.id), remediesOf(tx, d.id), a.account_review_id ? reviewReasons(tx, a.account_review_id) : Promise.resolve([]), feedbackOf(tx, d.id)]);
  const texts = await readTexts(tx, audience, [d.reasoning_sha256, d.next_steps_sha256, ...findings.map((f) => f.reasoning_sha256), ...reasons.map((r) => r.sentence_sha256)]);
  const byPos = new Map(reasons.map((r) => [r.position, r]));
  const role = await sqlOf(tx)<{ actor_role: string | null; ref: string }[]>`select actor_role, ref from ${audience === 'practitioner' ? sqlOf(tx)`standing.practitioner_decision_records()` : sqlOf(tx)`standing.decision_records`} where id = ${d.dr_id}`;
  return {
    appealId: formatTypedId('apl', a.id), ref: a.ref, reviewLevel: a.review_level, outcome: d.outcome as 'upheld' | 'partly_upheld' | 'overturned', grounds: d.grounds ?? 'merits', decidedAt: d.published_at as string,
    decidedByRole: role[0]?.actor_role ?? null, drRef: role[0]?.ref ?? null, reasoning: d.reasoning_sha256 ? (texts.get(d.reasoning_sha256) ?? null) : null,
    nextSteps: d.next_steps_sha256 ? (texts.get(d.next_steps_sha256) ?? null) : null,
    findings: findings.map((f) => ({ position: f.position, finding: f.finding as 'upheld' | 'not_upheld', reasoning: f.reasoning_sha256 ? (texts.get(f.reasoning_sha256) ?? null) : null, reasonCode: byPos.get(f.position) ? `${byPos.get(f.position)?.family}/${byPos.get(f.position)?.code}` : null, reasonSentence: byPos.get(f.position) ? (texts.get(byPos.get(f.position)?.sentence_sha256 as string) ?? null) : null })),
    remedies: remedies.map((r) => ({ effectType: r.effect_type, direction: r.direction, status: r.status })),
    feedbackGiven: feedback !== null,
  };
}
