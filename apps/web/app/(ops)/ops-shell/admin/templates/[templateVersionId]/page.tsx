import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { PreviewTemplate } from '@pantheons/contracts/comms';
import { Banner, Breadcrumbs, Button, Card, Checkbox, Field, Input, PageHeader, Select, StatusChip, Table, Td, Textarea, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference, runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import '../../../../../(app)/app-shell/_comms/comms.css';
import { dateTime } from '../../../../../(app)/app-shell/_comms/format';
import { errorText, t, tDynamic } from '../../../../../(app)/app-shell/_comms/messages';
import { publishVersionAction, requestChangesAction, saveDraftAction, sendTestAction, submitVersionAction } from '../_actions';

/**
 * A-30 editor, `/admin/templates/:templateVersionId` (22 §4.5).
 *
 * Left: the version's content, with the facts the notification type requires as named rows rather than free text,
 * so a rights notice cannot be published missing one. Right: the lint findings exactly as the lint run returned
 * them, and the rendered preview from the sample data set.
 *
 * The two gates are shown as they are:
 *   - **lint**: errors block submission, and the Submit control says so beside the findings;
 *   - **two people**: the publisher must be someone other than the author, and a rights template needs Legal.
 *     The form asks for the approver note that warnings require, and a refusal is shown with its reason rather
 *     than the control being quietly hidden.
 *
 * A version drafted with AI help is labelled in its history and here. Nothing on this page can send a message to
 * anyone but the editor's own address ("Send test to me").
 */
export const pageId = 'A-30';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-30.header.title') };

const LIST = '/admin/templates';
const FORMATS = ['text', 'date', 'datetime', 'money', 'number', 'count'] as const;
/** Empty rows so a fact can be added without JavaScript. */
const SPARE_FACT_ROWS = 2;
const NOTICES: Readonly<Record<string, string>> = {
  saved: 'A-30.notice.saved',
  submitted: 'A-30.notice.submitted',
  published: 'A-30.notice.published',
  changes_requested: 'A-30.notice.changesRequested',
  test_sent: 'A-30.notice.testSent',
};

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ templateVersionId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { templateVersionId } = await params;
  const path = `${LIST}/${templateVersionId}`;
  const { actor, view } = await requireActor(path);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);
  const sp = await searchParams;
  const notice = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  const errorCode = typeof sp['error'] === 'string' ? sp['error'] : null;
  const errorRef = typeof sp['eref'] === 'string' ? sp['eref'] : null;

  const result = await runQuery(PreviewTemplate, actor, { templateVersionId, sampleDataSet: 'sample' });
  if (!result.ok && result.error.category === 'not_found') notFound();
  const data = result.ok ? result.value : null;
  const loadRef = result.ok ? null : await errorReference(result.error, actor.correlationId, 'A-30');
  const noticeKey = notice !== null ? NOTICES[notice] : undefined;

  const version = data?.version ?? null;
  const lint = data?.lint ?? null;
  const facts = version?.factsSpec ?? [];
  const missing = (version?.requiredVariables ?? []).filter((variable) => !facts.some((f) => f.variable === variable));
  const title = version !== null ? `${version.typeKey} · ${t('A-30.editor.version', { no: version.versionNo })}` : t('A-30.header.title');

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/commitments">
      <Breadcrumbs items={[{ href: LIST, label: t('A-30.header.title') }, { label: version?.typeKey ?? templateVersionId }]} />
      <PageHeader title={title} lede={t('A-30.intro.body')} />

      {noticeKey !== undefined ? <Banner tone="standing">{tDynamic(noticeKey, 'A-30.notice.saved')}</Banner> : null}
      {errorCode !== null ? <Banner tone="restricted">{errorText(errorCode, errorRef)}</Banner> : null}
      {!result.ok ? <Banner tone="notice">{errorText(result.error.code, loadRef)}</Banner> : null}

      {version === null ? null : (
        <div className="pa-support-layout pa-support-layout--rail">
          <div className="pa-support-main">
            <Card title={t('A-30.editor.content')} headingLevel={2}>
              <p>
                <StatusChip tone={version.status === 'published' ? 'standing' : version.status === 'in_review' ? 'review' : 'neutral'}>
                  {tDynamic(`A-30.status.${version.status}`, 'A-30.status.draft')}
                </StatusChip>
                {version.isRightsTemplate ? <StatusChip tone="standing">{t('A-30.list.rights')}</StatusChip> : null}
                {version.isAiDrafted ? <StatusChip tone="notice">{t('A-30.editor.aiDrafted')}</StatusChip> : null}
                {version.approverRole !== null ? <StatusChip tone="neutral">{tDynamic(`A-30.approver.${version.approverRole}`, 'A-30.rules.twoPerson')}</StatusChip> : null}
              </p>

              {version.isRightsTemplate ? <Banner tone="notice">{t('A-30.editor.lockedFact')}</Banner> : null}
              {missing.length > 0 ? <Banner tone="restricted">{t('A-30.editor.missingFacts', { variables: missing.join(', ') })}</Banner> : null}

              {version.status !== 'draft' ? (
                <Banner tone="notice">{t('A-30.editor.readOnly')}</Banner>
              ) : (
                <form action={saveDraftAction}>
                  <input type="hidden" name="templateId" value={version.templateId} />
                  <input type="hidden" name="versionId" value={version.id} />
                  <input type="hidden" name="updatedAt" value={version.updatedAt} />
                  <Field label={t('A-30.editor.subject')} showOptional>
                    <Input name="subject" maxLength={120} defaultValue={version.subject ?? ''} />
                  </Field>
                  <Field label={t('A-30.editor.preheader')} showOptional>
                    <Input name="preheader" maxLength={160} defaultValue={version.preheader ?? ''} />
                  </Field>
                  <Field label={t('A-30.editor.headline')} showOptional>
                    <Input name="headline" maxLength={140} defaultValue={version.headline ?? ''} />
                  </Field>
                  <Field label={t('A-30.editor.body')} hint={t('A-30.editor.bodyHint')} required>
                    <Textarea name="bodySource" required rows={10} maxLength={4000} defaultValue={version.bodySource} />
                  </Field>

                  <Table caption={t('A-30.editor.facts')} density="compact">
                    <thead>
                      <tr>
                        <Th>{t('A-30.editor.factLabel')}</Th>
                        <Th>{t('A-30.editor.factVariable')}</Th>
                        <Th>{t('A-30.editor.factFormat')}</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...facts, ...Array.from({ length: SPARE_FACT_ROWS }, () => ({ label: '', variable: '', format: undefined }))].map((fact, index) => (
                        <tr key={`fact-${index}`}>
                          <Td>
                            <Input name="factLabel" maxLength={60} defaultValue={fact.label} aria-label={`${t('A-30.editor.factLabel')} ${index + 1}`} />
                          </Td>
                          <Td>
                            <Input name="factVariable" maxLength={60} defaultValue={fact.variable} aria-label={`${t('A-30.editor.factVariable')} ${index + 1}`} />
                          </Td>
                          <Td>
                            <Select
                              name="factFormat"
                              defaultValue={fact.format ?? 'text'}
                              aria-label={`${t('A-30.editor.factFormat')} ${index + 1}`}
                              options={FORMATS.map((f) => ({ value: f, label: tDynamic(`A-30.format.${f}`, 'A-30.editor.factFormat') }))}
                            />
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>

                  <Field label={t('A-30.editor.cta')} showOptional>
                    <Input name="ctaLabel" maxLength={40} defaultValue={version.ctaLabel ?? ''} />
                  </Field>
                  <Field label={t('A-30.editor.route')} hint={t('A-30.editor.routeHint')} showOptional>
                    <Input name="ctaRoute" maxLength={200} defaultValue={version.ctaRoute ?? ''} />
                  </Field>
                  {version.copyGateKeys.map((key) => (
                    <input key={key} type="hidden" name="copyGateKeys" value={key} />
                  ))}
                  <Checkbox name="isAiDrafted" value="yes" defaultChecked={version.isAiDrafted} label={t('A-30.editor.aiDraftedDeclare')} />
                  <Field label={t('A-30.editor.changeNote')} required>
                    <Input name="changeNote" required maxLength={500} defaultValue={version.changeNote} />
                  </Field>
                  <Button type="submit">{t('A-30.editor.save')}</Button>
                </form>
              )}
            </Card>

            {/* The rendered preview from the sample data set. */}
            <Card title={t('A-30.editor.preview')} headingLevel={2}>
              {data?.rendered == null ? (
                <p>{t('A-30.editor.previewUnavailable')}</p>
              ) : (
                <>
                  {data.rendered.subject !== null ? <p>{t('A-30.editor.subject')}: {data.rendered.subject}</p> : null}
                  {data.rendered.headline !== null ? <p>{data.rendered.headline}</p> : null}
                  <p className="pa-feed__body">{data.rendered.text}</p>
                  {data.rendered.facts.length > 0 ? (
                    <ul>
                      {data.rendered.facts.map((fact) => (
                        <li key={fact.label}>
                          {fact.label}: {fact.value}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {data.rendered.ctaLabel !== null ? <p>{data.rendered.ctaLabel}</p> : null}
                </>
              )}
            </Card>

            {/* Version history, with AI-drafted versions labelled (22 §2.2 `is_ai_drafted`). */}
            <Card title={t('A-30.history.title')} headingLevel={2}>
              {(data?.history ?? []).length === 0 ? (
                <p>{t('A-30.history.empty')}</p>
              ) : (
                <Table caption={t('A-30.history.title')} captionHidden density="compact">
                  <thead>
                    <tr>
                      <Th>{t('A-30.list.version')}</Th>
                      <Th>{t('A-30.list.status')}</Th>
                      <Th>{t('A-30.list.lint')}</Th>
                      <Th>{t('A-30.editor.changeNote')}</Th>
                      <Th>{t('A-30.history.when')}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.history ?? []).map((entry) => (
                      <tr key={entry.id}>
                        <Td numeric>{entry.versionNo}</Td>
                        <Td>
                          {tDynamic(`A-30.status.${entry.status}`, 'A-30.status.draft')}
                          {entry.isAiDrafted ? ` · ${t('A-30.editor.aiDrafted')}` : ''}
                        </Td>
                        <Td>{tDynamic(`A-30.lint.${entry.lintStatus}`, 'A-30.lint.pass')}</Td>
                        <Td>{entry.changeNote}</Td>
                        <Td>{dateTime(entry.createdAt, actor.timeZone)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>

          {/* The lint panel and the two gates. */}
          <aside className="pa-support-main">
            <Card title={t('A-30.list.lint')} headingLevel={2}>
              {lint === null ? (
                <p>{t('A-30.lint.unavailable')}</p>
              ) : (
                <>
                  <p>
                    <StatusChip tone={lint.status === 'errors' ? 'restricted' : lint.status === 'warnings' ? 'notice' : 'standing'}>
                      {tDynamic(`A-30.lint.${lint.status}`, 'A-30.lint.pass')}
                    </StatusChip>
                  </p>
                  {lint.findings.length === 0 ? (
                    <p>{t('A-30.lint.noFindings')}</p>
                  ) : (
                    <ul aria-live="polite">
                      {lint.findings.map((finding, index) => (
                        <li key={`${finding.rule}-${index}`}>
                          <StatusChip tone={finding.severity === 'error' ? 'restricted' : 'notice'}>{finding.rule}</StatusChip> {finding.field}: {finding.message}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p>{t('A-30.lint.ruleVersion', { version: lint.ruleVersion })}</p>
                </>
              )}
            </Card>

            {version.status === 'draft' ? (
              <Card title={t('A-30.editor.submit')} headingLevel={2}>
                <p>{lint?.status === 'errors' ? t('A-30.submit.blocked') : t('A-30.submit.ready')}</p>
                <form action={submitVersionAction}>
                  <input type="hidden" name="templateVersionId" value={version.id} />
                  <Button type="submit" variant="secondary">
                    {t('A-30.editor.submit')}
                  </Button>
                </form>
              </Card>
            ) : null}

            {version.status === 'in_review' ? (
              <Card title={t('A-30.editor.publish')} headingLevel={2}>
                <p>{t('A-30.rules.twoPerson')}</p>
                {version.isRightsTemplate ? <p>{t('A-30.rules.legal')}</p> : null}
                <form action={publishVersionAction}>
                  <input type="hidden" name="templateVersionId" value={version.id} />
                  <Field
                    label={t('A-30.editor.warningsNote')}
                    hint={lint?.status === 'warnings' ? t('A-30.publish.noteRequired') : t('A-30.publish.noteOptional')}
                    {...(lint?.status === 'warnings' ? { required: true } : { showOptional: true })}
                  >
                    <Textarea name="warningsNote" rows={3} maxLength={1000} {...(lint?.status === 'warnings' ? { required: true, minLength: 3 } : {})} />
                  </Field>
                  <Button type="submit">{t('A-30.editor.publish')}</Button>
                </form>
                <form action={requestChangesAction}>
                  <input type="hidden" name="templateVersionId" value={version.id} />
                  <Field label={t('A-30.editor.requestChanges')} required>
                    <Textarea name="note" required rows={3} minLength={3} maxLength={500} />
                  </Field>
                  <Button type="submit" variant="tertiary">
                    {t('A-30.editor.requestChanges')}
                  </Button>
                </form>
              </Card>
            ) : null}

            <Card title={t('A-30.editor.sendTest')} headingLevel={2}>
              <p>{t('A-30.test.body')}</p>
              <form action={sendTestAction}>
                <input type="hidden" name="templateVersionId" value={version.id} />
                <Button type="submit" variant="tertiary">
                  {t('A-30.editor.sendTest')}
                </Button>
              </form>
            </Card>
          </aside>
        </div>
      )}
    </OpsSurfaceShell>
  );
}
