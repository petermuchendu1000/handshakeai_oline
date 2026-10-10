'use client';
/**
 * S-04 setup wizard (three steps). Each step is a Server Action through useActionState, so the secret and the
 * recovery codes are only ever in the response that created them. Without JavaScript the forms still post and
 * the page re-renders with the returned state (React progressive enhancement).
 */
import { useActionState, useState } from 'react';
import { Banner, Button, Checkbox, Field, Input } from '@pantheons/ui';
import { setupAction, type SetupState } from '../_actions';
import { t, tDynamic } from '../_lib/messages';

const initial: SetupState = { step: 'start' };

function Steps({ current }: { current: 1 | 2 | 3 }) {
  const steps = [t('S-04.steps.method'), t('S-04.steps.connect'), t('S-04.steps.codes')];
  return (
    <ol className="pa-auth__steps">
      {steps.map((label, i) => (
        <li key={label} aria-current={i + 1 === current ? 'step' : undefined}>
          {i + 1} {label}
        </li>
      ))}
    </ol>
  );
}

export interface AlreadyOnLabels {
  readonly title: string;
  readonly body: string;
  readonly security: string;
  readonly securityHref: string | null;
  readonly continueLabel: string;
}

export function SetupWizard({ next, alreadyEnrolled = false, alreadyOn }: { next: string; alreadyEnrolled?: boolean; alreadyOn?: AlreadyOnLabels }) {
  const [state, act, pending] = useActionState(setupAction, initial);
  const [stored, setStored] = useState(false);

  if (state.step === 'codes') {
    return (
      <>
        <Steps current={3} />
        <h2 className="pa-auth__lead">{t('S-04.setup.codesTitle')}</h2>
        <p className="pa-auth__lead">{t('S-04.setup.codesBody')}</p>
        <ul className="pa-auth__codes" aria-label={t('S-04.setup.codesTitle')}>
          {state.codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <Checkbox name="stored" label={t('S-04.setup.stored')} checked={stored} onChange={(e) => setStored(e.currentTarget.checked)} />
        {stored ? (
          <Button href={state.next} variant="primary" fullWidth>
            {t('S-04.setup.finish')}
          </Button>
        ) : (
          <Button type="button" variant="primary" fullWidth disabled>
            {t('S-04.setup.finish')}
          </Button>
        )}
      </>
    );
  }

  if (state.step === 'connect') {
    return (
      <>
        <Steps current={2} />
        <p className="pa-auth__lead">{t('S-04.setup.scan')}</p>
        <img className="pa-auth__qr" src={state.qrCode} alt={t('S-04.setup.qrAlt')} width={200} height={200} />
        <Button href={state.uri} variant="tertiary">
          {t('S-04.setup.openApp')}
        </Button>
        <p className="pa-auth__lead">{t('S-04.setup.keyLabel')}</p>
        <p className="pa-auth__key" data-testid="totp-secret">
          {state.secret.replace(/(.{4})/g, '$1 ').trim()}
        </p>
        {state.error ? <Banner tone="restricted" live="polite">{tDynamic(`errors.${state.error}`)}</Banner> : null}
        <form className="pa-auth__form" action={act}>
          <input type="hidden" name="op" value="confirm" />
          <input type="hidden" name="next" value={next} />
          <Field label={t('S-04.setup.codeLabel')} required>
            <Input name="code" className="pa-auth__code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} />
          </Field>
          <Button type="submit" variant="primary" fullWidth disabled={pending}>
            {t('S-04.setup.verify')}
          </Button>
        </form>
      </>
    );
  }

  // Step one only. A factor that already exists cannot be enrolled a second time, so the begin button is
  // replaced by the truth and a way onward — never by a control that will fail.
  if (alreadyEnrolled && alreadyOn !== undefined) {
    return (
      <>
        <Banner tone="standing" title={alreadyOn.title}>
          {alreadyOn.body}
        </Banner>
        {alreadyOn.securityHref === null ? null : (
          <Button href={alreadyOn.securityHref} variant="secondary" fullWidth>
            {alreadyOn.security}
          </Button>
        )}
        <Button href={next} variant="primary" fullWidth>
          {alreadyOn.continueLabel}
        </Button>
      </>
    );
  }

  return (
    <>
      <Steps current={1} />
      {state.error ? <Banner tone="restricted" live="polite">{tDynamic(`errors.${state.error}`)}</Banner> : null}
      <form className="pa-auth__form" action={act}>
        <input type="hidden" name="op" value="begin" />
        <Button type="submit" variant="primary" fullWidth disabled={pending}>
          {t('S-04.setup.start')}
        </Button>
      </form>
    </>
  );
}
