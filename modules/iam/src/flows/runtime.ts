/**
 * What IAM's flows need from the composition root. A flow is the application service around commands: it does
 * the provider calls BEFORE or AFTER a transaction (00 §10: never inside), hashes values with the pepper, and runs
 * each command or query in its own `db.withActor` transaction through `command`/`query`.
 */
import type { ActorContext, AnyQueryDescriptor, Clock, CommandDefinition, EmailPort, RandomSource, Result } from '@pantheons/kernel';
import type { z } from 'zod';
import type { AuthAdminPort, AuthPort, BotCheckPort, KeyedHasher, TokenVerifier } from '../domain/ports';

export interface IamRuntime {
  readonly clock: Clock;
  readonly random: RandomSource;
  readonly hasher: KeyedHasher;
  readonly auth: AuthPort;
  readonly authAdmin: AuthAdminPort;
  readonly tokens: TokenVerifier;
  readonly botCheck: BotCheckPort;
  readonly email: EmailPort;
  /** `no-reply@mail.pantheonsai.com` in production (S-02 sender line). */
  readonly emailFrom: string;
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
}

/** Facts about the HTTP request a flow may use. The raw IP is hashed before it goes anywhere (C15). */
export interface RequestFacts {
  readonly correlationId: string;
  readonly host: 'app' | 'labs' | 'ops';
  /** `https://app.pantheonsai.com`, `http://app.localhost:3000`: where links in emails point. */
  readonly origin: string;
  readonly ip: string | null;
  readonly userAgent: string | null;
}

export function anonymousActor(req: Pick<RequestFacts, 'correlationId'>): ActorContext {
  return { kind: 'anonymous', userId: null, correlationId: req.correlationId, locale: 'en', timeZone: 'UTC' };
}
