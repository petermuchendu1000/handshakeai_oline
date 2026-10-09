/**
 * `CvParser` on Cloudflare Workers AI (REST API; ADR-0012 records the model choice). Two calls, neither inside a
 * transaction (00 §10):
 *   1. `POST /accounts/{account}/ai/tomarkdown` converts the PDF or DOCX to Markdown (free for document formats).
 *      An empty result means the file has no text layer (a scanned image) → `no_text_layer`.
 *   2. `POST /accounts/{account}/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast` with JSON Mode
 *      (`response_format: { type: 'json_schema', json_schema }`; the model is on the JSON Mode list of the Workers AI
 *      docs, checked 9 Oct 2026) and a fixed extraction prompt.
 * Cloudflare's Workers AI data-usage terms: customer content is not used to train models (C15 `noTrainingTerms`).
 * The output is labelled AI-assisted and every value is editable before confirmation (E-02, C8): the adapter only
 * proposes unconfirmed entries.
 */
import type { CvFailureCode, CvMimeType, CvParseV1 } from '../domain/cv';
import type { CvParser } from '../domain/ports';
import { defaultFetch, type FetchLike } from './http';

export const WORKERS_AI_CV_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const CV_PROMPT_VERSION = 'cv-v1';

/** The model has a 24,000-token context; CV Markdown is cut to leave room for the prompt and the answer. */
const MAX_MARKDOWN_CHARS = 48_000;

const CONFIDENCE_BPS = { high: 9000, medium: 6500, low: 3500 } as const;

const SYSTEM_PROMPT = [
  'You extract facts from a professional CV for a profile the person will check and correct before anyone sees it.',
  'Copy facts only as written in the CV. Never invent, infer or embellish roles, organisations, dates, degrees, fields or languages.',
  'If a value is not in the CV, leave it out or use null. Dates are year and month as YYYY-MM; if only a year is given use YYYY-01.',
  'headline is the current or most recent role. fields are fields of professional practice named in the CV (for example "Cardiology", "Contract law").',
  'languages use ISO 639-1 codes in lower case. confidence is high when the text states the value plainly, medium when you had to pick between readings, low when unsure.',
  'Descriptions are at most one sentence of 280 characters, copied or shortened from the CV.',
].join(' ');

const confidence = { type: 'string', enum: ['high', 'medium', 'low'] };
const nullableString = { type: ['string', 'null'] };

export const CV_JSON_SCHEMA = {
  type: 'object',
  properties: {
    headline: {
      type: ['object', 'null'],
      properties: { role: { type: 'string' }, organisation: nullableString, confidence },
      required: ['role', 'organisation', 'confidence'],
    },
    experience: {
      type: 'array',
      items: {
        type: 'object',
        properties: { role: { type: 'string' }, organisation: { type: 'string' }, start: { type: 'string' }, end: nullableString, is_current: { type: 'boolean' }, description: nullableString, confidence },
        required: ['role', 'organisation', 'start', 'end', 'is_current', 'confidence'],
      },
    },
    education: {
      type: 'array',
      items: {
        type: 'object',
        properties: { degree: { type: 'string' }, institution: { type: 'string' }, completed_year: { type: ['integer', 'null'] }, confidence },
        required: ['degree', 'institution', 'completed_year', 'confidence'],
      },
    },
    fields: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, confidence }, required: ['label', 'confidence'] } },
    languages: {
      type: 'array',
      items: { type: 'object', properties: { code: { type: 'string' }, level: { type: 'string', enum: ['native', 'fluent', 'professional', 'basic'] }, confidence }, required: ['code', 'level', 'confidence'] },
    },
  },
  required: ['headline', 'experience', 'education', 'fields', 'languages'],
} as const;

type Conf = keyof typeof CONFIDENCE_BPS;
const bps = (c: unknown): number => CONFIDENCE_BPS[(typeof c === 'string' && c in CONFIDENCE_BPS ? c : 'low') as Conf];
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim().length > 0 ? v.trim().slice(0, max) : null);
const ym = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})(?:-(\d{1,2}))?/.exec(v.trim());
  if (!m) return null;
  const month = Math.min(12, Math.max(1, Number(m[2] ?? '1')));
  return `${m[1]}-${String(month).padStart(2, '0')}`;
};
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null) : []);

