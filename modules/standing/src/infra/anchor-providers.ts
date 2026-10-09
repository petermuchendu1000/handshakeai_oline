/**
 * TimestampAnchorPort adapters (18 §8; 02 row 31; ADR-0013): FreeTSA RFC 3161 and the public OpenTimestamps
 * calendars. Free, no keys. Called only from the anchoring flow, outside any database transaction (00 §10).
 * Verified live on 9 Oct 2026: FreeTSA `POST https://freetsa.org/tsr` (application/timestamp-query) answered
 * Granted; `POST https://a.pool.opentimestamps.org/digest` answered a pending timestamp.
 */
import type { AnchorOutcome, TimestampAnchorPort } from '../domain/ports';
import {
  bitcoinAttestations,
  encodeTimeStampRequest,
  otsFile,
  parseOtsFile,
  parseOtsTimestamp,
  parseTimeStampResponse,
  pendingAttestations,
  spliceUpgrade,
  bytesToHex,
  tsrImprintMatches,
  type Sha256Bytes,
} from '../domain/timestamping';

export type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: Uint8Array; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

export const webSha256: Sha256Bytes = async (data) => new Uint8Array(await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>));

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 200);

export class FreeTsaAnchor implements TimestampAnchorPort {
  readonly provider = 'freetsa_rfc3161' as const;
  constructor(
    private readonly fetchFn: FetchLike,
    private readonly random: (n: number) => Uint8Array,
    private readonly url = 'https://freetsa.org/tsr',
    private readonly timeoutMs = 20_000,
  ) {}

  async requestToken(digest: Uint8Array): Promise<AnchorOutcome> {
    try {
      const nonce = this.random(8);
      const response = await this.fetchFn(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/timestamp-query', accept: 'application/timestamp-reply' },
        body: encodeTimeStampRequest(digest, nonce),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) return { ok: false, failureReason: `HTTP ${response.status}` };
      const parsed = parseTimeStampResponse(new Uint8Array(await response.arrayBuffer()));
      if (!parsed.granted || !parsed.token) return { ok: false, failureReason: `TSA status ${parsed.status}` };
      if (!tsrImprintMatches(parsed, digest)) return { ok: false, failureReason: 'message imprint differs from the day root' };
      return { ok: true, status: 'granted', receipt: parsed.token, providerTime: parsed.genTime };
    } catch (error) {
      return { ok: false, failureReason: reason(error) };
    }
  }
}

export const DEFAULT_OTS_CALENDARS = ['https://a.pool.opentimestamps.org', 'https://b.pool.opentimestamps.org', 'https://a.pool.eternitywall.com'] as const;

export class OpenTimestampsAnchor implements TimestampAnchorPort {
  readonly provider = 'opentimestamps' as const;
  constructor(
    private readonly fetchFn: FetchLike,
    private readonly sha: Sha256Bytes = webSha256,
    private readonly calendars: readonly string[] = DEFAULT_OTS_CALENDARS,
    private readonly timeoutMs = 20_000,
  ) {}

  async requestToken(digest: Uint8Array): Promise<AnchorOutcome> {
    const failures: string[] = [];
    for (const calendar of this.calendars) {
      try {
        const response = await this.fetchFn(`${calendar}/digest`, {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream', accept: 'application/vnd.opentimestamps.v1' },
          body: digest,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!response.ok) {
          failures.push(`${calendar}: HTTP ${response.status}`);
          continue;
        }
        const ts = parseOtsTimestamp(new Uint8Array(await response.arrayBuffer()));
        if ((await pendingAttestations(digest, ts, this.sha)).length === 0 && bitcoinAttestations(ts).length === 0) {
          failures.push(`${calendar}: no attestation`);
          continue;
        }
        return { ok: true, status: 'pending_confirmation', receipt: otsFile(digest, ts), providerTime: null };
      } catch (error) {
        failures.push(`${calendar}: ${reason(error)}`);
      }
    }
    return { ok: false, failureReason: failures.join('; ').slice(0, 500) };
  }

  async upgrade(digest: Uint8Array, receipt: Uint8Array): Promise<AnchorOutcome | null> {
    try {
      const file = parseOtsFile(receipt);
      if (bytesToHex(file.digest) !== bytesToHex(digest)) return { ok: false, failureReason: 'receipt digest differs from the day root' };
      let ts = file.timestamp;
      let changed = false;
      for (const pending of await pendingAttestations(digest, ts, this.sha)) {
        if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(pending.calendarUrl)) continue; // only plain https calendar origins
        const response = await this.fetchFn(`${pending.calendarUrl}/timestamp/${bytesToHex(pending.commitment)}`, {
          headers: { accept: 'application/vnd.opentimestamps.v1' },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (response.status === 404) continue; // not yet in a block
        if (!response.ok) continue;
        const upgrade = parseOtsTimestamp(new Uint8Array(await response.arrayBuffer()));
        ts = await spliceUpgrade(digest, ts, pending.commitment, upgrade, this.sha);
        changed = true;
      }
      if (!changed) return null;
      const attested = bitcoinAttestations(ts).length > 0;
      return { ok: true, status: attested ? 'confirmed' : 'pending_confirmation', receipt: otsFile(digest, ts), providerTime: null };
    } catch (error) {
      return { ok: false, failureReason: reason(error) };
    }
  }
}
