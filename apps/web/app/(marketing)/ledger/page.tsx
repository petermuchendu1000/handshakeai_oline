import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState, LedgerFigure, PageHeader, Table, Td, Th, formatDate } from '@pantheons/ui';
import type { LedgerFigureData } from '@pantheons/ui';
import { GetPublicLedger } from '@pantheons/contracts/ledger';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import { MarketingSite } from '../_components/site';
import { previewLedger, type PublicLedger } from '../_lib/ledger-preview';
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
  // `runQuery` throws rather than answering when there is no database to reach, which is every build of this
  // marketing surface today. A page about publishing figures should degrade into what it can show, not 500.
  // In a preview build that is the seeded edition; otherwise it is the empty state below.
  let r: Awaited<ReturnType<typeof runQuery<typeof GetPublicLedger>>> | null = null;
  try {
    r = await runQuery(GetPublicLedger, anon(), sp.q ? { quarter: sp.q } : {});
  } catch {
    r = null;
  }
  const preview = r?.ok ? null : previewLedger();
  if (preview) return <Edition v={preview} />;
  if (!r || !r.ok)
    return (
      <MarketingSite audience="practitioners" currentHref="/ledger">
        <div className="mk-page" data-page-id={pageId}>
          <PageHeader title={t('M-20.header.title')} />
          <EmptyState title={t('M-20.empty')} icon="info" />
        </div>
      </MarketingSite>
    );
  return <Edition v={r.value} />;
}

/**
 * One edition, set as a report rather than as a stack of cards.
 *
 * A quarterly figure release reads like a statistical bulletin: a masthead stating which edition this is, the
 * headline figures as tiles, then the body as ruled tables, metric by metric, with the definition under each
 * figure where a reader can check it. Walden's tuition page is the same move on a smaller scale, flat tiles for
 * the figures somebody came for, and it is why the headline is tiles and the body is tables.
 *
 * Shared by the real query and the seeded edition, so what is reviewed is what will ship.
 */
