'use client';
/**
 * L-17 "Create key" and "Rotate" (10 §3.10, §4.6; I-10-12, I-10-13).
 *
 * An API key exists in plain form exactly once — in the answer to the command that made it. We store a keyed
 * hash and nothing else, so we cannot show it twice and cannot recover it for a lab that loses it. That is
 * why these two controls are the only client island in 10's part of L-17: `useActionState` hands the key
 * straight from the action to the screen, with no URL, no cookie and no second read (37 §10). The table, the
 * revoke buttons and every other control on the page are server-rendered forms that work with JavaScript off.
 *
 * The one-time panel stays until the person ticks "I have stored this key": the confirm gates the form, not
 * the display, so nothing can scroll the key away before it has been copied (L-17 accessibility note).
 */
import { useState } from 'react';
import { Banner, Button, Card, Checkbox, ChoiceGroup, Field, Input, Select, Textarea } from '@pantheons/ui';
import { createApiKeyAction, rotateApiKeyAction } from './_actions';
import { noKey, type KeyState } from './state';
import { useActionState } from 'react';

export interface ApiKeyLabels {
  readonly create: string;
  readonly name: string;
  readonly nameHint: string;
  readonly scopes: string;
  readonly scopeLabels: Readonly<Record<string, string>>;
  readonly expiry: string;
  readonly expiryHint: string;
  readonly expiryOptions: readonly { readonly value: string; readonly label: string }[];
  readonly ip: string;
  readonly ipHint: string;
  readonly submit: string;
  readonly shownOnceTitle: string;
  readonly shownOnce: string;
  readonly value: string;
  readonly stored: string;
  readonly rotate: string;
  readonly rotatedTitle: string;
  readonly overlap: (date: string) => string;
  readonly error: (code: string) => string;
}

/** The one-time panel. Read-only field so the key can be selected and copied but not edited by accident. */
function RevealedKey({ state, labels }: { state: KeyState; labels: ApiKeyLabels }) {
  const [stored, setStored] = useState(false);
  if (state.errorCode !== null) return <Banner tone="restricted">{labels.error(state.errorCode)}</Banner>;
  if (state.key === null) return null;
  return (
    <Banner tone="notice" title={state.oldKeyStopsAt === null ? labels.shownOnceTitle : labels.rotatedTitle}>
      <p>{labels.shownOnce}</p>
      {state.oldKeyStopsAt === null ? null : <p>{labels.overlap(state.oldKeyStopsAt)}</p>}
      <Field label={labels.value}>
        <Input readOnly value={state.key} aria-live="polite" />
      </Field>
      <Checkbox name="stored" label={labels.stored} checked={stored} onChange={(e) => setStored(e.currentTarget.checked)} />
    </Banner>
  );
}

export function CreateApiKey({ labels, scopes }: { labels: ApiKeyLabels; scopes: readonly string[] }) {
  const [state, action, pending] = useActionState(createApiKeyAction, noKey);
  return (
    <Card title={labels.create} headingLevel={3}>
      <RevealedKey state={state} labels={labels} />
      <form action={action}>
        <Field label={labels.name} hint={labels.nameHint} required>
          <Input name="name" maxLength={80} required />
        </Field>
        <ChoiceGroup legend={labels.scopes} required>
          {scopes.map((scope) => (
            <Checkbox key={scope} name="scopes" value={scope} label={labels.scopeLabels[scope] ?? scope} />
          ))}
        </ChoiceGroup>
        <Field label={labels.expiry} hint={labels.expiryHint} required>
          <Select name="expiresInDays" required options={labels.expiryOptions} />
        </Field>
        <Field label={labels.ip} hint={labels.ipHint} showOptional>
          <Textarea name="ipAllowlist" rows={2} />
        </Field>
        <Button type="submit" disabled={pending}>
          {labels.submit}
        </Button>
      </form>
    </Card>
  );
}

export function RotateApiKey({ apiKeyId, labels }: { apiKeyId: string; labels: ApiKeyLabels }) {
  const [state, action, pending] = useActionState(rotateApiKeyAction, noKey);
  return (
    <>
      <RevealedKey state={state} labels={labels} />
      <form action={action}>
        <input type="hidden" name="apiKeyId" value={apiKeyId} />
        <Button type="submit" variant="tertiary" size="sm" disabled={pending}>
          {labels.rotate}
        </Button>
      </form>
    </>
  );
}
