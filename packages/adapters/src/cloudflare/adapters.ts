/**
 * Cloudflare adapters (ADR-0020, 26 §8): Queues → EventBus, Workflows → DurableProcess,
 * KV → EdgeState, rate-limit bindings → RateLimitPort, R2 → ArchiveStore.
 */
import type { ArchiveStore, DurableProcess, DurableProcessState, EdgeState, EventBus, QueueName, RateLimitPort } from '@pantheons/kernel';
import type { KvBinding, QueueBinding, R2Binding, RateLimitBinding, WorkflowBinding } from './bindings';

/** `sendBatch` takes at most 100 messages per call (26 §4.1 step 3). */
export const QUEUE_BATCH_LIMIT = 100;

export class CloudflareQueuesEventBus implements EventBus {
  constructor(private readonly queues: Readonly<Partial<Record<QueueName, QueueBinding>>>) {}

  async sendIds(queue: QueueName, ids: readonly string[], options?: { delaySeconds?: number }): Promise<void> {
    const binding = this.queues[queue];
    if (!binding) throw new Error(`No queue binding for ${queue}`);
    for (let i = 0; i < ids.length; i += QUEUE_BATCH_LIMIT) {
      const chunk = ids.slice(i, i + QUEUE_BATCH_LIMIT).map((id) => ({ body: id }));
      await binding.sendBatch(chunk, options?.delaySeconds !== undefined ? { delaySeconds: options.delaySeconds } : undefined);
    }
  }
}

const WORKFLOW_STATES: ReadonlySet<string> = new Set(['queued', 'running', 'paused', 'waiting', 'complete', 'errored', 'terminated']);

/** Workflows by name; instance IDs come from the triggering event or run, so a redelivery finds the existing instance. */
export class CloudflareWorkflowsProcess implements DurableProcess {
  constructor(private readonly workflows: Readonly<Record<string, WorkflowBinding>>) {}

  #binding(workflow: string): WorkflowBinding {
    const binding = this.workflows[workflow];
    if (!binding) throw new Error(`No Workflow binding for ${workflow}`);
    return binding;
  }

  async start(workflow: string, instanceId: string, params: Readonly<Record<string, unknown>>) {
    const binding = this.#binding(workflow);
    try {
      await binding.get(instanceId);
      return { instanceId, alreadyExisted: true };
    } catch {
      const created = await binding.create({ id: instanceId, params });
      return { instanceId: created.id, alreadyExisted: false };
    }
  }

  async status(workflow: string, instanceId: string): Promise<DurableProcessState> {
    try {
      const { status } = await (await this.#binding(workflow).get(instanceId)).status();
      return WORKFLOW_STATES.has(status) ? (status as DurableProcessState) : 'unknown';
    } catch {
      return 'unknown';
    }
  }
}

/** KV's minimum `expirationTtl` is 60 seconds. */
export class KvEdgeState implements EdgeState {
  constructor(private readonly kv: KvBinding) {}
  get(key: string) {
    return this.kv.get(key);
  }
  async put(key: string, value: string, options?: { ttlSeconds?: number }): Promise<void> {
    const ttl = options?.ttlSeconds;
    await this.kv.put(key, value, ttl !== undefined ? { expirationTtl: Math.max(60, ttl) } : undefined);
  }
}

/** One Workers rate-limit binding per policy; a policy without a binding fails closed. */
export class WorkersRateLimit implements RateLimitPort {
  constructor(private readonly policies: Readonly<Record<string, RateLimitBinding>>) {}
  async limit(policyKey: string, subjectKey: string) {
    const binding = this.policies[policyKey];
    if (!binding) return { allowed: false };
    const { success } = await binding.limit({ key: subjectKey });
    return { allowed: success };
  }
}

export class R2ArchiveStore implements ArchiveStore {
  constructor(private readonly bucket: R2Binding) {}
  async put(key: string, body: Uint8Array | string, options?: { contentType?: string }): Promise<void> {
    await this.bucket.put(key, body, options?.contentType !== undefined ? { httpMetadata: { contentType: options.contentType } } : undefined);
  }
  async get(key: string): Promise<Uint8Array | null> {
    const object = await this.bucket.get(key);
    return object ? new Uint8Array(await object.arrayBuffer()) : null;
  }
  async list(prefix: string): Promise<readonly string[]> {
    const keys: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.bucket.list({ prefix, ...(cursor !== undefined ? { cursor } : {}) });
      keys.push(...page.objects.map((o) => o.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor !== undefined);
    return keys;
  }
}
