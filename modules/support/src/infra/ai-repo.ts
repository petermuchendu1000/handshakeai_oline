/** SQL for labelled AI answers (24 §2.2 ai_answers, §3.7). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import { iso } from './db';

export interface AiAnswerRow {
  readonly id: string;
  readonly purpose: 'requester_instant' | 'staff_draft';
  readonly ticketId: string | null;
  readonly requesterUserId: string | null;
  readonly contactRouteId: string;
  readonly answerText: string | null;
  readonly sourceDocumentVersionIds: string[];
  readonly status: 'generated' | 'no_confident_answer' | 'blocked' | 'failed';
  readonly blockReason: string | null;
  readonly model: string;
  readonly wasHelpful: boolean | null;
  readonly sentAnyway: boolean | null;
  readonly usedInMessageId: string | null;
  readonly recordedAt: string;
}

export async function insertAiAnswer(w: DbTransaction, a: { id: string; purpose: AiAnswerRow['purpose']; ticketId: string | null; requesterUserId: string | null; contactRouteId: string; questionText: string | null; questionSha256: string; answerText: string | null; sourceIds: readonly string[]; status: AiAnswerRow['status']; blockReason: string | null; model: string; promptVersion: number; scrubRuleVersion: number; inputTokens: number | null; outputTokens: number | null; latencyMs: number | null; recordedBy: string | null }): Promise<void> {
  await sqlOf(w)`
    insert into support.ai_answers (id, purpose, ticket_id, requester_user_id, contact_route_id, question_text, question_sha256, answer_text,
      source_document_version_ids, status, block_reason, model, prompt_version, scrub_rule_version, input_tokens, output_tokens, latency_ms, recorded_by)
    values (${a.id}, ${a.purpose}, ${a.ticketId}, ${a.requesterUserId}, ${a.contactRouteId}, ${a.questionText}, ${a.questionSha256}, ${a.answerText},
      ${a.sourceIds as string[]}, ${a.status}, ${a.blockReason}, ${a.model}, ${a.promptVersion}, ${a.scrubRuleVersion}, ${a.inputTokens}, ${a.outputTokens}, ${a.latencyMs}, ${a.recordedBy})`;
}

export async function aiAnswerById(tx: DbTransaction, id: string): Promise<AiAnswerRow | null> {
  const rows = await sqlOf(tx)<(Omit<AiAnswerRow, 'recordedAt'> & { recordedAt: Date })[]>`
    select id, purpose, ticket_id as "ticketId", requester_user_id as "requesterUserId", contact_route_id as "contactRouteId", answer_text as "answerText",
           source_document_version_ids as "sourceDocumentVersionIds", status, block_reason as "blockReason", model, was_helpful as "wasHelpful",
           sent_anyway as "sentAnyway", used_in_message_id as "usedInMessageId", recorded_at as "recordedAt"
      from support.ai_answers where id = ${id}`;
  return rows[0] ? { ...rows[0], recordedAt: iso(rows[0].recordedAt) as string } : null;
}

export async function aiAnswersToday(tx: DbTransaction, userId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select count(*)::int as n from support.ai_answers where requester_user_id = ${userId} and purpose = 'requester_instant' and recorded_at > date_trunc('day', now())`;
  return rows[0]?.n ?? 0;
}

export async function setAiFeedback(w: DbTransaction, id: string, patch: { wasHelpful?: boolean; sentAnyway?: boolean; usedInMessageId?: string }): Promise<boolean> {
  const r = await sqlOf(w)`update support.ai_answers set
      was_helpful = coalesce(was_helpful, ${patch.wasHelpful ?? null}), sent_anyway = coalesce(sent_anyway, ${patch.sentAnyway ?? null}),
      used_in_message_id = coalesce(used_in_message_id, ${patch.usedInMessageId ?? null}) where id = ${id}`;
  return r.count === 1;
}

export async function monthTokens(tx: DbTransaction): Promise<{ input: number; output: number }> {
  const rows = await sqlOf(tx)<{ i: number; o: number }[]>`select coalesce(sum(input_tokens),0)::int as i, coalesce(sum(output_tokens),0)::int as o from support.ai_answers where recorded_at >= date_trunc('month', now())`;
  return { input: rows[0]?.i ?? 0, output: rows[0]?.o ?? 0 };
}
