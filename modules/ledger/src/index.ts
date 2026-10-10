/**
 * @pantheons/ledger: module 20. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/ledger, never this package.
 */
import 'server-only';

export { manifest } from './manifest';
export * from './registry';
export { configureLedger, ledgerPorts } from './infra/runtime';
export type { LedgerPorts, LedgerObjectStore } from './domain/ports';
export { LEDGER_ERRORS } from './domain/errors';
export { canonicalJson, canonicalSnapshot } from './domain/canonical';
