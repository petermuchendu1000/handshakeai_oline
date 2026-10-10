/**
 * IAM's single-consumer ports (10 §8; 33 §2.3: ports are interfaces, injected by the composition root).
 * Implementations live in infra/ (Supabase Auth over HTTP) and in test fakes. No I/O here.
 */
import type { Instant } from '@pantheons/kernel';

/** HMAC-SHA-256 keyed with `IAM_HASH_PEPPER` (10 §2.2 hash conventions): lowercase hex. */
export interface KeyedHasher {
  hash(purpose: 'email' | 'ip' | 'nonce' | 'device' | 'recovery_code' | 'phone' | 'contact_code' | 'invitation_token' | 'api_key_secret', value: string): Promise<string>;
}

/** Claims IAM reads from a verified Supabase access token (00 §5.1 plus `aal`, `amr`). */
export interface VerifiedClaims {
  readonly userId: string;
  readonly sessionId: string;
  readonly aal: 'aal1' | 'aal2';
  readonly email: string | null;
  readonly expiresAt: Instant;
  /** Authentication methods of the session, e.g. `otp`, `totp` (Supabase `amr`). */
  readonly methods: readonly string[];
}

export interface AuthSession {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresAt: Instant;
  readonly userId: string;
  readonly email: string | null;
}

export type EmailTokenType = 'signup' | 'magiclink' | 'email' | 'invite' | 'recovery' | 'email_change';

export type AuthFailure = 'invalid_or_expired' | 'rate_limited' | 'unavailable' | 'rejected';

export type AuthResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly failure: AuthFailure };

export interface TotpEnrolment {
  readonly factorId: string;
  /** `otpauth://` URI (S-04 mobile "Open authenticator app") and the manual key (S-04 "Can't scan?"). */
  readonly uri: string;
  readonly secret: string;
  /** SVG data URI from the provider, rendered as an image with the key beside it (S-04 accessibility). */
  readonly qrCode: string;
}

export interface FactorSummary {
  readonly id: string;
  readonly type: 'totp' | 'webauthn' | 'phone';
  readonly status: 'verified' | 'unverified';
  readonly createdAt: Instant;
}

/** Supabase Auth on behalf of the person signing in (10 §8 `AuthPort`). Phone is never a factor (I-10-11). */
export interface AuthPort {
  requestEmailOtp(email: string, redirectTo: string): Promise<AuthResult<void>>;
  verifyEmailCode(email: string, code: string): Promise<AuthResult<AuthSession>>;
  verifyTokenHash(tokenHash: string, type: EmailTokenType): Promise<AuthResult<AuthSession>>;
  refresh(refreshToken: string): Promise<AuthResult<AuthSession>>;
  signOut(accessToken: string, scope: 'local' | 'others' | 'global'): Promise<AuthResult<void>>;
  enrollTotp(accessToken: string): Promise<AuthResult<TotpEnrolment>>;
  verifyTotp(accessToken: string, factorId: string, code: string): Promise<AuthResult<AuthSession>>;
  listFactors(accessToken: string): Promise<AuthResult<readonly FactorSummary[]>>;
}

/** Verifies Supabase access tokens (JWKS for ES256/RS256 projects). */
export interface TokenVerifier {
  verify(accessToken: string): Promise<VerifiedClaims | null>;
}

/**
 * Admin rights on Supabase Auth (ADR-0016, 35 R-072): only inside this port, with its own key, called from
 * after-commit steps and the Send Email Hook handler; every call is audited by the caller.
 */
export interface AuthAdminPort {
  deleteFactor(userId: string, factorId: string): Promise<AuthResult<void>>;
  deleteUser(userId: string): Promise<AuthResult<void>>;
}

/** Cloudflare Turnstile (10 §8 `BotCheckPort`): `unavailable` lets the request through under the normal throttles (logged). */
export interface BotCheckPort {
  verify(token: string | null, remoteIp: string | null): Promise<'passed' | 'failed' | 'unavailable'>;
}

/**
 * SMS and WhatsApp verification codes (10 §8 `SmsPort`, §4.9). The provider is deferred (`02` row 34, D-52),
 * so the flag `iam.phone_verification` is off and the composition root wires an implementation that fails
 * closed with `unavailable`; E-09 then shows the step as not available yet rather than pretending.
 *
 * This port sends **verification codes for a contact point**. It is never an authentication path: no sign-in
 * code is ever sent to a phone (I-10-11, `iam.phone_not_auth_factor`).
 */
export interface SmsPort {
  sendVerificationCode(to: string, channel: 'sms' | 'whatsapp', code: string, locale: string): Promise<AuthResult<void>>;
}

/** DNS over HTTPS for SSO domain verification (10 §8 `DnsPort`): TXT records of one name, or null on failure. */
export interface DnsPort {
  lookupTxt(name: string): Promise<readonly string[] | null>;
}
