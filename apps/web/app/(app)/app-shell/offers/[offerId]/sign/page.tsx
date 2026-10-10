import type { Metadata } from 'next';
import { Banner, Card, EmptyState, PageHeader, StatusChip } from '@pantheons/ui';
import { GetSigningDocuments } from '@pantheons/contracts/staffing';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t } from '@/i18n/staffing';

/** E-18 Sign documents: each document's exact text (from 23), its fingerprint and signature status; typed signature (C19). */
export const pageId = 'E-18';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-18.header.title') };

export default async function Page({ params }: { params: Promise<{ offerId: string }> }) {
  const { offerId } = await params;
  const { actor } = await requireActor(`/offers/${offerId}/sign`);
  const r = await runQuery(GetSigningDocuments, actor, { offerId });
  const title = t('E-18.header.title');
  if (!r.ok) {
    return (
      <AppSurfaceShell title={title} currentHref="/home">
        <PageHeader title={title} />
        <EmptyState title={t('E-18.notFound')} icon="info" />
      </AppSurfaceShell>
    );
  }
  const d = r.value;
  return (
    <AppSurfaceShell title={title} currentHref="/home">
      <PageHeader title={title} />
      {d.signBy ? <Banner tone="notice">{t('E-18.signBy', { date: d.signBy.slice(0, 10) })}</Banner> : null}
      {d.documents.map((doc) => (
        <Card key={doc.kind} title={doc.versionRef}>
          <p>
            {t('E-18.doc.pages', { pages: doc.pages })} ·{' '}
            <StatusChip tone={doc.countersigned ? 'standing' : doc.signed ? 'review' : 'notice'}>
              {doc.countersigned ? t('E-18.countersigned') : doc.signed ? t('E-18.signed') : t('E-18.pending')}
            </StatusChip>
          </p>
          <p className="pa-mono pa-small">{t('E-18.doc.hash')}: {doc.sha256.slice(0, 16)}…</p>
          {doc.textAvailable && doc.html ? (
            <div className="pa-doc-text" dangerouslySetInnerHTML={{ __html: doc.html }} />
          ) : (
            <p>{t('E-18.textUnavailable')}</p>
          )}
          {doc.summaryHtml ? (
            <details>
              <summary>{t('E-18.summary.title')}</summary>
              <div className="pa-doc-text" dangerouslySetInnerHTML={{ __html: doc.summaryHtml }} />
            </details>
          ) : null}
        </Card>
      ))}
      <Card title={title}>
        <p>{t('E-18.note')}</p>
      </Card>
    </AppSurfaceShell>
  );
}
