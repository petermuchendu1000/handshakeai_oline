/**
 * What vetting's flows need from the composition root (37 §8): the command and query runners and the provider
 * ports. Each flow does its provider calls before or after a transaction, never inside one (00 §10).
 */
import type { ActorContext, AnyQueryDescriptor, Clock, CommandDefinition, Result } from '@pantheons/kernel';
import type { z } from 'zod';
import type { BotCheckPort, SchedulingPort, ScreeningObjectStore, ScreeningRoomPort, SensitiveObjectSealer, TextGenerationPort } from '../domain/ports';

/** IAM's keyed hasher (`email`, `ip` purposes), so an intent's email hash equals the contact point's. */
export interface KeyedEmailHasher {
  hash(purpose: 'email' | 'ip', value: string): Promise<string>;
}

export interface VettingRuntime {
  readonly clock: Clock;
  readonly hasher: KeyedEmailHasher;
  readonly botCheck: BotCheckPort;
  readonly textGeneration: TextGenerationPort;
  readonly scheduling: SchedulingPort;
  readonly screeningRoom: ScreeningRoomPort;
  readonly sealer: SensitiveObjectSealer | null;
  readonly screeningStore: ScreeningObjectStore | null;
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
}

/** Ports that are not configured answer "unavailable"; the module then shows its documented fallback. */
export const unavailableTextGeneration: TextGenerationPort = { generateJson: async () => ({ ok: false, failure: 'unavailable' }) };
export const unconfiguredScheduling: SchedulingPort = { configured: false, bookingLink: () => null, verifyWebhook: async () => null };
export const unconfiguredScreeningRoom: ScreeningRoomPort = {
  configured: false,
  createRoom: async () => ({ ok: false }),
  issueToken: async () => ({ ok: false }),
  stagingRecordingPath: (roomRef) => `staging/${roomRef}/recording`,
};
