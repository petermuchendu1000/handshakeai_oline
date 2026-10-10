/**
 * Message catalogue for module 17's ops-console pages (A-16 /pay/runs, A-17 /pay/runs/[id], A-18
 * /pay/practitioners/[id], A-19 /pay/disputes, A-20 /pay/rates), keys `<pageId>.<section>.<name>` (00 §13), in
 * `apps/web/messages/en/pay.json`. The shared loader does not import this catalogue, so these pages use this wrapper.
 */
import en from '../../../../../messages/en/pay.json';

export type PayMessageKey = keyof typeof en;

export function t(key: PayMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}
