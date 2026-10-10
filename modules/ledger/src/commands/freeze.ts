/**
 * The quarterly freeze cycle (20 §3.5, §4.4): OpenQuarter, StartFreezeComputation, CompleteFreezeComputation,
 * RecomputeFreeze, the shortfall-note commands, SignOffFreeze and FreezeQuarter. The freeze computation itself is the
 * `ledger.freeze_quarter` Workflow, which runs `ComputeMetrics(kind=freeze)` per version; here the commands drive the
 * state machine, evaluate the checklist (LED-8) and bind three distinct sign-offs (LED-9) before freezing with the
 * canonical snapshot hashes (LED-4, LED-11).
 */
import { defineCommand, isSystem, ok, toUuid, type CommandContext } from '@pantheons/kernel';
import { LedgerQuarterFrozen } from '@pantheons/contracts/ledger';
import { z } from 'zod';
import { canonicalSnapshot, type SnapshotCell } from '../domain/canonical';
import { evaluateComputations, missingItems, signoffState, SIGNOFF_STAFF_ROLE, type Checklist, type RequiredComputation, type SignoffRole } from '../domain/checklist';
import { LEDGER_ERRORS } from '../domain/errors';
import { lintLedgerText } from '../domain/lint';
import { freezeDates, isQuarter, quarterBounds } from '../domain/periods';
import { listComputations, listValuesOfComputations } from '../infra/computations';
import {
  approveShortfallNote,
  findFreeze,
  findFreezeByQuarter,
  findShortfallNote,
  insertFreeze,
  insertSignoff,
  listShortfallNotes,
  listSignoffs,
  markFrozen,
  setChecklist,
  startComputing,
  upsertShortfallNote,
} from '../infra/freezes';
import { unexplainedBreaches } from '../infra/platform';
import { findDefinition, latestPublishedMethod, listDefinitions, listVersions, type VersionRow } from '../infra/registry';
import { insertPublication } from '../infra/publications';
import { sha256Hex } from '../infra/runtime';
import { commitmentIntParam, decide, fail, isStaffWith, userId } from './_support';

export const OPEN_QUARTER_JOB = 'ledger.open_quarter';
export const START_FREEZE_JOB = 'ledger.start_freeze';

