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

export interface VettingPorts {
  readonly clock: VettingRuntime['clock'];
  readonly hasher: KeyedEmailHasher;
  readonly command: VettingRuntime['command'];
  readonly query: VettingRuntime['query'];
  readonly botCheck?: BotCheckPort;
  readonly textGeneration?: TextGenerationPort;
  readonly scheduling?: SchedulingPort;
  readonly screeningRoom?: ScreeningRoomPort;
  readonly sealer?: SensitiveObjectSealer | null;
  readonly screeningStore?: ScreeningObjectStore | null;
}

/** No bot check wired: the port says so, and the caller refuses rather than silently accepting (00 §10). */
export const unavailableBotCheck: BotCheckPort = { verify: async () => 'unavailable' };

/**
 * Builds the runtime 12's flows take (37 §8). The composition root calls this once and hands the result to
 * `runFlowJob` and the Server Actions; each unwired provider port keeps its documented fail-closed default, so a
 * flow degrades to its fallback instead of inventing a result (00 §10).
 */
export function configureVetting(ports: VettingPorts): VettingRuntime {
  return {
    clock: ports.clock,
    hasher: ports.hasher,
    command: ports.command,
    query: ports.query,
    botCheck: ports.botCheck ?? unavailableBotCheck,
    textGeneration: ports.textGeneration ?? unavailableTextGeneration,
    scheduling: ports.scheduling ?? unconfiguredScheduling,
    screeningRoom: ports.screeningRoom ?? unconfiguredScreeningRoom,
    sealer: ports.sealer ?? null,
    screeningStore: ports.screeningStore ?? null,
  };
}
