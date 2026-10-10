import type { Metadata } from 'next';
import { GetWebhookCatalogue, ListWebhookDeliveries, ListWebhookEndpoints } from '@pantheons/contracts/comms';
import { Banner, Button, Card, EmptyState, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference, runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import '../../../../(app)/app-shell/_comms/comms.css';
import { dateTime } from '../../../../(app)/app-shell/_comms/format';
import { errorText, t, tDynamic } from '../../../../(app)/app-shell/_comms/messages';
import { AddEndpoint, RotateSecret, type AddEndpointLabels } from './AddEndpoint';
import { disableEndpointAction, enableEndpointAction, replayDeliveryAction, revokeEndpointAction, verifyEndpointAction } from './_actions';

/**
 * L-17 webhooks section, `/settings/api` on the labs host (22 §3.5, §4.6; 22 owns only this section of L-17 —
 * API keys are 10's and are not built here, so the page says so rather than showing an empty keys table).
 *
 * Endpoints with their status and failure streak, the event catalogue with its signature scheme and API version,
 * and the recent deliveries with the response code each attempt got — including the failures, with "Replay" where
 * a replay is still allowed. Nothing is smoothed over: an endpoint we disabled says why.
 */
export const pageId = 'L-17';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-17.header.title') };

const NOTICES: Readonly<Record<string, string>> = {
  verified: 'L-17.notice.verified',
  disabled: 'L-17.notice.disabled',
  enabled: 'L-17.notice.enabled',
  revoked: 'L-17.notice.revoked',
  replayed: 'L-17.notice.replayed',
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor('/settings/api');
  const labOrgId = actor.labOrgId;
  const sp = await searchParams;
  const notice = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  const errorCode = typeof sp['error'] === 'string' ? sp['error'] : null;
  const errorRef = typeof sp['eref'] === 'string' ? sp['eref'] : null;

  const [endpointsResult, deliveriesResult, catalogueResult] = await Promise.all([
    labOrgId === undefined ? null : runQuery(ListWebhookEndpoints, actor, { labOrgId }),
    labOrgId === undefined ? null : runQuery(ListWebhookDeliveries, actor, { labOrgId, limit: 25 }),
    runQuery(GetWebhookCatalogue, actor, {}),
  ]);
  const endpoints = endpointsResult !== null && endpointsResult.ok ? endpointsResult.value : [];
  const deliveries = deliveriesResult !== null && deliveriesResult.ok ? deliveriesResult.value : [];
  const catalogue = catalogueResult.ok ? catalogueResult.value : null;
  const loadRef = endpointsResult === null || endpointsResult.ok ? null : await errorReference(endpointsResult.error, actor.correlationId, 'L-17');
  const title = t('L-17.header.title');
  const noticeKey = notice !== null ? NOTICES[notice] : undefined;

  const eventLabels: Record<string, string> = {};
  for (const event of catalogue?.events ?? []) eventLabels[event.eventType] = event.eventType;

  const labels: AddEndpointLabels = {
    title: t('L-17.add'),
    intro: t('L-17.intro.body'),
    url: t('L-17.url'),
    description: t('L-17.description'),
    events: t('L-17.events'),
    eventLabels,
    submit: t('L-17.add'),
    secret: t('L-17.secret'),
    secretShownOnce: t('L-17.secretShownOnce'),
    verifyFailed: t('L-17.verifyFailed'),
    error: t('L-17.addFailed'),
    rotate: t('L-17.rotate'),
  };

  return (
    <LabSurfaceShell title={title} currentHref="/settings/members">
      <PageHeader title={title} lede={t('L-17.intro.body')} />

      {noticeKey !== undefined ? <Banner tone="standing">{tDynamic(noticeKey, 'L-17.notice.verified')}</Banner> : null}
      {errorCode !== null ? <Banner tone="restricted">{errorText(errorCode, errorRef)}</Banner> : null}
      {endpointsResult !== null && !endpointsResult.ok ? <Banner tone="notice">{errorText(endpointsResult.error.code, loadRef)}</Banner> : null}

      <Card title={t('L-17.endpoints')} headingLevel={2}>
        {endpoints.length === 0 ? (
          <EmptyState title={t('L-17.endpoints.empty')}>{t('L-17.intro.body')}</EmptyState>
        ) : (
          <Table caption={t('L-17.endpoints')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('L-17.url')}</Th>
                <Th>{t('L-17.events')}</Th>
                <Th>{t('L-17.delivery.status')}</Th>
                <Th>{t('L-17.lastDelivery')}</Th>
                <Th>{t('L-17.actions')}</Th>
              </tr>
            </thead>
            <tbody>
              {endpoints.map((endpoint) => (
                <tr key={endpoint.id}>
                  <Td>{endpoint.url}</Td>
                  <Td>{endpoint.eventTypes.join(', ')}</Td>
                  <Td>
                    <StatusChip tone={endpoint.status === 'active' ? 'standing' : endpoint.status === 'disabled' ? 'notice' : 'neutral'}>
                      {tDynamic(`L-17.status.${endpoint.status}`, 'L-17.status.pending_verification')}
                    </StatusChip>
                    {endpoint.disabledReason !== null ? <p>{tDynamic(`L-17.disabledReason.${endpoint.disabledReason}`, 'L-17.disabledReason.lab_request')}</p> : null}
                    {endpoint.failureStreak > 0 ? <p>{t('L-17.failureStreak', { count: endpoint.failureStreak })}</p> : null}
                  </Td>
                  <Td>
                    {endpoint.lastDeliveryAt !== null ? dateTime(endpoint.lastDeliveryAt, actor.timeZone) : '—'}
                    {endpoint.lastStatusCode !== null ? ` · ${endpoint.lastStatusCode}` : ''}
                  </Td>
                  <Td>
                    {endpoint.status === 'pending_verification' ? (
                      <form action={verifyEndpointAction}>
                        <input type="hidden" name="endpointId" value={endpoint.id} />
                        <Button type="submit" variant="tertiary" size="sm">
                          {t('L-17.verify')}
                        </Button>
                      </form>
                    ) : null}
                    {endpoint.status === 'active' ? (
                      <form action={disableEndpointAction}>
                        <input type="hidden" name="endpointId" value={endpoint.id} />
                        <Button type="submit" variant="tertiary" size="sm">
                          {t('L-17.disable')}
                        </Button>
                      </form>
                    ) : null}
                    {endpoint.status === 'disabled' ? (
                      <form action={enableEndpointAction}>
                        <input type="hidden" name="endpointId" value={endpoint.id} />
                        <Button type="submit" variant="tertiary" size="sm">
                          {t('L-17.enable')}
                        </Button>
                      </form>
                    ) : null}
                    {endpoint.status !== 'revoked' ? (
                      <>
                        <RotateSecret endpointId={endpoint.id} labels={labels} />
                        <form action={revokeEndpointAction}>
                          <input type="hidden" name="endpointId" value={endpoint.id} />
                          <Button type="submit" variant="tertiary" size="sm">
                            {t('L-17.revoke')}
                          </Button>
                        </form>
                      </>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <AddEndpoint labels={labels} eventTypes={(catalogue?.events ?? []).map((e) => e.eventType).filter((e) => e !== 'ping')} />

      <Card title={t('L-17.deliveries')} headingLevel={2}>
        {deliveries.length === 0 ? (
          <EmptyState title={t('L-17.deliveries.empty')} />
        ) : (
          <Table caption={t('L-17.deliveries')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('L-17.delivery.event')}</Th>
                <Th>{t('L-17.url')}</Th>
                <Th>{t('L-17.delivery.status')}</Th>
                <Th>{t('L-17.delivery.attempts')}</Th>
                <Th>{t('L-17.delivery.when')}</Th>
                <Th>{t('L-17.actions')}</Th>
              </tr>
            </thead>
            <tbody>
              {deliveries.map((delivery) => (
                <tr key={delivery.id}>
                  <Td>{delivery.eventType}</Td>
                  <Td>{delivery.endpointUrl}</Td>
                  <Td>
                    <StatusChip tone={delivery.status === 'delivered' ? 'standing' : delivery.status === 'failed' ? 'review' : 'neutral'}>
                      {tDynamic(`L-17.delivery.state.${delivery.status}`, 'L-17.delivery.status')}
                    </StatusChip>
                    {delivery.lastStatusCode !== null ? ` · ${delivery.lastStatusCode}` : ''}
                    {delivery.lastErrorClass !== null ? <p>{delivery.lastErrorClass}</p> : null}
                  </Td>
                  <Td numeric>{delivery.attemptCount}</Td>
                  <Td>{dateTime(delivery.createdAt, actor.timeZone)}</Td>
                  <Td>
                    {delivery.replayable ? (
                      <form action={replayDeliveryAction}>
                        <input type="hidden" name="deliveryId" value={delivery.id} />
                        <Button type="submit" variant="tertiary" size="sm">
                          {t('L-17.delivery.replay')}
                        </Button>
                      </form>
                    ) : (
                      '—'
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* The catalogue: what we send, how it is signed, which version. */}
      <Card title={t('L-17.catalogue')} headingLevel={2}>
        {catalogue === null ? (
          <EmptyState title={t('L-17.catalogue.empty')} />
        ) : (
          <>
            <p>{t('L-17.catalogue.scheme', { scheme: catalogue.signatureScheme, version: catalogue.apiVersion })}</p>
            <Table caption={t('L-17.catalogue')} captionHidden density="compact">
              <thead>
                <tr>
                  <Th>{t('L-17.delivery.event')}</Th>
                  <Th>{t('L-17.catalogue.fields')}</Th>
                </tr>
              </thead>
              <tbody>
                {catalogue.events.map((event) => (
                  <tr key={event.eventType}>
                    <Td>{event.eventType}</Td>
                    <Td>{event.payloadFields.join(', ')}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </>
        )}
      </Card>

      {/* API keys are 10's part of L-17 and are not built here. */}
      <Card title={t('L-17.keys.title')} headingLevel={2}>
        <EmptyState title={t('L-17.keys.unavailable')} />
      </Card>
    </LabSurfaceShell>
  );
}
