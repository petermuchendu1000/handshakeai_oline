/**
 * Message catalogue for module 20's pages (M-20 /ledger, M-21 /ledger/:slug, A-26 console), keys
 * `<pageId>.<section>.<name>` and `component.<name>.<key>` (00 §13), in `apps/web/messages/en/ledger.json`.
 * The shared loader does not import this catalogue, so these pages use this wrapper (precedent: `_vetting/messages`).
 */
import en from '../../../../messages/en/ledger.json';

export type LedgerMessageKey = keyof typeof en;

export function t(key: LedgerMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}
