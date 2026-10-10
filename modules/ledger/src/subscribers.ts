/**
 * 20 never subscribes to another module's domain events (20 §5.4, R-033, ADR-0022): it is pull-based over reporting
 * views on a schedule. The only subscriptions are to its OWN events, so rendering happens after the freeze or
 * restatement commits (self-subscription through the outbox).
 */
import { executeCommand, ok, subscribe, type AnyCommandDefinition, type CommandEnvironment, type Result } from '@pantheons/kernel';
import { LedgerMetricRestated, LedgerQuarterFrozen } from '@pantheons/contracts/ledger';
import { MarkPublicationReady, MarkRestatementPublished } from './commands/publish';
import { findPublicationByQuarter } from './infra/publications';

const OPTS = { version: 1, ordered: false, maxAttempts: 10 } as const;

async function run(def: AnyCommandDefinition, env: CommandEnvironment, input: unknown): Promise<Result<void>> {
  const r = await executeCommand(def as never, env, input);
  return r.ok ? ok(undefined) : r;
}

/** `ledger.quarter.frozen` → render the publication (Workflow `ledger.render_publication`; MarkPublicationReady). */
export const renderPublication = subscribe<typeof LedgerQuarterFrozen, CommandEnvironment>(LedgerQuarterFrozen, 'ledger.render_publication', OPTS, async (env, e) => {
  const publication = await findPublicationByQuarter(env.tx, String(e.payload.quarter));
  if (!publication) return ok(undefined);
  return run(MarkPublicationReady as unknown as AnyCommandDefinition, env, { publicationId: publication.id });
});

/** `ledger.metric.restated` → re-render the publication's current revision. */
export const renderRestatement = subscribe<typeof LedgerMetricRestated, CommandEnvironment>(LedgerMetricRestated, 'ledger.render_restatement', OPTS, async (env, e) => {
  return run(MarkRestatementPublished as unknown as AnyCommandDefinition, env, { restatementId: e.payload.restatement_id });
});

export const subscribers = [renderPublication, renderRestatement] as const;
