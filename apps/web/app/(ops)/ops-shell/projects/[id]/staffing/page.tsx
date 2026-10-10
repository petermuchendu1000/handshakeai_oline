import type { Metadata } from 'next';
import { Banner, Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { GetStaffing } from '@pantheons/contracts/staffing';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t } from '@/i18n/staffing';
import { candidateEligibilityTone, offerTone, placementTone } from '../../_lib/tones';

/** A-08 Staffing: per engagement of a project — places, the latest run with ranked candidates, offers and the roster. */
export const pageId = 'A-08';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-08.header.title') };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const { actor } = await requireActor(`/projects/${projectId}/staffing`);
  const r = await runQuery(GetStaffing, actor, { projectId });
  const title = t('A-08.header.title');
  if (!r.ok) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/projects">
        <PageHeader title={title} />
        <EmptyState title={t('A-08.noAccess')} icon="lock" />
      </OpsSurfaceShell>
    );
  }
  const s = r.value;
  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/projects">
      <PageHeader title={title} lede={t('A-08.header.lede')} />
      {!s.termsAvailable ? <Banner tone="notice">{t('A-08.termsUnavailable')}</Banner> : null}
      {s.engagements.length === 0 ? (
        <EmptyState title={t('A-08.notFound')} icon="inbox" />
      ) : (
        s.engagements.map((e) => (
          <Card key={e.engagementId} title={e.title ?? t('A-08.engagement')}>
            <p className="pa-small">
              {e.places !== null ? t('A-08.places', { filled: e.placesFilled, places: e.places }) : t('A-08.placesUnknown', { filled: e.placesFilled })} · {t('A-08.openOffers', { n: e.openOffers })}
            </p>
            <h3 className="pa-h4">{t('A-08.run.title')}</h3>
            {e.run === null ? (
              <p>{t('A-08.run.none')}</p>
            ) : (
              <p>
                {t('A-08.run.evaluated', { n: e.run.evaluatedN })} · {t('A-08.run.eligible', { n: e.run.eligibleN })} · {t('A-08.run.placesOpen', { n: e.run.placesOpen })}
              </p>
            )}

            <h3 className="pa-h4">{t('A-08.candidates.title')}</h3>
            {e.candidates.length === 0 ? (
              <p>{t('A-08.candidates.none')}</p>
            ) : (
              <Table caption={t('A-08.candidates.title')} captionHidden>
                <thead>
                  <tr><Th numeric>{t('A-08.col.rank')}</Th><Th>{t('A-08.col.pseudonym')}</Th><Th>{t('A-08.col.eligibility')}</Th><Th>{t('A-08.col.status')}</Th><Th numeric>{t('A-08.col.waiting')}</Th></tr>
                </thead>
                <tbody>
                  {e.candidates.map((c) => (
                    <tr key={c.matchCandidateId}>
                      <Td numeric>{c.rankPosition ?? '—'}</Td>
                      <Td>{c.pseudonym ?? t('A-08.anon')}</Td>
                      <Td><StatusChip tone={candidateEligibilityTone(c.eligibility)}>{c.eligibility}</StatusChip></Td>
                      <Td>{c.status}</Td>
                      <Td numeric>{c.daysWaiting}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}

            <h3 className="pa-h4">{t('A-08.offers.title')}</h3>
            {e.offers.length === 0 ? (
              <p>{t('A-08.offers.none')}</p>
            ) : (
              <Table caption={t('A-08.offers.title')} captionHidden>
                <thead><tr><Th>{t('A-08.col.ref')}</Th><Th>{t('A-08.col.pseudonym')}</Th><Th>{t('A-08.col.status')}</Th></tr></thead>
                <tbody>
                  {e.offers.map((o) => (
                    <tr key={o.offerId}><Td><span className="pa-mono">{o.ref}</span></Td><Td>{o.pseudonym ?? t('A-08.anon')}</Td><Td><StatusChip tone={offerTone(o.status)}>{o.status}</StatusChip></Td></tr>
                  ))}
                </tbody>
              </Table>
            )}

            <h3 className="pa-h4">{t('A-08.roster.title')}</h3>
            {e.placements.length === 0 ? (
              <p>{t('A-08.roster.none')}</p>
            ) : (
              <Table caption={t('A-08.roster.title')} captionHidden>
                <thead><tr><Th>{t('A-08.col.pseudonym')}</Th><Th>{t('A-08.col.status')}</Th><Th>{t('A-08.col.rate')}</Th><Th>{t('A-08.col.start')}</Th></tr></thead>
                <tbody>
                  {e.placements.map((p) => (
                    <tr key={p.placementId}>
                      <Td>{p.pseudonym ?? t('A-08.anon')}</Td>
                      <Td><StatusChip tone={placementTone(p.status)}>{p.status}</StatusChip></Td>
                      <Td><MoneyAmount amountMinor={p.lockedRate.amountMinor} currency={p.lockedRate.currency as 'USD'} per={p.rateUnit} /></Td>
                      <Td>{p.startOn}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        ))
      )}
    </OpsSurfaceShell>
  );
}
