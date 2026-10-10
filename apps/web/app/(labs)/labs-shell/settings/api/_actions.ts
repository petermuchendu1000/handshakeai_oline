'use server';
/**
 * L-17 webhook Server Actions (22 §3.5, §4.6, §5.1).
 *
 * `addEndpointAction` is a `useActionState` action, not a redirect: registering an endpoint returns the signing
 * secret **once** and the plaintext must never be put in a URL, a cookie or the database (37 §10). Every other
 * action is post/redirect/get and works without JavaScript.
 */
import { redirect } from 'next/navigation';
import {
  DisableWebhookEndpoint,
  EnableWebhookEndpoint,
  ReplayWebhookDelivery,
  RevokeWebhookEndpoint,
  WEBHOOK_EVENT_TYPES,
  pingEndpoint,
  registerWebhookEndpoint,
  rotateWebhookSecret,
  type WebhookEventType,
} from '@pantheons/comms';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { commsRuntime } from '@/server/comms-runtime';
import { errorReference, runCommand } from '@/server/composition';

const PATH = '/settings/api';

export interface SecretState {
  /** The signing secret, shown once and never again; null on every render but the one after creation. */
  readonly secret: string | null;
  readonly verified: boolean;
  readonly errorCode: string | null;
  readonly errorRef: string | null;
}

export const noSecret: SecretState = { secret: null, verified: false, errorCode: null, errorRef: null };

const str = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
};

function back(params: Readonly<Record<string, string>>): string {
  const query = new URLSearchParams(params).toString();
  return query ? `${PATH}?${query}` : PATH;
}

async function finish(result: Result<unknown>, actor: ActorContext, notice: string): Promise<never> {
  if (result.ok) redirect(back({ notice }));
  const error = (result as { error: AppError }).error;
  redirect(back({ error: error.code, eref: await errorReference(error, actor.correlationId, 'L-17') }));
}

const isEventType = (value: string): value is WebhookEventType => (WEBHOOK_EVENT_TYPES as readonly string[]).includes(value);

export async function addEndpointAction(_previous: SecretState, form: FormData): Promise<SecretState> {
  const { actor } = await requireActor(PATH);
  const description = str(form, 'description');
  const result = await registerWebhookEndpoint(commsRuntime(), actor, {
    url: str(form, 'url'),
    description: description === '' ? null : description,
    eventTypes: form.getAll('eventTypes').filter((v): v is string => typeof v === 'string').filter(isEventType),
    projectIds: [],
  });
  if (!result.ok) {
    return { secret: null, verified: false, errorCode: result.error.code, errorRef: await errorReference(result.error, actor.correlationId, 'L-17') };
  }
  return { secret: result.value.secret, verified: result.value.verified, errorCode: null, errorRef: null };
}

export async function rotateSecretAction(_previous: SecretState, form: FormData): Promise<SecretState> {
  const { actor } = await requireActor(PATH);
  const result = await rotateWebhookSecret(commsRuntime(), actor, str(form, 'endpointId'));
  if (!result.ok) {
    return { secret: null, verified: false, errorCode: result.error.code, errorRef: await errorReference(result.error, actor.correlationId, 'L-17') };
  }
  return { secret: result.value.secret, verified: true, errorCode: null, errorRef: null };
}

export async function verifyEndpointAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  await finish(await pingEndpoint(commsRuntime(), actor, str(form, 'endpointId')), actor, 'verified');
}

export async function disableEndpointAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  await finish(await runCommand(DisableWebhookEndpoint, actor, { endpointId: str(form, 'endpointId'), reason: 'lab_request' }), actor, 'disabled');
}

export async function enableEndpointAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  await finish(await runCommand(EnableWebhookEndpoint, actor, { endpointId: str(form, 'endpointId'), reason: 'lab_request' }), actor, 'enabled');
}

export async function revokeEndpointAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  await finish(await runCommand(RevokeWebhookEndpoint, actor, { endpointId: str(form, 'endpointId'), reason: 'lab_request' }), actor, 'revoked');
}

export async function replayDeliveryAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  await finish(await runCommand(ReplayWebhookDelivery, actor, { deliveryId: str(form, 'deliveryId') }), actor, 'replayed');
}
