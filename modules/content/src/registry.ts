/**
 * 23's registrations without the `server-only` guard, so tests can load them. Production imports
 * `@pantheons/content` (index.ts), which re-exports this file behind the guard.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import { ExpireConsents, RecordConsent, RevokeConsent } from './commands/consents';
import { getCopyGate, getCopyGates } from './queries/gates';
import { getPageByRoute, getPublishedEntry, getSitemap, listDocuments } from './queries/documents';
import { getLegalAcceptanceStatus, getLegalDocument, getLegalDocumentDiff, getLegalDocumentText } from './queries/legal';

export const commands: readonly AnyCommandDefinition[] = [
  RecordConsent,
  RevokeConsent,
  ExpireConsents,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  getPageByRoute,
  listDocuments,
  getSitemap,
  getPublishedEntry,
  getLegalDocument,
  getLegalDocumentDiff,
  getLegalDocumentText,
  getLegalAcceptanceStatus,
  getCopyGate,
  getCopyGates,
] as unknown as readonly QueryDefinition[];

export { ExpireConsents, RecordConsent, RevokeConsent };
