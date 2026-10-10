/**
 * Message catalogue lookup (00 §13: every UI string goes through a catalogue; keys
 * `<pageId>.<section>.<name>` and `component.<name>.<key>`). `en` is the only locale.
 *
 * Catalogues in `messages/en/`: `shell.json` (surface shells and navigation), `marketing.json`
 * (public-site chrome and shared marketing components) and `marketing-states.json` (S-06 404,
 * S-07 500). Page copy for the public site lives in the page catalogues under `content/pages`.
 * Keys are unique across catalogues (the content tests check this).
 *
 * The ICU formatting library is not chosen yet; `{name}` placeholders are replaced from
 * `values`, and a placeholder without a value is left as written.
 */
import marketing from '../../messages/en/marketing.json';
import marketingStates from '../../messages/en/marketing-states.json';
import shell from '../../messages/en/shell.json';
import work from '../../messages/en/work.json';

const en = { ...shell, ...marketing, ...marketingStates, ...work } as const;

export type MessageKey = keyof typeof en;

export function t(key: MessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
}
