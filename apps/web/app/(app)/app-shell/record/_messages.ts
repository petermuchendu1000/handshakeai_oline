/** Local message wrapper for module 19's app pages (E-35), catalogue `messages/en/record.json` (00 §13). */
import en from '../../../../messages/en/record.json';
export type RecordMessageKey = keyof typeof en;
export function t(key: RecordMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}
