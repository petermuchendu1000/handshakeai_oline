/**
 * Reproducible, unpredictable sampling (16 §4.1, §4.8.12, §4.8.13).
 *
 * A draw is u = uint64(HMAC-SHA256(K_v, "<domain>|<id>")[0..8]) / 2^64 with the secret key of version v
 * (`QUALITY_SAMPLING_KEY_V<v>`). The first 8 bytes are recorded (`sampling_draw_hex`), so an auditor with the key
 * reproduces every decision, and practitioners cannot predict which briefs are reviewed. A missing key fails closed
 * toward more review (π = 1, AP11).
 */
import type { Purpose } from './agreement';
import { fromHex, hmacSha256, toHex, utf8 } from './crypto';

export const DRAW_DOMAINS = ['review', 'double', 'overlap', 'gold', 'chal', 'calib', 'ceiling'] as const;
export type DrawDomain = (typeof DRAW_DOMAINS)[number];

/** Key material by version (bytes); the composition root loads it from the secret store. */
export interface SamplingKeyring {
  key(version: number): Uint8Array | null;
  /** Highest version available (new policies use it). */
  currentVersion(): number | null;
}

export const emptyKeyring: SamplingKeyring = { key: () => null, currentVersion: () => null };

/** Keyring from `QUALITY_SAMPLING_KEY_V<n>` values (hex or base64). */
export function keyringFromSecrets(secrets: Readonly<Record<string, string | undefined>>): SamplingKeyring {
  const keys = new Map<number, Uint8Array>();
  for (const [name, value] of Object.entries(secrets)) {
    const m = /^QUALITY_SAMPLING_KEY_V([1-9][0-9]*)$/.exec(name);
    if (!m || !value) continue;
    keys.set(Number(m[1]), decodeKey(value));
  }
  return {
    key: (v) => keys.get(v) ?? null,
    currentVersion: () => (keys.size === 0 ? null : Math.max(...keys.keys())),
  };
}

function decodeKey(value: string): Uint8Array {
  const trimmed = value.trim();
  if (/^(?:[0-9a-f]{2}){16,}$/i.test(trimmed)) return fromHex(trimmed.toLowerCase());
  const binary = atob(trimmed.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** The 16-hex draw for (domain, id) under a key, or null when the key is missing. */
export function drawHex(keyring: SamplingKeyring, version: number, domain: DrawDomain, id: string): string | null {
  const key = keyring.key(version);
  if (!key) return null;
  return toHex(hmacSha256(key, utf8(`${domain}|${id}`)).slice(0, 8));
}

/** u ∈ [0, 1) from a 16-hex draw. */
export function drawToUnit(draw: string): number {
  return Number(BigInt(`0x${draw}`)) / 2 ** 64;
}

/** Exact comparison u < bps/10 000 ⇔ draw · 10 000 < bps · 2^64 (matches `quality.draw_below`). */
export function drawBelow(draw: string, bps: number): boolean {
  return BigInt(`0x${draw}`) * 10000n < BigInt(bps) * 18446744073709551616n;
}

export type SamplingReason = 'ramp_up' | 'post_release' | 'rework_resubmission' | 'authenticity_signal' | 'purpose_full_review' | 'random' | 'not_applicable';

export interface SamplingFacts {
  readonly purpose: Purpose;
  readonly revisionNo: number;
  readonly isReworkResubmission: boolean;
  readonly authenticitySignalOnBriefOrOpenInvestigation: boolean;
  /** The author's submissions on this engagement before this one. */
  readonly authorPriorSubmissionsOnEngagement: number;
  /** The author's submissions since the current Standard release took effect (null when no release on record). */
  readonly authorSubmissionsSinceRelease: number | null;
}

export interface PolicyRates {
  readonly sampleRateBps: number;
  readonly rampUpFullReviewCount: number;
  readonly postReleaseFullReviewCount: number;
}

export interface SamplingDecision {
  readonly reason: SamplingReason;
  readonly inclusionProbabilityBps: number;
  readonly drawHex: string | null;
  readonly isSampled: boolean;
  /** True when the key was missing and the decision fell back to π = 1 (alert). */
  readonly keyMissing: boolean;
}

/**
 * Purpose rules first, then the forced strata in order (16 §4.1 steps 3–4); the first that applies sets π.
 * `ceiling` and `realism` are accepted on submission as measurement ratings; `calibration` and `gold_check` are
 * auto-scored (not_applicable).
 */
export function decideSampling(facts: SamplingFacts, rates: PolicyRates, draw: string | null): SamplingDecision {
  const forced = (reason: SamplingReason): SamplingDecision => ({ reason, inclusionProbabilityBps: 10000, drawHex: draw, isSampled: true, keyMissing: false });
  if (facts.purpose === 'calibration' || facts.purpose === 'gold_check') {
    return { reason: 'not_applicable', inclusionProbabilityBps: 0, drawHex: null, isSampled: false, keyMissing: false };
  }
  if (facts.purpose === 'qualification') return forced('purpose_full_review');
  if (facts.purpose === 'ceiling' || facts.purpose === 'realism') {
    // Measurement ratings are accepted on submission. [decided in build: the schema allows `not_applicable` only for
    // calibration and gold checks, so these are stored as the `random` stratum with π = 0 and their recorded draw;
    // without a key they fall back to full review (more review, never less).]
    if (draw === null) return { reason: 'purpose_full_review', inclusionProbabilityBps: 10000, drawHex: null, isSampled: true, keyMissing: true };
    return { reason: 'random', inclusionProbabilityBps: 0, drawHex: draw, isSampled: false, keyMissing: false };
  }
  if (facts.isReworkResubmission) return forced('rework_resubmission');
  if (facts.authenticitySignalOnBriefOrOpenInvestigation) return forced('authenticity_signal');
  if (facts.authorPriorSubmissionsOnEngagement < rates.rampUpFullReviewCount) return forced('ramp_up');
  if (facts.authorSubmissionsSinceRelease !== null && facts.authorSubmissionsSinceRelease < rates.postReleaseFullReviewCount) return forced('post_release');
  if (draw === null) {
    // AP11: fail closed toward more review. Recorded as a forced full review, never as a random draw we did not make.
    return { reason: 'purpose_full_review', inclusionProbabilityBps: 10000, drawHex: null, isSampled: true, keyMissing: true };
  }
  return { reason: 'random', inclusionProbabilityBps: rates.sampleRateBps, drawHex: draw, isSampled: drawBelow(draw, rates.sampleRateBps), keyMissing: false };
}

/**
 * Required authorings per item at import (GetOverlapPlan, 16 §4.8.13): with probability `dual_author_rate_bps`
 * (draw domain `overlap`), the item gets `authors_per_overlap_item` independent authors; otherwise one.
 */
export function overlapAuthorings(draw: string | null, dualAuthorRateBps: number, authorsPerOverlapItem: number): { authorings: number; overlap: boolean; keyMissing: boolean } {
  if (dualAuthorRateBps >= 10000) return { authorings: authorsPerOverlapItem, overlap: true, keyMissing: false };
  if (draw === null) return { authorings: 1, overlap: false, keyMissing: true };
  const overlap = drawBelow(draw, dualAuthorRateBps);
  return { authorings: overlap ? authorsPerOverlapItem : 1, overlap, keyMissing: false };
}
