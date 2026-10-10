import type { Metadata } from 'next';
import Link from 'next/link';
import { GetContactOptions, PreviewTicketContext } from '@pantheons/contracts/support';
import { Banner, Button, Card, Field, Gate, Input, PageHeader, Radio, ChoiceGroup, Select, StatusChip, Textarea } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import '../../_comms/comms.css';
import { dateTime } from '../../_support/format';
import { errorText, t, tDynamic, targetText } from '../../_support/messages';
import { runSupportQuery } from '../../_support/server';
import { openTicketAction, openWelfareRequestAction } from './_actions';

/**
 * E-53 Contact a person, `/help/contact` (24 §4.2).
 *
 * Topic first, then the message, so the reply time, the routing and the context links are all known before
 * anything is written. Both steps are plain forms (topic by GET, message by POST), so the page works without
 * JavaScript and a failed send keeps the text (24 §4.2 item 7).
 *
 * Three rules this page keeps literally:
 *   - **Safety and welfare bypasses the queue and AI** (C14, 24 §4.2 item 4): that topic renders its own form,
 *     which calls 25's welfare command; there is no ticket and no AI control anywhere near it.
 *   - **AI never stands in front of a person** (C8, 24 §4.3): the instant-answer control is optional, labelled as
 *     AI, and sending is available whether or not it was used. The assistant has no runtime in the app yet, so the
 *     section says it is unavailable instead of pretending to answer.
 *   - **The reply time is read from the route's parameter** (00 §12.3), never written into the copy.
 */
export const pageId = 'E-53';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-53.header.title') };

