import type { Metadata } from 'next';
import Link from 'next/link';
import { Banner, Button, Card, Heading, PageHeader, Table, Td, Th, formatBps, formatDate } from '@pantheons/ui';
import { GetWorkflow } from '@pantheons/contracts/labs';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { requireLabActor, stepUpHref } from '../../../_labs/server';
import { t, tDynamic } from '../../../_labs/messages';
import { Outcome, Status, Unavailable, type Search } from '../../../_labs/parts';

/**
 * L-06 Review workflow, `/projects/:id/workflow` (13 §4.12). MVP projects run the seeded platform default, so the
 * graph is read-only here; the canvas has an equivalent outline (nodes in order, edges as sentences) which is the
 * only rendering at MVP and the accessible alternative later. The in-field Referee constraint (C10) and the rework
 * cap (C1) are shown on the nodes that carry them.
 */
export const pageId = 'L-06';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-06.header.title') };

interface GraphNode {
  readonly id?: unknown;
  readonly kind?: unknown;
  readonly sampleRateBps?: unknown;
  readonly refereeInField?: unknown;
  readonly differentReferee?: unknown;
  readonly maxRounds?: unknown;
  readonly authors?: unknown;
}
interface GraphEdge {
  readonly from?: unknown;
  readonly to?: unknown;
  readonly label?: unknown;
}

function readGraph(graph: unknown): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const g = (typeof graph === 'object' && graph !== null ? graph : {}) as { nodes?: unknown; edges?: unknown };
  return {
    nodes: Array.isArray(g.nodes) ? (g.nodes as GraphNode[]).filter((n) => typeof n.id === 'string') : [],
    edges: Array.isArray(g.edges) ? (g.edges as GraphEdge[]).filter((e) => typeof e.from === 'string' && typeof e.to === 'string') : [],
  };
}

