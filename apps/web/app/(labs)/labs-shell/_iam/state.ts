/**
 * The one-shot state the L-17 "Create key" and "Rotate" actions hand back (10 §3.10, §4.6).
 *
 * An API key exists in plain form exactly once: in the result of the call that made it (I-10-13). It must
 * never travel in a URL, a cookie or the database, so these two controls return it to the client island
 * directly instead of redirecting. It lives in its own module because a `'use server'` file may export only
 * async functions, and both the island and the action need the shape and its initial value.
 */
export interface KeyState {
  /** The full key `pak_<prefix>_<secret>`, shown once and never again; null on every other render. */
  readonly key: string | null;
  /** Set by "Rotate": the date the key this one replaces stops working. */
  readonly oldKeyStopsAt: string | null;
  readonly errorCode: string | null;
}

export const noKey: KeyState = { key: null, oldKeyStopsAt: null, errorCode: null };
