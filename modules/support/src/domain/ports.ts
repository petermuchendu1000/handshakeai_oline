/** Ports used only by 24 (37 §8): implemented in infra/ or by the composition root, faked in tests. */
import type { AnswerSource } from './ai-checks';

export interface ModelAnswer {
  readonly text: string;
  readonly citedSourceIds: readonly string[];
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
}

/** `SupportAnswerModel.answer({system, sources[], question}) → {text, citedSourceIds[]}` (24 §8). */
export interface SupportAnswerModel {
  readonly model: string;
  /** The provider runs under no-training terms (C15, D-43). */
  readonly noTrainingTerms: boolean;
  answer(input: { system: string; sources: readonly AnswerSource[]; question: string; timeoutMs: number }): Promise<ModelAnswer>;
}

/** Until a model is wired the port refuses, and DraftAiAnswer records `failed` (the page continues). */
export const unavailableAnswerModel: SupportAnswerModel = {
  model: 'unavailable',
  noTrainingTerms: true,
  answer: () => Promise.reject(new Error('SUPPORT.AI_UNAVAILABLE')),
};

/** Cloudflare Turnstile (24 §8 row 3). */
export interface BotCheckPort {
  verify(token: string, remoteIp: string | null): Promise<boolean>;
}

/** Keyed hash of a normalised email (10's hash, R-070), for visitor rate limits and inbound matching. */
export interface EmailHasher {
  hash(normalisedEmail: string): Promise<string>;
}
