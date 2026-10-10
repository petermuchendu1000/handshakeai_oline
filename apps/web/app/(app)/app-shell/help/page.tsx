import type { Metadata } from 'next';
import Link from 'next/link';
import { GetContactOptions, GetHelpHome } from '@pantheons/contracts/support';
import { Banner, Button, Card, EmptyState, Field, Input, PageHeader } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import '../_comms/comms.css';
import { errorText, t, tDynamic, targetText } from '../_support/messages';
import { runSupportQuery } from '../_support/server';

/**
 * E-52 Help centre, `/help` (24 §4.1).
 *
 * Search, the "popular for you" chips the practitioner's own state produces, the category grid and a contact line
 * that always states the human response time from the same parameter E-53 uses — so the page never promises a
 * speed it has not read (00 §12.3). Search is a plain GET form, so it works without JavaScript; results come from
 * 23's published articles, and when no content is published the page says so rather than showing an empty grid.
 */
export const pageId = 'E-52';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-52.header.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor('/help');
  const sp = await searchParams;
  const query = typeof sp['q'] === 'string' ? sp['q'].slice(0, 200) : '';

  const [home, contact] = await Promise.all([
    runSupportQuery(GetHelpHome, actor, {}),
    runSupportQuery(GetContactOptions, actor, { pageId: 'E-53' }),
  ]);
  const data = home.ok ? home.value : null;
  const loadRef = home.ok ? null : await errorReference(home.error, actor.correlationId, 'E-52');
  const incident = contact.ok && contact.value.incidentBanner;
  const sla = targetText(data?.humanTarget ?? null);
  const title = t('E-52.header.title');

  /** Case-insensitive title and snippet match over the articles the query returned (one content source, 24 §4.1). */
  const matches = query === '' ? (data?.articles ?? []) : (data?.articles ?? []).filter((a) => `${a.title} ${a.snippet}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <AppSurfaceShell title={title} currentHref="/help">
      <PageHeader title={title} lede={t('E-52.intro.body')} />

      {incident ? <Banner tone="notice">{t('E-52.incident')}</Banner> : null}
      {!home.ok ? <Banner tone="notice">{errorText(home.error.code, loadRef)}</Banner> : null}

      <div className="pa-support-layout pa-support-layout--rail">
        <div className="pa-support-main">
          <Card title={t('E-52.search.label')} headingLevel={2}>
            <form action="/help" method="get">
              <Field label={t('E-52.search.label')}>
                <Input name="q" type="search" defaultValue={query} placeholder={t('E-52.search.placeholder')} />
              </Field>
              <Button type="submit" variant="secondary">
                {t('E-52.search.action')}
              </Button>
            </form>
          </Card>

          {data !== null && data.chips.length > 0 ? (
            <Card title={t('E-52.popular')} headingLevel={2}>
              <ul className="pa-support-grid">
                {data.chips.map((chip) => (
                  <li key={chip.ruleKey}>
                    <Link href={chip.articleRoute}>{tDynamic(chip.labelKey, 'E-52.popular')}</Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <Card title={query === '' ? t('E-52.articles.title') : t('E-52.results.title', { query })} headingLevel={2}>
            {data === null || !data.contentAvailable ? (
              <EmptyState title={t('E-52.articles.none')}>{t('E-52.articles.noneBody')}</EmptyState>
            ) : matches.length === 0 ? (
              <EmptyState title={t('E-52.results.none')}>{t('E-52.results.noneBody')}</EmptyState>
            ) : (
              <ul className="pa-feed">
                {matches.map((article) => (
                  <li key={article.slug} className="pa-feed__item">
                    <p className="pa-feed__title">
                      <Link href={`/help/articles/${encodeURIComponent(article.slug)}`}>{article.title}</Link>
                    </p>
                    <p>{article.snippet}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title={t('E-52.categories')} headingLevel={2}>
            {data === null || data.categories.length === 0 ? (
              <EmptyState title={t('E-52.articles.none')} headingLevel={3} />
            ) : (
              <ul className="pa-support-grid pa-support-grid--three">
                {data.categories.map((category) => (
                  <li key={category.key}>
                    <Link href={`/help?q=${encodeURIComponent(tDynamic(category.labelKey, 'E-52.categories'))}`}>{tDynamic(category.labelKey, 'E-52.categories')}</Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <aside className="pa-support-main">
          <Card title={t('E-52.contact')} headingLevel={2}>
            <p>{sla ?? t('E-52.contactUnknown')}</p>
            <p>{t('component.support.poweredByPerson')}</p>
            <Button href="/help/contact">{t('E-53.header.title')}</Button>
          </Card>
          <Card title={t('E-54.header.title')} headingLevel={2}>
            <p>{t('E-52.tickets.body')}</p>
            <Button href="/help/tickets" variant="secondary">
              {t('E-52.tickets.action')}
            </Button>
          </Card>
        </aside>
      </div>
    </AppSurfaceShell>
  );
}
