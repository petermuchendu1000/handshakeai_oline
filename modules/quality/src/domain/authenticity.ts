/**
 * Authenticity signals and the evidence standard AE-1 (16 §4.10; C9, C16, C4).
 *
 * C9: signal types come from an allowlist and read only submissions, Work log totals and human reports. Nothing
 * here, or anywhere in this module, reads keystrokes, clipboard contents, pointer data, screenshots, other tabs,
 * audio or content-level telemetry. `details` carry statistics only (the database re-checks the keys).
 */

export const SIGNAL_TYPES = ['referee_suspicion', 'client_flag', 'time_length_anomaly', 'near_duplicate_text', 'stylistic_shift', 'model_output_similarity', 'insertion_burst'] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];
export type SignalClass = 'detector' | 'process' | 'human';
export type Strength = 'weak' | 'moderate' | 'strong';

export const SIGNAL_CLASS: Readonly<Record<SignalType, SignalClass>> = {
  referee_suspicion: 'human',
  client_flag: 'human',
  time_length_anomaly: 'process',
  near_duplicate_text: 'process',
  insertion_burst: 'process',
  stylistic_shift: 'detector',
  model_output_similarity: 'detector',
};

/** Rule version of the signal rules (16 §4.10 table "version AU-1"). */
export const SIGNAL_RULE_VERSION = 'AU-1';

/**
 * Enabled at MVP (16 §4.10): human signals, time-length anomaly and near-duplicate text. Detector types are off
 * (v1, ADR needed); `insertion_burst` only when parameter `D06.insertion_signal_enabled` is true (D-06).
 */
export function signalEnabled(type: SignalType, opts: { insertionSignalEnabled: boolean; detectorsEnabled: boolean }): boolean {
  if (type === 'insertion_burst') return opts.insertionSignalEnabled;
  if (SIGNAL_CLASS[type] === 'detector') return opts.detectorsEnabled;
  return true;
}

/** Keys a signal's `details` may never carry (C9); mirrors `quality.signal_details_allowed`. */
const FORBIDDEN_DETAIL_KEY = /(keystroke|key_?press|keylog|screenshot|screen|webcam|camera|pointer|mouse|cursor|clipboard|paste|tab|window|audio|microphone|content|text|answer|rationale|body)/i;

export function detailsAllowed(details: Readonly<Record<string, unknown>>): boolean {
  return Object.entries(details).every(([k, v]) => {
    if (FORBIDDEN_DETAIL_KEY.test(k)) return false;
    if (v === null || typeof v === 'number' || typeof v === 'boolean') return true;
    return typeof v === 'string' && v.length <= 64;
  });
}

/**
 * time_length_anomaly (16 §4.10): x = ln((characters + 1) / (focused minutes + 1)); robust z = (x − median) /
 * (1.4826 · MAD) against the engagement × brief type distribution of the trailing 30 days (n ≥ 50);
 * z ≥ 3.5 → weak, z ≥ 5 → moderate.
 */
export function lengthRateLn(characters: number, focusedSeconds: number): number {
  return Math.log((characters + 1) / (focusedSeconds / 60 + 1));
}

export function robustZ(x: number, distribution: readonly number[]): number | null {
  if (distribution.length < 50) return null;
  const sorted = [...distribution].sort((a, b) => a - b);
  const median = medianSorted(sorted);
  const deviations = sorted.map((v) => Math.abs(v - median)).sort((a, b) => a - b);
  const mad = medianSorted(deviations);
  if (mad === 0) return null;
  return (x - median) / (1.4826 * mad);
}

function medianSorted(sorted: readonly number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

export function timeAnomalyStrength(z: number | null): Strength | null {
  if (z === null) return null;
  if (z >= 5) return 'moderate';
  if (z >= 3.5) return 'weak';
  return null;
}

/** Word 5-gram shingles (lower-cased, punctuation stripped), excluding quoted Standard text the caller removed. */
export function shingles(text: string, size = 5): Set<string> {
  const words = text.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').split(/\s+/).filter(Boolean);
  const out = new Set<string>();
  for (let i = 0; i + size <= words.length; i += 1) out.add(words.slice(i, i + size).join(' '));
  return out;
}

/** Exact Jaccard similarity of two shingle sets (the MinHash estimate converges to this). */
export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const s of a) if (b.has(s)) inter += 1;
  return inter / (a.size + b.size - inter);
}

