/**
 * Rules for anchor outcomes (18 §3.6; 31 §6.4–§6.5). Pure.
 */
import { bitcoinAttestations, hexToBytes, parseOtsFile, parseTimeStampResponse, tsrImprintMatches, concat, der, bytesToHex } from './timestamping';

export type AnchorStatus = 'granted' | 'pending_confirmation' | 'confirmed' | 'failed';

/**
 * Checks a stored receipt against the day root: an RFC 3161 token's TSTInfo imprint, or an OTS proof's file digest.
 * For tokens the check needs the full `TimeStampResp` shape, so the token is wrapped in a granted status first.
 */
export function receiptCommitsTo(provider: 'freetsa_rfc3161' | 'opentimestamps', receipt: Uint8Array, dayRootHex: string): boolean {
  try {
    const digest = hexToBytes(dayRootHex);
    if (provider === 'freetsa_rfc3161') {
      const resp = der(0x30, concat(der(0x30, der(0x02, [0])), receipt));
      return tsrImprintMatches(parseTimeStampResponse(resp), digest);
    }
    return bytesToHex(parseOtsFile(receipt).digest) === dayRootHex;
  } catch {
    return false;
  }
}

/** An OTS proof is confirmed when it holds a Bitcoin block-header attestation. */
export function otsIsAttested(receipt: Uint8Array): boolean {
  try {
    return bitcoinAttestations(parseOtsFile(receipt).timestamp).length > 0;
  } catch {
    return false;
  }
}

/** Day status after one round of results: anchored when any provider gave a receipt for the root, else failed. */
export function dayStatusAfterRound(results: readonly { ok: boolean }[]): 'anchored' | 'anchor_failed' {
  return results.some((r) => r.ok) ? 'anchored' : 'anchor_failed';
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}