/** Maps the model's JSON to `CvParseV1` (validated again by `ApplyCvParseResult`). Pure; exported for tests. */
export function toCvParseV1(raw: unknown): CvParseV1 {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const h = (typeof o['headline'] === 'object' && o['headline'] !== null ? o['headline'] : null) as Record<string, unknown> | null;
  const headlineRole = h ? str(h['role'], 200) : null;
  return {
    schemaVersion: 1,
    headline: h && headlineRole ? { role: headlineRole, organisation: str(h['organisation'], 200), confidenceBps: bps(h['confidence']) } : null,
    experience: list(o['experience'])
      .map((e) => {
        const role = str(e['role'], 200);
        const organisation = str(e['organisation'], 200);
        const startOn = ym(e['start']);
        const isCurrent = e['is_current'] === true;
        return role && organisation && startOn
          ? { role, organisation, startOn, endOn: isCurrent ? null : ym(e['end']), isCurrent, description: str(e['description'], 280), confidenceBps: bps(e['confidence']) }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .slice(0, 40),
    education: list(o['education'])
      .map((e) => {
        const degree = str(e['degree'], 200);
        const institution = str(e['institution'], 200);
        const y = typeof e['completed_year'] === 'number' && Number.isInteger(e['completed_year']) && e['completed_year'] >= 1900 && e['completed_year'] <= 2100 ? e['completed_year'] : null;
        return degree && institution ? { degree, institution, completedYear: y, confidenceBps: bps(e['confidence']) } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .slice(0, 20),
    fields: list(o['fields'])
      .map((f) => {
        const label = str(f['label'], 120);
        return label ? { label, confidenceBps: bps(f['confidence']) } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .slice(0, 20),
    languages: list(o['languages'])
      .map((l) => {
        const code = typeof l['code'] === 'string' ? l['code'].trim().toLowerCase() : '';
        const level = l['level'];
        return /^[a-z]{2,3}$/.test(code) && (level === 'native' || level === 'fluent' || level === 'professional' || level === 'basic') ? { code, level: level as 'native' | 'fluent' | 'professional' | 'basic', confidenceBps: bps(l['confidence']) } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .slice(0, 20),
  };
}

export interface WorkersAiConfig {
  readonly accountId: string;
  readonly apiToken: string;
  readonly timeoutMs?: number;
  readonly baseUrl?: string;
}

export class WorkersAiCvParser implements CvParser {
  readonly version = `cloudflare-workers-ai:${WORKERS_AI_CV_MODEL}:${CV_PROMPT_VERSION}`;
  readonly noTrainingTerms = true;
  readonly #base: string;

  constructor(
    private readonly config: WorkersAiConfig,
    private readonly fetchFn: FetchLike = defaultFetch,
  ) {
    this.#base = `${config.baseUrl ?? 'https://api.cloudflare.com/client/v4'}/accounts/${encodeURIComponent(config.accountId)}/ai`;
  }

  async parse(file: { bytes: Uint8Array; mimeType: CvMimeType; fileName: string }): Promise<{ ok: true; payload: unknown } | { ok: false; failure: CvFailureCode }> {
    const timeout = this.config.timeoutMs ?? 60_000;
    try {
      const markdown = await this.#toMarkdown(file, timeout);
      if (markdown === null) return { ok: false, failure: 'provider_error' };
      const text = markdown.replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim();
      if (text.replace(/\s+/g, '').length < 40) return { ok: false, failure: 'no_text_layer' };
      const answer = await this.#extract(text.slice(0, MAX_MARKDOWN_CHARS), timeout);
      if (answer === null) return { ok: false, failure: 'provider_error' };
      return { ok: true, payload: toCvParseV1(answer) };
    } catch (error) {
      return { ok: false, failure: error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'provider_error' };
    }
  }

  async #toMarkdown(file: { bytes: Uint8Array; mimeType: string; fileName: string }, timeout: number): Promise<string | null> {
    const form = new FormData();
    const copy = new Uint8Array(file.bytes.byteLength);
    copy.set(file.bytes);
    form.append('files', new Blob([copy.buffer], { type: file.mimeType }), file.fileName.replace(/[^\w.-]+/g, '_') || 'cv');
    const response = await this.fetchFn(`${this.#base}/tomarkdown`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.config.apiToken}` },
      body: form,
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { success?: boolean; result?: { format?: string; data?: string }[] };
    const first = body.result?.[0];
    if (!body.success || !first) return null;
    if (first.format === 'error') return '';
    return typeof first.data === 'string' ? first.data : '';
  }

  async #extract(markdown: string, timeout: number): Promise<unknown> {
    const response = await this.fetchFn(`${this.#base}/run/${WORKERS_AI_CV_MODEL}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.config.apiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: `CV (converted to Markdown):\n\n${markdown}` },
        ],
        response_format: { type: 'json_schema', json_schema: CV_JSON_SCHEMA },
        max_tokens: 3000,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { success?: boolean; result?: { response?: unknown } };
    const answer = body.result?.response;
    if (typeof answer === 'string') {
      try {
        return JSON.parse(answer) as unknown;
      } catch {
        return null;
      }
    }
    return typeof answer === 'object' && answer !== null ? answer : null;
  }
}
