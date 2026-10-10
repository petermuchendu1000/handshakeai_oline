/**
 * The runtime Standing's flows need (37 §8): command and query runners (each its own transaction, supplied by the
 * composition root) and the provider ports. Tests supply fakes.
 */
import type { ActorContext, AnyQueryDescriptor, CommandDefinition, Result } from '@pantheons/kernel';
import type { z } from 'zod';
import type { TimestampAnchorPort } from '../domain/ports';

export interface StandingRuntime {
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
  readonly anchors: { readonly freetsa: TimestampAnchorPort; readonly opentimestamps: TimestampAnchorPort };
}

/**
 * Fail-closed defaults (00 §10). An anchor that is not configured reports `unavailable` for every attempt, so
 * `RecordChainAnchorResults` leaves the day `anchor_failed` and the next run retries; the chain is never reported
 * as anchored without a receipt (C21).
 */
export function unavailableAnchor(provider: TimestampAnchorPort['provider']): TimestampAnchorPort {
  return { provider, requestToken: async () => ({ ok: false, failureReason: 'provider_not_configured' }) };
}

/** The anchor pair with both providers unconfigured; the composition root replaces either or both. */
export const unconfiguredAnchors: StandingRuntime['anchors'] = {
  freetsa: unavailableAnchor('freetsa_rfc3161'),
  opentimestamps: unavailableAnchor('opentimestamps'),
};

export interface StandingPorts {
  readonly command: StandingRuntime['command'];
  readonly query: StandingRuntime['query'];
  readonly anchors?: Partial<StandingRuntime['anchors']>;
}

/**
 * Builds the runtime Standing's flows take (37 §8). The composition root calls this once and hands the result to
 * `runFlowJob` / `runChainAnchoring`; tests build one with fakes.
 */
export function configureStanding(ports: StandingPorts): StandingRuntime {
  return {
    command: ports.command,
    query: ports.query,
    anchors: {
      freetsa: ports.anchors?.freetsa ?? unconfiguredAnchors.freetsa,
      opentimestamps: ports.anchors?.opentimestamps ?? unconfiguredAnchors.opentimestamps,
    },
  };
}
