/** Staffing's runtime (37 §8): ports and the command/query runners the composition root supplies. */
import type { ActorContext, AnyQueryDescriptor, CommandDefinition, Result } from '@pantheons/kernel';
import type { z } from 'zod';
import type { BotCheckPort, KeyedHasher, RandomBytes, WaitlistTokens } from './ports';

export interface StaffingRuntime {
  readonly hasher: KeyedHasher;
  readonly tokens: WaitlistTokens;
  readonly botCheck: BotCheckPort;
  readonly random: RandomBytes;
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
}
