import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, EmptyState, PageHeader } from '@pantheons/ui';
import { GetMetricDetail } from '@pantheons/contracts/ledger';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import { MarketingSite } from '../../_components/site';
import { t } from '../_lib/messages';
import { previewMetricDetail } from '../../_lib/metric-preview';

/**
 * M-21 Ledger figure detail, `/ledger/:slug`: the definition, change log, consumers and restatements.
 *
 * Wrapped in <MarketingSite> like every other page of the public site, so a figure's definition page carries the
 * header, navigation and footer. <MarketingShell> renders the <main> landmark; this page adds only its content.
 */
export const pageId = 'M-21';
export const dynamic = 'force-dynamic';

const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

/**
 * Run a query, or answer null when it cannot run at all. `runQuery` throws while it is being called, inside
 * `getDb()`, rather than from the promise it returns, so both this page and its metadata 500ed instead of
 * reaching the "no such figure" state below. The call has to sit inside a `try`.
 *
 * Every figure on the site links here from "How this is measured", so the page is seeded too: the edition
 * carries the values, and `content/metric-method.json` carries the method beside them.
 */
async function attempt<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const r = await attempt(() => runQuery(GetMetricDetail, anon(), { slugOrKey: slug }));
  const m = r?.ok === true && r.value !== null ? r.value : previewMetricDetail(slug);
  if (m === null) return { title: t('M-21.notFound') };
  return { title: t('M-21.header.title', { name: m.name }) };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = await attempt(() => runQuery(GetMetricDetail, anon(), { slugOrKey: slug }));
  // With no database there is no metric registry, so a preview build answers from the seeded edition and the
  // published method beside it.
  const detail = r?.ok === true && r.value !== null ? r.value : previewMetricDetail(slug);
  if (detail === null)
    return (
      <MarketingSite audience="practitioners" currentHref="/ledger">
        <div className="mk-page" data-page-id={pageId}>
          <PageHeader title={t('M-21.notFound')} />
          <EmptyState title={t('M-21.notFound')} icon="info" />
        </div>
      </MarketingSite>
    );
  const m = detail;
  return (
    <MarketingSite audience="practitioners" currentHref="/ledger">
      <div className="mk-page" data-page-id={pageId}>
      <PageHeader title={m.name} eyebrow={`${t('M-21.eyebrow')} · ${m.key}`} />
      {m.status === 'retired' && m.retiredReason ? <p>{t('M-21.retired', { reason: m.retiredReason })}{m.successorSlug ? <> <Link href={`/ledger/${m.successorSlug}`}>{t('M-21.successor', { name: m.successorSlug })}</Link></> : null}</p> : null}
      {m.current ? (
        <Card title={t('M-21.definition')}>
          <p><strong>{m.current.plainDefinition}</strong></p>
          <dl>
            <dt>{t('M-21.numerator')}</dt><dd>{m.current.numerator}</dd>
            {m.current.denominator ? <><dt>{t('M-21.denominator')}</dt><dd>{m.current.denominator}</dd></> : null}
            <dt>{t('M-21.inclusion')}</dt><dd>{m.current.inclusionRules}</dd>
            <dt>{t('M-21.exclusion')}</dt><dd>{m.current.exclusionRules}</dd>
          </dl>
          {m.commitmentIds.length > 0 ? <p className="pa-muted">{t('M-21.proves')}: {m.commitmentIds.join(', ')}</p> : null}
        </Card>
      ) : null}
      {m.history.length > 0 ? (
        <Card title={t('M-21.history')}>
          <ul>{m.history.map((h) => <li key={h.versionNo}>v{h.versionNo} ({h.status}, from {h.effectiveFromQuarter}){h.changeNote ? `: ${h.changeNote}` : ''}</li>)}</ul>
        </Card>
      ) : null}
      {m.consumers.length > 0 ? (
        <Card title={t('M-21.consumers')}>
          <ul>{m.consumers.map((c, i) => <li key={i}>{c.pageId} · {c.component} ({c.surface})</li>)}</ul>
        </Card>
      ) : null}
      {m.restatements.length > 0 ? (
        <Card title={t('M-21.restatements')}>
          <ul>{m.restatements.map((s, i) => <li key={i}>{s.quarter}: {s.reason} ({s.cause})</li>)}</ul>
        </Card>
      ) : null}
      </div>
    </MarketingSite>
  );
}
