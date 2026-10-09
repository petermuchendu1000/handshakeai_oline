/**
 * `@pantheons/work/client`: the pure, browser-safe part of module 15 the workspace shares with the server (15 §2.3.2:
 * "the same function runs in the browser and on the server"): brief-type plugins and the question-kind library, the
 * RFC 8785 hash a submission carries, the Work log meter rules and the published policy. No I/O, no database.
 */
export * from './domain/brief-types/content';
export * from './domain/brief-types/question-kinds';
export * from './domain/brief-types/plugin';
export { PLUGINS, pluginByKey, pluginFor } from './domain/brief-types/registry';
export { answersSha256, canonicalJson, sha256Hex } from './domain/jcs';
export { CLIENT_CAUSES, CLIENT_EVENT_TYPES, liveSeconds, type ClientEventType, type MeterState, type WorkLogCause } from './domain/work-log';
export { NEVER_COLLECTED, PROCESS_EVENT_TYPES, type WorkLogPolicy } from './domain/policy';
export { orderSeed, seededOrder } from './domain/reservation';
export { CATEGORY_RULES, MIN_DESCRIPTION_WORDS, REPORT_CATEGORIES, wordCount, type BriefHandling, type ReportCategory } from './domain/problem-reports';
export { REASON_MAX_CHARS, REASON_MIN_CHARS, classifyCorrection } from './domain/time-corrections';
export { SKIP_REASONS, type BriefStatus, type SkipReason } from './domain/machines';
