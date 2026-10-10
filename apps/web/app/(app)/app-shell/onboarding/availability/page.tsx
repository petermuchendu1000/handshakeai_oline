import type { Metadata } from 'next';
import { GetAvailability } from '@pantheons/contracts/profile';
import { Button, Card, Checkbox, ChoiceGroup, Field, Gate, Input, PageHeader, Select } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { saveAvailabilityAction, saveMinimumRateAction } from '../../_profile/actions';
import { Outcome, ProfileSteps } from '../../_profile/components';
import { t } from '../../_profile/messages';
import { currencyOptions, minorToInput, timeZoneOptions } from '../../_profile/reference';
import { loadProgress } from '../../_profile/server';

/**
 * E-04 Profile: availability and preferences (11 §2.3, §4.7; blueprint 03). A forecast input for matching, never a
 * schedule. The private minimum rate is seen only by the owner and the matching system (PRF-13, C20). "Sensitive
 * material" (25) and contact preferences (22) are not this module's: the first is gated pre-live, the second points
 * to Settings. "Finish profile" lands on Home.
 */
export const pageId = 'E-04';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-04.header.title') };

type Params = Promise<Record<string, string | string[] | undefined>>;
const BANDS = (['under_10', '10_20', '20_30', '30_plus'] as const).map((v) => ({ value: v, label: t(`E-04.hours.${v}`) }));
const PARTS = ['morning', 'afternoon', 'evening'] as const;
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const TYPES = ['ongoing', 'short', 'single_qualification', 'referee_review'] as const;

export default async function Page({ searchParams }: { searchParams: Params }) {
  const { actor } = await requireActor('/onboarding/availability');
  const params = await searchParams;
  const [availability, progress] = await Promise.all([runQuery(GetAvailability, actor, {}), loadProgress(actor)]);
  const a = availability.ok ? availability.value : null;
  const mask = a?.workingWindowsMask ?? 0;
  const on = (day: number, part: number) => (mask & (1 << (day * 3 + part))) !== 0;
  const selectedTypes = new Set(a?.preferredEngagementTypes ?? []);
  const rate = a?.minRate ?? null;
  const title = t('E-04.header.title');

  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <div className="pa-profile-layout pa-profile-layout--rail">
        <div className="pa-profile-main">
          <PageHeader title={title} lede={t('E-04.header.deck')} />
          <Outcome params={params} notices={{ rate_saved: t('component.profileForm.saved') }} />

          <form action={saveAvailabilityAction} className="pa-profile-form">
            <input type="hidden" name="back" value="/onboarding/availability" />
            <Card title={t('E-04.hours.title')} headingLevel={2}>
              <p className="pa-profile-muted">{t('E-04.hours.why')}</p>
              <Field label={t('E-04.hours.band')}><Select name="hoursBand" defaultValue={a?.hoursBand ?? ''} options={BANDS} placeholder={t('component.profileForm.notSet')} /></Field>
              <div className="pa-profile-row pa-profile-row--2">
                <Field label={t('E-04.hours.timeZone')}><Select name="timeZone" defaultValue={a?.timeZone ?? actor.timeZone} options={timeZoneOptions()} /></Field>
                <Field label={t('E-04.hours.startOn')} showOptional><Input name="startOn" type="date" defaultValue={a?.startOn ?? ''} /></Field>
              </div>
            </Card>

            <Card title={t('E-04.windows.title')} headingLevel={2}>
              <div className="pa-profile-scroll">
                <table className="pa-profile-grid">
                  <thead>
                    <tr>
                      <th><span className="pa-visually-hidden">{t('E-04.windows.title')}</span></th>
                      {PARTS.map((part) => <th key={part} scope="col">{t(`E-04.windows.${part}`)}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {DAYS.map((day, di) => (
                      <tr key={day}>
                        <th scope="row">{t(`E-04.windows.${day}`)}</th>
                        {PARTS.map((part, pi) => (
                          <td key={part}><Checkbox name={`w.${day}.${part}`} defaultChecked={on(di, pi)} label={<span className="pa-visually-hidden">{`${t(`E-04.windows.${day}`)} ${t(`E-04.windows.${part}`)}`}</span>} /></td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card title={t('E-04.types.title')} headingLevel={2}>
              <ChoiceGroup legend={t('E-04.types.title')}>
                <div className="pa-profile-checks pa-profile-checks--2">
                  {TYPES.map((type) => <Checkbox key={type} name="types" value={type} label={t(`E-04.types.${type}`)} defaultChecked={selectedTypes.has(type)} />)}
                </div>
              </ChoiceGroup>
            </Card>

            <Card>
              <div className="pa-profile-actions">
                <Button type="submit" variant="secondary">{t('E-04.save')}</Button>
                <Button type="submit" name="finish" value="1" variant="primary">{t('E-04.finish')}</Button>
              </div>
            </Card>
          </form>

          <Card title={t('E-04.rate.title')} headingLevel={2}>
            <p className="pa-profile-muted">{t('E-04.rate.why')}</p>
            <form action={saveMinimumRateAction} className="pa-profile-form">
              <input type="hidden" name="back" value="/onboarding/availability" />
              <div className="pa-profile-row pa-profile-row--2">
                <Field label={t('E-04.rate.currency')} showOptional><Select name="currency" defaultValue={rate?.currency ?? ''} options={currencyOptions()} placeholder={t('E-04.rate.none')} /></Field>
                <Field label={t('E-04.rate.amount')} showOptional><Input name="amount" inputMode="decimal" defaultValue={rate ? minorToInput(rate.amountMinor, rate.currency) : ''} /></Field>
              </div>
              <div className="pa-profile-actions"><Button type="submit" variant="secondary">{t('E-04.rate.save')}</Button></div>
            </form>
          </Card>

          <Card title={t('E-04.protected.title')} headingLevel={2} variant="sunk">
            <Gate commitment="C14" prelive={t('E-04.protected.prelive')} live={t('E-04.protected.body')} as="div" />
          </Card>

          <Card title={t('E-04.contact.title')} headingLevel={2} variant="sunk">
            <p>{t('E-04.contact.body')}</p>
          </Card>
        </div>
        <aside className="pa-profile-side">
          <ProfileSteps progress={progress} current="availability" timeZone={actor.timeZone} />
        </aside>
      </div>
    </AppSurfaceShell>
  );
}