export const OpenQuarter = defineCommand({
  name: 'ledger.OpenQuarter',
  input: z.object({ quarter: z.string().regex(/^\d{4}-Q[1-4]$/) }),
  output: z.object({ quarterFreezeId: z.uuid().nullable(), created: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, OPEN_QUARTER_JOB) || actor.kind === 'system',
  handler: async (ctx, input) => {
    if (await findFreezeByQuarter(ctx.tx, input.quarter)) return ok({ quarterFreezeId: null, created: false });
    // Both are commitment parameters (20 §2.4: C6-prefixed values live in ops.commitment_parameters), so they are
    // read through 25 and not through platform.config_parameters, which holds no C6 key by design.
    const settle = await commitmentIntParam(ctx, 'C6.freeze_settle_business_days');
    if (!settle.ok) return settle;
    const due = await commitmentIntParam(ctx, 'C6.freeze_due_business_days');
    if (!due.ok) return due;
    const d = freezeDates(input.quarter, settle.value, due.value);
    const row = await ctx.asWriter('ledger', (w) => insertFreeze(w, { quarter: input.quarter, periodStart: d.periodStart, periodEnd: d.periodEnd, settleOn: d.settleOn, dueOn: d.dueOn }));
    return ok({ quarterFreezeId: row?.id ?? null, created: row !== null });
  },
});

/** The required (metric, version) set for a quarter freeze: every published metric and every first-publishing one. */
async function requiredComputations(ctx: CommandContext, quarter: string): Promise<RequiredComputation[]> {
  const metrics = await listDefinitions(ctx.tx, ['published']);
  const required: RequiredComputation[] = [];
  for (const m of metrics) {
    if (m.status !== 'published' && m.first_published_quarter !== quarter) continue;
    const versions = await listVersions(ctx.tx, m.id);
    const active = versions.filter((v) => v.status === 'active' || (v.status === 'superseded' && v.superseded_after_quarter === quarter));
    for (const v of active) required.push({ versionId: v.id, metricKey: m.key });
  }
  // metrics first-publishing this quarter but still live_internal
  for (const m of await listDefinitions(ctx.tx, ['live_internal'])) {
    if (m.first_published_quarter !== quarter || !m.current_version_id) continue;
    required.push({ versionId: m.current_version_id, metricKey: m.key });
  }
  return required;
}

export const StartFreezeComputation = defineCommand({
  name: 'ledger.StartFreezeComputation',
  input: z.object({ quarter: z.string().regex(/^\d{4}-Q[1-4]$/).optional(), freezeId: z.uuid().optional() }),
  output: z.object({ freezeId: z.uuid().nullable(), runId: z.uuid().nullable(), asOf: z.string(), skipped: z.enum(['no_freeze_for_quarter', 'freeze_not_open', 'not_yet_due']).nullable() }),
  consequential: false,
  errors: ['LEDGER.TOO_EARLY', 'LEDGER.METHOD_NOT_PUBLISHED'],
  authorize: (actor) => isSystem(actor, START_FREEZE_JOB) || actor.kind === 'system',
  /**
   * `ledger.start_freeze` runs every day (`15 4 * * *`) for the whole quarter, so on all but one of those days
   * there is nothing to start. Asking for a quarter is a sweep and reports a clean no-op in that case, the way
   * `pay.close_cycle` answers `{ closedCycleId: null }`: a commitment-critical job that fails every day would
   * bury the one real failure. Asking for a specific `freezeId` is an exact request and still fails when that
   * freeze does not exist. A missing published method is never skipped — once a freeze is open and due, that is a
   * real failure of a C6 commitment (20 §4.4).
   */
  handler: async (ctx, input) => {
    const sweep = input.freezeId === undefined;
    const freeze = input.freezeId ? await findFreeze(ctx.tx, input.freezeId) : input.quarter ? await findFreezeByQuarter(ctx.tx, input.quarter) : null;
    const noop = (skipped: 'no_freeze_for_quarter' | 'freeze_not_open' | 'not_yet_due') => ok({ freezeId: null, runId: null, asOf: ctx.now, skipped });
    if (!freeze) return sweep ? noop('no_freeze_for_quarter') : fail(LEDGER_ERRORS.notFound);
    if (freeze.status !== 'open') return sweep ? noop('freeze_not_open') : fail(LEDGER_ERRORS.freezeNotOpen);
    if (freeze.settle_on > ctx.now.slice(0, 10)) {
      return sweep ? noop('not_yet_due') : fail({ ...LEDGER_ERRORS.tooEarly, details: { settle_on: freeze.settle_on } });
    }
    const method = await latestPublishedMethod(ctx.tx);
    if (!method) return fail(LEDGER_ERRORS.methodNotPublished);
    const runId = crypto.randomUUID();
    const updated = await ctx.asWriter('ledger', (w) => startComputing(w, freeze.id, ['open'], runId, ctx.now, method.id));
    if (!updated) return fail(LEDGER_ERRORS.conflict);
    // The ledger.freeze_quarter Workflow computes each required version; it then calls CompleteFreezeComputation.
    return ok({ freezeId: freeze.id, runId, asOf: ctx.now, skipped: null });
  },
});

export const CompleteFreezeComputation = defineCommand({
  name: 'ledger.CompleteFreezeComputation',
  input: z.object({ freezeId: z.uuid() }),
  output: z.object({ checklist: z.record(z.string(), z.boolean()), missing: z.array(z.string()) }),
  consequential: false,
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const freeze = await findFreeze(ctx.tx, input.freezeId);
    if (!freeze) return fail(LEDGER_ERRORS.notFound);
    if (freeze.status !== 'computing') return fail(LEDGER_ERRORS.freezeNotComputing);
    const checklist = await evaluateChecklist(ctx, freeze.id, freeze.quarter, freeze.current_run_id, { periodStart: freeze.period_start, periodEnd: freeze.period_end, asOf: freeze.as_of ?? ctx.now });
    const updated = await ctx.asWriter('ledger', (w) => setChecklist(w, freeze.id, true, checklist.booleans));
    if (!updated) return fail(LEDGER_ERRORS.conflict);
    return ok({ checklist: checklist.booleans as unknown as Record<string, boolean>, missing: checklist.missing });
  },
});

