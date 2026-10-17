import type { Metadata } from 'next';
import { GetDeliverabilityStatus, GetNotificationPreferences } from '@pantheons/contracts/comms';
import { Banner, Button, Card, Checkbox, EmptyState, Field, Input, PageHeader, Select, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference, runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import '../../_comms/comms.css';
import { dateTime } from '../../_comms/format';
import { errorText, t, tDynamic } from '../../_comms/messages';
import { savePreferencesAction, saveQuietHoursAction } from './_actions';

/**
 * E-48 Settings: notifications, `/settings/notifications` (22 §4.9).
 *
 * The category × channel matrix with the rights cells locked **on** and the reason stated beside them: a notice
 * about someone's terms, pay or standing cannot be switched off, and the page never offers a control that would
 * try (C3; 22 §5.1 `COMMS.CHANNEL_LOCKED`). A channel the account cannot use yet (SMS without a verified phone,
 * push before S-29) is shown disabled with the reason, not hidden.
 *
 * Saving is one explicit Save for the matrix and one for quiet hours, both plain form posts, so the page works
 * with JavaScript off. Availability ("Looking for new engagements") is 11's command and is not built yet, so the
 * section links to the availability page instead of showing a control that would not work.
 */
export const pageId = 'E-48';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-48.header.title') };

const PATH = '/settings/notifications';
const CHANNELS = ['in_app', 'email', 'sms', 'push'] as const;
const CHANNEL_LABEL = { in_app: 'E-48.matrix.inApp', email: 'E-48.matrix.email', sms: 'E-48.matrix.sms', push: 'E-48.matrix.push' } as const;
const NOTICES: Readonly<Record<string, string>> = { saved: 'E-48.saved', quiet_hours_saved: 'E-48.saved' };
const DIGESTS = ['off', 'daily', 'weekly'] as const;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor(PATH);
  const sp = await searchParams;
  const notice = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  const errorCode = typeof sp['error'] === 'string' ? sp['error'] : null;
  const errorRef = typeof sp['ref'] === 'string' ? sp['ref'] : null;
  /** Deep link from an email's "change my preferences" footer: `?category=offers_and_briefs`. */
  const highlight = typeof sp['category'] === 'string' ? sp['category'] : null;
  const unsubscribed = typeof sp['unsubscribed'] === 'string' ? sp['unsubscribed'] : null;

  const audience = actor.kind === 'lab_member' ? 'lab_member' : actor.kind === 'staff' ? 'staff' : 'practitioner';
  const [prefs, deliverability] = await Promise.all([
    runQuery(GetNotificationPreferences, actor, { audience }),
    runQuery(GetDeliverabilityStatus, actor, {}),
  ]);
  const data = prefs.ok ? prefs.value : null;
  const loadRef = prefs.ok ? null : await errorReference(prefs.error, actor.correlationId, 'E-48');
  const mail = deliverability.ok ? deliverability.value : null;
  const title = t('E-48.header.title');
  const noticeKey = notice !== null ? NOTICES[notice] : undefined;

  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <PageHeader title={title} lede={t('E-48.intro.body')} />

      {noticeKey !== undefined ? <Banner tone="standing">{t('E-48.saved')}</Banner> : null}
      {unsubscribed !== null && highlight !== null ? (
        <Banner tone="standing">{t('E-48.unsubscribed', { channel: t('E-48.matrix.email'), category: tDynamic(`E-48.category.${highlight}`, 'E-48.matrix.category') })}</Banner>
      ) : null}
      {errorCode !== null ? <Banner tone="restricted">{errorText(errorCode, errorRef)}</Banner> : null}
      {!prefs.ok ? <Banner tone="notice">{errorText(prefs.error.code, loadRef)}</Banner> : null}

      {/* Email deliverability (E-49 §deliverability keys; the banner E-47 shows too). */}
      <Card title={t('E-49.deliverability.title')} headingLevel={2}>
        {mail === null ? (
          <p>{t('E-48.matrix.lockedWhy')}</p>
        ) : mail.emailReachable ? (
          <p>{t('E-49.deliverability.ok')}</p>
        ) : (
          <>
            <p>{t('E-49.deliverability.problem')}</p>
            {mail.lastProblem !== null ? (
              <p>{t('E-48.deliverability.lastProblem', { event: mail.lastProblem.event, when: dateTime(mail.lastProblem.occurredAt, actor.timeZone) })}</p>
            ) : null}
          </>
        )}
      </Card>

      {/* Availability: 11 owns the command (E-47), so this links rather than pretending to control it. */}
      <Card title={t('E-48.availability.title')} headingLevel={2}>
        <p>{t('E-48.availability.body')}</p>
        <Button href="/settings/profile" variant="secondary">
          {t('E-48.availability.action')}
        </Button>
      </Card>

      {/* The matrix. */}
      <Card title={t('E-48.matrix.title')} headingLevel={2}>
        {data === null || data.categories.length === 0 ? (
          <EmptyState title={t('E-48.matrix.empty')} />
        ) : (
          <form action={savePreferencesAction}>
            <Table caption={t('E-48.matrix.title')} captionHidden density="compact">
              <thead>
                <tr>
                  <Th scope="col">{t('E-48.matrix.category')}</Th>
                  {CHANNELS.map((channel) => (
                    <Th key={channel} scope="col">
                      {t(CHANNEL_LABEL[channel])}
                    </Th>
                  ))}
                  <Th scope="col">{t('E-48.digest.title')}</Th>
                </tr>
              </thead>
              <tbody>
                {data.categories.map((category) => {
                  const cells = new Map(category.cells.map((c) => [c.channel, c]));
                  const digest = category.cells.find((c) => c.digest !== 'off')?.digest ?? 'off';
                  return (
                    <tr key={category.category} className={highlight === category.category ? 'pa-matrix-row--highlight' : undefined}>
                      <Th scope="row">
                        {tDynamic(`E-48.category.${category.category}`, 'E-48.matrix.category')}
                        {/*
                          * "Always on" is a constraint the practitioner cannot switch off, not something they
                          * achieved: `tone="standing"` put a success tick on a locked row. It is informational
                          * (E-48.matrix.lockedWhy says why), so it takes the review tone's info glyph.
                          */}
                        {category.hasLockedChannels ? (
                          <>
                            {' '}
                            <StatusChip tone="review">{t('E-48.matrix.locked')}</StatusChip>
                          </>
                        ) : null}
                      </Th>
                      {CHANNELS.map((channel) => {
                        const cell = cells.get(channel);
                        const key = `${category.category}:${channel}`;
                        const label = `${tDynamic(`E-48.category.${category.category}`, 'E-48.matrix.category')} · ${t(CHANNEL_LABEL[channel])}`;
                        if (cell === undefined) return <Td key={channel}>–</Td>;
                        if (cell.isLocked)
                          return (
                            <Td key={channel}>
                              <StatusChip tone="review">{t('E-48.matrix.locked')}</StatusChip>
                              <span className="pa-visually-hidden">{label}</span>
                            </Td>
                          );
                        if (!cell.isAvailable)
                          return (
                            <Td key={channel}>
                              <span>{cell.unavailableReason === 'phone_not_verified' ? t('E-48.matrix.smsDisabled') : tDynamic(`E-48.matrix.unavailable.${cell.unavailableReason ?? 'not_offered'}`, 'E-48.matrix.smsDisabled')}</span>
                            </Td>
                          );
                        return (
                          <Td key={channel}>
                            <input type="hidden" name="offered" value={key} />
                            <Checkbox name="cell" value={key} defaultChecked={cell.isEnabled} label={<span className="pa-visually-hidden">{label}</span>} />
                          </Td>
                        );
                      })}
                      <Td>
                        {category.digestible ? (
                          <Select name={`digest:${category.category}`} defaultValue={digest} aria-label={`${t('E-48.digest.title')} · ${tDynamic(`E-48.category.${category.category}`, 'E-48.matrix.category')}`} options={DIGESTS.map((d) => ({ value: d, label: t(`E-48.digest.${d}`) }))} />
                        ) : (
                          '–'
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            <p>{t('E-48.matrix.lockedWhy')}</p>
            <Button type="submit">{t('E-48.save')}</Button>
          </form>
        )}
      </Card>

      {/* Quiet hours. */}
      <Card title={t('E-48.quietHours.title')} headingLevel={2}>
        <p>{t('E-48.quietHours.body')}</p>
        <form action={saveQuietHoursAction}>
          <Checkbox name="isEnabled" value="yes" defaultChecked={data?.quietHours.isEnabled ?? false} label={t('E-48.quietHours.enable')} />
          <Field label={t('E-48.quietHours.from')}>
            <Input name="startLocal" type="time" defaultValue={data?.quietHours.startLocal.slice(0, 5) ?? '22:00'} />
          </Field>
          <Field label={t('E-48.quietHours.to')}>
            <Input name="endLocal" type="time" defaultValue={data?.quietHours.endLocal.slice(0, 5) ?? '07:00'} />
          </Field>
          <Field label={t('E-48.quietHours.zone')} hint={t('E-48.quietHours.zoneHint')}>
            <Input name="timeZone" defaultValue={data?.quietHours.timeZone ?? actor.timeZone} />
          </Field>
          <Button type="submit" variant="secondary">
            {t('E-48.quietHours.save')}
          </Button>
        </form>
      </Card>
    </AppSurfaceShell>
  );
}