/** near_duplicate_text fires at Jaccard ≥ 0.80 (16 §4.10). */
export const NEAR_DUPLICATE_THRESHOLD = 0.8;

export interface LinkedSignal {
  readonly signalType: SignalType;
  /** Distinct source, e.g. rule id or reporter user id. */
  readonly source: string;
  readonly status: string;
}

export interface EvidenceFacts {
  readonly signals: readonly LinkedSignal[];
  readonly hasWrittenAnalysis: boolean;
  /** For expert content: co-signed by a field-qualified Referee who is not the reporting Referee. */
  readonly expertCoSignRequired: boolean;
  readonly expertCoSigned: boolean;
  readonly accountRequestedAt: string | null;
  readonly accountReceivedAt: string | null;
  readonly accountWindowEnded: boolean;
  readonly waivedWithLegalApproval: boolean;
  readonly evidenceItemCount: number;
  readonly aiUsePolicyRef: string | null;
}

export type EvidenceGap =
  | 'fewer_than_two_independent_signals'
  | 'detector_only'
  | 'no_written_analysis'
  | 'no_expert_co_sign'
  | 'account_not_requested'
  | 'account_window_open'
  | 'no_evidence_attached'
  | 'no_ai_use_policy_cited';

/** Distinct signal types from distinct sources (AE-1 item 1). */
export function independentSignalCount(signals: readonly LinkedSignal[]): number {
  const types = new Map<SignalType, Set<string>>();
  for (const s of signals) {
    if (s.status === 'suppressed') continue;
    const set = types.get(s.signalType) ?? new Set<string>();
    set.add(s.source);
    types.set(s.signalType, set);
  }
  const sources = new Set<string>();
  let count = 0;
  for (const [, srcs] of [...types.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const fresh = [...srcs].find((s) => !sources.has(s));
    if (fresh !== undefined) {
      sources.add(fresh);
      count += 1;
    }
  }
  return count;
}

export function hasNonDetector(signals: readonly LinkedSignal[]): boolean {
  return signals.some((s) => s.status !== 'suppressed' && SIGNAL_CLASS[s.signalType] !== 'detector');
}

/** Evidence standard AE-1 (16 §4.10): every gap that blocks `restriction_proposed`; empty when met. */
export function evidenceGaps(f: EvidenceFacts): EvidenceGap[] {
  const gaps: EvidenceGap[] = [];
  if (independentSignalCount(f.signals) < 2) gaps.push('fewer_than_two_independent_signals');
  if (!hasNonDetector(f.signals)) gaps.push('detector_only');
  if (!f.hasWrittenAnalysis) gaps.push('no_written_analysis');
  if (f.expertCoSignRequired && !f.expertCoSigned) gaps.push('no_expert_co_sign');
  if (!f.waivedWithLegalApproval) {
    if (f.accountRequestedAt === null) gaps.push('account_not_requested');
    else if (f.accountReceivedAt === null && !f.accountWindowEnded) gaps.push('account_window_open');
  }
  if (f.evidenceItemCount < 1) gaps.push('no_evidence_attached');
  if (!f.aiUsePolicyRef) gaps.push('no_ai_use_policy_cited');
  return gaps;
}

/** An investigation whose linked signals are all detectors waits for corroboration (16 §3.11). */
export function investigationStatusAfterLink(current: string, signals: readonly LinkedSignal[]): string {
  if (current === 'open' && signals.length > 0 && !hasNonDetector(signals)) return 'needs_corroboration';
  if (current === 'needs_corroboration' && hasNonDetector(signals)) return 'open';
  return current;
}
