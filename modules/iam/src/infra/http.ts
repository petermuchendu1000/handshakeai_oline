/** Injected fetch for IAM's provider adapters (modules may not import @pantheons/adapters, 33 §2.3). */
export type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export const defaultFetch: FetchLike = (input, init) => globalThis.fetch(input, init);
