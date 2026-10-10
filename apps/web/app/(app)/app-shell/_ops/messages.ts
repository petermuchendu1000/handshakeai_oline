/** Module 25's practitioner-app page (E-56); shares the ops catalogue `apps/web/messages/en/ops.json` (00 §13). */
import en from '../../../../messages/en/ops.json';

export type OpsMessageKey = keyof typeof en;

export function t(key: OpsMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is OpsMessageKey {
  return key in en;
}