function nodeLabel(node: GraphNode): string {
  return tDynamic(`component.node.${String(node.kind)}`, 'component.node.other');
}

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/projects/${id}/workflow`;
  const { actor, view } = await requireLabActor(path);
  const result = await runQuery(GetWorkflow, actor, { projectId: id });
  const title = t('L-06.header.title');

  if (!result.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <Unavailable
          stepUp={stepUpHref(view, path)}
          title={t('L-06.unavailable.title')}
          primary={<Button href={`/projects/${id}`}>{t('L-04.header.title')}</Button>}
          secondary={<Link href="/">{t('L-01.header.title')}</Link>}
        />
      </LabSurfaceShell>
    );
  }

  const workflow = result.value;
  const active = workflow.versions.find((v) => v.status === 'active') ?? workflow.versions[0] ?? null;
  const graph = active ? readGraph(active.graph) : { nodes: [], edges: [] };
  const nodeName = new Map(graph.nodes.map((n) => [String(n.id), nodeLabel(n)]));

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader
        title={title}
        lede={t('L-06.header.deck')}
        breadcrumbs={[{ label: t('L-01.header.title'), href: '/' }, { label: t('L-04.header.title'), href: `/projects/${id}` }, { label: title }]}
      />
      <Outcome sp={sp} />

      {workflow.designerEnabled ? null : (
        <Banner tone="review" title={t('L-06.readOnly.title')}>
          {workflow.isPlatformDefault ? t('L-06.readOnly.default') : t('L-06.readOnly.locked')}
        </Banner>
      )}

      {active === null ? (
        <Card title={title} headingLevel={2}>
          <p>{t('L-06.empty.body')}</p>
        </Card>
      ) : (
        <div className="pa-labs-layout pa-labs-layout--rail">
          <div className="pa-labs-main">
            <Card title={t('L-06.outline.title')} headingLevel={2}>
              {graph.nodes.length === 0 ? (
                <p className="pa-labs-meta">{t('L-06.outline.empty')}</p>
              ) : (
                <ol className="pa-labs-timeline">
                  {graph.nodes.map((n) => (
                    <li key={String(n.id)} className="pa-labs-timeline__item">
                      <Heading level={3}>{nodeLabel(n)}</Heading>
                      <ul>
                        {typeof n.authors === 'number' ? <li>{t('L-06.outline.authors', { count: n.authors })}</li> : null}
                        {typeof n.sampleRateBps === 'number' ? <li>{t('L-06.outline.sample', { rate: formatBps(n.sampleRateBps) })}</li> : null}
                        {n.refereeInField === true ? <li>{t('L-06.outline.inField')}</li> : null}
                        {n.differentReferee === true ? <li>{t('L-06.outline.differentReferee')}</li> : null}
                        {typeof n.maxRounds === 'number' ? <li>{t('L-06.outline.maxRounds', { count: n.maxRounds })}</li> : null}
                      </ul>
                    </li>
                  ))}
                </ol>
              )}
            </Card>

            <Card title={t('L-06.routing.title')} headingLevel={2}>
              {graph.edges.length === 0 ? (
                <p className="pa-labs-meta">{t('L-06.routing.empty')}</p>
              ) : (
                <ul className="pa-labs-timeline">
                  {graph.edges.map((e, i) => (
                    <li key={`${String(e.from)}-${String(e.to)}-${i}`} className="pa-labs-timeline__item">
                      {t('L-06.routing.sentence', {
                        from: nodeName.get(String(e.from)) ?? String(e.from),
                        label: tDynamic(`component.edge.${String(e.label)}`, 'component.edge.next'),
                        to: nodeName.get(String(e.to)) ?? String(e.to),
                      })}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {workflow.versions.length > 1 ? (
              <Card title={t('L-06.versions.title')} headingLevel={2}>
                <Table caption={t('L-06.versions.title')} captionHidden density="compact">
                  <thead>
                    <tr>
                      <Th>{t('L-06.versions.number')}</Th>
                      <Th>{t('L-06.versions.status')}</Th>
                      <Th>{t('L-06.versions.activated')}</Th>
                      <Th>{t('L-06.versions.note')}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {workflow.versions.map((v) => (
                      <tr key={v.workflowVersionId}>
                        <Td>{v.versionNo}</Td>
                        <Td>
                          <Status value={v.status} />
                        </Td>
                        <Td>{v.activatedAt ? formatDate(v.activatedAt) : '–'}</Td>
                        <Td>{v.changeNote ?? '–'}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </Card>
            ) : null}
          </div>

          <aside className="pa-labs-side" aria-label={t('L-06.side.label')}>
            <Card title={t('L-06.settings.title')} headingLevel={2}>
              <dl className="pa-labs-notice">
                <div>
                  <dt className="pa-labs-meta">{t('L-06.settings.sample')}</dt>
                  <dd>{formatBps(active.sampleRateBps)}</dd>
                </div>
                <div>
                  <dt className="pa-labs-meta">{t('L-06.settings.rework')}</dt>
                  <dd>{t('L-06.settings.reworkValue', { count: active.reworkCapRounds })}</dd>
                </div>
                <div>
                  <dt className="pa-labs-meta">{t('L-06.settings.dual')}</dt>
                  <dd>{formatBps(active.dualAuthoringBps)}</dd>
                </div>
                <div>
                  <dt className="pa-labs-meta">{t('L-06.settings.blind')}</dt>
                  <dd>{active.blindFirst ? t('L-06.settings.blindOn') : t('L-06.settings.blindOff')}</dd>
                </div>
              </dl>
            </Card>

            <Card title={t('L-06.rules.title')} headingLevel={2}>
              <ul>
                <li>{t('L-06.rules.endsAccepted')}</li>
                <li>{t('L-06.rules.challenge')}</li>
                <li>{t('L-06.rules.reworkCap')}</li>
                <li>{t('L-06.rules.noIndividual')}</li>
              </ul>
              <p className="pa-labs-meta">{active.isValid ? t('L-06.rules.valid') : t('L-06.rules.invalid')}</p>
            </Card>
          </aside>
        </div>
      )}
    </LabSurfaceShell>
  );
}
