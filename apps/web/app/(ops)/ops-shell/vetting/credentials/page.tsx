import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetRegistryCoverage, ListCredentialQueue, ListIdentityReviews, ListTaxonomySuggestions } from '@pantheons/contracts/profile';
import { Banner, Button, Card, Checkbox, EmptyState, Field, Input, PageHeader, Select, StatusChip, TabNav, Table, Td, Th, Textarea, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { getServerEnv } from '@/server/env';
import { runQuery } from '@/server/composition';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { CredentialStatus, Outcome, methodLabel } from '../../../../(app)/app-shell/_profile/components';
import { t, tDynamic } from '../../../../(app)/app-shell/_profile/messages';
import { decideIdentityReviewAction, resolveSuggestionAction, upsertRegistryAction } from '../_actions';

/**
 * A-04 Credential verification desk (11 §4.4; blueprint 07). Three tabs (URL-driven, JS-off): the credential queue,
 * identity reviews, and registry coverage. A credential opens as its own case page. Staff need two-step sign-in
 * (same as A-29): an aal1 session is sent to the MFA step first. Field-scoping and the officer's permissions are
 * enforced by the queries and commands; the desk shows only what the officer may see.
 */
export const pageId = 'A-04';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-04.header.title') };

type Params = Promise<Record<string, string | string[] | undefined>>;
const TABS = ['queue', 'identity', 'coverage'] as const;
type Tab = (typeof TABS)[number];
const CHECK_CODES = (['didit_document_only', 'didit_assisted', 'live_video_check'] as const).map((v) => ({ value: v, label: tDynamic(`E-06.check.${v}`, 'E-06.check.live_video_check') }));

export default async function Page({ searchParams }: { searchParams: Params }) {
  const { actor, view } = await requireActor('/vetting/credentials');
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/vetting/credentials')}`);
  const params = await searchParams;
  const tab: Tab = TABS.includes(params['tab'] as Tab) ? (params['tab'] as Tab) : 'queue';
  const when = (iso: string | null) => (iso ? formatDate(iso, { timeZone: actor.timeZone }) : '—');
  const title = t('A-04.header.title');

  const tabs = TABS.map((key) => ({ href: `/vetting/credentials?tab=${key}`, label: t(`A-04.tabs.${key}`), current: key === tab }));

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/vetting/credentials">
      <PageHeader title={title} lede={t('A-04.header.lede')} />
      <Outcome params={params} notices={{ recorded: t('A-04.result.recorded'), saved: t('component.profileForm.saved'), referral: t('A-04.forgery.pending', { date: '' }) }} />
      <TabNav items={tabs} label={t('A-04.header.title')} />

      {tab === 'queue' ? <QueueTab actor={actor} when={when} /> : null}
      {tab === 'identity' ? <IdentityTab actor={actor} when={when} /> : null}
      {tab === 'coverage' ? <CoverageTab actor={actor} /> : null}
    </OpsSurfaceShell>
  );
}

