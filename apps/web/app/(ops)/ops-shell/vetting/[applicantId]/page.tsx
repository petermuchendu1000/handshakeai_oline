import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetApplicantCase } from '@pantheons/contracts/vetting';
import { Card, EmptyState, PageHeader, StatusChip, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { ChecklistStepper, OutcomeChip } from '../../../../(app)/app-shell/_vetting/parts';
import { t, tDynamic } from '../../../../(app)/app-shell/_vetting/messages';
import { aiSummaryTone, applicationTone } from '../_lib/tones';

/**
 * A-03 Applicant case and decision, `/vetting/:applicationId` (ops). The file a reviewer reads: steps, credentials,
 * qualification results, the screening conversation, and the AI-assist summary — labelled as model-written, citing
 * its evidence, and deciding nothing (12 §2.2). The decision itself is made through the decision commands; this
 * build renders the case read-only and states that.
 */
export const pageId = 'A-03';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-03.header.eyebrow') };

export default async function Page({ params }: { params: Promise<{ applicantId: string }> }) {
  const { applicantId } = await params;
  const { actor, view } = await requireActor(`/vetting/${applicantId}`);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(`/vetting/${applicantId}`)}`);
  const result = await runQuery(GetApplicantCase, actor, { applicationId: applicantId });
  const c = result.ok ? result.value : null;
  const tz = actor.timeZone;
  const when = (iso: string | null) => (iso ? formatDate(iso, { timeZone: tz }) : '—');

  if (!c) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/vetting">
        <EmptyState icon="alert" title={t('A-03.notFound')} />
      </OpsSurfaceShell>
    );
  }

  const title = t('A-03.header.title', { ref: c.application.ref });
  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/vetting">
      <PageHeader
        title={title}
        eyebrow={c.application.pseudonym ?? t('A-03.header.eyebrow')}
        breadcrumbs={[{ href: '/vetting', label: t('A-02.header.title') }, { label: c.application.ref }]}
        action={<StatusChip tone={applicationTone(c.application.status)}>{tDynamic(`component.vettingAppStatus.${c.application.status}`, 'component.vettingAppStatus.under_review')}</StatusChip>}
      />

      {c.conflict.excludedSelf ? <p className="pa-notice">{t('A-03.conflict.excluded')}</p> : null}
      {c.missingEvidence.length > 0 ? <p className="pa-muted">{t('A-03.missingEvidence', { items: c.missingEvidence.join(', ') })}</p> : null}

      <Card title={t('A-03.steps.title')} headingLevel={2}>
        <ChecklistStepper steps={c.steps} timeZone={tz} />
      </Card>

      <Card title={t('A-03.profile.title')} headingLevel={2}>
        {!c.credentials || c.credentials.length === 0 ? (
          <p className="pa-muted">{t('A-03.credentials.empty')}</p>
        ) : (
          <ul>{c.credentials.map((cr, i) => <li key={i}>{cr.label} · {cr.status}{cr.method ? ` · ${cr.method}` : ''}{cr.verifiedOn ? ` · ${when(cr.verifiedOn)}` : ''}</li>)}</ul>
        )}
      </Card>

      <Card title={t('A-03.results.title')} headingLevel={2}>
        {c.results.length === 0 ? (
          <p className="pa-muted">{t('A-03.results.empty')}</p>
        ) : (
          <ul>
            {c.results.map((r) => (
              <li key={r.attemptId}>
                {r.qualificationName}{r.outcome ? ` · ${r.outcome === 'qualified' ? t('E-14.outcome.qualified') : t('E-14.outcome.not_qualified')}` : ''}{r.bandLabel ? ` · ${r.bandLabel}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {c.screening ? (
        <Card title={t('A-03.screening.title')} headingLevel={2}>
          <p>{c.screening.format} · {c.screening.status}</p>
          <p className="pa-muted">{c.screening.transcriptAvailable ? t('A-03.screening.transcript') : t('A-03.screening.noTranscript')}</p>
          {c.screening.recordingDeleteOn && !c.screening.recordingDeleted ? <p className="pa-muted">{t('E-13.recordingNote', { date: when(c.screening.recordingDeleteOn) })}</p> : null}
        </Card>
      ) : null}

      <Card title={t('A-03.ai.title')} headingLevel={2}>
        <p className="pa-muted">{t('A-03.ai.disclaimer')}</p>
        {!c.aiSummary ? (
          <p className="pa-muted">{t('A-03.ai.none')}</p>
        ) : (
          <>
            <p><StatusChip tone={aiSummaryTone(c.aiSummary.status)}>{tDynamic(`A-03.ai.status.${c.aiSummary.status}`, 'A-03.ai.status.ready')}</StatusChip>{c.aiSummary.model ? ` · ${t('A-03.ai.model', { model: c.aiSummary.model })}` : ''}</p>
            <ul>
              {c.aiSummary.claims.map((claim, i) => (
                <li key={i}>{claim.text} <span className="pa-muted">({t('A-03.ai.evidence')}: {claim.evidenceRefs.map((e) => e.type).join(', ')})</span></li>
              ))}
            </ul>
          </>
        )}
      </Card>

      {c.decisions.length > 0 ? (
        <Card title={t('E-05.detail.decisionTitle')} headingLevel={2}>
          <ul>{c.decisions.map((d) => <li key={d.decisionId}><OutcomeChip outcome={d.outcome} /> {d.reasonCode}{d.whatWouldChange ? ` — ${d.whatWouldChange}` : ''}</li>)}</ul>
        </Card>
      ) : null}

      <Card title={t('A-03.decision.title')} headingLevel={2}>
        <p className="pa-muted">{t('A-03.decision.readonly')}</p>
      </Card>

      <Card title={t('A-03.notes.title')} headingLevel={2}>
        {c.notes.length === 0 ? <p className="pa-muted">{t('A-03.notes.empty')}</p> : <ul>{c.notes.map((n) => <li key={n.noteId}>{n.body} <span className="pa-muted">· {when(n.createdAt)}</span></li>)}</ul>}
      </Card>
    </OpsSurfaceShell>
  );
}
