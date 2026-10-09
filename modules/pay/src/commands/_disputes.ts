/** Pay query SQL and steps (17 §2.2.4, §3.4, §4.9). */
import { newRefCode } from '@pantheons/kernel';
import { civil, iso, q, sha256Hex, type Tx } from '../infra/db';

export interface DisputeRow {
  readonly id: string;
  readonly ref: string;
  readonly practitionerId: string;
  readonly openedByKind: 'practitioner' | 'staff';
  readonly category: string;
  readonly status: 'received' | 'with_finance' | 'needs_input' | 'resolved' | 'in_second_review' | 'escalated' | 'withdrawn';
  readonly decisionLevel: number;
  readonly outcome: string | null;
  readonly decidedBy: string | null;
  readonly currency: string;
  readonly expectedAmountMinor: bigint | null;
  readonly slaClockId: string | null;
  readonly secondReviewWindowEndsAt: string | null;
  readonly decideByOn: string | null;
  readonly appealId: string | null;
}

export async function getDispute(tx: Tx, id: string): Promise<DisputeRow | null> {
  const rows = await q(tx)<{ id: string; ref: string; practitioner_id: string; opened_by_kind: DisputeRow['openedByKind']; category: string; status: DisputeRow['status']; decision_level: number; outcome: string | null; decided_by: string | null; currency: string; expected_amount_minor: string | null; sla_clock_id: string | null; second_review_window_ends_at: Date | null; decide_by_on: Date | null; appeal_id: string | null }[]>`
    select id, ref, practitioner_id, opened_by_kind, category, status, decision_level, outcome, decided_by, currency, expected_amount_minor::text, sla_clock_id,
           second_review_window_ends_at, decide_by_on, appeal_id from pay.pay_disputes where id = ${id}`;
  const r = rows[0];
  return r ? { id: r.id, ref: r.ref, practitionerId: r.practitioner_id, openedByKind: r.opened_by_kind, category: r.category, status: r.status, decisionLevel: r.decision_level, outcome: r.outcome, decidedBy: r.decided_by, currency: r.currency.trim(), expectedAmountMinor: r.expected_amount_minor === null ? null : BigInt(r.expected_amount_minor), slaClockId: r.sla_clock_id, secondReviewWindowEndsAt: iso(r.second_review_window_ends_at), decideByOn: civil(r.decide_by_on), appealId: r.appeal_id } : null;
}

/** Stores the text by hash (erasable companion, 00 §8.4), then the message. */
export async function addMessage(w: Tx, m: { disputeId: string; authorKind: 'practitioner' | 'staff' | 'system'; authorUserId: string | null; kind: 'message' | 'information_request' | 'decision_notice'; body: string; attachmentFileIds?: readonly string[] }): Promise<void> {
  const sha = await sha256Hex(m.body);
  await q(w)`insert into pay.pay_dispute_message_texts (body_sha256, body) values (${sha}, ${m.body}) on conflict (body_sha256) do nothing`;
  await q(w)`insert into pay.pay_dispute_messages (pay_dispute_id, author_kind, author_user_id, kind, body_sha256, attachment_file_ids)
             values (${m.disputeId}, ${m.authorKind}, ${m.authorUserId}, ${m.kind}, ${sha}, ${(m.attachmentFileIds ?? []) as never}::uuid[])`;
}

export function newDisputeRef(): string {
  return newRefCode('PQ');
}

/** Whether a clock definition is active; read in the request or job role, before `asWriter`. */
export async function clockDefined(tx: Tx, code: string): Promise<boolean> {
  const def = await q(tx)<{ n: number }[]>`select count(*)::int as n from platform.sla_definitions where clock_code = ${code} and status = 'active'`;
  return (def[0]?.n ?? 0) > 0;
}

/** Best-effort clock start: the query is never refused because a clock definition or target is not configured yet. */
export async function tryStartClock(w: Tx, defined: boolean, code: string, subjectType: string, subjectId: string, target: number | null, ref: string | null, practitionerId: string, drId: string | null, correlationId: string): Promise<{ id: string; dueAt: Date } | null> {
  if (!defined || target === null || ref === null) return null;
  const rows = await q(w)<{ id: string; due_at: Date }[]>`
    select c.id, c.due_at from platform.sla_clocks c where c.id = platform.start_clock(${code}, ${subjectType}, ${subjectId}::uuid, ${target}::int, ${ref}, null, null, ${practitionerId}::uuid, null, ${drId}::uuid, 'system', null, ${correlationId}::uuid)`;
  const r = rows[0];
  return r ? { id: r.id, dueAt: r.due_at } : null;
}
