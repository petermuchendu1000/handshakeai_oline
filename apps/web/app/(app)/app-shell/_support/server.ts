/**
 * Module 24's query registration, until the composition root carries it.
 *
 * `apps/web/src/server/composition.ts` registers every module's queries (33 §2.2, §2.4 step 3) and is the only file
 * that should do so. It imports `@pantheons/comms` but not yet `@pantheons/support`, so `support.*` queries answer
 * `SUPPORT.QUERY_NOT_REGISTERED` and every page of 24 would render its empty state. This file registers them from
 * the page side instead: idempotent (`queryRegistry.has`), so it is a no-op the moment composition adds
 *
 *     import * as support from '@pantheons/support';
 *     for (const definition of support.queries) queryRegistry.register(definition);
 *     export const subscriptions = [… ...(support.subscribers as unknown as SubscriberRegistration[])];
 *     export const jobs = new Map([… ...support.jobs].map((j) => [j.jobName, j]));
 *
 * **Delete this file then** — it cannot register 24's subscribers or jobs, which only the composition root can wire.
 * Reported with the build.
 */
import 'server-only';
import * as support from '@pantheons/support';
import type { ActorContext, AnyQueryDescriptor, Result } from '@pantheons/kernel';
import type { z } from 'zod';
import { queryRegistry, runQuery } from '@/server/composition';

let registered = false;

function ensureSupportQueries(): void {
  if (registered) return;
  for (const definition of support.queries) {
    if (!queryRegistry.has(definition.descriptor.name)) queryRegistry.register(definition);
  }
  registered = true;
}

/** `runQuery` for a `support.*` descriptor: registers 24's queries on first use, then runs the normal path. */
export function runSupportQuery<D extends AnyQueryDescriptor>(
  descriptor: D,
  actor: ActorContext,
  input: z.input<D['input']>,
): Promise<Result<z.output<D['output']>>> {
  ensureSupportQueries();
  return runQuery(descriptor, actor, input);
}
