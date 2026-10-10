import type { Metadata } from 'next';
import { GetProfile, GetTaxonomy } from '@pantheons/contracts/profile';
import { Banner, Button, Card, Checkbox, ChoiceGroup, Field, Input, PageHeader, Select, StatusChip, Textarea, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { parameterNumber, runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { confirmProfileAction, reconfirmProfileAction, retryCvParseAction, suggestFieldAction } from '../../_profile/actions';
import { Outcome, ProfileSteps, WhyBox } from '../../_profile/components';
import { t, tDynamic } from '../../_profile/messages';
import { languageName } from '../../_profile/reference';
import { loadProgress } from '../../_profile/server';

/**
 * E-02 Profile builder: CV import (11 §4.1; blueprint 03). Upload a CV (route handler), then check and correct the
 * parsed values — everything is labelled "From your CV" until the practitioner confirms it (C8 AI-assisted, editable).
 * All forms post without JavaScript; the parse state is read on each load (no polling). Experience, education and
 * language inputs render each existing row plus blank slots, so rows can be added without client JavaScript.
 */
export const pageId = 'E-02';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-02.header.title') };

type Params = Promise<Record<string, string | string[] | undefined>>;
const BLANKS = 3;
const LEVELS = (['native', 'fluent', 'professional', 'basic'] as const).map((v) => ({ value: v, label: t(`E-02.languages.level.${v}`) }));

export default async function Page({ searchParams }: { searchParams: Params }) {
  const { actor } = await requireActor('/onboarding/profile');
  const params = await searchParams;
  const [profile, taxonomy, progress, maxBytes] = await Promise.all([
    runQuery(GetProfile, actor, {}),
    runQuery(GetTaxonomy, actor, {}),
    loadProgress(actor),
    parameterNumber('profile.cv_max_bytes', actor.correlationId),
  ]);
  const p = profile.ok ? profile.value : null;
  const fields = taxonomy.ok ? taxonomy.value.fields.filter((f) => f.status === 'active') : [];
  const fieldLabel = new Map(fields.map((f) => [f.id, f.label]));
  const fieldOptions = fields.map((f) => ({ value: f.id, label: '— '.repeat(Math.max(0, f.depth)) + f.label }));
  const limit = maxBytes ? `${Math.round(maxBytes / (1024 * 1024))} MB` : '20 MB';
  const title = t('E-02.header.title');
  const cv = p?.cv ?? null;
  const confirmed = p?.profileConfirmedAt != null;
  const suggested = new Set(cv?.suggestedFieldIds ?? []);
  const selectedFieldIds = new Set((p?.fields ?? []).map((f) => f.fieldId));
  const mainFieldId = (p?.fields ?? []).find((f) => f.isPrimary)?.fieldId ?? '';
  const experience = [...(p?.experience ?? [])];
  const education = [...(p?.education ?? [])];
  const languages = [...(p?.languages ?? [])];
  const expCount = experience.length + BLANKS;
  const eduCount = education.length + BLANKS;
  const langCount = languages.length + BLANKS;

  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <div className="pa-profile-layout pa-profile-layout--rail">
        <div className="pa-profile-main">
          <PageHeader title={title} lede={t('E-02.header.deck')} />
          <Outcome params={params} notices={{ uploaded: t('E-02.state.scanning'), retrying: t('E-02.state.parsing'), reconfirmed: t('E-02.state.confirmed', { date: formatDate(p?.profileReconfirmedAt ?? p?.profileConfirmedAt ?? new Date().toISOString(), { timeZone: actor.timeZone }) }), suggested: t('E-02.fields.describeSent') }} />

          <Card title={t('E-02.upload.label')} headingLevel={2}>
            {cv === null ? (
              <form method="post" action="/onboarding/profile/upload" encType="multipart/form-data" className="pa-profile-form">
                <Field label={t('E-02.upload.label')} hint={t('E-02.upload.hint', { limit })}>
                  <Input type="file" name="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required />
                </Field>
                <p className="pa-profile-muted">{t('E-02.upload.dataUse')}</p>
                <div className="pa-profile-actions">
                  <Button type="submit" variant="primary">{t('E-02.upload.button')}</Button>
                  <span className="pa-profile-muted">{t('E-02.upload.manual')}</span>
                </div>
              </form>
            ) : (
              <>
                <p>{cvStateText(cv.status, cv.failureCode)}</p>
                {cv.status === 'confirmed' && p?.profileConfirmedAt ? <p className="pa-profile-muted">{t('E-02.state.confirmed', { date: formatDate(p.profileConfirmedAt, { timeZone: actor.timeZone }) })}</p> : null}
                {cv.status === 'parsed' ? <Banner tone="review" title={t('E-02.aiLabel')}>{t('E-02.state.parsed')}</Banner> : null}
                {cv.status === 'parse_failed' && cv.retryable ? (
                  <form action={retryCvParseAction} className="pa-profile-actions">
                    <input type="hidden" name="cvDocumentId" value={cv.cvDocumentId} />
                    <Button type="submit" variant="secondary">{t('E-02.retry')}</Button>
                  </form>
                ) : null}
              </>
            )}
          </Card>

          {confirmed ? (
            <Card title={t('E-02.reconfirm.title')} headingLevel={2}>
              <p>{t('E-02.reconfirm.body', { date: formatDate(p?.profileReconfirmedAt ?? p?.profileConfirmedAt ?? '', { timeZone: actor.timeZone }) })}</p>
              <form action={reconfirmProfileAction} className="pa-profile-actions">
                <Button type="submit" variant="secondary">{t('E-02.reconfirm.button')}</Button>
              </form>
            </Card>
          ) : null}

          <form action={confirmProfileAction} className="pa-profile-form">
            <Card title={t('E-02.headline.title')} headingLevel={2}>
              <div className="pa-profile-row pa-profile-row--2">
                <Field label={t('E-02.headline.role')} required><Input name="headline.role" defaultValue={experience.find((e) => e.isCurrent)?.role ?? ''} required maxLength={200} /></Field>
                <Field label={t('E-02.headline.organisation')} showOptional><Input name="headline.organisation" defaultValue={experience.find((e) => e.isCurrent)?.organisation ?? ''} maxLength={200} /></Field>
              </div>
            </Card>

            <Card title={t('E-02.experience.title')} headingLevel={2}>
              <input type="hidden" name="exp.count" value={expCount} />
              {experience.length === 0 ? <p className="pa-profile-muted">{t('E-02.experience.empty')}</p> : null}
              <ul className="pa-profile-list">
                {Array.from({ length: expCount }, (_, i) => {
                  const e = experience[i];
                  return (
                    <li key={i} className="pa-profile-entry">
                      {e ? (
                        <>
                          <input type="hidden" name={`exp.${i}.id`} value={e.id} />
                          {e.source === 'cv_parse' && !e.confirmed ? <StatusChip tone="review">{t('E-02.fromCv')}</StatusChip> : null}
                        </>
                      ) : null}
                      <div className="pa-profile-row pa-profile-row--2">
                        <Field label={t('E-02.experience.role')}><Input name={`exp.${i}.role`} defaultValue={e?.role ?? ''} maxLength={200} /></Field>
                        <Field label={t('E-02.experience.organisation')}><Input name={`exp.${i}.organisation`} defaultValue={e?.organisation ?? ''} maxLength={200} /></Field>
                      </div>
                      <div className="pa-profile-row pa-profile-row--2">
                        <Field label={t('E-02.experience.from')}><Input name={`exp.${i}.startOn`} defaultValue={e?.startOn?.slice(0, 7) ?? ''} placeholder="2020-01" pattern="\d{4}-\d{2}" /></Field>
                        <Field label={t('E-02.experience.to')}><Input name={`exp.${i}.endOn`} defaultValue={e?.endOn?.slice(0, 7) ?? ''} placeholder="2023-12" pattern="\d{4}-\d{2}" /></Field>
                      </div>
                      <Checkbox name={`exp.${i}.isCurrent`} label={t('E-02.experience.current')} defaultChecked={e?.isCurrent ?? false} />
                      <Field label={t('E-02.experience.description')} showOptional><Input name={`exp.${i}.description`} defaultValue={e?.description ?? ''} maxLength={280} /></Field>
                      {e ? <Checkbox name={`exp.${i}.remove`} label={t('component.profileForm.remove')} /> : null}
                    </li>
                  );
                })}
              </ul>
            </Card>

            <Card title={t('E-02.education.title')} headingLevel={2}>
              <input type="hidden" name="edu.count" value={eduCount} />
              <ul className="pa-profile-list">
                {Array.from({ length: eduCount }, (_, i) => {
                  const e = education[i];
                  return (
                    <li key={i} className="pa-profile-entry">
                      {e ? <input type="hidden" name={`edu.${i}.id`} value={e.id} /> : null}
                      <div className="pa-profile-row pa-profile-row--2">
                        <Field label={t('E-02.education.degree')}><Input name={`edu.${i}.degree`} defaultValue={e?.degree ?? ''} maxLength={200} /></Field>
                        <Field label={t('E-02.education.institution')}><Input name={`edu.${i}.institution`} defaultValue={e?.institution ?? ''} maxLength={200} /></Field>
                      </div>
                      <Field label={t('E-02.education.year')} showOptional><Input name={`edu.${i}.year`} defaultValue={e?.completedYear?.toString() ?? ''} inputMode="numeric" pattern="\d{4}" /></Field>
                      {e ? <Checkbox name={`edu.${i}.remove`} label={t('component.profileForm.remove')} /> : null}
                    </li>
                  );
                })}
              </ul>
            </Card>

            <Card title={t('E-02.fields.title')} headingLevel={2}>
              <p className="pa-profile-muted">{t('E-02.fields.hint')}</p>
              <Field label={t('E-02.fields.main')} required><Select name="field.main" defaultValue={mainFieldId} options={fieldOptions} placeholder={t('component.profileForm.notSet')} required /></Field>
              <ChoiceGroup legend={t('E-02.fields.other')}>
                <div className="pa-profile-checks pa-profile-checks--2">
                  {fields.map((f) => (
                    <Checkbox key={f.id} name="field.other" value={f.id} label={suggested.has(f.id) ? `${f.label} · ${t('E-02.fields.suggested')}` : f.label} defaultChecked={selectedFieldIds.has(f.id) && f.id !== mainFieldId} />
                  ))}
                </div>
              </ChoiceGroup>
            </Card>

            <Card title={t('E-02.languages.title')} headingLevel={2}>
              <input type="hidden" name="lang.count" value={langCount} />
              <ul className="pa-profile-list">
                {Array.from({ length: langCount }, (_, i) => {
                  const l = languages[i];
                  return (
                    <li key={i} className="pa-profile-entry">
                      <div className="pa-profile-row pa-profile-row--2">
                        <Field label={t('E-02.languages.language')} hint={l ? languageName(l.code) : undefined}><Input name={`lang.${i}.code`} defaultValue={l?.code ?? ''} placeholder="en" pattern="[a-z]{2,3}" /></Field>
                        <Field label={t('E-02.languages.level')}><Select name={`lang.${i}.level`} defaultValue={l?.level ?? 'professional'} options={LEVELS} /></Field>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>

            <Card>
              <p className="pa-profile-muted">{t('E-02.confirmHint')}</p>
              <div className="pa-profile-actions">
                <Button type="submit" variant="primary">{t('E-02.confirm')}</Button>
              </div>
            </Card>
          </form>

          <Card title={t('E-02.fields.describe')} headingLevel={2} variant="sunk">
            <form action={suggestFieldAction} className="pa-profile-form">
              <input type="hidden" name="back" value="/onboarding/profile" />
              <Field label={t('E-02.fields.describe')}><Textarea name="text" maxLength={300} required /></Field>
              <div className="pa-profile-actions"><Button type="submit" variant="secondary">{t('E-02.fields.describeButton')}</Button></div>
            </form>
          </Card>
        </div>
        <aside className="pa-profile-side">
          <ProfileSteps progress={progress} current="profile" timeZone={actor.timeZone} />
          <WhyBox why={t('E-02.upload.dataUse')} what={t('E-02.aiLabel')} howLong={t('E-02.upload.dataUse')} />
        </aside>
      </div>
    </AppSurfaceShell>
  );
}

function cvStateText(status: string, failureCode: string | null): string {
  if (status === 'scanning') return t('E-02.state.scanning');
  if (status === 'parsing') return t('E-02.state.parsing');
  if (status === 'parsed') return t('E-02.state.parsed');
  if (status === 'confirmed') return t('E-02.state.confirmed', { date: '' });
  if (status === 'rejected') return t('E-02.state.rejected');
  if (status === 'parse_failed') return tDynamic(`E-02.state.failed.${failureCode ?? 'provider_error'}`, 'E-02.state.failed.provider_error');
  return t('E-02.state.parsing');
}
