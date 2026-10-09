/**
 * AuthPort over the Supabase Auth (GoTrue v2) HTTP API, server side only (00 §5.2: browsers never call our
 * database; the sign-in endpoints are driven by 10's flows from Server Actions, so every form works without JS).
 * Requests carry the publishable key; user-scoped calls carry the user's access token. No admin key here.
 *
 * Endpoints (checked against the local stack, GoTrue v2.197): POST /otp, POST /verify (email + 6-digit code, or
 * token_hash + type), POST /token?grant_type=refresh_token, POST /logout?scope=…, POST /factors,
 * POST /factors/{id}/challenge, POST /factors/{id}/verify, GET /user.
 */
import { instantFromEpochMs } from '@pantheons/kernel';
import type { AuthFailure, AuthPort, AuthResult, AuthSession, EmailTokenType, FactorSummary, TotpEnrolment } from '../domain/ports';
import { defaultFetch, type FetchLike } from './http';

function failureOf(status: number, body: unknown): AuthFailure {
  if (status === 429) return 'rate_limited';
  if (status === 0 || status >= 500) return 'unavailable';
  const code = typeof body === 'object' && body !== null ? String((body as { error_code?: unknown }).error_code ?? '') : '';
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') return 'rate_limited';
  if (status === 400 || status === 401 || status === 403 || status === 404 || status === 422) return 'invalid_or_expired';
  return 'rejected';
}

function parseSession(body: unknown): AuthSession | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as { access_token?: unknown; refresh_token?: unknown; expires_at?: unknown; user?: { id?: unknown; email?: unknown } };
  if (typeof b.access_token !== 'string' || typeof b.refresh_token !== 'string' || typeof b.expires_at !== 'number') return null;
  if (typeof b.user?.id !== 'string') return null;
  return {
    accessToken: b.access_token,
    refreshToken: b.refresh_token,
    expiresAt: instantFromEpochMs(b.expires_at * 1000),
    userId: b.user.id,
    email: typeof b.user.email === 'string' ? b.user.email : null,
  };
}

export class SupabaseAuthPort implements AuthPort {
  readonly #base: string;

  constructor(
    supabaseUrl: string,
    private readonly publishableKey: string,
    private readonly fetchImpl: FetchLike = defaultFetch,
  ) {
    this.#base = `${supabaseUrl.replace(/\/$/, '')}/auth/v1`;
  }

  async #call(path: string, init: { method: string; body?: unknown; accessToken?: string }): Promise<{ status: number; body: unknown }> {
    try {
      const response = await this.fetchImpl(`${this.#base}${path}`, {
        method: init.method,
        headers: {
          apikey: this.publishableKey,
          'content-type': 'application/json',
          ...(init.accessToken ? { authorization: `Bearer ${init.accessToken}` } : {}),
        },
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      });
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      return { status: response.ok ? 200 : response.status, body };
    } catch {
      return { status: 0, body: null };
    }
  }

  #session(r: { status: number; body: unknown }): AuthResult<AuthSession> {
    if (r.status !== 200) return { ok: false, failure: failureOf(r.status, r.body) };
    const session = parseSession(r.body);
    return session ? { ok: true, value: session } : { ok: false, failure: 'rejected' };
  }

  async requestEmailOtp(email: string, redirectTo: string): Promise<AuthResult<void>> {
    const r = await this.#call(`/otp?redirect_to=${encodeURIComponent(redirectTo)}`, { method: 'POST', body: { email, create_user: true } });
    return r.status === 200 ? { ok: true, value: undefined } : { ok: false, failure: failureOf(r.status, r.body) };
  }

  async verifyEmailCode(email: string, code: string): Promise<AuthResult<AuthSession>> {
    return this.#session(await this.#call('/verify', { method: 'POST', body: { type: 'email', email, token: code } }));
  }

  async verifyTokenHash(tokenHash: string, type: EmailTokenType): Promise<AuthResult<AuthSession>> {
    return this.#session(await this.#call('/verify', { method: 'POST', body: { type, token_hash: tokenHash } }));
  }

  async refresh(refreshToken: string): Promise<AuthResult<AuthSession>> {
    return this.#session(await this.#call('/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refreshToken } }));
  }

  async signOut(accessToken: string, scope: 'local' | 'others' | 'global'): Promise<AuthResult<void>> {
    const r = await this.#call(`/logout?scope=${scope}`, { method: 'POST', accessToken });
    // 401/404: the session is already gone, which is the outcome asked for.
    return r.status === 200 || r.status === 204 || r.status === 401 || r.status === 404 ? { ok: true, value: undefined } : { ok: false, failure: failureOf(r.status, r.body) };
  }

  async enrollTotp(accessToken: string): Promise<AuthResult<TotpEnrolment>> {
    const r = await this.#call('/factors', { method: 'POST', accessToken, body: { factor_type: 'totp' } });
    if (r.status !== 200) return { ok: false, failure: failureOf(r.status, r.body) };
    const b = r.body as { id?: unknown; totp?: { uri?: unknown; secret?: unknown; qr_code?: unknown } };
    if (typeof b.id !== 'string' || typeof b.totp?.uri !== 'string' || typeof b.totp.secret !== 'string' || typeof b.totp.qr_code !== 'string') {
      return { ok: false, failure: 'rejected' };
    }
    return { ok: true, value: { factorId: b.id, uri: b.totp.uri, secret: b.totp.secret, qrCode: b.totp.qr_code } };
  }

  async verifyTotp(accessToken: string, factorId: string, code: string): Promise<AuthResult<AuthSession>> {
    const challenge = await this.#call(`/factors/${encodeURIComponent(factorId)}/challenge`, { method: 'POST', accessToken, body: {} });
    if (challenge.status !== 200) return { ok: false, failure: failureOf(challenge.status, challenge.body) };
    const challengeId = (challenge.body as { id?: unknown }).id;
    if (typeof challengeId !== 'string') return { ok: false, failure: 'rejected' };
    return this.#session(
      await this.#call(`/factors/${encodeURIComponent(factorId)}/verify`, { method: 'POST', accessToken, body: { challenge_id: challengeId, code } }),
    );
  }

  async listFactors(accessToken: string): Promise<AuthResult<readonly FactorSummary[]>> {
    const r = await this.#call('/user', { method: 'GET', accessToken });
    if (r.status !== 200) return { ok: false, failure: failureOf(r.status, r.body) };
    const factors = (r.body as { factors?: unknown }).factors;
    if (!Array.isArray(factors)) return { ok: true, value: [] };
    const out: FactorSummary[] = [];
    for (const f of factors as { id?: unknown; factor_type?: unknown; status?: unknown; created_at?: unknown }[]) {
      if (typeof f.id !== 'string' || typeof f.created_at !== 'string') continue;
      const type = f.factor_type === 'totp' || f.factor_type === 'webauthn' || f.factor_type === 'phone' ? f.factor_type : null;
      if (type === null) continue;
      out.push({ id: f.id, type, status: f.status === 'verified' ? 'verified' : 'unverified', createdAt: instantFromEpochMs(Date.parse(f.created_at)) });
    }
    return { ok: true, value: out };
  }
}
