/**
 * Message catalogue for module 19's public Record pages (E-36 /r/:handle and /r/verify/:code, E-37 letter view),
 * keys `<pageId>.<section>.<name>` and `component.<name>.<key>` (00 §13), in `apps/web/messages/en/record.json`.
 * The shared loader does not import this catalogue, so these pages use this wrapper (precedent: `_vetting/messages`).
 */
import en from '../../../../messages/en/record.json';

export type RecordMessageKey = keyof typeof en;

export function t(key: RecordMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}
