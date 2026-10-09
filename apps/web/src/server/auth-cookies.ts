/**
 * Session and sign-in cookies. Host-only (no Domain attribute), so `app.`, `labs.` and `ops.` each hold their own
 * session: one actor kind per host session (00 §5.1). HttpOnly, SameSite=Lax, Secure outside local.
 *
 *   pa_at   access token (Supabase JWT, short-lived)        pa_rt   refresh token
 *   pa_si   `<attemptId>.<nonce>` of the pending sign-in    pa_se   the address typed on S-01, for code entry and
 *                                                                  resend without retyping (S-03); 15 minutes
 *   pa_mf   pending MFA factor id (S-04 setup)              pa_dev  first-party device id (new-device notice)
 *
 * Cookies can be written only in Server Actions and route handlers; pages read them.
 */
import 'server-only';
import { cookies } from 'next/headers';
import type { AuthSession } from '@pantheons/iam';
import { getServerEnv } from './env';

export const COOKIE = { access: 'pa_at', refresh: 'pa_rt', signIn: 'pa_si', signInEmail: 'pa_se', mfaFactor: 'pa_mf', device: 'pa_dev' } as const;

const REFRESH_MAX_AGE = 30 * 24 * 3600;
const SIGN_IN_MAX_AGE = 15 * 60;
const DEVICE_MAX_AGE = 400 * 24 * 3600;

function base(maxAge: number) {
  return { httpOnly: true, sameSite: 'lax' as const, secure: getServerEnv().ENVIRONMENT !== 'local', path: '/', maxAge };
}

export async function readAuthCookies() {
  const jar = await cookies();
  const signIn = jar.get(COOKIE.signIn)?.value ?? null;
  const [attemptId, nonce] = signIn?.split('.') ?? [];
  return {
    accessToken: jar.get(COOKIE.access)?.value ?? null,
    refreshToken: jar.get(COOKIE.refresh)?.value ?? null,
    attemptId: attemptId ?? null,
    nonce: nonce ?? null,
    signInEmail: jar.get(COOKIE.signInEmail)?.value ?? null,
    mfaFactorId: jar.get(COOKIE.mfaFactor)?.value ?? null,
    deviceId: jar.get(COOKIE.device)?.value ?? null,
  };
}

export async function writeSession(session: AuthSession): Promise<void> {
  const jar = await cookies();
  const accessMaxAge = Math.max(60, Math.floor((Date.parse(session.expiresAt) - Date.now()) / 1000));
  jar.set(COOKIE.access, session.accessToken, base(accessMaxAge));
  jar.set(COOKIE.refresh, session.refreshToken, base(REFRESH_MAX_AGE));
}

export async function clearSession(): Promise<void> {
  const jar = await cookies();
  for (const name of [COOKIE.access, COOKIE.refresh, COOKIE.mfaFactor]) jar.delete(name);
}

export async function writePendingSignIn(attemptId: string, nonce: string, email: string): Promise<void> {
  const jar = await cookies();
  jar.set(COOKIE.signIn, `${attemptId}.${nonce}`, base(SIGN_IN_MAX_AGE));
  jar.set(COOKIE.signInEmail, email, base(SIGN_IN_MAX_AGE));
}

export async function clearPendingSignIn(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE.signIn);
  jar.delete(COOKIE.signInEmail);
}

export async function writeMfaFactor(factorId: string | null): Promise<void> {
  const jar = await cookies();
  if (factorId === null) jar.delete(COOKIE.mfaFactor);
  else jar.set(COOKIE.mfaFactor, factorId, base(SIGN_IN_MAX_AGE));
}

/** A random first-party device id, created once per browser (10 §2.2 device_sha256 is its keyed hash). */
export async function ensureDeviceId(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(COOKIE.device)?.value;
  if (existing) return existing;
  const id = randomToken();
  jar.set(COOKIE.device, id, base(DEVICE_MAX_AGE));
  return id;
}

export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
