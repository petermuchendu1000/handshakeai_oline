/**
 * Marketing chrome catalogue (`00` §13: keys `component.<name>.<key>`; page strings live in the
 * page catalogues under `content/pages`). The catalogue sits in `content/messages/en` because
 * this route group owns `content/**`; it can merge into `messages/en` with the app's loader.
 */
import en from '../../../content/messages/en/marketing.json';

export type MarketingMessageKey = keyof typeof en;

export function mt(
  key: MarketingMessageKey,
  values: Readonly<Record<string, string | number>> = {},
): string {
  return en[key].replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
}