async function evaluateChecklist(
  ctx: CommandContext,
  freezeId: string,
  quarter: string,
  runId: string | null,
  period: { periodStart: string; periodEnd: string; asOf: string },
): Promise<{ booleans: Checklist; missing: string[] }> {
  const required = await requiredComputations(ctx, quarter);
  const runComputations = runId ? await listComputations(ctx.tx, { runId, kinds: ['freeze'], limit: 1000 }) : [];
  const dq = await import('../infra/computations').then((m) => m.listDq(ctx.tx, runComputations.map((c) => c.id)));
  const rows = required.map((r) => {
    const mine = runComputations.filter((c) => c.definition_version_id === r.versionId);
    const blockingFailed = mine.some((c) => dq.some((d) => d.computationId === c.id && d.severity === 'blocking' && d.result === 'fail'));
    const best = mine[0];
    return { versionId: r.versionId, status: (best?.status ?? 'failed') as 'succeeded' | 'checks_failed' | 'failed', blockingFailed };
  });
  const comp = evaluateComputations(required, rows);
  const breaches = await unexplainedBreaches(ctx.tx, period.periodStart, period.periodEnd, period.asOf);
  const notes = await listShortfallNotes(ctx.tx, freezeId);
  const missedMetrics = await metricsMissingTarget(ctx, quarter, runComputations);
  const shortfallsWritten = missedMetrics.every((mid) => notes.some((n) => n.metric_definition_id === mid && n.status === 'approved'));
  const definitionsNoted = await definitionsNotedCheck(ctx, quarter, required);
  const booleans: Checklist = {
    allMetricsPresent: comp.allPresent,
    dqBlockingPassed: comp.dqPassed,
    breachesExplained: breaches === 0,
    definitionsNoted,
    shortfallsWritten,
  };
  return { booleans, missing: [...comp.missing, ...missingItems(booleans).map((k) => `checklist:${k}`)] };
}

/** Every version change effective this quarter has a change note (20 §4.4 item; `version_no > 1` rows carry one by constraint). */
async function definitionsNotedCheck(ctx: CommandContext, quarter: string, required: readonly RequiredComputation[]): Promise<boolean> {
  const { findVersion } = await import('../infra/registry');
  for (const id of new Set(required.map((r) => r.versionId))) {
    const row = await findVersion(ctx.tx, id);
    if (row && row.effective_from_quarter === quarter && row.version_no > 1 && !row.change_note) return false;
  }
  return true;
}

/** Metrics whose target component missed its target in the freeze run (need an approved shortfall note). */
async function metricsMissingTarget(ctx: CommandContext, quarter: string, runComputations: readonly { id: string; definition_version_id: string }[]): Promise<string[]> {
  if (runComputations.length === 0) return [];
  const values = await listValuesOfComputations(ctx.tx, runComputations.map((c) => c.id));
  const out = new Set<string>();
  for (const v of await listVersionsForComputations(ctx, runComputations)) {
    if (v.target_direction === 'none' || !v.target_component) continue;
    const net = values.find((x) => x.definition_version_id === v.id && x.scope_type === 'network' && x.component === v.target_component);
    if (!net) continue;
    const value = net.value_int ?? net.value_dec;
    const target = v.target_value_int ?? v.target_value_dec;
    if (value === null || target === null) continue;
    const n = Number(value);
    const t = Number(target);
    const met = v.target_direction === 'at_least' ? n >= t : v.target_direction === 'at_most' ? n <= t : n === t;
    if (!met) out.add(v.metric_definition_id);
  }
  return [...out];
}

async function listVersionsForComputations(ctx: CommandContext, runComputations: readonly { definition_version_id: string }[]): Promise<VersionRow[]> {
  const ids = [...new Set(runComputations.map((c) => c.definition_version_id))];
  const out: VersionRow[] = [];
  const { findVersion } = await import('../infra/registry');
  for (const id of ids) {
    const v = await findVersion(ctx.tx, id);
    if (v) out.push(v);
  }
  return out;
}

