import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { GetCommitmentRegister, GetSignalInputCatalogue, ListSeparationOfDutiesRules } from '@pantheons/contracts/ops';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { hasKey, t } from '../../_lib/messages';

/**
 * A-27 Commitment Register, `/commitments` (25 §3.9; playbook §3.4). The internal source of truth for every C1–C22
 * commitment: owner, policy version, enforcing controls and their last probe outcome, the three sign-offs, and the
 * claimability state. Public copy goes live only at `claimed`, which is a human announce decision; `claimable` means
 * it is ready to announce, not that the claim is live. Monitoring inputs (C9) and the separation-of-duties rules
 * are shown so staff can see what is collected and who may approve what.
 */
export const pageId = 'A-27';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-27.header.title') };

const CLAIM_TONE = { not_claimable: 'neutral', claimable: 'notice', claimed: 'standing', revoked: 'restricted' } as const;
const CLASS_KEY = { allowed: 'A-27.inputs.allowed', disclosure_required: 'A-27.inputs.disclosure_required', forbidden: 'A-27.inputs.forbidden' } as const;

export default async function Page() {
  const { actor, view } = await requireActor('/commitments');
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/commitments')}`);

  const [registerR, inputsR, sodR] = await Promise.all([
    runQuery(GetCommitmentRegister, actor, {}),
    runQuery(GetSignalInputCatalogue, actor, {}),
    runQuery(ListSeparationOfDutiesRules, actor, {}),
  ]);
  const rows = registerR.ok ? registerR.value : [];
  const inputs = inputsR.ok ? inputsR.value : [];
  const sod = sodR.ok ? sodR.value : null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const name = (code: string, nameKey: string) => (hasKey(nameKey) ? t(nameKey) : code);
  const title = t('A-27.header.title');

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/commitments">
      <PageHeader title={title} lede={t('A-27.header.lede')} />
      <p>{t('A-27.note.liveOnlyWhenClaimed')}</p>

      <Card title={title} headingLevel={2}>
        {rows.length === 0 ? (
          <EmptyState title={t('A-27.table.notClaimed')} />
        ) : (
          <Table caption={title} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-27.table.commitment')}</Th>
                <Th>{t('A-27.table.owner')}</Th>
                <Th>{t('A-27.table.policy')}</Th>
                <Th>{t('A-27.table.controls')}</Th>
                <Th>{t('A-27.table.signoffs')}</Th>
                <Th>{t('A-27.table.status')}</Th>
                <Th>{t('A-27.table.lastBreach')}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.code}>
                  <Td>
                    <Link href={`/commitments/${r.code}`}>
                      {r.code} · {name(r.code, r.nameKey)}
                    </Link>
                  </Td>
                  <Td>{r.hasOwner ? r.ownerFunction : t('A-27.table.noOwner')}</Td>
                  <Td>{r.versionNo !== null ? t('A-27.table.version', { n: r.versionNo }) : '—'}</Td>
                  <Td>
                    {t('A-27.table.controlsOk', { passing: r.controls.passing, total: r.controls.total })}
                    {r.controls.failing > 0 ? ` · ${t('A-27.table.controlsFailing', { failing: r.controls.failing })}` : ''}
                  </Td>
                  <Td>
                    {(['ops', 'legal', 'finance'] as const)
                      .map((f) => (r.signoffs[f] ? t('A-27.signoff.yes') : t('A-27.signoff.no')))
                      .join(' / ')}
                  </Td>
                  <Td>
                    <StatusChip tone={CLAIM_TONE[r.claimability]}>{t(`A-27.status.${r.claimability}`)}</StatusChip>
                    {r.claimability === 'claimed' && r.claimedOnPages > 0 ? ` · ${t('A-27.table.claimedPages', { count: r.claimedOnPages })}` : ''}
                  </Td>
                  <Td>{r.lastBreachAt ? when(r.lastBreachAt) : '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Separation of duties: who may approve what, and whether enough distinct, eligible people exist. */}
      {sod ? (
        <Card title={t('A-27.sod.title')} headingLevel={2}>
          <Table caption={t('A-27.sod.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-27.sod.rule')}</Th>
                <Th>{t('A-27.sod.eligible')}</Th>
                <Th>{t('A-27.sod.minimum')}</Th>
              </tr>
            </thead>
            <tbody>
              {sod.rules.map((rule) => {
                const short = rule.minimum !== null && rule.eligibleApprovers !== null && rule.eligibleApprovers < rule.minimum;
                return (
                  <tr key={rule.key}>
                    <Td>
                      {rule.key}
                      {rule.commitments.length > 0 ? ` · ${rule.commitments.join(', ')}` : ''}
                    </Td>
                    <Td>
                      {short ? (
                        <StatusChip tone="restricted">
                          {t('A-27.sod.short', { eligible: rule.eligibleApprovers ?? 0, minimum: rule.minimum ?? 0 })}
                        </StatusChip>
                      ) : (
                        (rule.eligibleApprovers ?? '—')
                      )}
                    </Td>
                    <Td>{rule.minimum ?? '—'}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Card>
      ) : null}

      {/* Monitoring inputs (C9): the allowlist of what may feed a rule; forbidden inputs are never collected. */}
      <Card title={t('A-27.inputs.title')} headingLevel={2}>
        {inputs.length === 0 ? (
          <EmptyState title={t('A-27.inputs.title')} />
        ) : (
          <Table caption={t('A-27.inputs.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-27.inputs.input')}</Th>
                <Th>{t('A-27.inputs.class')}</Th>
              </tr>
            </thead>
            <tbody>
              {inputs.map((i) => (
                <tr key={i.inputKey}>
                  <Td>{i.inputKey}</Td>
                  <Td>
                    <StatusChip tone={i.c9Class === 'forbidden' ? 'restricted' : i.c9Class === 'disclosure_required' ? 'notice' : 'standing'}>
                      {t(CLASS_KEY[i.c9Class])}
                    </StatusChip>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </OpsSurfaceShell>
  );
}
