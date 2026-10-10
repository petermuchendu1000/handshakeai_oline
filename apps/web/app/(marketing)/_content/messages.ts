/**
 * Message catalogue for module 23's pages and data loaders (M-31, M-32, S-17, S-18, L-26 and the shared diligence,
 * subscription and request components), keys `<pageId>.<section>.<name>` and `component.<name>.<key>` (00 §13), in
 * `apps/web/messages/en/content.json`. The shared loader does not import this catalogue yet, so these surfaces use
 * this wrapper (precedent: `(marketing)/ledger/_lib/messages`, `(ops)/_lib/messages`).
 */
import en from '../../../messages/en/content.json';

export type ContentMessageKey = keyof typeof en;

export function t(key: ContentMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}
