/** Shared SQL plumbing for pay's infra (37 §2: one function per statement, `sqlOf(tx)`). */
import { sqlOf } from '@pantheons/db';
import { instantFromEpochMs, uuidV7FromParts, webCryptoRandom, type DbTransaction, type Instant } from '@pantheons/kernel';

export const q = sqlOf;

/** A UUIDv7 for rows whose id the command needs before insert (line events, statements). */
export function newId(at: Instant | string): string {
  return uuidV7FromParts(Date.parse(at), webCryptoRandom.bytes(10));
}

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function iso(d: Date | string | null | undefined): Instant | null {
  if (d === null || d === undefined) return null;
  const ms = typeof d === 'string' ? Date.parse(d) : d.getTime();
  return instantFromEpochMs(ms);
}

export function isoReq(d: Date | string): Instant {
  return iso(d) as Instant;
}

/** `date` columns come back as Date at UTC midnight (postgres.js); render as `YYYY-MM-DD`. */
export function civil(d: Date | string | null | undefined): string | null {
  if (d === null || d === undefined) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  return d.toISOString().slice(0, 10);
}

export function civilReq(d: Date | string): string {
  return civil(d) as string;
}

export function big(v: string | number | bigint | null | undefined): bigint {
  if (v === null || v === undefined) return 0n;
  return BigInt(v);
}

export function str(v: string | number | bigint | null | undefined): string {
  return big(v).toString();
}

export function strOrNull(v: string | number | bigint | null | undefined): string | null {
  return v === null || v === undefined ? null : BigInt(v).toString();
}

export type Tx = DbTransaction;