const PATH = '/help/contact';
const WELFARE = 'safety_welfare';
const PRIORITIES = ['p1', 'p2', 'p3', 'p4'] as const;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor(PATH);
  const sp = await searchParams;
  const one = (name: string): string | null => (typeof sp[name] === 'string' ? (sp[name] as string) : null);
  const topic = one('topic');
  const sent = one('sent');
  const sentRef = one('ref');
  const sentDue = one('due');
  const errorCode = one('error');
  const errorRef = one('eref');
  /** Entry context from the page that sent the reader here (24 §4.2 item 1). */
  const errorRefCode = one('error_ref') ?? '';
  const contextKind = one('kind');
  const contextId = one('id');

  const options = await runSupportQuery(GetContactOptions, actor, { pageId: 'E-53' });
  const data = options.ok ? options.value : null;
  const loadRef = options.ok ? null : await errorReference(options.error, actor.correlationId, 'E-53');
  const routes = data?.routes ?? [];
  const route = topic !== null ? (routes.find((r) => r.key === topic) ?? null) : null;

  const context =
    route !== null && contextKind !== null && contextId !== null
      ? await runSupportQuery(PreviewTicketContext, actor, { routeKey: route.key, context: [{ kind: contextKind, id: contextId }] })
      : null;
  const chips = context !== null && context.ok ? context.value.chips.filter((c) => c.visible) : [];

  const title = t('E-53.header.title');
  const when = (iso: string) => dateTime(iso, actor.timeZone);
  const label = (key: string) => tDynamic(key, 'E-53.topic.label');

  return (
    <AppSurfaceShell title={title} currentHref="/help">
      <PageHeader title={title} lede={t('E-53.intro.body')} />

      {data?.incidentBanner === true ? <Banner tone="notice">{t('E-53.incident')}</Banner> : null}
      {errorCode !== null ? (
        <Banner tone="restricted">
          {t('E-53.notThroughTitle')} {errorText(errorCode, errorRef)} {t('E-53.notThroughBody')}
        </Banner>
      ) : null}
      {!options.ok ? <Banner tone="notice">{errorText(options.error.code, loadRef)}</Banner> : null}

      {/* Sent state: the reference and the reply-by date, from the command, never guessed. */}
      {sent !== null && sentRef !== null ? (
        <Card title={t('E-53.sent.title')} headingLevel={2}>
          <p>{t('E-53.sent.body', { ref: sentRef, when: sentDue !== null ? when(sentDue) : '—' })}</p>
          {sent === 'welfare' ? (
            <p>{t('E-53.redirect.welfare_request')}</p>
          ) : (
            <Button href="/help/tickets" variant="secondary">
              {t('E-54.header.title')}
            </Button>
          )}
        </Card>
      ) : null}

      {/* Step 1: topic. A GET form, so the chosen topic is in the URL and the page can be linked to. */}
      <Card title={t('E-53.topic.label')} headingLevel={2}>
        {routes.length === 0 ? (
          <p>{t('E-53.topic.unavailable')}</p>
        ) : (
          <form action={PATH} method="get">
            {errorRefCode !== '' ? <input type="hidden" name="error_ref" value={errorRefCode} /> : null}
            {contextKind !== null ? <input type="hidden" name="kind" value={contextKind} /> : null}
            {contextId !== null ? <input type="hidden" name="id" value={contextId} /> : null}
            <ChoiceGroup legend={t('E-53.topic.label')} required>
              {routes.map((r) => {
                const target = targetText(r.target);
                return (
                  <Radio
                    key={r.key}
                    name="topic"
                    value={r.key}
                    required
                    defaultChecked={r.key === topic}
                    label={
                      <>
                        {label(r.labelKey)}
                        {r.key === WELFARE ? (
                          <>
                            {' '}
                            <StatusChip tone="review">{t('E-53.welfare.chip')}</StatusChip>
                          </>
                        ) : null}
                      </>
                    }
                    {...(r.key === WELFARE
                      ? { hint: t('E-53.redirect.welfare_request') }
                      : r.replyByPreview !== null
                        ? { hint: t('E-53.replyBy', { when: when(r.replyByPreview) }) }
                        : target !== null
                          ? { hint: target }
                          : {})}
                  />
                );
              })}
            </ChoiceGroup>
            <Button type="submit" variant="secondary">
              {t('E-53.topic.continue')}
            </Button>
          </form>
        )}
      </Card>

      {/* Step 2: the message for the chosen route. */}
      {route !== null && route.key === WELFARE ? (
        <Card title={label(route.labelKey)} headingLevel={2}>
          <Gate
            as="div"
            commitment="C14"
            gateKey="c14.welfare_route"
            live={<p>{t('E-53.welfare.live')}</p>}
            prelive={<p>{t('E-53.welfare.prelive')}</p>}
          />
          <p>{t('E-53.welfare.body')}</p>
          <form action={openWelfareRequestAction}>
            <Field label={t('E-53.message')} hint={t('E-53.welfare.messageHint')} showOptional>
              <Textarea name="body" rows={6} maxLength={4000} />
            </Field>
            <Button type="submit">{t('E-53.welfare.send')}</Button>
          </form>
        </Card>
      ) : route !== null ? (
        <Card title={label(route.labelKey)} headingLevel={2}>
          {/* What the reader is promised, from the route's own parameter. */}
          <p>
            {route.replyByPreview !== null ? t('E-53.replyBy', { when: when(route.replyByPreview) }) : (targetText(route.target) ?? t('E-53.noTarget'))}
          </p>

          {/* Redirect card: a better-fitting route, which never blocks sending (24 §4.2 item 3). */}
          {route.redirectKind !== 'none' ? (
            <Banner tone="standing">{tDynamic(`E-53.redirect.${route.redirectKind}`, 'E-53.intro.body')}</Banner>
          ) : null}

          {/* The practitioner's Advocate, when they have one (24 §4.2; E-39 card). */}
          {route.key === 'good_standing' && data?.advocate != null ? (
            <p>{t('E-53.advocate', { name: data.advocate.firstName ?? t('E-53.advocateUnnamed') })}</p>
          ) : null}

          {/* Optional instant answer. Labelled as AI, optional, and never a gate (C8). */}
          {route.aiAnswerAllowed ? (
            <Card title={t('E-53.aiDraft')} headingLevel={3}>
              <p>{t('E-53.aiOffer')}</p>
              <p>{t('E-53.aiUnavailable')}</p>
            </Card>
          ) : null}

          <form action={openTicketAction}>
            <input type="hidden" name="routeKey" value={route.key} />
            {errorRefCode !== '' ? <input type="hidden" name="errorRefCode" value={errorRefCode} /> : null}
            {chips.map((chip) => (
              <input key={`${chip.kind}-${chip.id ?? chip.ref ?? ''}`} type="hidden" name="link" value={`${chip.kind}=${chip.id ?? chip.ref ?? ''}`} />
            ))}
            {chips.length > 0 ? (
              <p>
                {t('E-53.context.attached')}{' '}
                {chips.map((chip) => (
                  <StatusChip key={`${chip.kind}-${chip.id ?? chip.ref ?? ''}`} tone="neutral">
                    {tDynamic(`E-53.link.${chip.kind}`, 'E-53.context.attached')}
                  </StatusChip>
                ))}
              </p>
            ) : null}
            {route.priorityRequired ? (
              <Field label={t('L-25.priority')} required>
                <Select name="priority" required defaultValue={route.defaultPriority ?? 'p3'} options={PRIORITIES.map((p) => ({ value: p, label: t(`L-25.priority.${p}`) }))} />
              </Field>
            ) : null}
            <Field label={t('E-53.subject')} required>
              <Input name="subject" required minLength={3} maxLength={200} />
            </Field>
            <Field label={t('E-53.message')} required>
              <Textarea name="body" required rows={8} maxLength={10000} />
            </Field>
            <Button type="submit">{t('E-53.send')}</Button>
          </form>
        </Card>
      ) : null}

      <Card title={t('E-52.header.title')} headingLevel={2}>
        <p>{t('E-53.help.body')}</p>
        <p>
          <Link href="/help">{t('E-53.help.action')}</Link>
        </p>
      </Card>
    </AppSurfaceShell>
  );
}
