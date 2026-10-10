/**
 * The page queries (20 §5.2): GetPublicLedger (M-20), GetMetricDetail (M-21), GetProjectLedger (L-18),
 * GetMetricsConsole and GetFreezePanel (A-26, A-01), ListPublications and GetPublicationArtifact (M-20).
 */
import { defineQuery, ok, type QueryContext } from '@pantheons/kernel';
import {
  GetFreezePanel,
  GetMetricDetail,
  GetMetricsConsole,
  GetProjectLedger,
  GetPublicLedger,
  GetPublicationArtifact,
  ListPublications,
} from '@pantheons/contracts/ledger';
import { quarterOf } from '../domain/periods';
import { listAudienceFigures, listComputations, listDq, listValuesOfComputation } from '../infra/computations';
import { findFreezeByQuarter, listFreezes, listShortfallNotes, listSignoffs } from '../infra/freezes';
import { currentCells, findPublicationByQuarter, listArtifacts, listPublications, listPublishedFigures, listRestatements } from '../infra/publications';
import { findDefinition, findDefinitionByKey, listDefinitions, listVersions } from '../infra/registry';
import { listConsumers } from '../infra/misc';
import { fileLocation } from '../infra/platform';
import { ledgerPorts } from '../infra/runtime';
import { OpsGetCommitmentStatus } from '../commands/_ops/upstream';
import { audienceOf, resolveFigure } from './_resolve';
import { staffCan } from '../infra/authz';

const num = (v: string | null): string | null => v;

async function publicUrl(ctx: QueryContext, fileId: string): Promise<string | null> {
  const loc = await fileLocation(ctx.tx, fileId);
  if (!loc) return null;
  const store = ledgerPorts().store;
  if (!store) return loc.bucket === 'public-assets' ? `/${loc.objectPath}` : null;
  try {
    return await store.url(loc.bucket, loc.objectPath, 600, loc.objectPath.split('/').pop() ?? 'file');
  } catch {
    return null;
  }
}

export const getPublicLedger = defineQuery(GetPublicLedger, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const quarter = input.quarter ?? (await listPublications(ctx.tx, ['published']))[0]?.quarter;
    const publication = quarter ? await findPublicationByQuarter(ctx.tx, quarter) : null;
    if (!publication || publication.status !== 'published') {
      // Interim: the registered metrics with their definitions and first-publication quarters.
      const metrics = await listDefinitions(ctx.tx, ['published', 'live_internal']);
      const groups = new Map<string, Awaited<ReturnType<typeof resolveFigure>>[]>();
      for (const m of metrics) {
        const fig = await resolveFigure(ctx, { key: m.key as `LG-${string}`, scopeType: 'network', scopeKey: 'all' }, 'public');
        groups.set(m.group_key, [...(groups.get(m.group_key) ?? []), fig]);
      }
      return ok({ state: 'interim' as const, quarter: null, revisionNo: null, publishedAt: null, auditStatus: null, auditorName: null, methodVersionNo: null, citation: null, artifacts: [], headline: [], groups: [...groups].map(([groupKey, figures]) => ({ groupKey, figures })), shortfalls: [], restatements: [], previousQuarters: [] });
    }
    const figures = currentCells(await listPublishedFigures(ctx.tx, publication.id));
    const byGroup = new Map<string, Awaited<ReturnType<typeof resolveFigure>>[]>();
    const headline: { figure: Awaited<ReturnType<typeof resolveFigure>>; changeVsPrevious: string | null }[] = [];
    const seen = new Set<string>();
    for (const cell of figures) {
      if (cell.scope_type !== 'network') continue;
      const metric = await findDefinition(ctx.tx, cell.metric_definition_id);
      if (!metric || seen.has(metric.key)) continue;
      seen.add(metric.key);
      const fig = await resolveFigure(ctx, { key: metric.key as `LG-${string}`, scopeType: 'network', scopeKey: 'all', component: cell.component }, 'public');
      byGroup.set(metric.group_key, [...(byGroup.get(metric.group_key) ?? []), fig]);
      headline.push({ figure: fig, changeVsPrevious: null });
    }
    const notes = (await listShortfallNotes(ctx.tx, publication.quarter_freeze_id)).filter((n) => n.status === 'approved');
    const shortfalls = [];
    for (const n of notes) {
      const m = await findDefinition(ctx.tx, n.metric_definition_id);
      shortfalls.push({ metricKey: m?.key ?? '', bodyMd: n.body_md, whatChanges: n.what_changes });
    }
    const restatements = [];
    for (const r of await listRestatements(ctx.tx, { publicationId: publication.id, statuses: ['published'] })) {
      const m = await findDefinition(ctx.tx, r.metric_definition_id);
      restatements.push({ metricKey: m?.key ?? '', quarter: publication.quarter, revisionNo: publication.revision_no, reason: r.reason_public });
    }
    const artifacts = [];
    for (const a of await listArtifacts(ctx.tx, publication.id, publication.revision_no)) artifacts.push({ kind: a.kind, url: await publicUrl(ctx, a.file_id), sha256: a.sha256 });
    const previous = (await listPublications(ctx.tx, ['published'])).filter((p) => p.quarter !== publication.quarter).map((p) => ({ quarter: p.quarter, publishedAt: p.published_at ?? '', revisionNo: p.revision_no }));
    const methodVersions = await listVersions(ctx.tx, '00000000-0000-0000-0000-000000000000').catch(() => []);
    void methodVersions;
    return ok({
      state: 'published' as const, quarter: publication.quarter, revisionNo: publication.revision_no, publishedAt: publication.published_at,
      auditStatus: publication.audit_status, auditorName: publication.auditor_name, methodVersionNo: null,
      citation: `Pantheons AI, Open Ledger ${publication.quarter} (revision ${publication.revision_no}).`,
      artifacts, headline, groups: [...byGroup].map(([groupKey, figures]) => ({ groupKey, figures })), shortfalls, restatements, previousQuarters: previous,
    });
  },
});

