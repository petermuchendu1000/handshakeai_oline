'use client';
/**
 * L-17 "Add endpoint" and "Rotate secret" (22 §3.5).
 *
 * The signing secret exists in plaintext exactly once, in the answer to the command that created it: we hold the
 * sealed form only (22 §2.2). So these two controls are the one client island on the page — `useActionState`
 * hands the secret straight from the action to the screen, without a URL, a cookie or a second read (37 §10).
 * Everything else on L-17 is a server-rendered form that works with JavaScript off.
 */
import { useActionState } from 'react';
import { Banner, Button, Card, Checkbox, ChoiceGroup, Field, Input } from '@pantheons/ui';
import { addEndpointAction, rotateSecretAction } from './_actions';
import { noSecret, type SecretState } from './state';

export interface AddEndpointLabels {
  readonly title: string;
  readonly intro: string;
  readonly url: string;
  readonly description: string;
  readonly events: string;
  readonly eventLabels: Readonly<Record<string, string>>;
  readonly submit: string;
  readonly secret: string;
  readonly secretShownOnce: string;
  readonly verifyFailed: string;
  readonly error: string;
  readonly rotate: string;
}

function Secret({ state, labels }: { state: SecretState; labels: AddEndpointLabels }) {
  if (state.errorCode !== null) return <Banner tone="restricted">{labels.error}</Banner>;
  if (state.secret === null) return null;
  return (
    <>
      <Banner tone="notice">{labels.secretShownOnce}</Banner>
      <Field label={labels.secret}>
        <Input readOnly value={state.secret} />
      </Field>
      {!state.verified ? <Banner tone="notice">{labels.verifyFailed}</Banner> : null}
    </>
  );
}

export function AddEndpoint({ labels, eventTypes }: { labels: AddEndpointLabels; eventTypes: readonly string[] }) {
  const [state, action, pending] = useActionState(addEndpointAction, noSecret);
  return (
    <Card title={labels.title} headingLevel={2}>
      <p>{labels.intro}</p>
      <Secret state={state} labels={labels} />
      <form action={action}>
        <Field label={labels.url} required>
          <Input name="url" type="url" required placeholder="https://" />
        </Field>
        <Field label={labels.description} showOptional>
          <Input name="description" maxLength={200} />
        </Field>
        <ChoiceGroup legend={labels.events} required>
          {eventTypes.map((type) => (
            <Checkbox key={type} name="eventTypes" value={type} label={labels.eventLabels[type] ?? type} />
          ))}
        </ChoiceGroup>
        <Button type="submit" disabled={pending}>
          {labels.submit}
        </Button>
      </form>
    </Card>
  );
}

export function RotateSecret({ endpointId, labels }: { endpointId: string; labels: AddEndpointLabels }) {
  const [state, action, pending] = useActionState(rotateSecretAction, noSecret);
  return (
    <>
      <Secret state={state} labels={labels} />
      <form action={action}>
        <input type="hidden" name="endpointId" value={endpointId} />
        <Button type="submit" variant="tertiary" size="sm" disabled={pending}>
          {labels.rotate}
        </Button>
      </form>
    </>
  );
}
