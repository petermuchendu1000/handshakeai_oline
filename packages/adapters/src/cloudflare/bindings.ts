/**
 * The slice of each Cloudflare binding these adapters use, typed structurally so the package does
 * not depend on @cloudflare/workers-types (the apps provide the real bindings).
 */
export interface QueueBinding {
  sendBatch(messages: Iterable<{ body: unknown; delaySeconds?: number }>, options?: { delaySeconds?: number }): Promise<unknown>;
}

export interface WorkflowInstanceHandle {
  readonly id: string;
  status(): Promise<{ status: string }>;
}

export interface WorkflowBinding {
  create(options: { id?: string; params?: unknown }): Promise<WorkflowInstanceHandle>;
  get(id: string): Promise<WorkflowInstanceHandle>;
}

export interface KvBinding {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface R2ObjectBody {
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2Binding {
  put(key: string, value: Uint8Array | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
  list(options?: { prefix?: string; cursor?: string }): Promise<{ objects: { key: string }[]; truncated: boolean; cursor?: string }>;
}