function Edition({ v }: { v: PublicLedger }) {
  const published = v.state === 'published';
  return (
    <MarketingSite audience="practitioners" currentHref="/ledger">
      <div className="mk-page mk-led" data-page-id={pageId}>
        <header className="mk-led__masthead">
          <h1 className="mk-led__title">{t('M-20.header.title')}</h1>
          <p className="mk-led__lede">{t('M-20.header.lede')}</p>
          {published ? (
            <dl className="mk-led__facts">
              <div>
                <dt>{t('M-20.masthead.quarter')}</dt>
                <dd>{v.quarter}</dd>
              </div>
              <div>
                <dt>{t('M-20.masthead.revision')}</dt>
                <dd>{v.revisionNo ?? 1}</dd>
              </div>
              <div>
                <dt>{t('M-20.masthead.published')}</dt>
                <dd>{v.publishedAt ? formatDate(v.publishedAt) : ''}</dd>
              </div>
              <div>
                <dt>{t('M-20.masthead.audit')}</dt>
                <dd>
                  {v.auditStatus === 'audited'
                    ? `${t('M-20.audit.auditedShort')}, ${v.auditorName ?? ''}`
                    : t('M-20.audit.unauditedShort')}
                </dd>
              </div>
              <div>
                <dt>{t('M-20.masthead.method')}</dt>
                <dd>v{v.methodVersionNo ?? 1}</dd>
              </div>
            </dl>
          ) : null}
        </header>

        {published ? null : <p className="mk-led__interim">{t('M-20.interim')}</p>}

        {published && v.headline.length > 0 ? (
          <section className="mk-led__section" aria-labelledby="led-headline">
            <h2 className="mk-led__h2" id="led-headline">
              {t('M-20.section.headline')}
            </h2>
            <ul className="mk-led__tiles">
              {v.headline.map((h) => (
                <li key={`${h.figure.key}.${h.figure.component}`} className="mk-led__tile">
                  <LedgerFigure figure={h.figure as LedgerFigureData} size="display" linkAs={Link} />
                  {h.changeVsPrevious ? <p className="mk-led__change">{h.changeVsPrevious}</p> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {v.groups.map((g) => (
          <section key={g.groupKey} className="mk-led__section" aria-labelledby={`led-${g.groupKey}`}>
            <h2 className="mk-led__h2" id={`led-${g.groupKey}`}>
              {t(`M-20.group.${g.groupKey}` as 'M-20.group.pay')}
            </h2>
            <Table
              className="mk-led__table"
              caption={t('M-20.table.caption', {
                group: t(`M-20.group.${g.groupKey}` as 'M-20.group.pay'),
                quarter: v.quarter ?? '',
              })}
            >
              <thead>
                <tr>
                  <Th>{t('M-20.col.metric')}</Th>
                  <Th>{t('M-20.col.figure')}</Th>
                  <Th>{t('M-20.col.target')}</Th>
                </tr>
              </thead>
              <tbody>
                {g.figures.map((f) => (
                  <tr key={`${f.key}.${f.component}`}>
                    <Th scope="row">
                      <span className="mk-led__metric">{f.name}</span>
                      <span className="mk-led__key">
                        {f.key} · {f.component}
                      </span>
                    </Th>
                    <Td>
                      <LedgerFigure figure={f as LedgerFigureData} size="table" linkAs={Link} label="" />
                    </Td>
                    <Td>{targetOf(f)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </section>
        ))}

        {v.shortfalls.length > 0 ? (
          <section className="mk-led__section" aria-labelledby="led-short">
            <h2 className="mk-led__h2" id="led-short">
              {t('M-20.section.shortfalls')}
            </h2>
            {v.shortfalls.map((s) => (
              <article key={s.metricKey} className="mk-led__short">
                <h3 className="mk-led__short-title">{nameOf(v, s.metricKey)}</h3>
                <p className="mk-led__short-body">{s.bodyMd}</p>
                <p className="mk-led__short-changes">
                  <span className="mk-led__label">{t('M-20.shortfall.changes')}</span>
                  {s.whatChanges}
                </p>
              </article>
            ))}
          </section>
        ) : null}

        {v.restatements.length > 0 ? (
          <section className="mk-led__section" aria-labelledby="led-restate">
            <h2 className="mk-led__h2" id="led-restate">
              {t('M-20.section.restatements')}
            </h2>
            <Table className="mk-led__table" caption={t('M-20.section.restatements')}>
              <thead>
                <tr>
                  <Th>{t('M-20.restatement.col.metric')}</Th>
                  <Th>{t('M-20.restatement.col.edition')}</Th>
                  <Th>{t('M-20.restatement.col.reason')}</Th>
                </tr>
              </thead>
              <tbody>
                {v.restatements.map((s, i) => (
                  <tr key={i}>
                    <Th scope="row">
                      <span className="mk-led__metric">{nameOf(v, s.metricKey)}</span>
                      <span className="mk-led__key">{s.metricKey}</span>
                    </Th>
                    <Td>
                      {s.quarter} r{s.revisionNo}
                    </Td>
                    <Td>{s.reason}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </section>
        ) : null}

        {v.artifacts.length > 0 ? (
          <section className="mk-led__section" aria-labelledby="led-downloads">
            <h2 className="mk-led__h2" id="led-downloads">
              {t('M-20.downloads')}
            </h2>
            <ul className="mk-led__files">
              {v.artifacts.map((a) => (
                <li key={a.kind}>
                  <span className="mk-led__file-name">
                    {a.url ? (
                      <a href={a.url} className="pa-link">
                        {t(`M-20.download.${a.kind}` as 'M-20.download.csv')}
                      </a>
                    ) : (
                      t(`M-20.download.${a.kind}` as 'M-20.download.csv')
                    )}
                  </span>
                  <span className="mk-led__digest">{a.sha256}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {v.citation ? (
          <p className="mk-led__citation">
            <span className="mk-led__label">{t('M-20.citation')}</span>
            {v.citation}
          </p>
        ) : null}

        {v.previousQuarters.length > 0 ? (
          <section className="mk-led__section" aria-labelledby="led-prev">
            <h2 className="mk-led__h2" id="led-prev">
              {t('M-20.section.previous')}
            </h2>
            <ul className="mk-led__prev">
              {v.previousQuarters.map((p) => (
                <li key={p.quarter}>
                  <Link href={`/ledger?q=${p.quarter}`} className="pa-link">
                    {p.quarter}
                  </Link>
                  <span className="mk-led__key">
                    r{p.revisionNo} · {formatDate(p.publishedAt)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </MarketingSite>
  );
}

/** A target as a reader reads it: "At least 100%", not "at_least 10000". */
function targetOf(f: PublicLedger['groups'][number]['figures'][number]): string {
  if (!f.target) return '';
  const kind = f.value?.kind;
  const raw = Number(f.target.value);
  const value =
    kind === 'ratio_bps'
      ? `${Math.round(raw / 100)}%`
      : kind === 'money_minor' || kind === 'money_minor_per_hour'
        ? String(Math.round(raw / 100))
        : f.target.value;
  const key = `M-20.target.${f.target.direction}` as 'M-20.target.at_least';
  return t(key, { value });
}

/** The human name behind a metric key, so a shortfall is headed "Pay runs on time", not "LG-ONTIME". */
function nameOf(v: PublicLedger, key: string): string {
  const all = [...v.headline.map((h) => h.figure), ...v.groups.flatMap((g) => g.figures)];
  return all.find((f) => f.key === key)?.name ?? key;
}
