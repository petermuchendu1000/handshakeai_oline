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
export { catalogueContentSource, legalSourceSha256, type LegalCatalogue } from './infra/content-source';
export { canonicalLegalText, renderLegalHtml, type LegalBlock, type LegalSource, type LegalText } from './domain/legal-render';
export { diffLegalDocuments, type DiffSection, type LegalDiff } from './domain/legal-diff';
export { lintContentSource, lintReport, hasLintErrors, LINT_RULE_IDS, EMPTY_FACTS, type LintFacts, type LintFinding, type LintSource } from './domain/lint';
