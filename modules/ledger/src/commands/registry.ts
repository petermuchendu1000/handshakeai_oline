/**
 * Metric registry commands (20 §3.1, §3.2, §4.1, §5.1): define, revise, submit, return, approve, activate, publish
 * and retire. A version is immutable from `in_review` (trigger, LED-2); approval is two-person and records DR
 * `LEDGER/definition`; publishing and retiring a metric are two-person (data_owner + legal_approver) and public.
 */
import { defineCommand, ok, toUuid, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { LedgerMetricDefinitionRevised } from '@pantheons/contracts/ledger';
import { z } from 'zod';
import { COMMITMENT_ID, GROUP_KEYS, METRIC_KEY, SLUG, isPayMetric, versionFieldsSchema as versionFields, versionTexts, type VersionFields } from '../domain/definition';
import { LEDGER_ERRORS } from '../domain/errors';
import { lintLedgerText } from '../domain/lint';
import { compareQuarters, dayOf, nextQuarter, quarterBounds, quarterOf } from '../domain/periods';
import { listComputations } from '../infra/computations';
import { listFreezes } from '../infra/freezes';
import {
  copyAsDraft,
  findDefinition,
  findDefinitionByKey,
  findMethod,
  findVersion,
  functionSha256,
  insertDefinition,
  insertVersion,
  listVersions,
  listVersionsByStatus,
  nextVersionNo,
  updateDefinition,
  updateVersionStatus,
  type DefinitionRow,
  type VersionRow,
} from '../infra/registry';
import { twoPerson } from './_ops/two-person';
import { decide, fail, isAnySystem, isStaffWith, userId } from './_support';

const ZERO_HASH = '0'.repeat(64);

function lintVersion(f: VersionFields): Result<true> {
  const findings = versionTexts(f).flatMap((t) => lintLedgerText(t, { allowDigits: true }));
  return findings.length === 0 ? ok(true) : fail({ ...LEDGER_ERRORS.lintFailed, details: { findings: findings.map((x) => `${x.kind}:${x.match}`).join(', ') } });
}

async function emitRevised(ctx: CommandContext, metric: DefinitionRow, change: 'approved' | 'activated' | 'published' | 'retired', versionId?: string) {
  return ctx.emit(LedgerMetricDefinitionRevised, { metric_key: metric.key, ...(versionId ? { definition_version_id: versionId } : {}), change }, { aggregateId: metric.id });
}

export const DefineMetric = defineCommand({
  name: 'ledger.DefineMetric',
  input: z.object({
    key: z.string().regex(METRIC_KEY),
    slug: z.string().regex(SLUG).max(80),
    name: z.string().min(1).max(120),
    groupKey: z.enum(GROUP_KEYS),
    commitmentIds: z.array(z.string().regex(COMMITMENT_ID)).max(22).default([]),
    displayOrder: z.number().int().min(0).max(10000).default(100),
    version: versionFields,
  }),
  output: z.object({ metricId: z.uuid(), versionId: z.uuid() }),
  consequential: false,
  errors: ['LEDGER.KEY_TAKEN', 'LEDGER.LINT_FAILED'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    if ((await findDefinitionByKey(ctx.tx, input.key)) || (await findDefinitionByKey(ctx.tx, input.slug))) return fail(LEDGER_ERRORS.keyTaken);
    const lint = lintVersion(input.version);
    if (!lint.ok) return lint;
    const nameLint = lintLedgerText(input.name, { allowDigits: true });
    if (nameLint.length > 0) return fail({ ...LEDGER_ERRORS.lintFailed, details: { field: 'name' } });
    if (!(await findMethod(ctx.tx, input.version.methodVersionId))) return fail({ ...LEDGER_ERRORS.notFound, details: { method_version_id: input.version.methodVersionId } });
    const hash = (await functionSha256(ctx.tx, input.version.computationRef)) ?? ZERO_HASH;
    return ctx.asWriter('ledger', async (w) => {
      const metric = await insertDefinition(w, { key: input.key, slug: input.slug, name: input.name, groupKey: input.groupKey, commitmentIds: input.commitmentIds, ownerUserId: userId(ctx), displayOrder: input.displayOrder });
      const version = await insertVersion(w, metric.id, 1, { ...input.version, changeNote: null }, hash);
      await ctx.recordAudit({ action: 'create', objectType: 'metric_definition', objectId: metric.id, objectRef: metric.key });
      return ok({ metricId: metric.id, versionId: version.id });
    });
  },
});

export const ReviseMetricDefinition = defineCommand({
  name: 'ledger.ReviseMetricDefinition',
  input: z.object({ metricId: z.uuid(), version: versionFields }),
  output: z.object({ versionId: z.uuid(), versionNo: z.number().int() }),
  consequential: false,
  errors: ['LEDGER.DRAFT_EXISTS', 'LEDGER.METRIC_RETIRED', 'LEDGER.LINT_FAILED'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const metric = await findDefinition(ctx.tx, input.metricId);
    if (!metric) return fail(LEDGER_ERRORS.notFound);
    if (metric.status === 'retired') return fail(LEDGER_ERRORS.metricRetired);
    const versions = await listVersions(ctx.tx, metric.id);
    if (versions.some((v) => v.status === 'draft' || v.status === 'in_review')) return fail(LEDGER_ERRORS.draftExists);
    const versionNo = await nextVersionNo(ctx.tx, metric.id);
    if (versionNo > 1 && !input.version.changeNote) return fail({ ...LEDGER_ERRORS.lintFailed, details: { field: 'changeNote', reason: 'required' } });
    const lint = lintVersion(input.version);
    if (!lint.ok) return lint;
    const hash = (await functionSha256(ctx.tx, input.version.computationRef)) ?? ZERO_HASH;
    return ctx.asWriter('ledger', async (w) => {
      const v = await insertVersion(w, metric.id, versionNo, input.version, hash);
      await ctx.recordAudit({ action: 'create', objectType: 'metric_definition_version', objectId: v.id, objectRef: `${metric.key} v${versionNo}` });
      return ok({ versionId: v.id, versionNo });
    });
  },
});

/**
 * Draft → in_review (20 §4.1 step 3): the function is installed, the hash is stored, and a `dry_run` computation of
 * this version at that hash succeeded (run by `ledger.dry_run_drafts`, or the A-26 action, as app_system: staff
 * sessions cannot execute metric functions).
 */
export const SubmitDefinitionVersion = defineCommand({
  name: 'ledger.SubmitDefinitionVersion',
  input: z.object({ versionId: z.uuid() }),
  output: z.object({ versionId: z.uuid(), querySha256: z.string() }),
  consequential: false,
  errors: ['LEDGER.FUNCTION_MISSING', 'LEDGER.DRY_RUN_FAILED'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const v = await findVersion(ctx.tx, input.versionId);
    if (!v) return fail(LEDGER_ERRORS.notFound);
    if (v.status !== 'draft') return fail(LEDGER_ERRORS.conflict);
    const installed = await functionSha256(ctx.tx, v.computation_ref);
    if (!installed) return fail({ ...LEDGER_ERRORS.functionMissing, details: { computation_ref: v.computation_ref } });
    if (v.version_no > 1 && !v.change_note) return fail({ ...LEDGER_ERRORS.lintFailed, details: { field: 'changeNote' } });
    const runs = await listComputations(ctx.tx, { versionId: v.id, kinds: ['dry_run'], limit: 20 });
    const passed = runs.find((c) => c.query_sha256 === installed && c.status === 'succeeded');
    if (!passed || installed !== v.query_sha256) {
      const last = runs[0];
      return fail({ ...LEDGER_ERRORS.dryRunFailed, details: { last_status: last?.status ?? 'none', last_error: last?.error_code ?? null, hash_current: installed === v.query_sha256 } });
    }
    return ctx.asWriter('ledger', async (w) => {
      const updated = await updateVersionStatus(w, v.id, 'draft', 'in_review', { submittedBy: userId(ctx) });
      if (!updated) return fail(LEDGER_ERRORS.conflict);
      await ctx.recordAudit({ action: 'edit', objectType: 'metric_definition_version', objectId: v.id, details: { status: 'in_review', dry_run_computation_id: passed.id } });
      return ok({ versionId: v.id, querySha256: installed });
    });
  },
});

/** in_review → superseded, plus a fresh draft copy (20 §3.2 note). */
export const ReturnDefinitionVersion = defineCommand({
  name: 'ledger.ReturnDefinitionVersion',
  input: z.object({ versionId: z.uuid(), reason: z.string().trim().min(1).max(2000) }),
  output: z.object({ returnedVersionId: z.uuid(), draftVersionId: z.uuid() }),
  consequential: false,
  errors: ['LEDGER.NOT_IN_REVIEW'],
  authorize: (actor) => isStaffWith(actor, ['data_owner', 'legal_approver', 'finance_approver']),
  handler: async (ctx, input) => {
    const v = await findVersion(ctx.tx, input.versionId);
    if (!v) return fail(LEDGER_ERRORS.notFound);
    if (v.status !== 'in_review') return fail(LEDGER_ERRORS.notInReview);
    const versionNo = await nextVersionNo(ctx.tx, v.metric_definition_id);
    return ctx.asWriter('ledger', async (w) => {
      const closed = await updateVersionStatus(w, v.id, 'in_review', 'superseded');
      if (!closed) return fail(LEDGER_ERRORS.conflict);
      const draft = await copyAsDraft(w, v, versionNo, `Returned for changes: ${input.reason}`);
      await ctx.recordAudit({ action: 'edit', objectType: 'metric_definition_version', objectId: v.id, details: { status: 'returned', draft_version_id: draft.id } });
      return ok({ returnedVersionId: v.id, draftVersionId: draft.id });
    });
  },
});

/**
 * Activation (20 §3.2 approved → active): the previous active version is superseded; when this happens inside a
 * quarter the old version keeps computing to its end (`superseded_after_quarter`, dual run). The metric leaves
 * `draft` for `live_internal` with its first active version.
 */
export async function activate(ctx: CommandContext, w: DbTransaction, v: VersionRow, metric: DefinitionRow): Promise<Result<VersionRow>> {
  const current = quarterOf(dayOf(ctx.now));
  if (compareQuarters(v.effective_from_quarter, current) > 0) return fail(LEDGER_ERRORS.notYetEffective);
  const previous = (await listVersions(w, metric.id)).find((x) => x.status === 'active' && x.id !== v.id);
  if (previous) {
    const midQuarter = dayOf(ctx.now) !== quarterBounds(current).start;
    const sup = await updateVersionStatus(w, previous.id, 'active', 'superseded', midQuarter ? { supersededAfterQuarter: current } : {});
    if (!sup) return fail(LEDGER_ERRORS.conflict);
  }
  const active = await updateVersionStatus(w, v.id, 'approved', 'active');
  if (!active) return fail(LEDGER_ERRORS.conflict);
  const updated = await updateDefinition(w, metric.id, ['draft', 'live_internal', 'published'], {
    currentVersionId: v.id,
    ...(metric.status === 'draft' ? { status: 'live_internal' as const } : {}),
  });
  if (!updated) return fail(LEDGER_ERRORS.conflict);
  const emitted = await emitRevised(ctx, updated, 'activated', v.id);
  if (!emitted.ok) return emitted;
  return ok(active);
}

export const ApproveDefinitionVersion = defineCommand({
  name: 'ledger.ApproveDefinitionVersion',
  input: z.object({ versionId: z.uuid() }),
  output: z.object({ versionId: z.uuid(), status: z.enum(['approved', 'active']), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'LEDGER',
  commitments: ['C6'],
  errors: ['LEDGER.SAME_APPROVER', 'LEDGER.APPROVER_ROLE_MISSING', 'LEDGER.NOT_IN_REVIEW'],
  authorize: (actor) => isStaffWith(actor, ['data_owner', 'legal_approver', 'finance_approver']),
  handler: async (ctx, input) => {
    const v = await findVersion(ctx.tx, input.versionId);
    if (!v) return fail(LEDGER_ERRORS.notFound);
    if (v.status !== 'in_review') return fail(LEDGER_ERRORS.notInReview);
    const metric = (await findDefinition(ctx.tx, v.metric_definition_id))!;
    const me = userId(ctx);
    if (!v.submitted_by || v.submitted_by === me) return fail(LEDGER_ERRORS.sameApprover);
    // The submitter is the data owner; the second person is Legal, or Finance for pay metrics (20 §3.2).
    const roles = isPayMetric(metric.group_key) ? (['legal_approver', 'finance_approver'] as const) : (['legal_approver'] as const);
    if (!isStaffWith(ctx.actor, [...roles])) return fail(LEDGER_ERRORS.approverRoleMissing);
    return ctx.asWriter('ledger', async (w) => {
      const dr = await decide(ctx, {
        action: 'LEDGER/definition',
        reasonCode: 'LEDGER/definition_approved',
        reasoning: `Definition version ${v.version_no} of ${metric.key} approved by a second person after review; the computation is pinned to its recorded hash.`,
        subject: { type: 'metric_definition_version', id: v.id },
        secondApproverUserId: v.submitted_by!,
        facts: { metric_key: metric.key, version_no: v.version_no, query_sha256: v.query_sha256, effective_from_quarter: v.effective_from_quarter },
      });
      if (!dr.ok) return dr;
      const approved = await updateVersionStatus(w, v.id, 'in_review', 'approved', { approvedBy: v.submitted_by!, secondApproverId: me, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      if (!approved) return fail(LEDGER_ERRORS.conflict);
      const ev = await emitRevised(ctx, metric, 'approved', v.id);
      if (!ev.ok) return ev;
      if (compareQuarters(v.effective_from_quarter, quarterOf(dayOf(ctx.now))) <= 0) {
        const act = await activate(ctx, w, approved, metric);
        if (!act.ok) return act;
        return ok({ versionId: v.id, status: 'active' as const, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      }
      return ok({ versionId: v.id, status: 'approved' as const, decisionRecordId: toUuid(dr.value.decisionRecordId) });
    });
  },
});

export const ACTIVATE_DEFINITION_VERSIONS_JOB = 'ledger.activate_definition_versions';

/** Job at quarter start: activates every `approved` version whose effective quarter has begun. */
export const ActivateDefinitionVersion = defineCommand({
  name: 'ledger.ActivateDefinitionVersion',
  input: z.object({ versionId: z.uuid().optional() }),
  output: z.object({ activated: z.number().int() }),
  consequential: false,
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const candidates = input.versionId ? [await findVersion(ctx.tx, input.versionId)].filter((x): x is VersionRow => x !== null && x.status === 'approved') : await listVersionsByStatus(ctx.tx, ['approved']);
    let activated = 0;
    for (const v of candidates) {
      if (compareQuarters(v.effective_from_quarter, quarterOf(dayOf(ctx.now))) > 0) continue;
      const metric = await findDefinition(ctx.tx, v.metric_definition_id);
      if (!metric || metric.status === 'retired') continue;
      const r = await ctx.asWriter('ledger', (w) => activate(ctx, w, v, metric));
      if (!r.ok) return r;
      activated += 1;
    }
    return ok({ activated });
  },
});

/** live_internal → published (two-person data_owner + legal_approver; method version published; DR). */
export const PublishMetric = defineCommand({
  name: 'ledger.PublishMetric',
  input: z.object({ metricId: z.uuid() }),
  output: z.object({ state: z.enum(['awaiting_second_approver', 'published']), firstPublishedQuarter: z.string().nullable(), decisionRecordId: z.uuid().nullable() }),
  consequential: false,
  commitments: ['C6'],
  errors: ['LEDGER.METRIC_NOT_LIVE_INTERNAL', 'LEDGER.NO_ACTIVE_VERSION', 'LEDGER.METHOD_NOT_PUBLISHED', 'LEDGER.SAME_APPROVER'],
  authorize: (actor) => isStaffWith(actor, ['data_owner', 'legal_approver']),
  handler: async (ctx, input) => {
    const metric = await findDefinition(ctx.tx, input.metricId);
    if (!metric) return fail(LEDGER_ERRORS.notFound);
    if (metric.status !== 'live_internal') return fail(LEDGER_ERRORS.metricNotLiveInternal);
    const v = metric.current_version_id ? await findVersion(ctx.tx, metric.current_version_id) : null;
    if (!v || v.status !== 'active') return fail(LEDGER_ERRORS.noActiveVersion);
    const method = await findMethod(ctx.tx, v.method_version_id);
    if (!method || method.status !== 'published') return fail(LEDGER_ERRORS.methodNotPublished);
    const pair = await twoPerson(ctx, 'publish_metric', metric.id, ['data_owner', 'legal_approver']);
    if (!pair.ok) return pair;
    if (!pair.value.complete) return ok({ state: 'awaiting_second_approver' as const, firstPublishedQuarter: null, decisionRecordId: null });
    // First publication quarter: the next quarter whose freeze is still open (a quarter already computing or later is
    // not changed retroactively).
    const freezes = await listFreezes(ctx.tx);
    let q = quarterOf(dayOf(ctx.now));
    while (freezes.some((f) => f.quarter === q && f.status !== 'open')) q = nextQuarter(q);
    const first = pair.value.firstApproverUserId;
    return ctx.asWriter('ledger', async (w) => {
      const dr = await decide(ctx, {
        action: 'LEDGER/publish_metric',
        reasonCode: 'LEDGER/metric_published',
        reasoning: `${metric.key} is published from ${q}: every freeze from then on must include it, and it can only leave publication by public retirement.`,
        subject: { type: 'metric_definition', id: metric.id },
        secondApproverUserId: first,
        facts: { metric_key: metric.key, first_published_quarter: q, version_no: v.version_no },
      });
      if (!dr.ok) return dr;
      const updated = await updateDefinition(w, metric.id, ['live_internal'], { status: 'published', firstPublishedQuarter: q });
      if (!updated) return fail(LEDGER_ERRORS.conflict);
      const ev = await emitRevised(ctx, updated, 'published', v.id);
      if (!ev.ok) return ev;
      return ok({ state: 'published' as const, firstPublishedQuarter: q, decisionRecordId: toUuid(dr.value.decisionRecordId) });
    });
  },
});

/** live_internal|published → retired, in public, with a reason; never during a freeze in review (20 §3.1). */
export const RetireMetric = defineCommand({
  name: 'ledger.RetireMetric',
  input: z.object({ metricId: z.uuid(), reason: z.string().trim().min(1).max(1000), successorId: z.uuid().nullable().default(null) }),
  output: z.object({ state: z.enum(['awaiting_second_approver', 'retired']), decisionRecordId: z.uuid().nullable() }),
  consequential: false,
  commitments: ['C6'],
  errors: ['LEDGER.FREEZE_IN_REVIEW', 'LEDGER.LINT_FAILED', 'LEDGER.SAME_APPROVER'],
  authorize: (actor) => isStaffWith(actor, ['data_owner', 'legal_approver']),
  handler: async (ctx, input) => {
    const metric = await findDefinition(ctx.tx, input.metricId);
    if (!metric) return fail(LEDGER_ERRORS.notFound);
    if (metric.status !== 'live_internal' && metric.status !== 'published') return fail(LEDGER_ERRORS.conflict);
    if ((await listFreezes(ctx.tx, ['computing', 'in_review'])).length > 0) return fail(LEDGER_ERRORS.freezeInReview);
    if (lintLedgerText(input.reason, { allowDigits: true }).length > 0) return fail(LEDGER_ERRORS.lintFailed);
    if (input.successorId && !(await findDefinition(ctx.tx, input.successorId))) return fail(LEDGER_ERRORS.notFound);
    const pair = await twoPerson(ctx, 'retire_metric', metric.id, ['data_owner', 'legal_approver'], { reason: input.reason, successor_id: input.successorId });
    if (!pair.ok) return pair;
    if (!pair.value.complete) return ok({ state: 'awaiting_second_approver' as const, decisionRecordId: null });
    const first = pair.value.firstApproverUserId;
    return ctx.asWriter('ledger', async (w) => {
      const dr = await decide(ctx, {
        action: 'LEDGER/retire',
        reasonCode: 'LEDGER/metric_retired',
        reasoning: `${metric.key} retired in public: ${input.reason}`,
        subject: { type: 'metric_definition', id: metric.id },
        secondApproverUserId: first,
        facts: { metric_key: metric.key, previous_status: metric.status, successor_id: input.successorId },
      });
      if (!dr.ok) return dr;
      const updated = await updateDefinition(w, metric.id, ['live_internal', 'published'], { status: 'retired', retiredReason: input.reason, successorId: input.successorId });
      if (!updated) return fail(LEDGER_ERRORS.conflict);
      const ev = await emitRevised(ctx, updated, 'retired');
      if (!ev.ok) return ev;
      return ok({ state: 'retired' as const, decisionRecordId: toUuid(dr.value.decisionRecordId) });
    });
  },
});

export { ZERO_HASH };
