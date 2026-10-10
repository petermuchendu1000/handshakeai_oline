import type { Metadata } from 'next';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { GetTenantSecurity } from '@pantheons/contracts/platform';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { t, tDynamic } from '../../../_platform/messages';

/**
 * L-20 Security overview, `/security` (26 §4.13, §5.2 `GetTenantSecurity`; C16).
 *
 * Where this tenant's data is held, whether an open incident affects it, what we keep and for how long, and
 * every deletion receipt. Honest status is the whole point (D-14): an attestation we do not have renders as
 * "not recorded yet", never as silence, and the breach-notice window is stated only when 25 has approved its
 * commitment parameter — otherwise the page says we have not published it. The deletion-certificate list that
 * module 21 owns lives at `/security/deletion-certificates` and is linked, not duplicated.
 */
export const pageId = 'L-20';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-20.header.title'), description: t('L-20.header.lede') };

export default async function Page() {
  const path = '/security';
  const { actor } = await requireActor(path);
  const result = await runQuery(GetTenantSecurity, actor, {});
  const title = t('L-20.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/security">
        <PageHeader title={title} />
        <EmptyState title={t('L-20.unavailable')} icon="info" headingLevel={2} />
      </LabSurfaceShell>
    );
  }

  const v = result.value;
  const incidentState = v.profile?.incidentState ?? 'none';

  return (
    <LabSurfaceShell title={title} currentHref="/security">
      <div data-page-id={pageId}>
        <PageHeader title={title} lede={t('L-20.header.lede')} />

        <Card title={t('L-20.region.title')} headingLevel={2}>
          {v.profile === null ? (
            <EmptyState title={t('L-20.region.noProfile')} icon="info" headingLevel={3} />
          ) : (
            <dl className="pa-facts">
              <dt>{t('L-20.region.data')}</dt>
              <dd>{v.profile.dataRegion}</dd>
              <dt>{t('L-20.region.storage')}</dt>
              <dd>{v.profile.storageRegion}</dd>
              <dt>{t('L-20.region.lastReview')}</dt>
              <dd>{v.profile.lastSecurityReviewOn ?? t('L-20.region.lastReviewUnset')}</dd>
            </dl>
          )}
        </Card>

        <Card title={t('L-20.incidents.title')} headingLevel={2}>
          {/* "No incidents affecting your data" is said only when no open incident lists this tenant
              (26 §4.13 item 3); "investigating" is the honest middle state. */}
          <StatusChip tone={incidentState === 'affected' ? 'restricted' : incidentState === 'investigating' ? 'notice' : 'standing'}>
            {t(incidentState === 'affected' ? 'L-20.incidents.affected' : incidentState === 'investigating' ? 'L-20.incidents.investigating' : 'L-20.incidents.none')}
          </StatusChip>
          {v.openIncidentCount > 0 ? <p className="pa-meta">{t('L-20.incidents.open', { count: v.openIncidentCount })}</p> : null}
          <p>
            <a href="/status" className="pa-link pa-link--arrow">
              {t('L-20.incidents.link')}
            </a>
          </p>
        </Card>

        <Card title={t('L-20.findings.title')} headingLevel={2}>
          <p>{(v.profile?.openFindingsCount ?? 0) > 0 ? t('L-20.findings.count', { count: v.profile?.openFindingsCount ?? 0 }) : t('L-20.findings.none')}</p>
        </Card>

        <Card title={t('L-20.assessments.title')} headingLevel={2}>
          {v.assessments.length === 0 ? (
            <EmptyState title={t('L-20.assessments.none')} icon="info" headingLevel={3} />
          ) : (
            <div className="pa-scroll">
              <Table caption={t('L-20.assessments.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-20.assessments.col.kind')}</Th>
                    <Th>{t('L-20.assessments.col.performedOn')}</Th>
                    <Th>{t('L-20.assessments.col.performedBy')}</Th>
                    <Th>{t('L-20.assessments.col.status')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {v.assessments.map((a) => (
                    <tr key={a.assessmentId}>
                      <Td>{tDynamic(`L-20.assessments.kind.${a.kind}`, 'L-20.assessments.col.kind')}</Td>
                      <Td>{a.performedOn}</Td>
                      <Td>{a.performedBy}</Td>
                      <Td>{tDynamic(`L-20.assessments.status.${a.status}`, 'L-20.assessments.col.status')}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('L-20.retention.title')} headingLevel={2}>
          {v.retentionPolicies.length === 0 ? (
            <EmptyState title={t('L-20.retention.none')} icon="info" headingLevel={3} />
          ) : (
            <div className="pa-scroll">
              <Table caption={t('L-20.retention.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-20.retention.col.category')}</Th>
                    <Th>{t('L-20.retention.col.retain')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {v.retentionPolicies.map((p) => (
                    <tr key={p.categoryCode}>
                      <Td>{p.practitionerLabel}</Td>
                      <Td>
                        {p.retainDays === null ? t('L-20.retention.indefinite') : t('L-20.retention.days', { days: p.retainDays })}
                        {/* A provisional period is marked as provisional, never presented as settled (D-08). */}
                        {p.isProvisional ? <> · {t('L-20.retention.provisional')}</> : null}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('L-20.receipts.title')} headingLevel={2}>
          <p className="pa-meta">{t('L-20.receipts.lede')}</p>
          {v.deletionReceipts.length === 0 ? (
            <EmptyState title={t('L-20.receipts.none')} icon="info" headingLevel={3} />
          ) : (
            <div className="pa-scroll">
              <Table caption={t('L-20.receipts.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-20.receipts.col.ref')}</Th>
                    <Th>{t('L-20.receipts.col.kind')}</Th>
                    <Th>{t('L-20.receipts.col.rows')}</Th>
                    <Th>{t('L-20.receipts.col.objects')}</Th>
                    <Th>{t('L-20.receipts.col.when')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {v.deletionReceipts.map((r) => (
                    <tr key={r.receiptId}>
                      <Td>
                        <code className="pa-mono">{r.ref}</code>
                      </Td>
                      <Td>{r.status === 'held' ? t('L-20.receipts.held') : r.kind}</Td>
                      <Td>{r.rowCount}</Td>
                      <Td>{r.objectCount}</Td>
                      <Td>
                        <time dateTime={r.recordedAt}>{when(r.recordedAt)}</time>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
          <p>
            <a href="/security/deletion-certificates" className="pa-link pa-link--arrow">
              {t('L-20.receipts.title')}
            </a>
          </p>
        </Card>

        <Card title={t('L-20.keys.title')} headingLevel={2}>
          <p className="pa-meta">{t('L-20.keys.lede')}</p>
          {v.signingKeys.length === 0 ? (
            <EmptyState title={t('L-20.keys.none')} icon="info" headingLevel={3} />
          ) : (
            <div className="pa-scroll">
              <Table caption={t('L-20.keys.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-20.keys.col.ref')}</Th>
                    <Th>{t('L-20.keys.col.purpose')}</Th>
                    <Th>{t('L-20.keys.col.status')}</Th>
                    <Th>{t('L-20.keys.col.activated')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {v.signingKeys.map((k) => (
                    <tr key={k.keyRef}>
                      <Td>
                        <code className="pa-mono">{k.keyRef}</code>
                      </Td>
                      <Td>{k.purpose}</Td>
                      <Td>{k.status}</Td>
                      <Td>{k.activatedAt === null ? '—' : <time dateTime={k.activatedAt}>{when(k.activatedAt)}</time>}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('L-20.breach.title')} headingLevel={2}>
          {/* The window is a commitment parameter owned by 25 (C16, D-84). Until it is approved we say we have
              not published it — we never state a window we have not committed to. */}
          <p>{v.labBreachNoticeHours === null ? t('L-20.breach.notSet') : t('L-20.breach.window', { hours: v.labBreachNoticeHours })}</p>
        </Card>

        <p className="pa-meta">{t('S-12.asOf', { time: when(v.asOf) })}</p>
        <p>
          <a href="/security/access-log" className="pa-link pa-link--arrow">
            {t('L-20.accessLog.link')}
          </a>
        </p>
      </div>
    </LabSurfaceShell>
  );
}