export const RecomputeFreeze = defineCommand({
  name: 'ledger.RecomputeFreeze',
  input: z.object({ freezeId: z.uuid(), reason: z.string().trim().min(1).max(500) }),
  output: z.object({ freezeId: z.uuid(), runId: z.uuid() }),
  consequential: false,
  errors: ['LEDGER.FREEZE_NOT_IN_REVIEW'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const freeze = await findFreeze(ctx.tx, input.freezeId);
    if (!freeze) return fail(LEDGER_ERRORS.notFound);
    if (freeze.status !== 'in_review') return fail(LEDGER_ERRORS.notInReview);
    const method = await latestPublishedMethod(ctx.tx);
    if (!method) return fail(LEDGER_ERRORS.methodNotPublished);
    const runId = crypto.randomUUID();
    const updated = await ctx.asWriter('ledger', async (w) => {
      const r = await startComputing(w, freeze.id, ['in_review'], runId, ctx.now, method.id);
      if (r) await ctx.recordAudit({ action: 'edit', objectType: 'quarter_freeze', objectId: freeze.id, details: { recompute_reason: input.reason } });
      return r;
    });
    if (!updated) return fail(LEDGER_ERRORS.conflict);
    return ok({ freezeId: freeze.id, runId });
  },
});

export const WriteShortfallNote = defineCommand({
  name: 'ledger.WriteShortfallNote',
  input: z.object({ freezeId: z.uuid(), metricId: z.uuid(), bodyMd: z.string().trim().min(1).max(2000), whatChanges: z.string().trim().min(1).max(1000) }),
  output: z.object({ noteId: z.uuid() }),
  consequential: false,
  errors: ['LEDGER.LINT_FAILED', 'LEDGER.FREEZE_IMMUTABLE'],
  authorize: (actor) => isStaffWith(actor, ['data_owner', 'comms_editor']),
  handler: async (ctx, input) => {
    const freeze = await findFreeze(ctx.tx, input.freezeId);
    if (!freeze) return fail(LEDGER_ERRORS.notFound);
    if (freeze.status === 'frozen') return fail(LEDGER_ERRORS.freezeFrozen);
    if (!(await findDefinition(ctx.tx, input.metricId))) return fail(LEDGER_ERRORS.notFound);
    const findings = [...lintLedgerText(input.bodyMd), ...lintLedgerText(input.whatChanges)];
    if (findings.length > 0) return fail({ ...LEDGER_ERRORS.lintFailed, details: { findings: findings.slice(0, 20).map((f) => `${f.kind}:${f.match}`).join(', ') } });
    const note = await ctx.asWriter('ledger', (w) => upsertShortfallNote(w, { freezeId: input.freezeId, metricId: input.metricId, body: input.bodyMd, whatChanges: input.whatChanges, authorId: userId(ctx) }));
    return ok({ noteId: note.id });
  },
});

export const EditShortfallNote = defineCommand({
  name: 'ledger.EditShortfallNote',
  input: z.object({ noteId: z.uuid(), bodyMd: z.string().trim().min(1).max(2000), whatChanges: z.string().trim().min(1).max(1000) }),
  output: z.object({ noteId: z.uuid() }),
  consequential: false,
  errors: ['LEDGER.LINT_FAILED', 'LEDGER.FREEZE_IMMUTABLE'],
  authorize: (actor) => isStaffWith(actor, ['data_owner', 'comms_editor']),
  handler: async (ctx, input) => {
    const note = await findShortfallNote(ctx.tx, input.noteId);
    if (!note) return fail(LEDGER_ERRORS.notFound);
    const freeze = await findFreeze(ctx.tx, note.quarter_freeze_id);
    if (freeze?.status === 'frozen') return fail(LEDGER_ERRORS.freezeFrozen);
    const findings = [...lintLedgerText(input.bodyMd), ...lintLedgerText(input.whatChanges)];
    if (findings.length > 0) return fail(LEDGER_ERRORS.lintFailed);
    await ctx.asWriter('ledger', (w) => upsertShortfallNote(w, { freezeId: note.quarter_freeze_id, metricId: note.metric_definition_id, body: input.bodyMd, whatChanges: input.whatChanges, authorId: userId(ctx) }));
    return ok({ noteId: note.id });
  },
});