async function QueueTab({ actor, when }: { actor: Parameters<typeof runQuery>[1]; when: (iso: string | null) => string }) {
  const queue = await runQuery(ListCredentialQueue, actor, {});
  const rows = queue.ok ? queue.value : [];
  if (rows.length === 0) return <Card headingLevel={2}><EmptyState title={t('A-04.queue.empty')} /></Card>;
  return (
    <Card headingLevel={2} title={t('A-04.tabs.queue')}>
      <div className="pa-profile-scroll">
        <Table caption={t('A-04.tabs.queue')} captionHidden density="compact">
          <thead>
            <tr>
              <Th>{t('A-04.queue.type')}</Th>
              <Th>{t('A-04.queue.issuer')}</Th>
              <Th>{t('A-04.queue.jurisdiction')}</Th>
              <Th>{t('A-04.queue.method')}</Th>
              <Th>{t('A-04.queue.subject')}</Th>
              <Th>{t('A-04.queue.sla')}</Th>
              <Th>{t('A-04.queue.status')}</Th>
              <Th><span className="pa-visually-hidden">{t('A-04.queue.open')}</span></Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.credentialId}>
                <Td>{r.typeLabel}</Td>
                <Td>{r.issuerName}</Td>
                <Td>{r.jurisdictionCode ?? '—'}</Td>
                <Td>{methodLabel(r.method)}</Td>
                <Td>{r.subjectRef}</Td>
                <Td>{when(r.slaDueAt)}</Td>
                <Td>
                  <CredentialStatus status={r.status} />
                  {r.pendingReferral ? <StatusChip tone="notice">{t('A-04.queue.referral')}</StatusChip> : null}
                  {r.registryUnavailable ? <StatusChip tone="notice">{t('A-04.queue.registryDown')}</StatusChip> : null}
                </Td>
                <Td><Button href={`/vetting/credentials/${r.credentialId}`} variant="tertiary" size="sm">{t('A-04.queue.open')}</Button></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </Card>
  );
}

async function IdentityTab({ actor, when }: { actor: Parameters<typeof runQuery>[1]; when: (iso: string | null) => string }) {
  const reviews = await runQuery(ListIdentityReviews, actor, {});
  const rows = reviews.ok ? reviews.value : [];
  if (rows.length === 0) return <Card headingLevel={2}><EmptyState title={t('A-04.identity.empty')} /></Card>;
  return (
    <>
      {rows.map((r) => (
        <Card key={r.identityVerificationId} headingLevel={2} title={r.subjectRef}>
          <dl className="pa-profile-dl">
            <dt>{t('A-04.identity.reason')}</dt>
            <dd>{tDynamic(`A-04.identity.reason.${r.reason}`, 'A-04.identity.reason.practitioner_request')}</dd>
            <dt>{t('A-04.identity.attempts')}</dt>
            <dd>{r.attempts}</dd>
            <dt>{t('A-04.identity.due')}</dt>
            <dd>{when(r.dueAt)}</dd>
            {r.failureCodes.length > 0 ? (<><dt>{t('A-04.identity.failures')}</dt><dd>{r.failureCodes.map((f) => tDynamic(`E-06.failure.${f}`, 'E-06.failure.vendor_error')).join('; ')}</dd></>) : null}
          </dl>
          <form action={decideIdentityReviewAction} className="pa-profile-form">
            <input type="hidden" name="identityVerificationId" value={r.identityVerificationId} />
            <Field label={t('A-04.identity.pass')}><Input name="sessionRef" placeholder={t('A-04.identity.passReference')} maxLength={200} /></Field>
            <Field label={t('A-04.identity.requestCheck')}><Select name="requestedCheckCode" options={CHECK_CODES} placeholder={t('component.profileForm.notSet')} /></Field>
            <Field label={t('A-04.identity.secondApprover')} showOptional><Input name="secondApproverUserId" /></Field>
            <Field label={t('A-04.identity.reasoning')} required><Textarea name="reasoning" maxLength={4000} required /></Field>
            <div className="pa-profile-actions">
              <Button type="submit" name="outcome" value="pass" variant="primary" size="sm">{t('A-04.identity.pass')}</Button>
              <Button type="submit" name="outcome" value="request_check" variant="secondary" size="sm">{t('A-04.identity.requestCheck')}</Button>
              <Button type="submit" name="outcome" value="refer" variant="tertiary" size="sm">{t('A-04.identity.refer')}</Button>
            </div>
          </form>
        </Card>
      ))}
    </>
  );
}

