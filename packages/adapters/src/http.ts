/** Shared HTTP plumbing for provider adapters: injected fetch, typed failures, no bodies in errors. */
export type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;

export const defaultFetch: FetchLike = (input, init) => globalThis.fetch(input, init);

/** A provider call failed. Carries the provider, operation and status only (33 §8.2: never bodies). */
export class ProviderError extends Error {
  override readonly name = 'ProviderError';
  constructor(
    readonly provider: string,
    readonly operation: string,
    readonly status: number,
  ) {
    super(`${provider}.${operation} failed with HTTP ${status}`);
  }

  /** 429 and 5xx are worth retrying; other 4xx are not. */
  get retryable(): boolean {
    return this.status === 429 || this.status >= 500 || this.status === 0;
  }
}
