/**
 * Message catalogue for module 17's practitioner pages (E-29 /pay, E-30 /pay/statements, E-32 /pay/disputes,
 * E-33 /pay/setup, E-34 /pay/late, E-57 /pay/tax-documents), keys `<pageId>.<section>.<name>` (00 §13), in
 * `apps/web/messages/en/pay.json`. The shared loader does not import this catalogue, so these pages use this wrapper
 * (precedent: `_vetting/messages.ts`, `ledger/_lib/messages.ts`).
 */
import en from '../../../../../messages/en/pay.json';

export type PayMessageKey = keyof typeof en;

export function t(key: PayMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}