export const getMetricDetail = defineQuery(GetMetricDetail, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const def = await findDefinitionByKey(ctx.tx, input.slugOrKey);
    if (!def || def.status === 'draft') return ok(null);
    const versions = await listVersions(ctx.tx, def.id);
    const current = def.current_version_id ? versions.find((v) => v.id === def.current_version_id) : versions.find((v) => v.status === 'active');
    const consumers = (await listConsumers(ctx.tx, def.id)).map((c) => ({ pageId: c.page_id, component: c.component, surface: c.surface }));
    const restatements = [];
    for (const r of await listRestatements(ctx.tx, { metricId: def.id, statuses: ['published'] })) restatements.push({ quarter: quarterOf(r.created_at.slice(0, 10)), revisionNo: 0, reason: r.reason_public, cause: r.cause });
    const successor = def.successor_definition_id ? await findDefinition(ctx.tx, def.successor_definition_id) : null;
    return ok({
      key: def.key, slug: def.slug, name: def.name, status: def.status, groupKey: def.group_key, commitmentIds: def.commitment_ids,
      current: current ? { versionNo: current.version_no, plainDefinition: current.plain_definition, numerator: current.numerator, denominator: current.denominator, inclusionRules: current.inclusion_rules, exclusionRules: current.exclusion_rules, unitLabel: current.unit_label, methodVersionNo: null } : null,
      history: versions.map((v) => ({ versionNo: v.version_no, changeNote: v.change_note, effectiveFromQuarter: v.effective_from_quarter, status: v.status })),
      quarterly: [], consumers, restatements, retiredReason: def.retired_reason, successorSlug: successor?.slug ?? null,
    });
  },
});

export const getProjectLedger = defineQuery(GetProjectLedger, {
  authorize: (actor) => actor.kind === 'lab_member' || actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    const defs = await listDefinitions(ctx.tx, ['published', 'live_internal']);
    const sections = new Map<string, { figure: Awaited<ReturnType<typeof resolveFigure>>; reconciliation: string | null }[]>();
    let asOf: string | null = null;
    for (const def of defs) {
      const figs = await listAudienceFigures(ctx.tx, { audience: 'lab_project', metricId: def.id, scopeType: 'project', periodType: input.periodType, projectId: input.projectId });
      if (figs.length === 0) continue;
      const figure = await resolveFigure(ctx, { key: def.key as `LG-${string}`, scopeType: 'project', scopeKey: figs[0]!.scope_key, projectId: input.projectId, periodType: input.periodType }, 'lab_project');
      asOf = asOf ?? figs[0]!.as_of;
      sections.set(def.group_key, [...(sections.get(def.group_key) ?? []), { figure, reconciliation: null }]);
    }
    if (sections.size === 0) return ok({ state: 'not_reporting' as const, reportingStartsOn: null, asOf: null, auditStatus: null, sections: [] });
    return ok({ state: 'ready' as const, reportingStartsOn: null, asOf, auditStatus: null, sections: [...sections].map(([title, figures]) => ({ title, figures })) });
  },
});

