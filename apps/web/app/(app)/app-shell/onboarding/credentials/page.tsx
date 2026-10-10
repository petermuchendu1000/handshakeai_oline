import type { Metadata } from 'next';
import { GetProfile, GetTaxonomy, GetVerificationStatus } from '@pantheons/contracts/profile';
import { Button, Card, Checkbox, Field, Input, PageHeader, Select, StatusChip, Textarea, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { confirmCredentialNameAction, correctCredentialNumberAction, saveFieldsAction, withdrawCredentialAction } from '../../_profile/actions';
import { CredentialStatus, Outcome, ProfileSteps, methodLabel } from '../../_profile/components';
import { t, tDynamic } from '../../_profile/messages';
import { loadProgress } from '../../_profile/server';

/**
 * E-03 Profile: fields and credentials (11 §2.2, §4.3; blueprint 03). Each credential shows how it will be checked
 * (C16: a primary-source method, before it is added), its status, and — when the desk needs the practitioner —
 * a "Needs attention" resolver. Years in practice are computed from experience unless entered (D-69).
 */
export const pageId = 'E-03';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-03.header.title') };

type Params = Promise<Record<string, string | string[] | undefined>>;
const SETTINGS_PLACEHOLDER = '';

export default async function Page({ searchParams }: { searchParams: Params }) {
  const { actor } = await requireActor('/onboarding/credentials');
  const params = await searchParams;
  const [taxonomy, status, profile, progress] = await Promise.all([
    runQuery(GetTaxonomy, actor, {}),
    runQuery(GetVerificationStatus, actor, {}),
    runQuery(GetProfile, actor, {}),
    loadProgress(actor),
  ]);
  const tax = taxonomy.ok ? taxonomy.value : null;
  const credentials = status.ok ? status.value.credentials.filter((c) => c.status !== 'withdrawn') : [];
  const fields = profile.ok ? profile.value.fields : [];
  const activeFields = tax?.fields.filter((f) => f.status === 'active') ?? [];
  const fieldLabel = new Map(activeFields.map((f) => [f.id, f.label]));
  const typeOptions = (tax?.credentialTypes ?? []).filter((x) => x.status === 'active').map((x) => ({ value: x.id, label: x.label }));
  const fieldOptions = activeFields.map((f) => ({ value: f.id, label: f.label }));
  const practiceSettings = (tax?.practiceSettings ?? []).map((s) => ({ value: s.code, label: s.label }));
  const when = (iso: string | null) => (iso ? formatDate(iso, { timeZone: actor.timeZone }) : t('component.profileForm.notSet'));
  const title = t('E-03.header.title');

  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <div className="pa-profile-layout pa-profile-layout--rail">
        <div className="pa-profile-main">
          <PageHeader title={title} lede={t('E-03.header.deck')} />
          <Outcome params={params} notices={{ added: t('component.profileForm.saved'), withdrawn: t('component.profileForm.saved'), resolved: t('component.profileForm.saved') }} />
          <p className="pa-profile-muted">{t('E-03.requirements.none')}</p>

          <Card title={t('E-03.list.title')} headingLevel={2}>
            {credentials.length === 0 ? (
              <p className="pa-profile-muted">{t('E-03.list.empty')}</p>
            ) : (
              <ul className="pa-profile-list">
                {credentials.map((c) => (
                  <li key={c.credentialId} className="pa-profile-entry">
                    <div className="pa-profile-entry__meta">
                      <strong>{c.typeLabel}</strong>
                      <CredentialStatus status={c.status} />
                      {c.jurisdictionCode ? <span>{c.jurisdictionCode}</span> : null}
                    </div>
                    <dl className="pa-profile-dl">
                      <dt>{t('E-03.card.issuer')}</dt>
                      <dd>{c.issuerName}</dd>
                      {c.numberLast4 ? (<><dt>{t('E-03.card.number')}</dt><dd>····{c.numberLast4}</dd></>) : null}
                      {c.issuedOn ? (<><dt>{t('E-03.card.issued')}</dt><dd>{when(c.issuedOn)}</dd></>) : null}
                      {c.expiresOn ? (<><dt>{t('E-03.card.expires')}</dt><dd>{when(c.expiresOn)}</dd></>) : null}
                      <dt>{t('component.whyBox.what')}</dt>
                      <dd>{c.registryName ? t('E-03.card.methodRegistry', { registry: c.registryName, hours: '—' }) : c.method ? t('E-03.card.method', { method: methodLabel(c.method) }) : t('E-03.card.documentOnly')}</dd>
                    </dl>
                    {c.status === 'verified' ? <p className="pa-profile-muted">{t('E-03.card.recordPreview')}</p> : null}
                    {c.status === 'expired' ? <p className="pa-profile-muted">{t('E-03.card.expiredNote')}</p> : null}

                    {c.status === 'needs_attention' ? (
                      <Card variant="sunk" title={t('E-03.attention.title')} headingLevel={3}>
                        <p>{c.attentionDetail ?? (c.attentionCode ? tDynamic(`E-03.attention.${c.attentionCode}`, 'E-03.attention.more_information') : t('E-03.attention.more_information'))}</p>
                        {c.attentionCode === 'number_not_found' ? (
                          <form action={correctCredentialNumberAction} className="pa-profile-form">
                            <input type="hidden" name="credentialId" value={c.credentialId} />
                            <Field label={t('E-03.attention.number')}><Input name="number" required /></Field>
                            <div className="pa-profile-actions"><Button type="submit" variant="primary" size="sm">{t('E-03.attention.correct')}</Button></div>
                          </form>
                        ) : (
                          <form action={confirmCredentialNameAction} className="pa-profile-form">
                            <input type="hidden" name="credentialId" value={c.credentialId} />
                            <Field label={t('E-03.attention.explanation')}><Input name="explanation" maxLength={280} required /></Field>
                            <div className="pa-profile-actions"><Button type="submit" variant="primary" size="sm">{t('E-03.attention.confirm')}</Button></div>
                          </form>
                        )}
                      </Card>
                    ) : null}

                    <form action={withdrawCredentialAction}>
                      <input type="hidden" name="credentialId" value={c.credentialId} />
                      <Button type="submit" variant="tertiary" size="sm">{t('E-03.card.withdraw')}</Button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title={t('E-03.add.title')} headingLevel={2}>
            <form method="post" action="/onboarding/credentials/add" encType="multipart/form-data" className="pa-profile-form">
              <Field label={t('E-03.add.type')} required><Select name="credentialTypeId" options={typeOptions} placeholder={t('component.profileForm.notSet')} required /></Field>
              <div className="pa-profile-row pa-profile-row--2">
                <Field label={t('E-03.add.jurisdiction')} showOptional><Input name="jurisdictionCode" placeholder="US-CA" pattern="[A-Z]{2}(-[A-Z0-9]{1,3})?" /></Field>
                <Field label={t('E-03.add.issuer')} required><Input name="issuerName" maxLength={200} required /></Field>
              </div>
              <Field label={t('E-03.add.number')} hint={t('E-03.add.numberHint')} showOptional><Input name="number" autoComplete="off" /></Field>
              <Field label={t('E-03.add.nameOn')} showOptional><Input name="nameOnCredential" maxLength={200} /></Field>
              <div className="pa-profile-row pa-profile-row--2">
                <Field label={t('E-03.add.issued')} showOptional><Input name="issuedOn" type="date" /></Field>
                <Field label={t('E-03.add.expires')} showOptional><Input name="expiresOn" type="date" /></Field>
              </div>
              <Field label={t('E-03.add.field')} showOptional><Select name="fieldId" options={fieldOptions} placeholder={t('component.profileForm.notSet')} /></Field>
              <Field label={t('E-03.add.document')} hint={t('E-03.card.documentOnly')} showOptional><Input type="file" name="document" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" /></Field>
              <div className="pa-profile-actions"><Button type="submit" variant="primary">{t('E-03.add.submit')}</Button></div>
            </form>
          </Card>

          <Card title={t('E-03.fields.title')} headingLevel={2}>
            <p className="pa-profile-muted">{t('E-03.fields.hint')}</p>
            <form action={saveFieldsAction} className="pa-profile-form">
              <input type="hidden" name="fld.count" value={fields.length} />
              <input type="hidden" name="main" value={fields.find((f) => f.isPrimary)?.fieldId ?? ''} />
              {fields.length === 0 ? <p className="pa-profile-muted">{t('E-02.fields.hint')}</p> : null}
              <ul className="pa-profile-list">
                {fields.map((f, i) => (
                  <li key={f.fieldId} className="pa-profile-entry">
                    <input type="hidden" name={`fld.${i}.fieldId`} value={f.fieldId} />
                    <div className="pa-profile-entry__meta">
                      <strong>{fieldLabel.get(f.fieldId) ?? f.label}</strong>
                      {f.isPrimary ? <StatusChip tone="review">{t('E-02.fields.main')}</StatusChip> : null}
                    </div>
                    <div className="pa-profile-row pa-profile-row--2">
                      <Field label={t('E-03.fields.years')} hint={f.yearsSource === 'computed' ? t('E-03.fields.hint') : undefined} showOptional><Input name={`fld.${i}.years`} defaultValue={f.yearsSource === 'declared' ? (f.yearsInPractice?.toString() ?? '') : ''} inputMode="numeric" pattern="\d{1,2}" /></Field>
                      <Field label={t('E-03.fields.setting')} showOptional><Select name={`fld.${i}.setting`} defaultValue={f.practiceSettingCode ?? SETTINGS_PLACEHOLDER} options={practiceSettings} placeholder={t('component.profileForm.notSet')} /></Field>
                    </div>
                  </li>
                ))}
              </ul>
              {fields.length > 0 ? <div className="pa-profile-actions"><Button type="submit" variant="secondary">{t('E-03.fields.save')}</Button></div> : null}
            </form>
          </Card>

          <Card>
            <div className="pa-profile-actions"><Button href="/onboarding/availability" variant="primary">{t('E-03.continue')}</Button></div>
          </Card>
        </div>
        <aside className="pa-profile-side">
          <ProfileSteps progress={progress} current="credentials" timeZone={actor.timeZone} />
        </aside>
      </div>
    </AppSurfaceShell>
  );
}
