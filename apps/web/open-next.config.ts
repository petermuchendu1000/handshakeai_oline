import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import r2IncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache';

/** ISR and data cache in R2 (ADR-0001 decision 4). Bucket per environment in wrangler.jsonc. */
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
});