export const getMetricsConsole = defineQuery(GetMetricsConsole, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'ledger_metrics:read'))) return ok({ metrics: [], detail: null });
    const defs = await listDefinitions(ctx.tx);
    const metrics = [];
    for (const d of defs) {
      const staff = await resolveFigure(ctx, { key: d.key as `LG-${string}`, scopeType: 'network', scopeKey: 'all' }, 'staff');
      metrics.push({ metricId: d.id, key: d.key, name: d.name, groupKey: d.group_key, status: d.status, ownerUserId: d.owner_user_id, currentValue: staff.value?.int ?? staff.value?.dec ?? null, lastQuarterValue: null, currentVersionNo: null });
    }
    let detail = null;
    if (input.slugOrKey) {
      const def = await findDefinitionByKey(ctx.tx, input.slugOrKey);
      if (def) {
        const versions = await listVersions(ctx.tx, def.id);
        const current = versions.find((v) => v.status === 'active') ?? versions[versions.length - 1];
        const comps = current ? await listComputations(ctx.tx, { versionId: current.id, limit: 1 }) : [];
        const latest = comps[0];
        const dq = latest ? (await listDq(ctx.tx, [latest.id])).map((d) => ({ checkKey: d.checkKey, severity: d.severity, result: d.result, observed: d.observed })) : [];
        const breakdowns = latest ? (await listValuesOfComputation(ctx.tx, latest.id)).map((v) => ({ scopeType: v.scope_type, scopeKey: v.scope_key, component: v.component, value: v.value_int ?? v.value_dec, n: v.n, publicDisclosure: v.public_disclosure })) : [];
        detail = {
          key: def.key,
          versions: versions.map((v) => ({ versionId: v.id, versionNo: v.version_no, status: v.status, computationRef: v.computation_ref, querySha256: v.query_sha256, effectiveFromQuarter: v.effective_from_quarter, changeNote: v.change_note })),
          sources: current?.source_views ?? [],
          latestComputation: latest ? { computationId: latest.id, kind: latest.kind, status: latest.status, asOf: latest.as_of, sourceRowCount: Number(latest.source_row_count) } : null,
          dataQuality: dq, breakdowns,
        };
      }
    }
    return ok({ metrics, detail });
  },
});

export const getFreezePanel = defineQuery(GetFreezePanel, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    const freeze = input.quarter ? await findFreezeByQuarter(ctx.tx, input.quarter) : (await listFreezes(ctx.tx))[0];
    if (!freeze) return ok(null);
    const canRead = ctx.actor.kind !== 'staff' || (await staffCan(ctx.tx, 'ledger_metrics:read'));
    const signoffs = canRead ? await listSignoffs(ctx.tx, freeze.id) : [];
    return ok({
      quarter: freeze.quarter, status: freeze.status, settleOn: freeze.settle_on, dueOn: freeze.due_on,
      checklist: { allMetricsPresent: freeze.check_all_metrics_present, dqBlockingPassed: freeze.check_dq_blocking_passed, breachesExplained: freeze.check_breaches_explained, definitionsNoted: freeze.check_definitions_noted, shortfallsWritten: freeze.check_shortfalls_written },
      missing: [],
      signoffs: canRead ? signoffs.filter((s) => s.computationRunId === freeze.current_run_id).map((s) => ({ role: s.role, decision: s.decision, userId: s.userId, stale: false })) : [],
      snapshotSha256: freeze.snapshot_sha256, publicSnapshotSha256: freeze.public_snapshot_sha256,
    });
  },
});

export const listPublicationsQuery = defineQuery(ListPublications, {
  authorize: () => true,
  handler: async (ctx) => ok((await listPublications(ctx.tx, ['published'])).map((p) => ({ quarter: p.quarter, publishedAt: p.published_at, revisionNo: p.revision_no, status: p.status }))),
});

export const getPublicationArtifact = defineQuery(GetPublicationArtifact, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const publication = await findPublicationByQuarter(ctx.tx, input.quarter);
    if (!publication || publication.status !== 'published') return ok(null);
    const rev = input.revisionNo ?? publication.revision_no;
    const artifact = (await listArtifacts(ctx.tx, publication.id, rev)).find((a) => a.kind === input.kind);
    if (!artifact) return ok(null);
    return ok({ url: await publicUrl(ctx, artifact.file_id), sha256: artifact.sha256, revisionNo: rev });
  },
});

export { OpsGetCommitmentStatus, num, audienceOf };
