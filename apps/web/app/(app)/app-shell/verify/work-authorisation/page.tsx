import type { Metadata } from 'next';
import { GetProfile, GetVerificationStatus } from '@pantheons/contracts/profile';
import { Banner, Button, Card, Checkbox, Field, Input, PageHeader, Select, StatusChip, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { declareWorkAuthorisationAction, requestLegalNameChangeAction } from '../../_profile/actions';
import { Outcome, ProfileSteps, WhyBox } from '../../_profile/components';
import { t } from '../../_profile/messages';
import { countryName, countryOptions } from '../../_profile/reference';
import { loadProgress } from '../../_profile/server';

/**
 * E-08 Work authorisation and tax residency (11 §2.2, §4.6; blueprint 03). The declaration (three required items, each
 * recorded with the hash of the exact copy shown) decides eligibility and the pay rail; tax forms come later. The
 * legal name is locked after identity verification — a change is requested here and needs a fresh verification.
 */
export const pageId = 'E-08';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-08.header.title') };

const DECLARATIONS = ['legal_to_contract', 'work_from_country', 'tell_us_of_changes'] as const;
type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: Params }) {
  const { actor } = await requireActor('/verify/work-authorisation');
  const params = await searchParams;
  const [profile, status, progress] = await Promise.all([runQuery(GetProfile, actor, {}), runQuery(GetVerificationStatus, actor, {}), loadProgress(actor)]);
  const identity = profile.ok ? profile.value.identity : null;
  const wa = status.ok ? status.value.workAuthorisation : null;
  const legalLocked = identity?.legalNameLocked ?? false;
  const pendingLegalName = identity?.pendingLegalName ?? null;
  const countries = countryOptions();
  const title = t('E-08.header.title');

  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <div className="pa-profile-layout pa-profile-layout--rail">
        <div className="pa-profile-main">
          <PageHeader title={title} lede={t('E-08.header.facts')} />
          <Outcome params={params} notices={{ declared: t('component.profileForm.saved'), name_change: pendingLegalName ? t('E-08.nameChange.pending', { name: pendingLegalName }) : t('component.profileForm.saved') }} />

          {wa?.status === 'current' ? (
            <Card headingLevel={2}>
              <StatusChip tone="standing">{t('component.profileStatus.verified')}</StatusChip>
              <p>{t('E-08.current', { residence: countryName(wa.residenceCountry) ?? '—', tax: countryName(wa.taxResidenceCountry) ?? '—', date: wa.declaredAt ? formatDate(wa.declaredAt, { timeZone: actor.timeZone }) : '—' })}</p>
              {wa.eligibilityStatus ? <Banner tone={wa.eligibilityStatus === 'eligible' ? 'standing' : 'notice'}>{t(`E-08.eligibility.${wa.eligibilityStatus}`)}</Banner> : null}
            </Card>
          ) : null}

          <form action={declareWorkAuthorisationAction} className="pa-profile-form">
            <Card title={t('E-08.legalName')} headingLevel={2}>
              {legalLocked ? (
                <>
                  <p>{identity?.legalName ?? '—'}</p>
                  <p className="pa-profile-muted">{t('E-08.legalNameLocked')}</p>
                </>
              ) : (
                <Field label={t('E-08.legalName')} required><Input name="legalName" defaultValue={identity?.legalName ?? ''} maxLength={200} required={identity?.legalName == null} /></Field>
              )}
            </Card>

            <Card title={t('E-08.residence')} headingLevel={2}>
              <Field label={t('E-08.residence')} required><Select name="residenceCountry" defaultValue={wa?.residenceCountry ?? identity?.countryOfResidence ?? ''} options={countries} placeholder={t('component.profileForm.notSet')} required /></Field>
              <div className="pa-profile-row pa-profile-row--2">
                <Field label={t('E-08.region')} showOptional><Input name="residenceRegion" maxLength={100} /></Field>
                <Field label={t('E-08.city')} showOptional><Input name="residenceCity" maxLength={100} /></Field>
              </div>
              <Field label={t('E-08.postal')} showOptional><Input name="postalCode" maxLength={20} /></Field>
            </Card>

            <Card title={t('E-08.tax')} headingLevel={2}>
              <Checkbox name="taxSame" label={t('E-08.taxSame')} defaultChecked />
              <Field label={t('E-08.tax')} showOptional><Select name="taxResidenceCountry" defaultValue={wa?.taxResidenceCountry ?? ''} options={countries} placeholder={t('E-08.taxSame')} /></Field>
            </Card>

            <Card title={t('E-08.declarations.title')} headingLevel={2}>
              {DECLARATIONS.map((key) => (
                <Checkbox key={key} name={`decl.${key}`} required label={t(`E-08.declarations.${key}`)} hint={t(`E-08.declarations.${key}.callout`)} />
              ))}
            </Card>

            <Card>
              <p className="pa-profile-muted">{t('E-08.next')}</p>
              <div className="pa-profile-actions"><Button type="submit" variant="primary">{t('E-08.confirm')}</Button></div>
            </Card>
          </form>

          {legalLocked ? (
            <Card title={t('E-08.nameChange.title')} headingLevel={2} variant="sunk">
              {pendingLegalName ? (
                <Banner tone="notice">{t('E-08.nameChange.pending', { name: pendingLegalName })}</Banner>
              ) : (
                <form action={requestLegalNameChangeAction} className="pa-profile-form">
                  <input type="hidden" name="back" value="/verify/work-authorisation" />
                  <Field label={t('E-08.nameChange.name')} required><Input name="newLegalName" maxLength={200} required /></Field>
                  <Field label={t('E-08.nameChange.reason')} required><Input name="reason" maxLength={500} required /></Field>
                  <div className="pa-profile-actions"><Button type="submit" variant="secondary">{t('E-08.nameChange.submit')}</Button></div>
                </form>
              )}
            </Card>
          ) : null}
        </div>
        <aside className="pa-profile-side">
          <ProfileSteps progress={progress} current="workAuthorisation" timeZone={actor.timeZone} />
          <WhyBox why={t('E-08.why.why')} what={t('E-08.why.what')} howLong={t('E-08.why.howLong')} />
        </aside>
      </div>
    </AppSurfaceShell>
  );
}