async function CoverageTab({ actor }: { actor: Parameters<typeof runQuery>[1] }) {
  const [coverage, suggestions] = await Promise.all([runQuery(GetRegistryCoverage, actor, {}), runQuery(ListTaxonomySuggestions, actor, {})]);
  const registries = coverage.ok ? coverage.value.registries : [];
  const rows = coverage.ok ? coverage.value.coverage : [];
  const suggestionRows = suggestions.ok ? suggestions.value : [];
  return (
    <>
      <Card headingLevel={2} title={t('A-04.coverage.registries')}>
        {registries.length === 0 ? <Banner tone="notice">{t('A-04.coverage.empty')}</Banner> : (
          <div className="pa-profile-scroll">
            <Table caption={t('A-04.coverage.registries')} captionHidden density="compact">
              <thead><tr><Th>{t('A-04.coverage.name')}</Th><Th>{t('A-04.coverage.kind')}</Th><Th>{t('A-04.coverage.jurisdiction')}</Th><Th>{t('A-04.coverage.status')}</Th></tr></thead>
              <tbody>{registries.map((r) => (<tr key={r.registryId}><Td>{r.name}</Td><Td>{r.kind}</Td><Td>{r.jurisdictionCode}</Td><Td>{r.status}</Td></tr>))}</tbody>
            </Table>
          </div>
        )}
        <form action={upsertRegistryAction} className="pa-profile-form">
          <div className="pa-profile-row pa-profile-row--2">
            <Field label={t('A-04.coverage.name')} required><Input name="name" maxLength={200} required /></Field>
            <Field label={t('A-04.coverage.jurisdiction')} required><Input name="jurisdictionCode" placeholder="GB" pattern="[A-Z]{2}(-[A-Z0-9]{1,3})?" required /></Field>
          </div>
          <div className="pa-profile-row pa-profile-row--2">
            <Field label={t('A-04.coverage.kind')}><Select name="kind" defaultValue="manual_lookup" options={[{ value: 'manual_lookup', label: 'manual_lookup' }, { value: 'issuer_email', label: 'issuer_email' }, { value: 'verification_service', label: 'verification_service' }]} /></Field>
            <Field label={t('A-04.coverage.lookupUrl')} showOptional><Input name="lookupUrl" type="url" placeholder="https://" /></Field>
          </div>
          <Checkbox name="requiresPaidContract" label={t('A-04.coverage.turnaround')} />
          <div className="pa-profile-actions"><Button type="submit" variant="secondary">{t('A-04.coverage.save')}</Button></div>
        </form>
      </Card>

      <Card headingLevel={2} title={t('A-04.coverage.rows')}>
        {rows.length === 0 ? <p className="pa-profile-muted">{t('A-04.coverage.rowsEmpty')}</p> : (
          <div className="pa-profile-scroll">
            <Table caption={t('A-04.coverage.rows')} captionHidden density="compact">
              <thead><tr><Th>{t('A-04.coverage.type')}</Th><Th>{t('A-04.coverage.jurisdiction')}</Th><Th>{t('A-04.coverage.method')}</Th><Th>{t('A-04.coverage.turnaround')}</Th><Th>{t('A-04.coverage.default')}</Th></tr></thead>
              <tbody>{rows.map((r) => (<tr key={r.coverageId}><Td>{r.credentialTypeLabel}</Td><Td>{r.jurisdictionCode}</Td><Td>{methodLabel(r.method)}</Td><Td>{r.expectedTurnaroundHours ?? '—'}</Td><Td>{r.isDefault ? '✓' : ''}</Td></tr>))}</tbody>
            </Table>
          </div>
        )}
      </Card>

      <Card headingLevel={2} title={t('A-04.coverage.suggestions')}>
        {suggestionRows.length === 0 ? <p className="pa-profile-muted">{t('A-04.coverage.suggestionsEmpty')}</p> : (
          <ul className="pa-profile-list">
            {suggestionRows.map((s) => (
              <li key={s.suggestionId} className="pa-profile-entry">
                <p>{s.text}</p>
                <form action={resolveSuggestionAction} className="pa-profile-actions">
                  <input type="hidden" name="suggestionId" value={s.suggestionId} />
                  <Button type="submit" variant="tertiary" size="sm">{t('A-04.coverage.decline')}</Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
