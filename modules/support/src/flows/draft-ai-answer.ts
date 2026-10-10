/**
 * DraftAiAnswer (24 §4.3): the LLM call runs here, before any transaction (00 §10). Flag and daily limit are checked
 * first; the scrubbed question and the text of published help articles are the only data sent (C15, D-43); the
 * answer is grounded-checked (numbers in sources, banned words, PII, citations) before it is stored. A timeout or a
 * failed check never blocks the person from sending to a human (C8).
 */
import { uuidV7FromParts, webCryptoRandom, type ActorContext, type Result } from '@pantheons/kernel';
import { checkAnswer, SYSTEM_PROMPT, type AnswerSource, type BlockReason } from '../domain/ai-checks';
import { scrubPii } from '../domain/scrub';
import { RecordAiAnswer } from '../commands/ai-answer';
import { GetHelpArticle, SearchHelpArticles } from '../infra/upstream';
import type { SupportRuntime } from './runtime';

export interface DraftRequest {
  readonly purpose: 'requester_instant' | 'staff_draft';
  readonly routeKey: string;
  readonly questionText: string;
  readonly ticketId: string | null;
  readonly requesterUserId: string | null;
  readonly aiAnswerAllowed: boolean;
  readonly flagOn: boolean;
  readonly dailyCount: number;
  readonly dailyLimit: number;
  readonly minSourceScore: number;
  readonly timeoutMs: number;
}

export type DraftOutcome = { status: 'generated' | 'no_confident_answer' | 'blocked' | 'failed'; aiAnswerId: string | null; answerText: string | null; blockReason: BlockReason | null };

export async function draftAiAnswer(rt: SupportRuntime, actor: ActorContext, req: DraftRequest): Promise<Result<DraftOutcome>> {
  if (!req.flagOn) return { ok: false, error: { code: 'SUPPORT.AI_DISABLED', category: 'precondition', messageKey: 'errors.SUPPORT.AI_DISABLED', refCode: 'ERR-000000' } };
  if (!req.aiAnswerAllowed) return { ok: false, error: { code: 'SUPPORT.AI_NOT_ALLOWED_FOR_ROUTE', category: 'precondition', messageKey: 'errors.SUPPORT.AI_NOT_ALLOWED_FOR_ROUTE', refCode: 'ERR-000000' } };
  if (req.purpose === 'requester_instant' && req.dailyCount >= req.dailyLimit) return { ok: false, error: { code: 'SUPPORT.AI_DAILY_LIMIT', category: 'rate_limited', messageKey: 'errors.SUPPORT.AI_DAILY_LIMIT', refCode: 'ERR-000000' } };
  const id = uuidV7FromParts(Date.parse(rt.clock.now()), webCryptoRandom.bytes(10));
  const scrubbed = scrubPii(req.questionText);
  const record = (o: DraftOutcome, extra: { sourceIds?: string[]; model?: string; inputTokens?: number | null; outputTokens?: number | null; latencyMs?: number | null } = {}): Promise<Result<unknown>> =>
    rt.command(RecordAiAnswer, actor, { id, purpose: req.purpose, ticketId: req.ticketId, requesterUserId: req.requesterUserId, routeKey: req.routeKey, questionText: scrubbed, answerText: o.answerText, sourceIds: extra.sourceIds ?? [], status: o.status, blockReason: o.blockReason, model: extra.model ?? rt.answerModel.model, inputTokens: extra.inputTokens ?? null, outputTokens: extra.outputTokens ?? null, latencyMs: extra.latencyMs ?? null });

  // 23's search ranks published versions but returns no body text, so each candidate above the score threshold is
  // read with `GetHelpArticle` to ground the answer in the published text (24 §4.3: no source, no answer).
  // `rank` is 23's relevance score, the figure `support.ai_min_source_score` is compared against.
  const search = await rt.query(SearchHelpArticles, actor, { query: scrubbed, audience: actor.kind === 'lab_member' ? 'lab' : 'practitioner', limit: 5 });
  const sources: AnswerSource[] = [];
  for (const r of search.ok ? search.value.results.filter((x) => x.rank >= req.minSourceScore) : []) {
    const article = await rt.query(GetHelpArticle, actor, { route: r.route, documentId: null });
    const text = article.ok && article.value !== null ? article.value.bodyText : '';
    if (text.length > 0) sources.push({ id: r.versionId, title: r.title, text });
  }
  if (sources.length === 0) {
    const r = await record({ status: 'no_confident_answer', aiAnswerId: id, answerText: null, blockReason: null });
    return r.ok ? { ok: true, value: { status: 'no_confident_answer', aiAnswerId: id, answerText: null, blockReason: null } } : r;
  }
  const started = Date.now();
  let answer;
  try {
    answer = await rt.answerModel.answer({ system: SYSTEM_PROMPT, sources, question: scrubbed, timeoutMs: req.timeoutMs });
  } catch {
    const r = await record({ status: 'failed', aiAnswerId: id, answerText: null, blockReason: null }, { latencyMs: Date.now() - started });
    return r.ok ? { ok: true, value: { status: 'failed', aiAnswerId: id, answerText: null, blockReason: null } } : r;
  }
  const latencyMs = Date.now() - started;
  const sourceIds = sources.map((s) => s.id);
  if (answer.text.trim().length === 0) {
    const r = await record({ status: 'no_confident_answer', aiAnswerId: id, answerText: null, blockReason: null }, { sourceIds, inputTokens: answer.inputTokens, outputTokens: answer.outputTokens, latencyMs });
    return r.ok ? { ok: true, value: { status: 'no_confident_answer', aiAnswerId: id, answerText: null, blockReason: null } } : r;
  }
  const check = checkAnswer({ answer: answer.text, citedSourceIds: answer.citedSourceIds, sources });
  if (!check.ok) {
    const r = await record({ status: 'blocked', aiAnswerId: id, answerText: null, blockReason: check.reason }, { sourceIds, inputTokens: answer.inputTokens, outputTokens: answer.outputTokens, latencyMs });
    return r.ok ? { ok: true, value: { status: 'blocked', aiAnswerId: id, answerText: null, blockReason: check.reason } } : r;
  }
  const citedIds = answer.citedSourceIds.filter((cid) => sourceIds.includes(cid));
  const r = await record({ status: 'generated', aiAnswerId: id, answerText: answer.text, blockReason: null }, { sourceIds: citedIds, inputTokens: answer.inputTokens, outputTokens: answer.outputTokens, latencyMs });
  return r.ok ? { ok: true, value: { status: 'generated', aiAnswerId: id, answerText: answer.text, blockReason: null } } : r;
}
