import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, EmptyState, LedgerFigure, PageHeader, formatDate } from '@pantheons/ui';
import type { LedgerFigureData } from '@pantheons/ui';
import { GetPublicLedger } from '@pantheons/contracts/ledger';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import { MarketingSite } from '../_components/site';
import { t } from './_lib/messages';

/**
 * M-20 The Open Ledger, `/ledger` (marketing host). Published editions show the headline grid, shortfall notes,
 * restatements and signed downloads; before the first edition it shows the registered metrics and their definitions
 * (interim state). Every number renders through <LedgerFigure>, which never shows a suppressed value (LED-6).
 */
export const pageId = 'M-20';
export const dynamic = 'force-dynamic';

const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

export const metadata: Metadata = { title: t('M-20.header.title'), description: t('M-20.header.lede') };

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const sp = await searchParams;
  const r = await runQuery(GetPublicLedger, anon(), sp.q ? { quarter: sp.q } : {});
  if (!r.ok)
    return (
      <MarketingSite audience="practitioners" currentHref="/#open-ledger">
        <div className="mk-page" data-page-id={pageId}>
          <PageHeader title={t('M-20.header.title')} />
          <EmptyState title={t('M-20.empty')} icon="info" />
        </div>
      </MarketingSite>
    );
  const v = r.value;
  return (
    <MarketingSite audience="practitioners" currentHref="/#open-ledger">
      <div className="mk-page" data-page-id={pageId}>
      <PageHeader title={t('M-20.header.title')} lede={t('M-20.header.lede')} />
      {v.state === 'interim' ? (
        <>
          <p>{t('M-20.interim')}</p>
          {v.groups.map((g) => (
            <Card key={g.groupKey} title={g.groupKey}>
              <div className="pa-figure-grid">
                {g.figures.map((f) => <LedgerFigure key={`${f.key}.${f.component}`} figure={f as LedgerFigureData} size="standard" linkAs={Link} />)}
              </div>
            </Card>
          ))}
        </>
      ) : (
        <>
          <p>{t('M-20.published', { quarter: v.quarter ?? '', rev: v.revisionNo ?? 1, date: v.publishedAt ? formatDate(v.publishedAt) : '' })}</p>
          <p className="pa-muted">{v.auditStatus === 'audited' ? t('M-20.audit.audited', { auditor: v.auditorName ?? '' }) : t('M-20.audit.unaudited')}</p>

          <Card title={t('M-20.section.headline')}>
            <div className="pa-figure-grid">
              {v.headline.map((h) => <LedgerFigure key={`${h.figure.key}.${h.figure.component}`} figure={h.figure as LedgerFigureData} size="display" linkAs={Link} />)}
            </div>
          </Card>

          {v.shortfalls.length > 0 ? (
            <Card title={t('M-20.section.shortfalls')}>
              {v.shortfalls.map((s) => <div key={s.metricKey}><h3>{s.metricKey}</h3><p>{s.bodyMd}</p><p className="pa-muted">{s.whatChanges}</p></div>)}
            </Card>
          ) : null}

          {v.restatements.length > 0 ? (
            <Card title={t('M-20.section.restatements')}>
              <ul>{v.restatements.map((s, i) => <li key={i}>{s.metricKey} ({s.quarter} r{s.revisionNo}): {s.reason}</li>)}</ul>
            </Card>
          ) : null}

          {v.artifacts.length > 0 ? (
            <Card title={t('M-20.downloads')}>
              <ul>
                {v.artifacts.map((a) => <li key={a.kind}>{a.url ? <a href={a.url}>{t(`M-20.download.${a.kind}` as 'M-20.download.csv')}</a> : t(`M-20.download.${a.kind}` as 'M-20.download.csv')} <span className="pa-mono pa-muted">{a.sha256.slice(0, 12)}…</span></li>)}
              </ul>
            </Card>
          ) : null}

          {v.citation ? <p className="pa-muted">{t('M-20.citation')}: {v.citation}</p> : null}
          {v.previousQuarters.length > 0 ? (
            <Card title={t('M-20.section.previous')}>
              <ul>{v.previousQuarters.map((p) => <li key={p.quarter}><Link href={`/ledger?q=${p.quarter}`}>{p.quarter}</Link></li>)}</ul>
            </Card>
          ) : null}
        </>
      )}
      </div>
    </MarketingSite>
  );
}
