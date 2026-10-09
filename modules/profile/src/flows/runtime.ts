/**
 * The runtime the profile flows need (37 §8): ports and the command/query runners. The composition root's
 * `profile-runtime.ts` builds it from configuration (each port fails closed when unconfigured); tests use fakes.
 */
import type { ActorContext, AnyQueryDescriptor, Clock, CommandDefinition, Result } from '@pantheons/kernel';
import type { z } from 'zod';
import type { CredentialRegistry, CvParser, FileStore, IdentityVerifier, SecretBox } from '../domain/ports';

export interface ProfileRuntime {
  readonly clock: Clock;
  readonly cvParser: CvParser | null;
  readonly identity: IdentityVerifier | null;
  readonly registries: ReadonlyMap<string, CredentialRegistry>;
  readonly files: FileStore | null;
  readonly secrets: SecretBox | null;
  /** Public origin of the app host, for vendor callbacks (`https://app.pantheonsai.com`). */
  readonly appOrigin: string;
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
}
