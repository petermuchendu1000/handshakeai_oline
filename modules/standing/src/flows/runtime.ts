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
