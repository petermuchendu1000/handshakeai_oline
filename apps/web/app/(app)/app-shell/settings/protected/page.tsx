import type { Metadata } from 'next';
import { GetProtectedSettings } from '@pantheons/contracts/ops';
import { Banner, Button, Card, Checkbox, EmptyState, Field, Input, PageHeader, StatusChip, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { hasKey, t } from '../../_ops/messages';
import { attestCounsellingAction, openWelfareRequestAction, stepAwayAction, updateProtectedSettingsAction } from './_actions';

/**
 * E-56 Protected Assignments (25 §4.9; C14). The practitioner's own control over sensitive work: what it is, the
 * terms (opt-in, premium pay, exposure caps, paid confidential counselling), the categories they have chosen, their
 * usage this week, and a one-tap "step away" that carries no penalty. Counselling attendance is attested by the
 * practitioner (we never see what is discussed). Copy about counselling and caps is pre-live until those parameters
 * are set (fails closed, AP11).
 */
export const pageId = 'E-56';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-56.header.title') };

const PATH = '/settings/protected';
const hours = (sec: number | null): string => (sec === null ? '–' : `${Math.round((sec / 3600) * 10) / 10} h`);

const NOTICES: Record<string, string> = {
  saved: 'E-56.settings.optedIn',
  stepped_away: 'E-56.settings.steppedAway',
  welfare_opened: 'E-56.support.counselling',
  attested: 'E-56.support.counselling',
};
const noticeText = (notice: string | null): string | null => {
  const key = notice ? NOTICES[notice] : undefined;
  return key && hasKey(key) ? t(key) : null;
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor(PATH);
  const sp = await searchParams;
  const notice = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  const errorCode = typeof sp['error'] === 'string' ? sp['error'] : null;

  const result = await runQuery(GetProtectedSettings, actor, {});
  const data = result.ok ? result.value : null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('E-56.header.title');

  const consent = data?.consent ?? null;
  const optedIn = consent?.status === 'opted_in';
  const steppedAway = consent?.status === 'stepped_away';
  const chosen = new Set(consent?.categories ?? []);
  const defaults = data?.defaults ?? null;
  const capsSet = defaults?.dailyCapSeconds != null && defaults?.weeklyCapSeconds != null;
  const counsellingSet = defaults?.counsellingSessionsOffered != null;
  const label = (key: string, fallback: string) => (hasKey(key) ? t(key) : fallback);

  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <PageHeader title={title} lede={t('E-56.header.lede')} />
      {noticeText(notice) ? <Banner tone="standing">{noticeText(notice)}</Banner> : null}
      {errorCode ? <Banner tone="restricted">{errorCode}</Banner> : null}

      {/* What this is. */}
      <Card title={t('E-56.what.title')} headingLevel={2}>
        <p>{t('E-56.what.body')}</p>
      </Card>

      {/* Terms: caps and counselling, pre-live until the parameters are set. */}
      <Card title={t('E-56.terms.title')} headingLevel={2}>
        <p>
          {capsSet
            ? t('E-56.terms.caps', { daily: hours(defaults!.dailyCapSeconds), weekly: hours(defaults!.weeklyCapSeconds) })
            : t('E-56.terms.capsUnset')}
        </p>
        <p>
          {counsellingSet
            ? t('E-56.terms.counselling', { sessions: defaults!.counsellingSessionsOffered! })
            : t('E-56.terms.counsellingGatePrelive')}
        </p>
      </Card>

      {/* Your settings. */}
      <Card title={t('E-56.settings.title')} headingLevel={2}>
        <p>
          <StatusChip tone={optedIn ? 'standing' : steppedAway ? 'notice' : 'neutral'}>
            {optedIn ? t('E-56.settings.optedIn') : steppedAway ? t('E-56.settings.steppedAway') : t('E-56.settings.notOptedIn')}
          </StatusChip>
        </p>

        {!data || data.categories.length === 0 ? (
          <EmptyState title={t('E-56.what.empty')} />
        ) : data.eligibility.eligible === false && !optedIn ? (
          <p>
            {data.eligibility.reason === 'training_required'
              ? t('E-56.notEligible.training')
              : data.eligibility.reason === 'caps_not_set'
                ? t('E-56.terms.capsUnset')
                : t('E-56.notEligible.noCategories')}
          </p>
        ) : optedIn ? (
          <form action={updateProtectedSettingsAction}>
            <fieldset>
              <legend>{t('E-56.settings.categories')}</legend>
              {data.categories.map((c) => (
                <Checkbox key={c.categoryKey} name="categories" value={c.categoryKey} defaultChecked={chosen.has(c.categoryKey)} label={label(c.labelKey, c.categoryKey)} />
              ))}
            </fieldset>
            <Field label={t('E-56.settings.personalCap')} showOptional>
              <Input name="personalDailyCapHours" type="number" min={0} step={0.5} defaultValue={consent?.personalDailyCapSeconds != null ? Math.round((consent.personalDailyCapSeconds / 3600) * 10) / 10 : ''} />
            </Field>
            <Checkbox name="warnBeforeEach" defaultChecked={consent?.warnBeforeEach ?? false} label={t('E-56.settings.warn')} />
            <Button type="submit" variant="secondary">
              {t('component.ops.gateLiveNote')}
            </Button>
          </form>
        ) : (
          <ul>
            {data.categories.map((c) => (
              <li key={c.categoryKey}>{label(c.labelKey, c.categoryKey)}</li>
            ))}
          </ul>
        )}
      </Card>

      {/* This week's exposure. */}
      {data ? (
        <Card title={t('E-56.exposure.title')} headingLevel={2}>
          {data.exposure.weeklyCapReached || data.exposure.dailyCapReached ? (
            <Banner tone="notice">{t('E-56.exposure.capReached', { resetOn: when(data.exposure.resetOn) })}</Banner>
          ) : (
            <p>
              {t('E-56.exposure.usage', {
                used: hours(data.exposure.weekSeconds),
                cap: hours(consent?.personalWeeklyCapSeconds ?? defaults?.weeklyCapSeconds ?? null),
                resetOn: when(data.exposure.resetOn),
              })}
            </p>
          )}
        </Card>
      ) : null}

      {/* Step away: always allowed, no penalty (C14). */}
      {optedIn ? (
        <Card title={t('E-56.step.title')} headingLevel={2}>
          <p>{t('E-56.step.body')}</p>
          <form action={stepAwayAction}>
            <Button type="submit" variant="danger">
              {t('E-56.step.cta')}
            </Button>
          </form>
          <form action={stepAwayAction}>
            <input type="hidden" name="talkToSomeone" value="true" />
            <Button type="submit" variant="tertiary">
              {t('E-56.step.talk')}
            </Button>
          </form>
        </Card>
      ) : null}

      {/* Support: counselling and referrals. */}
      <Card title={t('E-56.support.title')} headingLevel={2}>
        {counsellingSet ? (
          <form action={openWelfareRequestAction}>
            <input type="hidden" name="kind" value="counselling" />
            <Button type="submit" variant="secondary">
              {t('E-56.support.counselling')}
            </Button>
          </form>
        ) : (
          <p>{t('E-56.terms.counsellingGatePrelive')}</p>
        )}

        <h3>{t('E-56.support.referrals')}</h3>
        {!data || data.referrals.length === 0 ? (
          <EmptyState title={t('E-56.support.noReferrals')} />
        ) : (
          <ul>
            {data.referrals.map((r) => (
              <li key={r.id}>
                {r.status} · {t('E-56.terms.counselling', { sessions: r.sessionsOffered })}
                {r.attendanceAttestedAt ? ` · ${when(r.attendanceAttestedAt)}` : (
                  <form action={attestCounsellingAction}>
                    <input type="hidden" name="referralId" value={r.id} />
                    <input type="hidden" name="sessionNo" value="1" />
                    <Button type="submit" variant="tertiary" size="sm">
                      {t('E-56.support.counselling')}
                    </Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </AppSurfaceShell>
  );
}
