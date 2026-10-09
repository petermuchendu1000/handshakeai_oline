/**
 * SupportAnswerModel on Cloudflare Workers AI (REST `POST /accounts/{account}/ai/run/{model}` with JSON Mode,
 * the same provider and model 11's CV parser uses; Workers AI docs checked 9 Oct 2026). 24 §8 names the Anthropic
 * API; the build uses Workers AI through the port [decided in build: the coordinator's instruction and the free
 * tier; `support.ai_answer_model` records the model]. Cloudflare does not train on customer content (C15).
 * Only the scrubbed question and published help-article texts are sent (24 §4.3 item 2).
 */
import { ANSWER_JSON_SCHEMA } from '../domain/ai-checks';
import type { ModelAnswer, SupportAnswerModel } from '../domain/ports';

export const WORKERS_AI_SUPPORT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

type FetchLike = (input: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface WorkersAiConfig {
  readonly accountId: string;
  readonly apiToken: string;
  readonly baseUrl?: string;
}

/** Each article is cut so the prompt fits the model's context with room for the answer. */
const MAX_SOURCE_CHARS = 6000;

export class WorkersAiAnswerModel implements SupportAnswerModel {
  readonly model = WORKERS_AI_SUPPORT_MODEL;
  readonly noTrainingTerms = true;

  constructor(
    private readonly config: WorkersAiConfig,
    private readonly fetchFn: FetchLike = (input, init) => globalThis.fetch(input, init),
  ) {}

  async answer(input: { system: string; sources: readonly { id: string; title: string; text: string }[]; question: string; timeoutMs: number }): Promise<ModelAnswer> {
    const base = `${this.config.baseUrl ?? 'https://api.cloudflare.com/client/v4'}/accounts/${encodeURIComponent(this.config.accountId)}/ai/run/${this.model}`;
    const articles = input.sources.map((s) => `<article id="${s.id}" title="${s.title.replace(/"/g, "'")}">\n${s.text.slice(0, MAX_SOURCE_CHARS)}\n</article>`).join('\n\n');
    const response = await this.fetchFn(base, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.config.apiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          { role: 'system', content: input.system },
          { role: 'user', content: `Help articles:\n\n${articles}\n\nQuestion:\n${input.question}` },
        ],
        response_format: { type: 'json_schema', json_schema: ANSWER_JSON_SCHEMA },
        max_tokens: 800,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(input.timeoutMs),
    });
    if (!response.ok) throw Object.assign(new Error(`workers_ai.run failed with HTTP ${response.status}`), { status: response.status });
    const body = (await response.json()) as { success?: boolean; result?: { response?: unknown; usage?: { prompt_tokens?: number; completion_tokens?: number } } };
    let parsed: unknown = body.result?.response;
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        parsed = null;
      }
    }
    const obj = (parsed ?? {}) as { answer?: unknown; cited_source_ids?: unknown };
    return {
      text: typeof obj.answer === 'string' ? obj.answer.trim() : '',
      citedSourceIds: Array.isArray(obj.cited_source_ids) ? obj.cited_source_ids.filter((x): x is string => typeof x === 'string') : [],
      inputTokens: body.result?.usage?.prompt_tokens ?? null,
      outputTokens: body.result?.usage?.completion_tokens ?? null,
    };
  }
}

/** Deterministic test double: answers from the first source's first sentence and cites it. */
export class FakeAnswerModel implements SupportAnswerModel {
  readonly model = 'fake-support-model';
  readonly noTrainingTerms = true;
  calls = 0;
  async answer(input: { sources: readonly { id: string; text: string }[] }): Promise<ModelAnswer> {
    this.calls += 1;
    const first = input.sources[0];
    if (!first) return { text: '', citedSourceIds: [], inputTokens: 0, outputTokens: 0 };
    const sentence = (first.text.split(/(?<=\.)\s/)[0] ?? first.text).trim();
    return { text: sentence, citedSourceIds: [first.id], inputTokens: 10, outputTokens: 10 };
  }
}
