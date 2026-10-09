/**
 * `FileStore` on Supabase Storage with the storage admin key (ADR-0016, 35 R-072). This file is the only place in
 * module 11 the admin key is used (`pantheons/admin-client-fence` recognises the file name). Paths are the ones
 * `platform.register_upload` built; the buckets are private (ADR-0007).
 */
import type { FileStore } from '../domain/ports';
import { defaultFetch, type FetchLike } from './http';

export class SupabaseStorageAdminPort implements FileStore {
  constructor(
    private readonly supabaseUrl: string,
    private readonly adminKey: string,
    private readonly fetchFn: FetchLike = defaultFetch,
  ) {}

  #url(bucket: string, path: string): string {
    return `${this.supabaseUrl.replace(/\/$/, '')}/storage/v1/object/${encodeURIComponent(bucket)}/${path.split('/').map(encodeURIComponent).join('/')}`;
  }

  #headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${this.adminKey}`, apikey: this.adminKey, ...extra };
  }

  async put(bucket: string, path: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const response = await this.fetchFn(this.#url(bucket, path), {
      method: 'POST',
      headers: this.#headers({ 'Content-Type': contentType, 'x-upsert': 'false', 'cache-control': 'no-store' }),
      body: bytes,
    });
    if (!response.ok) throw new Error(`storage.put failed with HTTP ${response.status}`);
  }

  async get(bucket: string, path: string): Promise<Uint8Array | null> {
    const response = await this.fetchFn(this.#url(bucket, path), { headers: this.#headers() });
    if (response.status === 404 || response.status === 400) return null;
    if (!response.ok) throw new Error(`storage.get failed with HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  }

  async remove(bucket: string, path: string): Promise<void> {
    const response = await this.fetchFn(`${this.supabaseUrl.replace(/\/$/, '')}/storage/v1/object/${encodeURIComponent(bucket)}`, {
      method: 'DELETE',
      headers: this.#headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: [path] }),
    });
    if (!response.ok && response.status !== 404) throw new Error(`storage.remove failed with HTTP ${response.status}`);
  }
}
