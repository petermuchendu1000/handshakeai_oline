/** Pay's runtime (37 §8): the command/query runners and ports the composition root supplies to the flows and the
 *  webhook routes. The composition builds the RailResolver (FakeRail default, Stripe/Wise when configured), the FX
 *  port, the age sealer and the object store, and an upload helper that wraps platform.register_upload /
 *  finalise_upload as writer_pay. */
import type { ActorContext, AnyQueryDescriptor, CommandDefinition, Result } from '@pantheons/kernel';
import type { z } from 'zod';
import type { FxReferencePort, PayObjectStore, RailResolver, SensitiveObjectSealer } from '../domain/ports';

export interface ProviderAccountLookup {
  readonly id: string;
  readonly provider: 'stripe' | 'wise';
  readonly product: 'connect' | 'global_payouts' | 'wise_business';
  readonly externalAccountRef: string;
  readonly currency: string;
  readonly mode: 'test' | 'live';
  readonly secretsRef: string;
}

export interface UploadResult {
  readonly fileId: string;
  readonly sha256: string;
}

export interface PayRuntime {
  readonly rails: RailResolver;
  readonly fx: FxReferencePort;
  readonly sealer: SensitiveObjectSealer;
  readonly store: PayObjectStore;
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
  /** register_upload → store.put → finalise_upload, as writer_pay; returns the finalised file id and its sha256. */
  uploadSealed(input: { bucket: 'statements' | 'tax-forms'; ownerType: string; ownerId: string; practitionerId: string; body: Uint8Array; contentType: string; mimeType: string; extension: string }): Promise<UploadResult>;
  /** The provider account for a rail (chosen by SetupPayoutMethod / webhook routing). */
  providerAccount(id: string): Promise<ProviderAccountLookup | null>;
}
