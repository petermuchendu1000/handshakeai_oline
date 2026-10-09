/**
 * What 22's flows need from the composition root (37 §5). A flow wraps the provider calls that must stay outside
 * transactions (00 §10): each command or query runs in its own `db.withActor` transaction through `command`/`query`.
 */
import { systemActor, type ActorContext, type AnyQueryDescriptor, type Clock, type CommandDefinition, type EmailPort, type KeyWrapPort, type Result } from '@pantheons/kernel';
import type { z } from 'zod';
import type { AddressHasher, NotificationSignal, ResendApi, WebhookSender } from '../domain/ports';

export interface CommsOrigins {
  /** `https://app.pantheonsai.com` in production; `http://app.localhost:3000` locally. */
  readonly app: string;
  readonly labs: string;
  readonly ops: string;
}

export interface CommsRuntime {
  readonly clock: Clock;
  readonly email: EmailPort;
  readonly resend: ResendApi;
  readonly webhooks: WebhookSender;
  readonly keys: KeyWrapPort;
  readonly hasher: AddressHasher;
  readonly signal: NotificationSignal;
  readonly origins: CommsOrigins;
  /** `Pantheons AI <no-reply@mail.pantheonsai.com>` (S-24 item 1). */
  readonly emailFrom: string;
  /** Svix secret of the Resend webhook endpoints (`whsec_…`); null when not configured → 503. */
  readonly resendWebhookSecret: string | null;
  /** HMAC key for one-click unsubscribe tokens (RFC 8058). */
  readonly unsubscribeKey: Uint8Array;
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
}

export function commsSystem(job: `comms.${string}`, correlationId: string): ActorContext {
  return systemActor(job, correlationId);
}

export function nowSeconds(clock: Clock): number {
  return Math.floor(Date.parse(clock.now()) / 1000);
}
