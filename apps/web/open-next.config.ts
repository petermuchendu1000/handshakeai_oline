import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import r2IncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache';
import memoryQueue from '@opennextjs/cloudflare/overrides/queue/memory-queue';

/**
 * ISR and data cache in R2 (ADR-0001 decision 4). Bucket per environment in wrangler.jsonc.
 * Revalidation uses the memory queue (needs the WORKER_SELF_REFERENCE service binding); without
 * a queue override OpenNext's default is a no-op and stale entries are never regenerated
 * (found in the week-1 spike). The Durable Object queue is the upgrade if traffic needs
 * cross-isolate de-duplication.
 */
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
  queue: memoryQueue,
});
