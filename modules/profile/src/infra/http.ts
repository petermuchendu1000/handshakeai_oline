/** Injected fetch for profile's provider adapters (modules may not import @pantheons/adapters, 33 §2.3). */
export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string | FormData | Uint8Array; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> }>;

export const defaultFetch: FetchLike = (input, init) => globalThis.fetch(input, init as RequestInit);
