import type { Metadata } from 'next';
import { GetAvailability, GetProfile, GetVerificationStatus } from '@pantheons/contracts/profile';
import { Banner, Button, Card, Checkbox, Field, Input, PageHeader, Select, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { claimHandleAction, pauseLookingAction, requestLegalNameChangeAction, resumeLookingAction, saveLinksAction, updateIdentityAction } from '../../_profile/actions';
import { CredentialStatus, Outcome } from '../../_profile/components';
import { t } from '../../_profile/messages';

/**
 * E-47 Settings: profile (11 §4.10; blueprint 04 §5). The hub for a signed-up practitioner to keep their details,
 * fields, credentials, availability, links and public handle accurate; each item says how it was verified. Email,
 * phone and sign-in are IAM's (link out). The legal name is locked after identity verification (change → new
 * verification). Links each carry their own audience (private, referees and staff, or the Practice Record).
 */
export const pageId = 'E-47';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-47.header.title') };

const LINK_KINDS = (['linkedin', 'orcid', 'registry_listing', 'portfolio', 'other'] as const).map((v) => ({ value: v, label: t(`E-47.links.kind.${v}`) }));
const VISIBILITY = (['private', 'referees_and_staff', 'record'] as const).map((v) => ({ value: v, label: t(`E-47.links.visibility.${v}`) }));
const PAUSE_REASONS = (['busy', 'leave', 'other'] as const).map((v) => ({ value: v, label: t(`E-47.availability.pauseReason.${v}`) }));
type Params = Promise<Record<string, string | string[] | undefined>>;
const BLANKS = 2;

export default async function Page({ searchParams }: { searchParams: Params }) {
  const { actor } = await requireActor('/settings/profile');
  const params = await searchParams;
  const [profile, status, availability] = await Promise.all([runQuery(GetProfile, actor, {}), runQuery(GetVerificationStatus, actor, {}), runQuery(GetAvailability, actor, {})]);
  const p = profile.ok ? profile.value : null;
  const identity = p?.identity ?? null;
  const links = [...(p?.links ?? [])];
  const credentials = status.ok ? status.value.credentials.filter((c) => c.status !== 'withdrawn') : [];
  const a = availability.ok ? availability.value : null;
  const pausedUntil = a?.lookingPausedUntil ?? null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('E-47.header.title');
  const linkCount = links.length + BLANKS;

  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <div className="pa-profile-layout">
        <PageHeader title={title} lede={t('E-47.header.deck')} />
        <Outcome params={params} notices={{ paused: pausedUntil ? t('E-47.availability.paused', { date: when(pausedUntil) }) : t('component.profileForm.saved'), resumed: t('component.profileForm.saved'), handle: t('component.profileForm.saved'), name_change: t('component.profileForm.saved') }} />

        <Card title={t('E-47.identity.title')} headingLevel={2}>
          <p className="pa-profile-muted">{t('E-47.identity.why')}</p>
          <form action={updateIdentityAction} className="pa-profile-form">
            <div className="pa-profile-row pa-profile-row--2">
              <Field label={t('E-47.identity.preferred')} showOptional><Input name="preferredName" defaultValue={identity?.preferredName ?? ''} maxLength={120} /></Field>
              <Field label={t('E-47.identity.pronouns')} showOptional><Input name="pronouns" defaultValue={identity?.pronouns ?? ''} maxLength={40} /></Field>
            </div>
            <Field label={t('E-47.identity.professional')} showOptional><Input name="professionalName" defaultValue={p?.professionalName ?? ''} maxLength={120} /></Field>
            <div className="pa-profile-actions"><Button type="submit" variant="secondary">{t('component.profileForm.save')}</Button></div>
          </form>
          <dl className="pa-profile-dl">
            <dt>{t('E-47.identity.legal')}</dt>
            <dd>
              {identity?.legalName ?? t('component.profileForm.notSet')}
              {identity?.legalNameLocked ? <p className="pa-profile-muted">{t('E-47.identity.legalLocked')}</p> : null}
            </dd>
          </dl>
          {identity?.legalNameLocked ? (
            identity.pendingLegalName ? (
              <Banner tone="notice">{t('E-08.nameChange.pending', { name: identity.pendingLegalName })}</Banner>
            ) : (
              <form action={requestLegalNameChangeAction} className="pa-profile-form">
                <input type="hidden" name="back" value="/settings/profile" />
                <Field label={t('E-08.nameChange.name')} required><Input name="newLegalName" maxLength={200} required /></Field>
                <Field label={t('E-08.nameChange.reason')} required><Input name="reason" maxLength={500} required /></Field>
                <div className="pa-profile-actions"><Button type="submit" variant="tertiary" size="sm">{t('E-47.identity.legalChange')}</Button></div>
              </form>
            )
          ) : null}
        </Card>

        <Card title={t('E-47.contact.title')} headingLevel={2}>
          <p className="pa-profile-muted">{t('E-47.contact.why')}</p>
          <div className="pa-profile-actions">
            <Button href="/settings/security" variant="secondary">{t('E-47.contact.security')}</Button>
            <Button href="/verify/phone" variant="tertiary">{t('E-47.contact.phone')}</Button>
          </div>
        </Card>

        <Card title={t('E-47.fields.title')} headingLevel={2}>
          <p className="pa-profile-muted">{t('E-47.fields.why')}</p>
          {credentials.length === 0 ? <p className="pa-profile-muted">{t('E-03.list.empty')}</p> : (
            <ul className="pa-profile-list">
              {credentials.map((c) => (
                <li key={c.credentialId} className="pa-profile-entry__meta">
                  <strong>{c.typeLabel}</strong>
                  <CredentialStatus status={c.status} />
                </li>
              ))}
            </ul>
          )}
          <div className="pa-profile-actions">
            <Button href="/onboarding/credentials" variant="secondary">{t('E-47.fields.add')}</Button>
            <Button href="/verify/credentials" variant="tertiary">{t('E-47.fields.status')}</Button>
          </div>
        </Card>

        <Card title={t('E-47.availability.title')} headingLevel={2}>
          <p className="pa-profile-muted">{t('E-47.availability.why')}</p>
          {pausedUntil ? (
            <>
              <Banner tone="notice">{t('E-47.availability.paused', { date: when(pausedUntil) })}</Banner>
              <form action={resumeLookingAction} className="pa-profile-actions"><Button type="submit" variant="secondary">{t('E-47.availability.resume')}</Button></form>
            </>
          ) : (
            <form action={pauseLookingAction} className="pa-profile-form">
              <div className="pa-profile-row pa-profile-row--2">
                <Field label={t('E-47.availability.pause')}><Input name="until" type="date" required /></Field>
                <Field label={t('E-47.availability.pauseReason')}><Select name="reason" options={PAUSE_REASONS} /></Field>
              </div>
              <div className="pa-profile-actions"><Button type="submit" variant="tertiary" size="sm">{t('E-47.availability.pauseButton')}</Button></div>
            </form>
          )}
          <div className="pa-profile-actions"><Button href="/onboarding/availability" variant="secondary">{t('E-47.availability.edit')}</Button></div>
        </Card>

        <Card title={t('E-47.links.title')} headingLevel={2}>
          <p className="pa-profile-muted">{t('E-47.links.why')}</p>
          <form action={saveLinksAction} className="pa-profile-form">
            <input type="hidden" name="link.count" value={linkCount} />
            <ul className="pa-profile-list">
              {Array.from({ length: linkCount }, (_, i) => {
                const l = links[i];
                return (
                  <li key={i} className="pa-profile-entry">
                    {l ? <input type="hidden" name={`link.${i}.id`} value={l.id} /> : null}
                    <div className="pa-profile-row pa-profile-row--2">
                      <Field label={t('E-47.links.kind')}><Select name={`link.${i}.kind`} defaultValue={l?.kind ?? 'linkedin'} options={LINK_KINDS} /></Field>
                      <Field label={t('E-47.links.visibility')}><Select name={`link.${i}.visibility`} defaultValue={l?.visibility ?? 'private'} options={VISIBILITY} /></Field>
                    </div>
                    <Field label={t('E-47.links.url')}><Input name={`link.${i}.url`} type="url" defaultValue={l?.url ?? ''} placeholder="https://" maxLength={500} /></Field>
                    {l ? <Checkbox name={`link.${i}.remove`} label={t('component.profileForm.remove')} /> : null}
                  </li>
                );
              })}
            </ul>
            <div className="pa-profile-actions"><Button type="submit" variant="secondary">{t('E-47.links.add')}</Button></div>
          </form>
        </Card>

        <Card title={t('E-47.handle.title')} headingLevel={2}>
          <p className="pa-profile-muted">{t('E-47.handle.why')}</p>
          <form action={claimHandleAction} className="pa-profile-form">
            <input type="hidden" name="lockVersion" value={p?.lockVersion ?? 0} />
            <Field label={t('E-47.handle.label')}><Input name="handle" defaultValue={p?.handle ?? ''} maxLength={60} pattern="[a-z0-9][a-z0-9-]{1,28}[a-z0-9]" /></Field>
            <div className="pa-profile-actions"><Button type="submit" variant="secondary">{t('E-47.handle.claim')}</Button></div>
          </form>
        </Card>
      </div>
    </AppSurfaceShell>
  );
}
