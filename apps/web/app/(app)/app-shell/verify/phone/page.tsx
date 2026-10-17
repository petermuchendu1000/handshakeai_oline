import type { Metadata } from 'next';
import { Banner, Button, Card, Checkbox, ChoiceGroup, Field, Input, PageHeader, Radio, StatusChip, formatDate } from '@pantheons/ui';
import { ListContactPoints } from '@pantheons/contracts/iam';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { WhyBox } from '../../_profile/components';
import { removeContactPointAction, sendPhoneCodeAction, verifyPhoneCodeAction } from '../../_iam/_actions';
import { t, tError } from '../../_iam/messages';

/**
 * E-09 Phone verification (10 §4.9, §9). A phone is a **contact point**, never an authentication factor
 * (I-10-11, D-52): this page adds and verifies a number and records the two separate E-09 consents, and
 * nothing on it changes how someone signs in.
 *
 * The step is behind the flag `iam.phone_verification` because the SMS provider is deferred (`02` row 34).
 * With the flag off the page says so plainly instead of offering a form whose code would never arrive.
 *
 * Server Components and plain `<form action>` only, so it works with JavaScript off.
 */
export const pageId = 'E-09';
export const metadata: Metadata = { title: t('E-09.header.title') };

type Params = Promise<{ sent?: string; notice?: string; error?: string }>;

export default async function Page({ searchParams }: { searchParams: Params }) {
  const { actor } = await requireActor('/verify/phone');
  const { sent, notice, error } = await searchParams;
  const points = await runQuery(ListContactPoints, actor, {});
  const available = points.ok && points.value.phoneVerificationAvailable;
  const list = points.ok ? points.value.points : [];
  const pending = sent === undefined ? null : (list.find((p) => p.contactPointId === sent && p.status === 'unverified') ?? null);
  const verifiedPhone = list.find((p) => p.kind === 'phone' && p.status === 'verified') ?? null;
  const title = t('E-09.header.title');

  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <div className="pa-profile-layout">
        <PageHeader title={title} lede={t('E-09.header.lede')} />

        {error === 'IAM.CONTACT_POINT_IN_USE' ? (
          <Banner tone="review" title={t('E-09.inUse.title')}>
            {t('E-09.inUse.body')} <Button href="/support/new?category=account_access" variant="secondary">{t('E-09.inUse.action')}</Button>
          </Banner>
        ) : error !== undefined ? (
          <Banner tone="review" title={t('E-09.header.title')}>{tError(error)}</Banner>
        ) : null}

        {notice === 'verified' && verifiedPhone !== null ? (
          <Banner tone="standing" title={t('E-09.verified.title')}>
            {t('E-09.verified.body', {
              number: verifiedPhone.valueMasked,
              consents:
                verifiedPhone.consentSecurityMessages && verifiedPhone.consentAlerts
                  ? `${t('E-09.verified.consentSecurity')}, ${t('E-09.verified.consentAlerts')}`
                  : verifiedPhone.consentSecurityMessages
                    ? t('E-09.verified.consentSecurity')
                    : verifiedPhone.consentAlerts
                      ? t('E-09.verified.consentAlerts')
                      : t('E-09.verified.consentNone'),
            })}
          </Banner>
        ) : null}

        {/* A phone never signs anyone in: said on the page, not only in the code (D-52). */}
        <Banner tone="info" title={t('E-09.notFactor.title')}>{t('E-09.notFactor')}</Banner>

        {!available ? (
          <Banner tone="notice" title={t('E-09.unavailable.title')}>{t('E-09.unavailable.body')}</Banner>
        ) : pending !== null ? (
          <Card title={t('E-09.sent.title')} headingLevel={2}>
            <p>{t('E-09.sent.body', { number: pending.valueMasked, expiresAt: '–' })}</p>
            <form action={verifyPhoneCodeAction}>
              <input type="hidden" name="contactPointId" value={pending.contactPointId} />
              <Field label={t('E-09.code.label')} required>
                <Input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
              </Field>
              <Button type="submit">{t('E-09.verify')}</Button>
            </form>
            <form action={sendPhoneCodeAction}>
              <input type="hidden" name="phone" value="" />
              <Button type="submit" variant="secondary">{t('E-09.resend')}</Button>
            </form>
          </Card>
        ) : (
          <Card title={title} headingLevel={2}>
            <form action={sendPhoneCodeAction}>
              <Field label={t('E-09.number.label')} hint={t('E-09.number.hint')} required>
                <Input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="+44 7700 900123" required />
              </Field>
              <ChoiceGroup legend={t('E-09.channel.label')} required>
                <Radio name="channel" value="sms" label={t('E-09.channel.sms')} defaultChecked />
                <Radio name="channel" value="whatsapp" label={t('E-09.channel.whatsapp')} />
              </ChoiceGroup>
              {/* Two separate consents, never one tick (E-09, C15). */}
              <ChoiceGroup legend={t('E-09.consent.label')}>
                <Checkbox name="consentSecurityMessages" label={t('E-09.consent.security.label')} hint={t('E-09.consent.security.hint')} />
                <Checkbox name="consentAlerts" label={t('E-09.consent.alerts.label')} hint={t('E-09.consent.alerts.hint')} />
              </ChoiceGroup>
              <Button type="submit">{t('E-09.send')}</Button>
            </form>
          </Card>
        )}

        <Card title={t('E-09.points.title')} headingLevel={2}>
          {list.length === 0 ? (
            <p>{t('E-09.points.empty')}</p>
          ) : (
            <ul className="pa-profile-list">
              {list.map((point) => (
                <li key={point.contactPointId}>
                  <span>{point.valueMasked}</span>{' '}
                  <StatusChip tone={point.isBouncing ? 'review' : point.status === 'verified' ? 'standing' : 'neutral'}>
                    {point.isBouncing ? t('E-09.points.bouncing') : point.status === 'verified' ? t('E-09.points.verified') : t('E-09.points.unverified')}
                  </StatusChip>{' '}
                  {point.isPrimary ? <StatusChip tone="neutral">{t('E-09.points.primary')}</StatusChip> : null}{' '}
                  {point.verifiedAt === null ? null : <span>{formatDate(point.verifiedAt, { timeZone: actor.timeZone })}</span>}{' '}
                  {point.kind === 'phone' || !point.isPrimary ? (
                    <form action={removeContactPointAction}>
                      <input type="hidden" name="contactPointId" value={point.contactPointId} />
                      <Button type="submit" variant="secondary" size="sm">{t('E-09.remove')}</Button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <WhyBox why={t('E-09.why.why')} what={t('E-09.why.what')} howLong={t('E-09.why.howLong')} />
        <Card>
          <Button href="/settings/profile" variant="secondary">{t('E-09.back')}</Button>
        </Card>
      </div>
    </AppSurfaceShell>
  );
}
