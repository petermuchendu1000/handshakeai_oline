/**
 * Ports used only by Standing (37 §8). Implemented in `infra/`, supplied by the composition root, faked in tests.
 */

/** One external anchor attempt's outcome (18 §8 `TimestampAnchorPort`). */
export type AnchorOutcome =
  | { readonly ok: true; readonly status: 'granted' | 'pending_confirmation' | 'confirmed'; readonly receipt: Uint8Array; readonly providerTime: string | null }
  | { readonly ok: false; readonly failureReason: string };

export interface TimestampAnchorPort {
  readonly provider: 'freetsa_rfc3161' | 'opentimestamps';
  /** Requests a timestamp for a SHA-256 digest (the day root). */
  requestToken(digest: Uint8Array): Promise<AnchorOutcome>;
  /** OpenTimestamps only: upgrades a pending receipt; `null` when nothing changed yet. */
  upgrade?(digest: Uint8Array, receipt: Uint8Array): Promise<AnchorOutcome | null>;
}
