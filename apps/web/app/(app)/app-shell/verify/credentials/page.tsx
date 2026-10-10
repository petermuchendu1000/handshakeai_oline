import type { Metadata } from 'next';
import { GetVerificationStatus } from '@pantheons/contracts/profile';
import { Button, Card, EmptyState, PageHeader, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { CredentialStatus, Outcome, ProfileSteps, methodLabel } from '../../_profile/components';
import { t } from '../../_profile/messages';
import { loadProgress } from '../../_profile/server';

/**
 * E-07 Credential verification status (11 §4.4; blueprint 03). Read-only: where each check stands, how it was checked
 * (C16) and when it will finish (C8 named SLA). A registry outage is our problem, not the practitioner's (the clock
 * keeps running); "could not verify" never blocks engagements that don't need that credential.
 */
export const pageId = 'E-07';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-07.header.title') };

type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: Params }) {
  const { actor } = await requireActor('/verify/credentials');
  const params = await searchParams;
  const [status, progress] = await Promise.all([runQuery(GetVerificationStatus, actor, {}), loadProgress(actor)]);
  const credentials = status.ok ? status.value.credentials.filter((c) => c.status !== 'withdrawn') : [];
  const verified = credentials.filter((c) => c.status === 'verified').length;
  const checking = credentials.filter((c) => c.status === 'checking' || c.status === 'submitted').length;
  const when = (iso: string | null) => (iso ? formatDate(iso, { timeZone: actor.timeZone }) : t('E-07.track.pending'));
  const title = t('E-07.header.title');

  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <div className="pa-profile-layout pa-profile-layout--rail">
        <div className="pa-profile-main">
          <PageHeader title={title} lede={t('E-07.header.deck')} />
          <Outcome params={params} />

          {credentials.length === 0 ? (
            <Card headingLevel={2}>
              <EmptyState title={t('E-07.empty')} action={<Button href="/onboarding/credentials" variant="primary">{t('E-07.add')}</Button>} />
            </Card>
          ) : (
            <Card title={t('E-07.summary', { total: credentials.length, verified, checking })} headingLevel={2}>
              <div className="pa-profile-scroll">
                <Table caption={t('E-07.header.title')} captionHidden>
                  <thead>
                    <tr>
                      <Th>{t('E-07.table.credential')}</Th>
                      <Th>{t('E-07.table.issuer')}</Th>
                      <Th>{t('E-07.table.method')}</Th>
                      <Th>{t('E-07.table.status')}</Th>
                      <Th>{t('E-07.table.updated')}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {credentials.map((c) => (
                      <tr key={c.credentialId}>
                        <Td>
                          {c.typeLabel}
                          {c.jurisdictionCode ? <span className="pa-profile-muted"> · {c.jurisdictionCode}</span> : null}
                          <ul className="pa-profile-track">
                            <li data-done="true">{t('E-07.track.submitted')}</li>
                            <li data-done={c.track.some((s) => s.step === 'checked' && s.at) ? 'true' : 'false'}>{c.method ? t('E-07.track.checked', { method: methodLabel(c.method) }) : t('E-07.track.checked', { method: t('component.profileForm.notSet') })}</li>
                            <li data-done={c.verifiedAt ? 'true' : 'false'}>{t('E-07.track.result')}</li>
                          </ul>
                        </Td>
                        <Td>{c.issuerName}</Td>
                        <Td>{methodLabel(c.method)}</Td>
                        <Td>
                          <CredentialStatus status={c.status} />
                          {c.registryUnavailableSince ? <p className="pa-profile-muted">{t('E-07.registryDown')}</p> : null}
                          {c.status === 'unverifiable' ? <p className="pa-profile-muted">{t('E-07.unverifiable')}</p> : null}
                          {c.status === 'needs_attention' ? <Button href="/onboarding/credentials" variant="tertiary" size="sm">{t('E-07.resolve')}</Button> : null}
                        </Td>
                        <Td>
                          {c.expectedBy && c.status !== 'verified' ? t('E-07.expected', { date: when(c.expectedBy) }) : when(c.updatedAt)}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
              <p className="pa-profile-muted">{t('E-07.footer')}</p>
            </Card>
          )}
        </div>
        <aside className="pa-profile-side">
          <ProfileSteps progress={progress} current="credentials" timeZone={actor.timeZone} />
        </aside>
      </div>
    </AppSurfaceShell>
  );
}
