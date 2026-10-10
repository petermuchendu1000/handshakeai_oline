/** What 24's flows need from the composition root (37 §5): the AI model and bot-check ports and command/query runners. */
import type { ActorContext, AnyQueryDescriptor, Clock, CommandDefinition, Result } from '@pantheons/kernel';
import type { z } from 'zod';
import type { BotCheckPort, EmailHasher, SupportAnswerModel } from '../domain/ports';

export interface SupportRuntime {
  readonly clock: Clock;
  readonly answerModel: SupportAnswerModel;
  readonly botCheck: BotCheckPort;
  readonly hasher: EmailHasher;
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
}
