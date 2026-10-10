import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { GetCredentialCase } from '@pantheons/contracts/profile';
import { RevealPii } from '@pantheons/profile';
import { Banner, Button, Card, Field, Input, PageHeader, Select, StatusChip, Textarea, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { getServerEnv } from '@/server/env';
import { runCommand, runQuery } from '@/server/composition';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { CredentialStatus, Outcome, methodLabel } from '../../../../../(app)/app-shell/_profile/components';
import { t, tDynamic } from '../../../../../(app)/app-shell/_profile/messages';
import { approveForgeryAction, revealIdentityAction } from '../../_actions';
import { verificationResultTone } from '../../_lib/tones';

/**
 * A-04 credential case (11 §4.4). The claim as entered, the check history with match text (documents masked), the SLA
 * clock, and the result/forgery/reveal controls. The reveal of identity details runs on load when `?reveal=<purpose>`
 * is present and the officer has the permission — each view is an audited, purpose-bound reveal; the legal name is
 * never put in the URL. Recording a result posts to the `record` route handler (evidence may exceed 1 MB).
 */
export const pageId = 'A-04';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-04.header.title') };

const RESULTS = (['verified', 'verified_with_note', 'needs_attention', 'unverifiable'] as const).map((v) => ({ value: v, label: t(`A-04.result.result.${v}`) }));
const METHODS = (['registry_api', 'registry_manual', 'issuer_email', 'document_review'] as const).map((v) => ({ value: v, label: methodLabel(v) }));
const GRADES = (['primary', 'secondary'] as const).map((v) => ({ value: v, label: t(`A-04.result.grade.${v}`) }));
const ATTENTION = (['name_mismatch', 'number_not_found', 'status_not_active', 'document_unreadable', 'more_information'] as const).map((v) => ({ value: v, label: tDynamic(`E-03.attention.${v}`, 'E-03.attention.more_information') }));
const PURPOSES = ['verification', 'payment', 'legal_request', 'safety'] as const;
type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ params, searchParams }: { params: Promise<{ credentialId: string }>; searchParams: Params }) {
  const { credentialId } = await params;
  const { actor, view } = await requireActor(`/vetting/credentials/${credentialId}`);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(`/vetting/credentials/${credentialId}`)}`);
  const query = await searchParams;
  const result = await runQuery(GetCredentialCase, actor, { credentialId });
  if (!result.ok) notFound();
  const c = result.value;
  const when = (iso: string | null) => (iso ? formatDate(iso, { timeZone: actor.timeZone }) : '—');

  const purpose = query['reveal'];
  let revealed: { legalName: string | null } | null = null;
  if (typeof purpose === 'string' && (PURPOSES as readonly string[]).includes(purpose)) {
    const r = await runCommand(RevealPii, actor, { practitionerId: c.practitionerId, purpose: purpose as (typeof PURPOSES)[number] });
    if (r.ok) revealed = { legalName: r.value.legalName };
  }

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/vetting/credentials">
      <PageHeader title={c.credential.typeLabel} lede={c.subjectRef} breadcrumbs={[{ href: '/vetting/credentials', label: t('A-04.header.title') }]} />
      <Outcome params={query} notices={{ recorded: t('A-04.result.recorded'), referral: t('A-04.forgery.pending', { date: '' }) }} />

      <Card headingLevel={2} title={t('A-04.case.claim')}>
        <p><CredentialStatus status={c.credential.status} /></p>
        <dl className="pa-profile-dl">
          <dt>{t('E-03.card.issuer')}</dt><dd>{c.credential.issuerName}</dd>
          {c.credential.jurisdictionCode ? (<><dt>{t('A-04.queue.jurisdiction')}</dt><dd>{c.credential.jurisdictionCode}</dd></>) : null}
          {c.credential.numberLast4 ? (<><dt>{t('E-03.card.number')}</dt><dd>····{c.credential.numberLast4}</dd></>) : null}
          {c.nameOnCredential ? (<><dt>{t('E-03.add.nameOn')}</dt><dd>{c.nameOnCredential}</dd></>) : null}
          {c.credential.issuedOn ? (<><dt>{t('E-03.card.issued')}</dt><dd>{when(c.credential.issuedOn)}</dd></>) : null}
          {c.credential.expiresOn ? (<><dt>{t('E-03.card.expires')}</dt><dd>{when(c.credential.expiresOn)}</dd></>) : null}
          <dt>{t('A-04.queue.sla')}</dt><dd>{when(c.slaDueAt)}</dd>
        </dl>
        {c.practitionerNote ? <p className="pa-profile-muted">{t('A-04.case.note')}: {c.practitionerNote}</p> : null}
        {c.hasDocument ? <p className="pa-profile-muted">{t('A-04.case.document')}</p> : null}
      </Card>

      <Card headingLevel={2} title={t('A-04.reveal.title')}>
        {revealed ? <Banner tone="review" live="polite">{t('A-04.reveal.legalName', { name: revealed.legalName ?? '—' })}</Banner> : null}
        <form action={revealIdentityAction} className="pa-profile-form">
          <input type="hidden" name="credentialId" value={credentialId} />
          <Field label={t('A-04.reveal.purpose')}><Select name="purpose" options={PURPOSES.map((p) => ({ value: p, label: t(`A-04.reveal.purpose.${p}`) }))} /></Field>
          <div className="pa-profile-actions"><Button type="submit" variant="tertiary" size="sm">{t('A-04.reveal.submit')}</Button></div>
        </form>
      </Card>

      <Card headingLevel={2} title={t('A-04.case.history')}>
        {c.history.length === 0 ? <p className="pa-profile-muted">{t('A-04.case.noHistory')}</p> : (
          <ul className="pa-profile-list">
            {c.history.map((h) => (
              <li key={h.verificationId} className="pa-profile-entry">
                <div className="pa-profile-entry__meta">
                  <strong>{methodLabel(h.method)}</strong>
                  <StatusChip tone={verificationResultTone(h.result)}>{h.result}</StatusChip>
                  <span>{when(h.recordedAt)}</span>
                  <span className="pa-profile-muted">{h.decidedByKind}</span>
                </div>
                {h.matchSummary ? <p className="pa-profile-muted">{t('A-04.case.match', { name: String((h.matchSummary as Record<string, unknown>).name ?? '—'), number: String((h.matchSummary as Record<string, unknown>).number ?? '—'), dates: String((h.matchSummary as Record<string, unknown>).dates ?? '—'), status: String((h.matchSummary as Record<string, unknown>).status ?? '—') })}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {c.pendingReferral ? (
        <Card headingLevel={2} title={t('A-04.forgery.title')}>
          <Banner tone="notice">{t('A-04.forgery.pending', { date: when(c.pendingReferral.proposedAt) })}</Banner>
          <form action={approveForgeryAction} className="pa-profile-form">
            <input type="hidden" name="credentialId" value={credentialId} />
            <Field label={t('A-04.result.reasoning')} required><Textarea name="reasoning" maxLength={4000} required /></Field>
            <div className="pa-profile-actions">
              <Button type="submit" name="approve" value="true" variant="danger" size="sm">{t('A-04.forgery.approve')}</Button>
              <Button type="submit" name="approve" value="false" variant="tertiary" size="sm">{t('A-04.forgery.reject')}</Button>
            </div>
          </form>
        </Card>
      ) : (
        <Card headingLevel={2} title={t('A-04.result.title')}>
          <form method="post" action={`/vetting/credentials/${credentialId}/record`} encType="multipart/form-data" className="pa-profile-form">
            <Field label={t('A-04.result.method')} required><Select name="method" options={METHODS} required /></Field>
            <Field label={t('A-04.result.result')} required><Select name="result" options={RESULTS} required /></Field>
            <Field label={t('A-04.result.grade')} showOptional><Select name="evidenceGrade" options={GRADES} placeholder={t('component.profileForm.notSet')} /></Field>
            <Field label={t('A-04.result.evidence')} showOptional><Input type="file" name="evidence" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" /></Field>
            <Field label={t('A-04.result.attention')} showOptional><Select name="attentionCode" options={ATTENTION} placeholder={t('component.profileForm.notSet')} /></Field>
            <Field label={t('A-04.result.attentionDetail')} showOptional><Input name="attentionDetail" maxLength={500} /></Field>
            <Field label={t('A-04.result.reasoning')} required><Textarea name="reasoning" maxLength={4000} required /></Field>
            <div className="pa-profile-actions"><Button type="submit" variant="primary">{t('A-04.result.submit')}</Button></div>
          </form>

          <Card variant="sunk" headingLevel={3} title={t('A-04.forgery.title')}>
            <form method="post" action={`/vetting/credentials/${credentialId}/record`} encType="multipart/form-data" className="pa-profile-form">
              <input type="hidden" name="action" value="forgery" />
              <Field label={t('A-04.result.evidence')} required><Input type="file" name="evidence" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" required /></Field>
              <Field label={t('A-04.result.reasoning')} required><Textarea name="reasoning" maxLength={4000} required /></Field>
              <div className="pa-profile-actions"><Button type="submit" variant="tertiary" size="sm">{t('A-04.forgery.propose')}</Button></div>
            </form>
          </Card>
        </Card>
      )}
    </OpsSurfaceShell>
  );
}
