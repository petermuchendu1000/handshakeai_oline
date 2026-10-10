import type { Metadata } from 'next';
import { Banner, Card, EmptyState } from '@pantheons/ui';
import { baseConfigSchema, contentManifestSchema, type Artefact } from '@pantheons/work/client';
import { GetBriefWorkspace, GetSubmissionForReview } from '@pantheons/contracts/work';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { t } from '@/i18n/messages';
import { WorkspaceSurfaceShell } from '@/shells/surface-shells';

/**
 * W-05 Referee review mode — the UI shell only (15 §2.3.8: "the renderer serves the Referee review surface too").
 * The review decision, issue pins and the rework loop are module 16's (E-45 Referee console). This page shows the
 * author's verdict and the same artefacts, pseudonymously, read-only, and points to the console for the decision.
 */
export const pageId = 'W-05';
export const metadata: Metadata = { title: t('W-05.header.title') };

type Params = Promise<{ briefId: string }>;

function artefactText(a: Artefact): string {
  if (a.kind === 'prose' || a.kind === 'markdown' || a.kind === 'code') return a.text;
  if (a.kind === 'conversation') return a.turns.map((turn) => `${turn.role}: ${turn.text}`).join('\n\n');
  return `[${a.kind}]`;
}

export default async function Page({ params }: { params: Params }) {
  const { briefId } = await params;
  const { actor } = await requireActor(`/w/${briefId}/review`);
  const ws = await runQuery(GetBriefWorkspace, actor, { briefId });
  const submissionId = ws.ok ? ws.value.brief.currentSubmissionId : null;
  const review = submissionId ? await runQuery(GetSubmissionForReview, actor, { submissionId }) : null;
  if (!review || !review.ok) {
    return (
      <WorkspaceSurfaceShell title={t('W-05.header.title')} briefRef={briefId}>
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
  const answers = (r.answers ?? {}) as Record<string, unknown>;
  return (
    <WorkspaceSurfaceShell title={t('W-05.header.title')} briefRef={r.briefRef}>
      <div className="pa-ws-centered pa-ws-centered--wide">
        <Banner tone="review">{t('W-05.decision.managedBy')}</Banner>

        {manifest && manifest.artefacts.length > 0 ? (
          <div className={`pa-ws-compare ${manifest.artefacts.length === 2 ? 'pa-ws-compare--2' : ''}`}>
            {manifest.artefacts.map((a) => (
              <div key={a.key} className="pa-ws-artefact">
                <p className="pa-ws-artefact__label">{a.label ?? a.key}</p>
                <div className="pa-ws-artefact__body">{artefactText(a)}</div>
              </div>
            ))}
          </div>
        ) : null}

        <Card title={t('W-05.author.heading')}>
          <dl>
            {(config.success ? config.data.questions : []).map((q) => (
              <div key={q.key} className="pa-ws-question">
                <dt className="pa-ws-question__label">{q.label}</dt>
                <dd className="pa-ws-artefact__body">{answers[q.key] === undefined ? '—' : JSON.stringify(answers[q.key])}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </WorkspaceSurfaceShell>
  );
}
