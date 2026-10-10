/**
 * Builds the `SupportRuntime` that 24's flows take (37 §5, §8). The composition root calls `configureSupport(...)`
 * once and hands the result to `draftAiAnswer` and to the Server Actions; tests build one with fakes.
 *
 * Every provider port is optional and fails closed when it is not wired, which is what the module documents: no
 * model means `DraftAiAnswer` records `failed` and the page carries on (24 §4.6), and no bot check means a visitor
 * contact form is refused rather than silently accepted (24 §4.2, the fail-closed rule of 00 §10).
 */
import type { SupportRuntime } from './runtime';
import { unavailableAnswerModel, type BotCheckPort, type EmailHasher, type SupportAnswerModel } from '../domain/ports';

/** No bot check wired: every token is unverified, so the caller refuses (never a silent accept). */
export const unavailableBotCheck: BotCheckPort = { verify: async () => false };

/** No hasher wired: there is no key to hash with, so the caller fails rather than store a guessable digest. */
export const unavailableEmailHasher: EmailHasher = {
  hash: () => Promise.reject(new Error('SUPPORT.EMAIL_HASHER_NOT_WIRED')),
};

export interface SupportPorts {
  readonly clock: SupportRuntime['clock'];
  readonly command: SupportRuntime['command'];
  readonly query: SupportRuntime['query'];
  readonly answerModel?: SupportAnswerModel;
  readonly botCheck?: BotCheckPort;
  readonly hasher?: EmailHasher;
}

export function configureSupport(ports: SupportPorts): SupportRuntime {
  return {
    clock: ports.clock,
    command: ports.command,
    query: ports.query,
    answerModel: ports.answerModel ?? unavailableAnswerModel,
    botCheck: ports.botCheck ?? unavailableBotCheck,
    hasher: ports.hasher ?? unavailableEmailHasher,
  };
}
