/**
 * Output checks on an AI answer (24 §4.3 item 3, C8, CLAUDE.md rule 5): every numeral must appear verbatim in a
 * cited source (no invented figures), no banned lexicon word, no echoed email or phone number, and citations only to
 * the sources supplied. A failed check blocks the answer; nothing is shown except the "no confident answer" line.
 */
import { lintBannedWords } from '@pantheons/lexicon';

export const AI_PROMPT_VERSION = 1;

export type BlockReason = 'unsourced_number' | 'banned_words' | 'pii_in_output' | 'policy';

export interface AnswerSource {
  readonly id: string;
  readonly title: string;
  readonly text: string;
}

export const SYSTEM_PROMPT = [
  'You answer questions from people who do expert work on Pantheons AI, using ONLY the help articles provided.',
  'If the articles do not answer the question, reply with an empty answer and no citations.',
  'Never invent numbers, dates, amounts, durations or percentages: use a number only when it appears in an article, copied exactly.',
  'Never ask for or repeat email addresses, phone numbers, bank details or ID documents.',
  'Never promise outcomes about pay, standing, reviews or decisions; a person decides those.',
  'Write plain, short sentences. Cite the id of every article you used.',
].join(' ');

export const ANSWER_JSON_SCHEMA = {
  type: 'object',
  properties: { answer: { type: 'string' }, cited_source_ids: { type: 'array', items: { type: 'string' } } },
  required: ['answer', 'cited_source_ids'],
} as const;

/** Numerals in a text: integers, decimals, amounts and percentages, normalised (thousands separators removed). */
export function numeralsIn(text: string): string[] {
  return [...text.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => m[0].replace(/,(?=\d{3}\b)/g, ''));
}

export function checkAnswer(input: { answer: string; citedSourceIds: readonly string[]; sources: readonly AnswerSource[] }): { ok: true } | { ok: false; reason: BlockReason } {
  const supplied = new Set(input.sources.map((s) => s.id));
  if (input.citedSourceIds.length === 0 || input.citedSourceIds.some((id) => !supplied.has(id))) return { ok: false, reason: 'policy' };
  const cited = input.sources.filter((s) => input.citedSourceIds.includes(s.id));
  const sourceNumerals = new Set(cited.flatMap((s) => numeralsIn(s.text)));
  if (numeralsIn(input.answer).some((n) => !sourceNumerals.has(n))) return { ok: false, reason: 'unsourced_number' };
  if (lintBannedWords(input.answer, { audience: 'practitioner', standing: false }).length > 0) return { ok: false, reason: 'banned_words' };
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(input.answer) || /(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{3,5}\)?[\s.-]?){2,3}\d{3,4}\b/.test(input.answer)) return { ok: false, reason: 'pii_in_output' };
  return { ok: true };
}
