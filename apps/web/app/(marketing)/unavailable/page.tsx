import type { Metadata } from 'next';
import Link from 'next/link';
import { CheckEligibility } from '@pantheons/contracts/vetting';
import { Button, Card, Field, Input, PageHeader } from '@pantheons/ui';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import { MarketingSite } from '../_components/site';
import { firstParam, type SearchParams } from '../_components/sections';
import { t } from '../../(app)/app-shell/_vetting/messages';

/**
 * S-11 Not open in your region yet, `/unavailable`. Answered from data (M-13 rows), never a hard-coded country
 * list (the CLAUDE.md principle): a GET checker runs `CheckEligibility` and the page states the answer plainly,
 * with the expected date and a waitlist route when there is one. Works with JavaScript off (a GET form).
 */
export const pageId = 'S-11';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('S-11.header.title'), description: t('S-11.header.deck') };

const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const raw = firstParam((await searchParams).country);
  const country = raw && /^[A-Za-z]{2}$/.test(raw) ? raw.toUpperCase() : null;
  const answer = country ? await runQuery(CheckEligibility, anon(), { countryCode: country, regionCode: null, source: 's11' }) : null;
  const a = answer && answer.ok ? answer.value : null;
  const name = country ?? '';

  return (
    <MarketingSite audience="practitioners" currentHref="/unavailable">
      <PageHeader title={t('S-11.header.title')} lede={t('S-11.header.deck')} />

      {a ? (
        <Card title={name} headingLevel={2}>
          {a.eligibility === 'eligible' ? (
            <>
              <h3>{t('S-11.eligible.title')}</h3>
              <p>{t('S-11.eligible.body', { country: name })}</p>
              <p><Link className="pa-button" href="/briefs">{t('S-11.eligible.action')}</Link></p>
            </>
          ) : a.eligibility === 'not_possible' ? (
            <>
              <h3>{t('S-11.notPossible.title', { country: name })}</h3>
              <p>{t('S-11.notPossible.body', { country: name })}</p>
            </>
          ) : (
            <>
              <h3>{t('S-11.notYet.title', { country: name })}</h3>
              <p>{t('S-11.notYet.body', { country: name })}</p>
              {a.expectedOn ? <p className="pa-muted">{t('S-11.notYet.expected', { date: a.expectedOn })}</p> : null}
              {a.waitlistAllowed ? <p className="pa-muted">{t('S-11.notYet.waitlist')}</p> : null}
            </>
          )}
        </Card>
      ) : null}

      <Card title={t('S-11.check.title')} headingLevel={2}>
        <form method="get" action="/unavailable" className="mk-form">
          <Field label={t('S-11.check.label')} required>
            <Input name="country" autoComplete="country" maxLength={2} required />
          </Field>
          <div className="mk-form__actions"><Button type="submit">{t('S-11.check.submit')}</Button></div>
        </form>
        <p><Link href="/eligibility">{t('S-11.link.eligibility')}</Link></p>
      </Card>
    </MarketingSite>
  );
}
