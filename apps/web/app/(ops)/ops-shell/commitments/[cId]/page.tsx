import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { GetCommitmentDetail } from '@pantheons/contracts/ops';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { hasKey, t } from '../../../_lib/messages';

/**
 * A-27 Commitment detail, `/commitments/[cId]` (25 §3.9). The full record for one commitment: its policy versions,
 * the immutable-after-approval parameters, the enforcement controls with their last probe outcome in each
 * environment, the Ops/Legal/Finance sign-offs, the status history, and the public copy claims. The claimability
 * gate lists every condition and whether it passes, so staff can see exactly what is left before it can be announced.
 */
export const pageId = 'A-27';
export const dynamic = 'force-dynamic';

const CODE = /^C([1-9]|1[0-9]|2[0-2])$/;
const CLAIM_TONE = { not_claimable: 'neutral', claimable: 'notice', claimed: 'standing', revoked: 'restricted' } as const;

export const metadata: Metadata = { title: t('A-27.header.title') };

export default async function Page({ params }: { params: Promise<{ cId: string }> }) {
  const { cId } = await params;
  if (!CODE.test(cId)) notFound();
  const path = `/commitments/${cId}`;
  const { actor, view } = await requireActor(path);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);

  const result = await runQuery(GetCommitmentDetail, actor, { code: cId as `C${number}` });
  const detail = result.ok ? result.value : null;
  if (!detail) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/commitments">
        <PageHeader title={cId} breadcrumbs={[{ href: '/commitments', label: t('A-27.detail.back') }]} linkAs={Link} />
        <EmptyState title={t('A-27.notFound')} />
      </OpsSurfaceShell>
    );
  }

  const { row } = detail;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const name = hasKey(row.nameKey) ? t(row.nameKey) : cId;
  const valueOf = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v));

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/commitments">
      <PageHeader
        title={`${cId} · ${name}`}
        lede={`${t('A-27.detail.phase')}: ${row.phase} · ${t('A-27.detail.owner')}: ${row.hasOwner ? row.ownerFunction : t('A-27.table.noOwner')}`}
        breadcrumbs={[{ href: '/commitments', label: t('A-27.detail.back') }]}
        linkAs={Link}
        action={<StatusChip tone={CLAIM_TONE[row.claimability]}>{t(`A-27.status.${row.claimability}`)}</StatusChip>}
      />
      <p>{t('A-27.note.liveOnlyWhenClaimed')}</p>

      {/* Claimability gate: every condition, whether it passes, and the detail. */}
      <Card title={t('A-27.detail.gate.title')} headingLevel={2}>
        <ul>
          {detail.gate.map((g) => (
            <li key={g.condition}>
              <StatusChip tone={g.passes ? 'standing' : 'notice'}>
                {g.passes ? t('A-27.detail.gate.pass') : t('A-27.detail.gate.fail')}
              </StatusChip>{' '}
              {g.condition}
              {g.detail ? ` — ${g.detail}` : ''}
            </li>
          ))}
        </ul>
      </Card>

      {/* Policy versions. */}
      <Card title={t('A-27.detail.versions.title')} headingLevel={2}>
        {detail.versions.length === 0 ? (
          <EmptyState title={t('A-27.detail.versions.title')} />
        ) : (
          <Table caption={t('A-27.detail.versions.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-27.table.version', { n: '' }).trim()}</Th>
                <Th>{t('A-27.table.status')}</Th>
                <Th>{t('A-27.detail.effectiveFrom')}</Th>
              </tr>
            </thead>
            <tbody>
              {detail.versions.map((v) => (
                <tr key={v.id}>
                  <Td>{t('A-27.table.version', { n: v.versionNo })}</Td>
                  <Td>{v.status}</Td>
                  <Td>{v.effectiveAt ? when(v.effectiveAt) : '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Parameters (immutable after approval; an override can only strengthen, never weaken). */}
      <Card title={t('A-27.detail.parameters.title')} headingLevel={2}>
        {detail.parameters.length === 0 ? (
          <EmptyState title={t('A-27.detail.parameters.title')} />
        ) : (
          <Table caption={t('A-27.detail.parameters.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-27.detail.parameters.key')}</Th>
                <Th>{t('A-27.detail.parameters.value')}</Th>
                <Th>{t('A-27.table.status')}</Th>
                <Th>{t('A-27.detail.effectiveFrom')}</Th>
              </tr>
            </thead>
            <tbody>
              {detail.parameters.map((p) => (
                <tr key={p.id}>
                  <Td>
                    {p.paramKey} · {t('A-27.table.version', { n: p.versionNo })}
                  </Td>
                  <Td>
                    {valueOf(p.value)}
                    {p.isWeakening ? <StatusChip tone="restricted">{t('A-27.detail.parameters.weakening')}</StatusChip> : null}
                  </Td>
                  <Td>{p.status}</Td>
                  <Td>{when(p.effectiveFrom)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Enforcement controls and the last probe outcome in each environment. */}
      <Card title={t('A-27.detail.controls.title')} headingLevel={2}>
        {detail.controls.length === 0 ? (
          <EmptyState title={t('A-27.detail.controls.title')} />
        ) : (
          <Table caption={t('A-27.detail.controls.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-27.detail.controls.control')}</Th>
                <Th>{t('A-27.detail.controls.module')}</Th>
                <Th>{t('A-27.detail.controls.probe')}</Th>
                <Th>{t('A-27.detail.controls.latest')}</Th>
              </tr>
            </thead>
            <tbody>
              {detail.controls.map((c) => (
                <tr key={c.id}>
                  <Td>
                    {c.controlKey}
                    {c.isRequiredForClaim ? ` · ${t('A-27.detail.controls.required')}` : ''}
                  </Td>
                  <Td>{c.enforcingModule}</Td>
                  <Td>{c.probeKind}</Td>
                  <Td>
                    {c.latest.length === 0
                      ? '—'
                      : c.latest.map((l) => (
                          <span key={l.environment}>
                            <StatusChip tone={l.outcome === 'pass' ? 'standing' : 'restricted'}>
                              {l.environment}: {l.outcome}
                            </StatusChip>{' '}
                            {when(l.runAt)}
                          </span>
                        ))}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Sign-offs: Ops, Legal, Finance. A withdrawn or stale sign-off is not valid. */}
      <Card title={t('A-27.detail.signoffs.title')} headingLevel={2}>
        {detail.signoffs.length === 0 ? (
          <EmptyState title={t('A-27.detail.signoffs.title')} />
        ) : (
          <ul>
            {detail.signoffs.map((s, i) => (
              <li key={`${s.function}-${i}`}>
                {s.function} · {s.action} · {t('A-27.table.version', { n: s.versionNo })} · {when(s.recordedAt)}
                {s.valid ? '' : ` · ${t('A-27.signoff.no')}`}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Status history. */}
      <Card title={t('A-27.detail.timeline.title')} headingLevel={2}>
        {detail.statusEvents.length === 0 ? (
          <EmptyState title={t('A-27.detail.timeline.title')} />
        ) : (
          <ul>
            {detail.statusEvents.map((e, i) => (
              <li key={i}>
                {e.fromStatus} → {e.toStatus} · {e.eventKind} · {when(e.recordedAt)}
                {e.causeRef ? ` · ${e.causeRef}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Public copy claims observed in the product; the live variant renders only when Claimed. */}
      <Card title={t('A-27.detail.claims.title')} headingLevel={2}>
        {detail.claims.length === 0 ? (
          <EmptyState title={t('A-27.detail.claims.title')} />
        ) : (
          <ul>
            {detail.claims.map((c, i) => (
              <li key={`${c.copyGateKey}-${i}`}>
                {c.copyGateKey} · {c.pageIds.join(', ')} ·{' '}
                <StatusChip tone={c.isLiveVariant ? 'standing' : 'notice'}>
                  {c.isLiveVariant ? t('A-27.detail.claims.live') : t('A-27.detail.claims.prelive')}
                </StatusChip>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </OpsSurfaceShell>
  );
}
