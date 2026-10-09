/**
 * AuthAdminPort (ADR-0016, 35 R-072, 10 §8): the ONLY code that holds the Supabase Auth admin key. The key is
 * passed in by the composition root's own `auth-admin-port.ts` (the two file names the
 * `pantheons/admin-client-fence` lint allows). Never used for PostgREST, RPC, SQL or Realtime.
 * Callers record `RecordAudit` for every call they make through this port.
 */
import type { AuthAdminPort, AuthFailure, AuthResult } from '../domain/ports';
import { defaultFetch, type FetchLike } from './http';

export class SupabaseAuthAdminPort implements AuthAdminPort {
  readonly #base: string;

  constructor(
    supabaseUrl: string,
    private readonly adminKey: string,
    private readonly fetchImpl: FetchLike = defaultFetch,
  ) {
    this.#base = `${supabaseUrl.replace(/\/$/, '')}/auth/v1/admin`;
  }

  async #delete(path: string): Promise<AuthResult<void>> {
    try {
      const response = await this.fetchImpl(`${this.#base}${path}`, {
        method: 'DELETE',
        headers: { apikey: this.adminKey, authorization: `Bearer ${this.adminKey}` },
      });
      if (response.ok || response.status === 404) return { ok: true, value: undefined };
      const failure: AuthFailure = response.status === 429 ? 'rate_limited' : response.status >= 500 ? 'unavailable' : 'rejected';
      return { ok: false, failure };
    } catch {
      return { ok: false, failure: 'unavailable' };
    }
  }

  deleteFactor(userId: string, factorId: string): Promise<AuthResult<void>> {
    return this.#delete(`/users/${encodeURIComponent(userId)}/factors/${encodeURIComponent(factorId)}`);
  }

  deleteUser(userId: string): Promise<AuthResult<void>> {
    return this.#delete(`/users/${encodeURIComponent(userId)}`);
  }
}