export const ApproveShortfallNote = defineCommand({
  name: 'ledger.ApproveShortfallNote',
  input: z.object({ noteId: z.uuid() }),
  output: z.object({ noteId: z.uuid() }),
  consequential: false,
  errors: ['LEDGER.SAME_APPROVER', 'LEDGER.SHORTFALL_NOT_DRAFT'],
  authorize: (actor) => isStaffWith(actor, ['legal_approver', 'data_owner']),
  handler: async (ctx, input) => {
    const note = await findShortfallNote(ctx.tx, input.noteId);
    if (!note) return fail(LEDGER_ERRORS.notFound);
    if (note.status !== 'draft') return fail(LEDGER_ERRORS.shortfallNotDraft);
    if (note.author_id === userId(ctx)) return fail(LEDGER_ERRORS.sameApprover);
    const updated = await ctx.asWriter('ledger', (w) => approveShortfallNote(w, note.id, userId(ctx)));
    if (!updated) return fail(LEDGER_ERRORS.conflict);
    return ok({ noteId: note.id });
  },
});

export const SignOffFreeze = defineCommand({
  name: 'ledger.SignOffFreeze',
  input: z.object({
    freezeId: z.uuid(),
    runId: z.uuid(),
    role: z.enum(['data', 'legal', 'finance']),
    decision: z.enum(['approved', 'rejected']),
    comment: z.string().trim().max(2000).nullable().default(null),
  }),
  output: z.object({ signoffId: z.uuid(), approvedRoles: z.array(z.string()) }),
  consequential: false,
  errors: ['LEDGER.STALE_RUN', 'LEDGER.ALREADY_SIGNED', 'LEDGER.SIGNOFF_ROLE_MISMATCH'],
  authorize: (actor) => isStaffWith(actor, ['data_owner', 'legal_approver', 'finance_approver']),
  handler: async (ctx, input) => {
    const freeze = await findFreeze(ctx.tx, input.freezeId);
    if (!freeze) return fail(LEDGER_ERRORS.notFound);
    if (freeze.status !== 'in_review') return fail(LEDGER_ERRORS.notInReview);
    if (freeze.current_run_id !== input.runId) return fail(LEDGER_ERRORS.staleRun);
    if (input.decision === 'rejected' && !input.comment) return fail({ ...LEDGER_ERRORS.lintFailed, details: { field: 'comment', reason: 'required_on_reject' } });
    if (!isStaffWith(ctx.actor, [SIGNOFF_STAFF_ROLE[input.role as SignoffRole]])) return fail(LEDGER_ERRORS.signoffRoleMismatch);
    const existing = await listSignoffs(ctx.tx, freeze.id);
    if (existing.some((s) => s.computationRunId === input.runId && s.userId === userId(ctx) && s.decision === 'approved' && input.decision === 'approved')) return fail(LEDGER_ERRORS.alreadySigned);
    const id = await ctx.asWriter('ledger', (w) => insertSignoff(w, { freezeId: freeze.id, runId: input.runId, role: input.role, userId: userId(ctx), decision: input.decision, comment: input.comment }));
    const state = signoffState([...existing, { computationRunId: input.runId, role: input.role, userId: userId(ctx), decision: input.decision, recordedAt: ctx.now }], input.runId);
    return ok({ signoffId: id, approvedRoles: state.approvedRoles });
  },
});

