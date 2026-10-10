/**
 * The runtime module 13's flows need (37 §8): ports and the command/query runners. The composition root's
 * `labs-runtime.ts` builds it from configuration (each port null or a fail-closed adapter when unconfigured);
 * tests use fakes.
 */
import type { ActorContext, AnyQueryDescriptor, Clock, CommandDefinition, Result } from '@pantheons/kernel';
import type { z } from 'zod';
import type { BillingPort, BotCheckPort, CalendarPort, DocumentSigningPort, Sha256Port, SowPdfRendererPort } from '../domain/ports';

export interface LabsRuntime {
  readonly clock: Clock;
  readonly botCheck: BotCheckPort;
  readonly calendar: CalendarPort | null;
  readonly signing: DocumentSigningPort;
  readonly billing: BillingPort;
  readonly pdf: SowPdfRendererPort | null;
  readonly sha256: Sha256Port;
  /** Secret pepper for hashing request IPs before rate limiting (never stored in clear). */
  readonly ipHashPepper: string | null;
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
}
