import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { GetHelpArticleView } from '@pantheons/contracts/support';
import { Breadcrumbs, Button, Card, PageHeader } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { AppSurfaceShell } from '@/shells/surface-shells';
import '../../../_comms/comms.css';
import { t, targetText } from '../../../_support/messages';
import { runSupportQuery } from '../../../_support/server';

/**
 * E-52 article view, `/help/articles/:slug` (24 §4.1 item 4, §5.2 `GetHelpArticleView`).
 *
 * Server-rendered from 23's published article, so it reads with JavaScript off and is indexable by the in-app
 * search. Every article ends with a route to a person and the response time read from the parameter, never a
 * literal (24 §4.1 item 4; C8, P2). The body is shown as the article's own text; no HTML from content is injected.
 */
export const pageId = 'E-52';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-52.header.title') };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { actor } = await requireActor(`/help/articles/${slug}`);
  const result = await runSupportQuery(GetHelpArticleView, actor, { slug });
  const article = result.ok ? result.value : null;
  if (article === null) notFound();

  const sla = targetText(article.humanTarget);

  return (
    <AppSurfaceShell title={article.title} currentHref="/help">
      <Breadcrumbs items={[{ href: '/help', label: t('E-52.header.title') }, { label: article.title }]} />
      <PageHeader title={article.title} {...(article.summary !== null ? { lede: article.summary } : {})} />

      <Card title={t('E-52.article.body')} headingLevel={2}>
        <div className="pa-article">{article.bodyMarkdown}</div>
      </Card>

      <Card title={t('E-52.contact')} headingLevel={2}>
        <p>{sla ?? t('E-52.contactUnknown')}</p>
        <Button href="/help/contact">{t('E-53.header.title')}</Button>
      </Card>
    </AppSurfaceShell>
  );
}
