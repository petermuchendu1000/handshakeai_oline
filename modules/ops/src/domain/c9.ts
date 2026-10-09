/**
 * C9 Output, Not Keystrokes (25 §1.3, §2.2.1, §4.1; OTS-3): a T&S rule may read only catalogue inputs whose class
 * allows it. Forbidden inputs are seeded by name so a rule naming them is rejected, never silently dropped. Pure.
 */

export type C9Class = 'allowed' | 'disclosure_required' | 'forbidden';

export interface CatalogueInput {
  readonly inputKey: string;
  readonly c9Class: C9Class;
  readonly disclosedOnM11Version: string | null;
  readonly isActive: boolean;
}

/** The spyware inputs seeded `forbidden` (25 §2.2.1 seed; W §0.4 "What it never collects"; M-11). */
export const SEEDED_FORBIDDEN_INPUTS = [
  'screen.capture',
  'screen.screenshot',
  'media.webcam',
  'media.microphone',
  'input.keystrokes',
  'input.keystroke_timing',
  'input.pointer_movement',
  'input.clipboard_content',
  'browser.other_tabs',
  'device.installed_apps',
  'device.fingerprint_canvas',
  'location.precise',
] as const;

export function isSeededSpywareInput(key: string): boolean {
  return (SEEDED_FORBIDDEN_INPUTS as readonly string[]).includes(key);
}

export type InputCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'unknown'; readonly keys: readonly string[] }
  | { readonly ok: false; readonly reason: 'forbidden'; readonly keys: readonly string[] }
  | { readonly ok: false; readonly reason: 'not_disclosed'; readonly keys: readonly string[] }
  | { readonly ok: false; readonly reason: 'none_declared'; readonly keys: readonly string[] };

/**
 * Whether a rule declaring `inputs` may be activated: every input exists, none is forbidden or inactive, and every
 * `disclosure_required` input is listed on an M-11 version. Forbidden wins over not-disclosed when both apply.
 */
export function checkRuleInputs(inputs: readonly string[], catalogue: readonly CatalogueInput[]): InputCheck {
  if (inputs.length === 0) return { ok: false, reason: 'none_declared', keys: [] };
  const byKey = new Map(catalogue.map((c) => [c.inputKey, c]));
  const unknown = inputs.filter((k) => !byKey.has(k));
  if (unknown.length > 0) return { ok: false, reason: 'unknown', keys: unknown };
  const forbidden = inputs.filter((k) => {
    const c = byKey.get(k);
    return c !== undefined && (c.c9Class === 'forbidden' || !c.isActive || isSeededSpywareInput(k));
  });
  if (forbidden.length > 0) return { ok: false, reason: 'forbidden', keys: forbidden };
  const undisclosed = inputs.filter((k) => {
    const c = byKey.get(k);
    return c !== undefined && c.c9Class === 'disclosure_required' && c.disclosedOnM11Version === null;
  });
  if (undisclosed.length > 0) return { ok: false, reason: 'not_disclosed', keys: undisclosed };
  return { ok: true };
}

/** `SetSignalInputClass` may never downgrade a seeded spyware input from `forbidden` (OPS.SPYWARE_INPUT_IMMUTABLE). */
export function reclassificationAllowed(inputKey: string, from: C9Class, to: C9Class): boolean {
  if (isSeededSpywareInput(inputKey)) return to === 'forbidden';
  if (from === 'forbidden' && to !== 'forbidden') return false;
  return true;
}

/** The `ts_rules.signal_type` values (25 §2.2.3). */
export const SIGNAL_TYPES = [
  'identity_mismatch', 'account_sharing', 'payout_anomaly', 'impersonation_report', 'harassment_report', 'confidentiality_report',
  'authenticity_escalation', 'credential_forgery', 'overlapping_work_sessions', 'takeover_suspected', 'other_report',
] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];
