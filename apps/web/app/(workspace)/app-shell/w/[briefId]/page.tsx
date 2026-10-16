import type { Metadata } from 'next';
import { Banner, Button, Card, ChoiceGroup, EmptyState, Field, Radio, Textarea, formatEstimate } from '@pantheons/ui';
import { baseConfigSchema, contentManifestSchema, seededOrder } from '@pantheons/work/client';
import { GetBriefWorkspace } from '@pantheons/contracts/work';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { t } from '@/i18n/messages';
import { WorkspaceSurfaceShell } from '@/shells/surface-shells';
import { ArtefactPane } from '../../../_components/Artefact';
import { WorkspaceClient } from '../../../_components/WorkspaceClient';
import { reportProblemAction, skipBriefAction, submitBriefAction } from '../../../_actions';

/** W-01 Brief workspace: the general shell that W-02–W-04 and E-12 render inside (brief type resolved server-side). */
export const pageId = 'W-01';
export const metadata: Metadata = { title: t('W-01.header.title') };

type Params = Promise<{ briefId: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

const SKIP_REASONS = ['outside_field', 'conflict_of_interest', 'rather_not_review', 'something_broken', 'other'] as const;
const REPORT_CATEGORIES = ['broken_content', 'identical_or_empty', 'unclear_standard', 'outside_field_or_conflict', 'harmful_content', 'personal_data', 'technical', 'accessibility', 'other'] as const;

export default async function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { briefId } = await params;
  const sp = await searchParams;
  const { actor } = await requireActor(`/w/${briefId}`);
  const r = await runQuery(GetBriefWorkspace, actor, { briefId });
  if (!r.ok) {
    return (
      <WorkspaceSurfaceShell title={t('W-01.header.title')}>
        <div className="pa-ws-centered">
          <EmptyState title={t('component.workspace.state.notOpen')} icon="info" />
          <Button href="/home" variant="secondary">{t('component.workspace.backHome')}</Button>
        </div>
      </WorkspaceSurfaceShell>
    );
  }
  const w = r.value;
  const brief = w.brief;

  // Terminal / set-aside states get a full-pane notice (time paid), not an editor (W-01 "Components and states").
  if (brief.status === 'returned' || brief.status === 'voided' || brief.status === 'skipped') {
    const msg = brief.status === 'voided' ? t('component.workspace.state.withdrawn') : t('component.workspace.state.reservationExpired');
    return (
      <WorkspaceSurfaceShell title={t('W-01.header.title')} briefRef={brief.ref}>
        <div className="pa-ws-centered">
          <EmptyState title={msg} icon="clock" />
          <div className="pa-ws-actions">
            {/* A closed brief that was submitted has a real next step: the submission itself (W-06). */}
            {brief.currentSubmissionId ? (
              <Button href={`/w/${briefId}/submitted`} variant="primary">{t('component.workspace.state.seeSubmission')}</Button>
            ) : null}
            {brief.engagementId ? <Button href={`/engagements/${brief.engagementId}`} variant="secondary">{t('component.workspace.back')}</Button> : null}
          </div>
        </div>
      </WorkspaceSurfaceShell>
    );
  }

  const config = baseConfigSchema.safeParse(w.config.config);
  const questions = config.success ? config.data.questions : [];
  const orientation = config.success ? config.data.orientation : undefined;
  const content = w.content.state === 'available' && w.content.manifest ? contentManifestSchema.safeParse(w.content.manifest) : null;
  const manifest = content?.success ? content.data : null;
  /**
   * W-02 position-bias control: the compare region shows the artefacts in a randomised order, never the order
   * they are stored in, so a practitioner's preference is not an artefact of position. The seed is 15's
   * `orderSeed(briefId)`, which is why the Referee reviewing this brief sees the same order (W-02 "labels A/B are
   * positional, never model names"). The brief type's `display.randomise_order` decides whether it applies: a
   * W-04 code or rewrite brief, where the original and the response are not interchangeable, leaves it off.
   */
  const artefacts =
    manifest !== null && manifest.display?.randomise_order === true
      ? seededOrder(manifest.artefacts, brief.orderSeed)
      : (manifest?.artefacts ?? []);
  const initialAnswers = Object.fromEntries((w.draft?.answers ?? []).map((a) => [a.questionKey, { value: a.value, rev: a.rev }]));
  const showReport = sp['report'] === '1';
  const errorCode = typeof sp['error'] === 'string' ? sp['error'] : null;

  return (
    <WorkspaceSurfaceShell title={t('W-01.header.title')} briefRef={brief.ref}>
      {/* The shell already owns the page's one <main> and its skip link. This second link skips the artefacts,
          which can be long, and lands on the questions; it must not create a second main landmark to do it. */}
      <a href="#questions" className="pa-visually-hidden">{t('component.workspace.skipToQuestions')}</a>

      {brief.purpose === 'qualification' ? <div className="pa-ws-disclosure">{t('component.workspace.disclosure.qualification')}</div> : null}
      {brief.protectedCategory ? <div className="pa-ws-disclosure">{t('component.workspace.disclosure.protected')}</div> : null}

      <div className="pa-ws-centered pa-ws-centered--wide">
        {errorCode ? <Banner tone="notice">{t('work.action.submitError', { code: errorCode })}</Banner> : null}
        {typeof sp['reported'] === 'string' ? <Banner tone="standing" live="polite">{t('W-08.sent')}</Banner> : null}

        {brief.reworkRound > 0 ? (
          <Banner tone="review" title={t('component.workspace.rework.title')}>{t('component.workspace.rework.body', { count: brief.reworkRound })}</Banner>
        ) : null}

        {orientation ? (
          <section className="pa-ws-orientation" aria-label={t('W-01.orientation.what')}>
            <dl>
              <dt>{t('W-01.orientation.what')}</dt>
              <dd>{orientation.what}</dd>
              <dt>{t('W-01.orientation.why')}</dt>
              <dd>{orientation.why}</dd>
              <dt>{t('W-01.orientation.how')}</dt>
              <dd>{orientation.how}</dd>
            </dl>
          </section>
        ) : null}

        {manifest?.prompt ? (
          <div className="pa-ws-prompt">
            <p className="pa-ws-prompt__label">{t('W-01.prompt.label')}</p>
            <div className="pa-ws-artefact__body">{manifest.prompt.kind === 'conversation' ? manifest.prompt.turns.map((turn, i) => <p key={i}>{turn.role}: {turn.text}</p>) : manifest.prompt.text}</div>
          </div>
        ) : null}

        {w.content.state !== 'available' ? (
          <Banner tone="notice" live="polite">{t('component.workspace.contentUnavailable')}</Banner>
        ) : manifest && artefacts.length > 0 ? (
          <div className={`pa-ws-compare ${artefacts.length === 2 ? 'pa-ws-compare--2' : ''}`}>
            {artefacts.map((a) => (
              <ArtefactPane
                key={a.key}
                artefact={a}
                label={a.label ?? t('component.workspace.artefact.response', { label: a.key })}
                protectedCategory={brief.protectedCategory !== null}
              />
            ))}
          </div>
        ) : null}

        <section id="questions" aria-label={t('component.workspace.questions.label')}>
          {questions.length === 0 ? (
            <EmptyState title={t('W-01.empty.answers')} icon="info" />
          ) : (
            <WorkspaceClient
              briefId={briefId}
              questions={questions}
              initialAnswers={initialAnswers}
              session={w.session ? { sessionId: w.session.sessionId, loggedSeconds: w.session.loggedSeconds, meterState: w.session.meterState, countingSince: w.session.countingSince } : null}
              estimate={brief.estimate}
              params={{ autosaveDebounceMs: w.params.autosaveDebounceMs, heartbeatIntervalSeconds: w.params.heartbeatIntervalSeconds, idleHoldMinutes: w.config.idleHoldMinutes ?? w.params.idleHoldMinutes }}
              policyHref="/work-log-policy"
              optionKeys={(manifest?.artefacts ?? []).map((a) => a.key)}
              optionLabels={Object.fromEntries((manifest?.artefacts ?? []).map((a) => [a.key, a.label ?? t('component.workspace.artefact.response', { label: a.key })]))}
            />
          )}
        </section>

        <Card title={t('component.workspace.checklist.title')}>
          <p className="pa-ws-report-tile__help">{t('W-01.header.estimate', { range: formatEstimate(brief.estimate.minSeconds, brief.estimate.maxSeconds) })}</p>
          <form action={submitBriefAction}>
            <input type="hidden" name="briefId" value={briefId} />
            {brief.reworkRound > 0 ? <input type="hidden" name="rework" value="1" /> : null}
            {w.config.requiresAttestation ? (
              <Field label={t('component.workspace.checklist.attestation')} required>
                <input type="checkbox" name="attestation" className="pa-choice__input" required />
              </Field>
            ) : null}
            <Button type="submit" variant="primary">{brief.purpose === 'qualification' ? t('E-12.submit') : t('component.workspace.submit')}</Button>
          </form>
        </Card>

        <div className="pa-ws-worklog">
          <Button href={`/w/${briefId}?report=1`} variant="tertiary">{t('component.workspace.report.open')}</Button>
          <details>
            <summary className="pa-link">{t('component.workspace.skip.open')}</summary>
            <form action={skipBriefAction}>
              <input type="hidden" name="briefId" value={briefId} />
              <ChoiceGroup legend={t('component.workspace.skip.open')}>
                {SKIP_REASONS.map((reason) => (
                  <Radio key={reason} name="reason" value={reason} label={t(`W-08.category.${reason === 'something_broken' ? 'broken_content' : reason === 'rather_not_review' ? 'harmful_content' : reason === 'conflict_of_interest' ? 'outside_field_or_conflict' : 'other'}` as 'W-08.category.other')} />
                ))}
              </ChoiceGroup>
              <Button type="submit" variant="secondary" size="sm">{t('component.workspace.skip.open')}</Button>
            </form>
          </details>
        </div>

        {showReport ? (
          <Card as="section" title={t('W-08.title')}>
            <p>{t('W-08.intro')}</p>
            <form action={reportProblemAction} className="pa-ws-report-grid">
              <input type="hidden" name="briefId" value={briefId} />
              <ChoiceGroup legend={t('W-08.title')} required>
                {REPORT_CATEGORIES.map((cat) => (
                  <Radio key={cat} name="category" value={cat} label={t(`W-08.category.${cat}`)} hint={t(`W-08.category.${cat}.help`)} />
                ))}
              </ChoiceGroup>
              <Field label={t('W-08.details.label')} hint={t('W-08.details.hint')}>
                <Textarea name="description" rows={3} maxLength={2000} />
              </Field>
              <ChoiceGroup legend={t('W-08.handling.label')}>
                <Radio name="handling" value="keep_working" label={t('W-08.handling.keep_working')} defaultChecked />
                <Radio name="handling" value="set_aside" label={t('W-08.handling.set_aside')} />
              </ChoiceGroup>
              <p className="pa-ws-report-tile__help">{t('W-08.reassure')}</p>
              <Button type="submit" variant="primary">{t('W-08.send')}</Button>
              <Button href={`/w/${briefId}`} variant="tertiary">{t('W-08.cancel')}</Button>
            </form>
          </Card>
        ) : null}
      </div>
    </WorkspaceSurfaceShell>
  );
}
