/**
 * The one-shot state the L-17 "Add endpoint" and "Rotate secret" actions hand back (22 §3.5).
 *
 * It lives in its own module because a `'use server'` file may export only async functions, and the client island
 * and the Server Action both need the shape and its initial value.
 */
export interface SecretState {
  /** The signing secret, shown once and never again; null on every render but the one after it was created. */
  readonly secret: string | null;
  readonly verified: boolean;
  readonly errorCode: string | null;
  readonly errorRef: string | null;
}

export const noSecret: SecretState = { secret: null, verified: false, errorCode: null, errorRef: null };
