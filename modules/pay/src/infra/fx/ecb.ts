/**
 * ECB euro reference-rate source (17 §8; 35 R-153): the daily reference rates, for display and estimates only, never
 * pricing. Fetches the ECB daily XML and converts to the requested pairs via EUR. Built against the public ECB feed;
 * the SnapshotFxRates job stores the result.
 */
import { RailUnavailableError, type FxReferencePort } from '../../domain/ports';

const ECB_DAILY = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';

export class EcbFxPort implements FxReferencePort {
  constructor(private readonly url: string = ECB_DAILY) {}

  async fetch(pairs: readonly { base: string; quote: string }[]): Promise<{ base: string; quote: string; rate: string; fetchedAt: string }[]> {
    let xml: string;
    try {
      const res = await globalThis.fetch(this.url);
      if (!res.ok) throw new RailUnavailableError(`ecb ${res.status}`);
      xml = await res.text();
    } catch (e) {
      if (e instanceof RailUnavailableError) throw e;
      throw new RailUnavailableError(`ecb unreachable: ${(e as Error).message}`);
    }
    const perEur = new Map<string, number>([['EUR', 1]]);
    for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]/g)) perEur.set(m[1] as string, Number(m[2]));
    const timeMatch = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml);
    const fetchedAt = timeMatch ? `${timeMatch[1]}T00:00:00.000Z` : new Date().toISOString();
    const out: { base: string; quote: string; rate: string; fetchedAt: string }[] = [];
    for (const { base, quote } of pairs) {
      const b = perEur.get(base);
      const q = perEur.get(quote);
      if (b === undefined || q === undefined || b === 0) continue;
      out.push({ base, quote, rate: (q / b).toFixed(10), fetchedAt });
    }
    return out;
  }
}