export const FreezeQuarter = defineCommand({
  name: 'ledger.FreezeQuarter',
  input: z.object({ freezeId: z.uuid() }),
  output: z.object({ freezeId: z.uuid(), snapshotSha256: z.string(), publicSnapshotSha256: z.string(), publicationId: z.uuid(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'LEDGER',
  commitments: ['C6'],
  errors: ['LEDGER.CHECKLIST_INCOMPLETE'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const freeze = await findFreeze(ctx.tx, input.freezeId);
    if (!freeze) return fail(LEDGER_ERRORS.notFound);
    if (freeze.status !== 'in_review') return fail(LEDGER_ERRORS.notInReview);
    const checklist: Checklist = {
      allMetricsPresent: freeze.check_all_metrics_present,
      dqBlockingPassed: freeze.check_dq_blocking_passed,
      breachesExplained: freeze.check_breaches_explained,
      definitionsNoted: freeze.check_definitions_noted,
      shortfallsWritten: freeze.check_shortfalls_written,
    };
    const incomplete = missingItems(checklist);
    if (incomplete.length > 0) return fail({ ...LEDGER_ERRORS.checklistIncomplete, details: { missing: incomplete.join(', ') } });
    const signoffs = await listSignoffs(ctx.tx, freeze.id);
    const state = signoffState(signoffs, freeze.current_run_id);
    if (!state.complete) return fail({ ...LEDGER_ERRORS.checklistIncomplete, details: { signoffs: `approved ${state.approvedRoles.join(',')}; need three distinct` } });
    const runComputations = freeze.current_run_id ? await listComputations(ctx.tx, { runId: freeze.current_run_id, kinds: ['freeze'], limit: 1000 }) : [];
    const values = await listValuesOfComputations(ctx.tx, runComputations.map((c) => c.id));
    const snapshotCells: SnapshotCell[] = [];
    const publicCells: SnapshotCell[] = [];
    for (const v of values) {
      const metric = await findDefinition(ctx.tx, v.metric_definition_id);
      const key = metric?.key ?? v.metric_definition_id;
      const cell: SnapshotCell = { metric_key: key, scope_type: v.scope_type, scope_key: v.scope_key, component: v.component, period_start: v.period_start, value_int: v.value_int, value_dec: v.value_dec, n: v.n, public_disclosure: v.public_disclosure };
      snapshotCells.push(cell);
      if (v.public_disclosure === 'ok') publicCells.push({ metric_key: key, scope_type: v.scope_type, scope_key: v.scope_key, component: v.component, period_start: v.period_start, value_int: v.value_int, value_dec: v.value_dec, n: v.n });
    }
    const snapshot = await sha256Hex(canonicalSnapshot(snapshotCells));
    const publicSnapshot = await sha256Hex(canonicalSnapshot(publicCells));
    const method = freeze.method_version_id ?? (await latestPublishedMethod(ctx.tx))?.id;
    if (!method) return fail(LEDGER_ERRORS.methodNotPublished);
    return ctx.asWriter('ledger', async (w) => {
      const dr = await decide(ctx, {
        action: 'LEDGER/freeze',
        reasonCode: 'LEDGER/quarter_frozen',
        reasoning: `${freeze.quarter} frozen with ${values.length} values. snapshot ${snapshot}; public ${publicSnapshot}.`,
        subject: { type: 'quarter_freeze', id: freeze.id },
        facts: { quarter: freeze.quarter, snapshot_sha256: snapshot, public_snapshot_sha256: publicSnapshot },
      });
      if (!dr.ok) return dr;
      const frozen = await markFrozen(w, freeze.id, { snapshot, publicSnapshot, userId: userId(ctx), drId: toUuid(dr.value.decisionRecordId) });
      if (!frozen) return fail(LEDGER_ERRORS.conflict);
      const publication = await insertPublication(w, { freezeId: freeze.id, quarter: freeze.quarter, methodVersionId: method });
      const ev = await ctx.emit(LedgerQuarterFrozen, { quarter_freeze_id: freeze.id, quarter: freeze.quarter, snapshot_sha256: snapshot, public_snapshot_sha256: publicSnapshot, decision_record_id: dr.value.decisionRecordId }, { aggregateId: freeze.id, decisionRecordId: dr.value.decisionRecordId });
      if (!ev.ok) return ev;
      return ok({ freezeId: freeze.id, snapshotSha256: snapshot, publicSnapshotSha256: publicSnapshot, publicationId: publication.id, decisionRecordId: toUuid(dr.value.decisionRecordId) });
    });
  },
});

export { quarterBounds, isQuarter };
