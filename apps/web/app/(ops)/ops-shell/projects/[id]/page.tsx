import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Banner, Button, Card, EmptyState, Heading, PageHeader, StatusChip, TabNav, Table, Td, Th, formatCount, formatDate } from '@pantheons/ui';
import { GetControlRoom } from '@pantheons/contracts/labs';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t, tDynamic } from '../../../../(labs)/labs-shell/_labs/messages';
import { DeliveriesSection } from '../../../../_delivery/DeliveriesSection';
import { t as tDelivery } from '../../../../_delivery/messages';
import { Figure, Figures, Money, Outcome, PhaseTrack, Status, Unavailable, phaseLabel, type Search } from '../../../../(labs)/labs-shell/_labs/parts';

/**
 * A-07 Project control room, `/projects/:id` (ops) (13 §5.2 `labs.GetControlRoom`). The obligations timeline puts
 * what we owe practitioners (grace dates, notice deadlines, pay runs) on the same plane as what we owe the client
 * (batches, SOW milestones). Tabs are URL-driven, so every view deep-links and works with JavaScript off.
 */
export const pageId = 'A-07';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-07.header.title') };

const TABS = ['overview', 'sows', 'engagements', 'pay', 'deliveries'] as const;
type Tab = (typeof TABS)[number];

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/projects/${id}`;
  const { actor, view } = await requireActor(path);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);

  const requested = typeof sp['tab'] === 'string' ? sp['tab'] : 'overview';
  const tab: Tab = (TABS as readonly string[]).includes(requested) ? (requested as Tab) : 'overview';
  const result = await runQuery(GetControlRoom, actor, { projectId: id });
  const title = t('A-07.header.title');

  if (!result.ok) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/projects">
        <PageHeader title={title} />
        <Unavailable
          title={t('A-07.unavailable.title')}
          primary={<Button href="/projects">{t('A-06.header.title')}</Button>}
          secondary={<Link href={path}>{t('component.unavailable.retry')}</Link>}
        />
      </OpsSurfaceShell>
    );
  }

  const room = result.value;
  const practitionerLane = room.obligations.filter((o) => o.lane === 'practitioner');
  const clientLane = room.obligations.filter((o) => o.lane === 'client');

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/projects">
      <PageHeader
        title={room.project.codeName}
        eyebrow={`${phaseLabel(room.project.phase)} · ${tDynamic(`component.sector.${room.project.sectorLabel}`, 'component.sector.other')}`}
        lede={t('A-07.header.deck')}
        breadcrumbs={[{ label: t('A-06.header.title'), href: '/projects' }, { label: room.project.codeName }]}
        action={<Button href={`${path}/standards`} variant="secondary">{t('A-09.header.title')}</Button>}
      />
      <Outcome sp={sp} />

      {room.project.isPaused ? (
        <Banner tone="notice" title={t('A-07.paused.title')}>
          {t('A-07.paused.body', { date: room.project.pauseDecideByAt ? formatDate(room.project.pauseDecideByAt) : t('A-07.paused.noDate') })}
        </Banner>
      ) : null}

      <TabNav
        label={title}
        items={TABS.map((v) => ({
          href: `${path}?tab=${v}`,
          label: v === 'deliveries' ? tDelivery('A-07.deliveries.title') : tDynamic(`A-07.tabs.${v}`, 'A-07.tabs.overview'),
          current: v === tab,
        }))}
      />

      {tab === 'overview' ? (
        <>
          <Card title={t('A-07.phase.title')} headingLevel={2}>
            <PhaseTrack current={room.project.phase} label={t('A-07.phase.title')} />
            <p className="pa-labs-meta">{t('A-07.phase.entered', { date: formatDate(room.project.phaseEnteredAt) })}</p>
          </Card>

          <Figures four>
            <Figure label={t('A-07.tiles.engagements')} value={formatCount(room.engagements.length)} meta={t('A-07.tiles.engagementsMeta')} />
            <Figure label={t('A-07.tiles.notices')} value={formatCount(room.engagements.reduce((n, e) => n + e.noticeCount, 0))} meta={t('A-07.tiles.noticesMeta')} />
            <Figure label={t('A-07.tiles.unbilled')} value={formatCount(room.unbilledUsage)} meta={t('A-07.tiles.unbilledMeta')} />
            <Figure label={t('A-07.tiles.workflow')} value={room.workflowVersionLabel} meta={t('A-07.tiles.workflowMeta')} />
          </Figures>

          <div className="pa-labs-layout pa-labs-layout--rail">
            <Card title={t('A-07.obligations.practitioner')} headingLevel={2}>
              {practitionerLane.length === 0 ? (
                <EmptyState title={t('A-07.obligations.emptyPractitioner')} icon="check" />
              ) : (
                <ul className="pa-labs-timeline" aria-label={t('A-07.obligations.practitioner')}>
                  {practitionerLane.map((o, i) => (
                    <li key={`${o.at}-${i}`} className="pa-labs-timeline__item">
                      <time dateTime={o.at}>{formatDate(o.at)}</time> · {tDynamic(`component.obligation.${o.kind}`, 'component.obligation.other')}
                      <p className="pa-labs-meta">{o.label}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title={t('A-07.obligations.client')} headingLevel={2}>
              {clientLane.length === 0 ? (
                <EmptyState title={t('A-07.obligations.emptyClient')} icon="check" />
              ) : (
                <ul className="pa-labs-timeline" aria-label={t('A-07.obligations.client')}>
                  {clientLane.map((o, i) => (
                    <li key={`${o.at}-${i}`} className="pa-labs-timeline__item">
                      <time dateTime={o.at}>{formatDate(o.at)}</time> · {tDynamic(`component.obligation.${o.kind}`, 'component.obligation.other')}
                      <p className="pa-labs-meta">{o.label}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {room.scope !== null ? (
            <Card title={t('A-07.scope.title')} headingLevel={2}>
              <p>
                <Status value={room.scope.status} />{' '}
                {room.scope.submittedAt ? t('A-07.scope.submitted', { date: formatDate(room.scope.submittedAt) }) : t('A-07.scope.notSubmitted')}
              </p>
            </Card>
          ) : null}
        </>
      ) : null}

      {tab === 'sows' ? (
        <Card title={t('A-07.tabs.sows')} headingLevel={2}>
          {room.sows.length === 0 ? (
            <EmptyState title={t('A-07.sows.empty')} next={t('A-07.sows.emptyNext')} icon="brief" />
          ) : (
            room.sows.map((s) => (
              <div key={s.sowId}>
                <Heading level={3}>{tDynamic(`component.sowKind.${s.kind}`, 'component.sowKind.other')}</Heading>
                <p>
                  <Status value={s.status} />
                </p>
                <Table caption={t('A-07.sows.versions')} captionHidden density="compact">
                  <thead>
                    <tr>
                      <Th>{t('L-03.versions.number')}</Th>
                      <Th>{t('L-03.versions.status')}</Th>
                      <Th>{t('A-07.sows.signatures')}</Th>
                      <Th>{t('A-07.sows.pdf')}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.versions.map((v) => (
                      <tr key={v.sowVersionId}>
                        <Td>{v.versionNo}</Td>
                        <Td>
                          <Status value={v.status} />
                        </Td>
                        <Td>{v.signatures}</Td>
                        <Td>{v.pdfAvailable ? t('A-07.sows.pdfReady') : t('A-07.sows.pdfPending')}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            ))
          )}
        </Card>
      ) : null}

      {tab === 'engagements' ? (
        <Card title={t('A-07.tabs.engagements')} headingLevel={2}>
          {room.engagements.length === 0 ? (
            <EmptyState title={t('A-07.engagements.empty')} next={t('A-07.engagements.emptyNext')} icon="engagement" />
          ) : (
            <Table caption={t('A-07.tabs.engagements')} captionHidden density="compact">
              <thead>
                <tr>
                  <Th>{t('L-04.engagements.name')}</Th>
                  <Th>{t('L-04.engagements.status')}</Th>
                  <Th>{t('L-04.engagements.rate')}</Th>
                  <Th>{t('L-04.engagements.notice')}</Th>
                  <Th>{t('A-07.engagements.listing')}</Th>
                  <Th>{t('A-07.engagements.notices')}</Th>
                </tr>
              </thead>
              <tbody>
                {room.engagements.map((e) => (
                  <tr key={e.engagementId}>
                    <Td>{e.title}</Td>
                    <Td>
                      <Status value={e.status} />
                    </Td>
                    <Td>
                      <Money minor={e.rateMinor} currency={e.currency} />{' '}
                      <span className="pa-labs-meta">{tDynamic(`component.rateUnit.${e.rateUnit}`, 'component.rateUnit.other')}</span>
                    </Td>
                    <Td>{t('L-04.engagements.noticeDays', { days: e.noticeDays })}</Td>
                    <Td>{e.listingStatus ? <Status value={e.listingStatus} /> : '—'}</Td>
                    <Td>{e.noticeCount}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <p className="pa-labs-meta">{t('A-07.engagements.note')}</p>
        </Card>
      ) : null}

      {tab === 'pay' ? (
        <Card title={t('A-07.tabs.pay')} headingLevel={2}>
          {room.invoices.length === 0 ? (
            <EmptyState title={t('A-07.pay.empty')} next={t('A-07.pay.emptyNext')} icon="pay" />
          ) : (
            <Table caption={t('A-07.tabs.pay')} captionHidden density="compact">
              <thead>
                <tr>
                  <Th>{t('L-22.invoices.number')}</Th>
                  <Th>{t('L-22.invoices.kind')}</Th>
                  <Th>{t('L-22.invoices.total')}</Th>
                  <Th>{t('L-22.invoices.status')}</Th>
                  <Th>{t('L-22.invoices.due')}</Th>
                </tr>
              </thead>
              <tbody>
                {room.invoices.map((inv) => (
                  <tr key={inv.invoiceId}>
                    <Td>{inv.invoiceNumber ?? t('L-22.invoices.draftNumber')}</Td>
                    <Td>{tDynamic(`component.invoiceKind.${inv.kind}`, 'component.invoiceKind.other')}</Td>
                    <Td>
                      <Money minor={inv.totalMinor} currency={inv.currency} />
                    </Td>
                    <Td>
                      <Status value={inv.status} />
                    </Td>
                    <Td>{inv.dueOn ? formatDate(inv.dueOn) : '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <p className="pa-labs-meta">
            {t('A-07.pay.unbilled', { count: room.unbilledUsage })}{' '}
            {room.unbilledUsage > 0 ? <StatusChip tone="review">{t('A-07.pay.unbilledChip')}</StatusChip> : null}
          </p>
        </Card>
      ) : null}

      {/* Deliveries (module 21): the only section of A-07 module 21 owns; the shell above is module 13's. */}
      {tab === 'deliveries' ? <DeliveriesSection actor={actor} projectId={id} /> : null}
    </OpsSurfaceShell>
  );
}
