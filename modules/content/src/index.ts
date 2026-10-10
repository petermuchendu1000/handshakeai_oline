/**
 * @pantheons/content: module 23. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/content, never this package.
 */
import 'server-only';

export { manifest } from './manifest';
export * from './registry';
export { configureContent, contentPorts } from './infra/runtime';
export type { ContentPorts, ContentSourcePort, CacheRevalidator, BotCheck, NdaEnvelopePort, ContentHasher } from './domain/ports';
export { CONTENT_ERRORS } from './domain/errors';
export { verifyBotToken, botCheckPassed, type BotCheckOutcome } from './flows/bot-check';
export { lintContentSource, lintReport, hasLintErrors, LINT_RULE_IDS, EMPTY_FACTS, type LintFacts, type LintFinding, type LintSource } from './domain/lint';
