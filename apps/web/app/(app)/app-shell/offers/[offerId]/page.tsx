import type { Metadata } from 'next';
import { Banner, Button, Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { GetOffer } from '@pantheons/contracts/staffing';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t, tDynamic } from '@/i18n/staffing';

/** E-17 Offer: the current revision's terms, the diff for a revised offer, the Rate-Lock note (C3), reasons, documents. */
export const pageId = 'E-17';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-17.header.title') };

const STATUS_TONE = { draft: 'neutral', sent: 'review', accepted: 'standing', declined: 'neutral', expired: 'restricted', withdrawn: 'restricted' } as const;

function rateOf(terms: Record<string, unknown>): { amountMinor: string; currency: string; unit: 'hour' | 'brief' | 'item' | 'review' | 'module' } | null {
  const rate = terms['rate'];
  if (rate && typeof rate === 'object' && 'amountMinor' in rate) {
    const r = rate as { amountMinor?: unknown; currency?: unknown; unit?: unknown };
    if (typeof r.amountMinor === 'string' && typeof r.currency === 'string') return { amountMinor: r.amountMinor, currency: r.currency, unit: (typeof r.unit === 'string' ? r.unit : 'hour') as 'hour' };
  }
  return null;
}

export default async function Page({ params }: { params: Promise<{ offerId: string }> }) {
  const { offerId } = await params;
  const { actor } = await requireActor(`/offers/${offerId}`);
  const r = await runQuery(GetOffer, actor, { offerId });
  const title = t('E-17.header.title');
  if (!r.ok) {
    return (
      <AppSurfaceShell title={title} currentHref="/home">
        <PageHeader title={title} />
        <EmptyState title={t('E-17.notFound')} icon="info" />
      </AppSurfaceShell>
    );
  }
  const o = r.value;
  const rate = rateOf(o.terms);
  const noticeDays = typeof o.terms['noticeDays'] === 'number' ? (o.terms['noticeDays'] as number) : null;
  const open = o.status === 'sent';
  const closed = o.status === 'expired' || o.status === 'withdrawn' || o.status === 'declined';
  return (
    <AppSurfaceShell title={title} currentHref="/home">
      <PageHeader title={title} />
      {o.revisionNo > 1 && o.changedFields.length > 0 ? (
        <Banner tone="notice" title={t('E-17.revised.title')}>
          <p>{t('E-17.revised.body')}</p>
          <p>{t('E-17.changed', { fields: o.changedFields.join(', ') })}</p>
        </Banner>
      ) : null}
      {closed ? <Banner tone="notice">{t('E-17.closed')}</Banner> : null}

      <Card title={title}>
        <Table caption={title} captionHidden>
          <tbody>
            <tr><Th scope="row">{t('E-17.ref')}</Th><Td><span className="pa-mono">{o.ref}</span></Td></tr>
            <tr><Th scope="row">{t('E-17.status.title')}</Th><Td><StatusChip tone={STATUS_TONE[o.status]}>{t(`E-17.status.${o.status}` as 'E-17.status.sent')}</StatusChip></Td></tr>
            {rate ? <tr><Th scope="row">{t('E-17.rate')}</Th><Td><MoneyAmount amountMinor={rate.amountMinor} currency={rate.currency as 'USD'} per={rate.unit} /></Td></tr> : null}
            {noticeDays !== null ? <tr><Th scope="row">{t('E-17.notice')}</Th><Td>{t('E-17.noticeDays', { days: noticeDays })}</Td></tr> : null}
            {o.expiresAt && open ? <tr><Th scope="row">{t('E-17.expires')}</Th><Td>{o.expiresAt.slice(0, 10)}</Td></tr> : null}
          </tbody>
        </Table>
      </Card>

      {o.paysLess ? (
        <Card title={t('E-17.paysLess.title')}>
          <p>{t('E-17.paysLess.body')}</p>
        </Card>
      ) : null}

      {o.reasons.length > 0 ? (
        <Card title={t('E-17.reasons.title')}>
          <ul>
            {o.reasons.map((reason, i) => (
              <li key={`${reason.code}-${i}`}>{tDynamic(`component.staffing.reason.${reason.code}`, 'component.staffing.reason.generic')}</li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card title={t('E-17.documents.title')}>
        {o.documents.length === 0 ? (
          <p>{t('E-17.doc.unsigned')}</p>
        ) : (
          <ul>
            {o.documents.map((d) => (
              <li key={d.kind}>
                {d.versionRef} · {t('E-17.doc.pages', { pages: d.pages })} ·{' '}
                <StatusChip tone={d.signed ? 'standing' : 'review'}>{d.signed ? t('E-17.doc.signed') : t('E-17.doc.unsigned')}</StatusChip>
                {d.countersigned ? <> · {t('E-17.doc.countersigned')}</> : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {open ? (
        <Card title={title}>
          <div className="pa-row-gap">
            <Button href={`/offers/${offerId}/sign`} variant="primary">{t('E-17.accept')}</Button>{' '}
            <Button href="/home" variant="tertiary">{t('E-17.decline')}</Button>
          </div>
          <p>{t('E-17.declineNote')}</p>
        </Card>
      ) : null}
    </AppSurfaceShell>
  );
}
