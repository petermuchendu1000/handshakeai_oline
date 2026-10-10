/**
 * Topic subscription form (23 §3.8): M-31 and L-26 ownership changes, S-18 subprocessor changes, M-41 research.
 * Double opt-in — one confirmation email, nothing else until it is confirmed, and an unsubscribe link in every
 * email 22 sends. Plain POST and a 303 redirect, so it works with JavaScript off.
 *
 * The automated bot check (<BotCheck>) writes the `cf-turnstile-response` field that `subscribeAction` verifies
 * against Cloudflare before `content.Subscribe` runs. With no site key configured there is no widget and the
 * action refuses the submission (23 §8: fail, never silently drop); the check's banner says that here.
 */
import { Banner, Button, Field, Input } from '@pantheons/ui';
import type { SubscriptionTopic } from '@pantheons/contracts/content';
import { BotCheck } from '../_components/bot-check';
import { subscribeAction } from './_actions';
import { t } from './messages';

const LEGEND: Readonly<Record<SubscriptionTopic, string>> = {
  ownership: 'component.updateSubscription.ownershipLegend',
  subprocessors: 'component.updateSubscription.subprocessorsLegend',
  research: 'component.updateSubscription.researchLegend',
  legal_changes: 'component.updateSubscription.ownershipLegend',
};

/**
 * `received` covers both "newly subscribed" and "already subscribed": the two are deliberately indistinguishable,
 * so this page cannot be used to find out whether an address is on a list.
 */
export type SubscribeState = 'received' | 'error' | 'bot' | 'check-unavailable' | undefined;

export function SubscribeForm({
  topic,
  returnPath,
  state,
}: {
  topic: SubscriptionTopic;
  returnPath: string;
  state?: SubscribeState;
}) {
  return (
    <form method="post" action={subscribeAction} className="mk-form" id="subscribe">
      {state === 'received' ? <Banner tone="review" title={t('component.updateSubscription.received')} live="polite" /> : null}
      {state === 'error' ? <Banner tone="notice" title={t('component.updateSubscription.error')} live="polite" /> : null}
      {state === 'bot' ? <Banner tone="notice" title={t('component.updateSubscription.bot')} live="polite" /> : null}
      {state === 'check-unavailable' ? <Banner tone="notice" title={t('component.updateSubscription.checkUnavailable')} live="polite" /> : null}
      <input type="hidden" name="topic" value={topic} />
      <input type="hidden" name="return" value={returnPath} />
      <Field label={t(LEGEND[topic] as never)} required>
        <Input name="email" type="email" autoComplete="email" required aria-label={t('component.updateSubscription.email')} />
      </Field>
      <BotCheck action="subscribe" />
      <p className="mk-form__note">{t('component.updateSubscription.doubleOptIn')}</p>
      <div className="mk-form__actions">
        <Button type="submit">{t('component.updateSubscription.submit')}</Button>
      </div>
    </form>
  );
}
