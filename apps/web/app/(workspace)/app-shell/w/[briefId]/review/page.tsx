import type { Metadata } from 'next';
import { Banner, Card, EmptyState } from '@pantheons/ui';
import { baseConfigSchema, contentManifestSchema, seededOrder } from '@pantheons/work/client';
import { GetBriefWorkspace, GetSubmissionForReview } from '@pantheons/contracts/work';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { t } from '@/i18n/messages';
import { WorkspaceSurfaceShell } from '@/shells/surface-shells';
import { ArtefactPane } from '../../../../_components/Artefact';
import { formatAnswer } from '../../../../_components/answers';

/**
 * W-05 Referee review mode — the UI shell only (15 §2.3.8: "the renderer serves the Referee review surface too").
 * The review decision, issue pins and the rework loop are module 16's (E-45 Referee console). This page shows the
 * author's verdict and the same artefacts, pseudonymously, read-only, and points to the console for the decision.
 */
export const pageId = 'W-05';
export const metadata: Metadata = { title: t('W-05.header.title') };

type Params = Promise<{ briefId: string }>;

export default async function Page({ params }: { params: Params }) {
  const { briefId } = await params;
  const { actor } = await requireActor(`/w/${briefId}/review`);
  const ws = await runQuery(GetBriefWorkspace, actor, { briefId });
  const submissionId = ws.ok ? ws.value.brief.currentSubmissionId : null;
  const review = submissionId ? await runQuery(GetSubmissionForReview, actor, { submissionId }) : null;
  if (!review || !review.ok) {
    return (
      <WorkspaceSurfaceShell title={t('W-05.header.title')} >
        <div className="pa-ws-centered">
          <EmptyState title={t('W-05.notAssigned')} icon="info" />
        </div>
      </WorkspaceSurfaceShell>
    );
  }
  const r = review.value;
  const config = baseConfigSchema.safeParse(r.config);
  const content = r.content ? contentManifestSchema.safeParse(r.content) : null;
  const manifest = content?.success ? content.data : null;
  // The same W-02 position-bias order the author saw: 15 derives the seed from the brief, so the Referee reads
  // A and B as the author read them. Reviewing a differently-shuffled pair would make their verdicts disagree
  // about which response is which.
  const artefacts =
    manifest !== null && manifest.display?.randomise_order === true
      ? seededOrder(manifest.artefacts, r.orderSeed)
      : (manifest?.artefacts ?? []);
  const answers = (r.answers ?? {}) as Record<string, unknown>;
  return (
    <WorkspaceSurfaceShell title={t('W-05.header.title')} briefRef={r.briefRef}>
      <div className="pa-ws-centered pa-ws-centered--wide">
        <Banner tone="review">{t('W-05.decision.managedBy')}</Banner>

        {manifest && artefacts.length > 0 ? (
          <div className={`pa-ws-compare ${artefacts.length === 2 ? 'pa-ws-compare--2' : ''}`}>
            {artefacts.map((a) => (
              <ArtefactPane key={a.key} artefact={a} label={a.label ?? a.key} protectedCategory={ws.ok && ws.value.brief.protectedCategory !== null} />
            ))}
          </div>
        ) : null}

        <Card title={t('W-05.author.heading')}>
          <dl>
            {(config.success ? config.data.questions : []).map((q) => (
              <div key={q.key} className="pa-ws-question">
                <dt className="pa-ws-question__label">{q.label}</dt>
                <dd className="pa-ws-artefact__body">{formatAnswer(q, answers[q.key])}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </WorkspaceSurfaceShell>
  );
}
