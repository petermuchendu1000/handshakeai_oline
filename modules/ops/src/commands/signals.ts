/**
 * Signals and rules (25 §3.1, §3.13, §4.1, §5.1 "Signals and rules"). Rules produce signals only (AP4); a signal is
 * dismissed only by a person with a reason code and one DR per signal; C9 is checked before a rule is activated
 * (and again by the database trigger `ts_rules__inputs_allowed`).
 */
import { OpsSignalDismissed, OpsSignalRecorded } from '@pantheons/contracts/ops';
import { defineCommand, formatTypedId, ok, toUuid, type CommandContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { checkRuleInputs, reclassificationAllowed, SIGNAL_TYPES, type C9Class } from '../domain/c9';
import { OPS_REASON } from '../domain/reason-codes';
import { validateRuleParams } from '../domain/rules';
import { practitionerFacts, sql } from '../infra/db';
import { startOpsClock, stopOpsClock } from '../infra/kernel';
import * as repo from '../infra/signals-repo';
import { assertSeparationOfDuties } from '@pantheons/contracts/ops';
import { audit, errorsOf, hasRole, idempotencyKey, isAnyStaff, isOpsSystem, isStaffWith, ofail, onceForKey } from './support';

const uuid = z.uuid();
const severity = z.enum(['low', 'medium', 'high', 'critical']);
const signalType = z.enum(SIGNAL_TYPES);

// ---- Rules ----------------------------------------------------------------------------------------------------

export const DefineTsRule = defineCommand({
  name: 'ops.DefineTsRule',
  consequential: false,
  input: z.object({
    ruleKey: z.string().regex(/^[a-z][a-z0-9_]{2,63}$/),
    signalType,
    severityDefault: severity,
    detectorKind: z.enum(['heuristic', 'similarity', 'provider_flag', 'threshold']),
    evaluationMode: z.enum(['event', 'batch']),
    inputs: z.array(z.string().regex(/^[a-z_]+\.[a-z_]+$/)).min(1).max(20),
    params: z.record(z.string(), z.unknown()).default({}),
    idempotencyKey,
  }),
  output: z.object({ ruleId: uuid, versionNo: z.number().int() }),
  errors: errorsOf('unknownInput', 'validation'),
  authorize: (actor) => isStaffWith(actor, ['ts_lead']),
  handler: async (ctx, input) => {
    const cat = await repo.catalogue(ctx.tx);
    const unknown = input.inputs.filter((k) => !cat.some((c) => c.inputKey === k));
    if (unknown.length > 0) return ofail('unknownInput', { keys: unknown });
    if (!validateRuleParams(input.ruleKey, input.params)) return ofail('validation', { field: 'params' });
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const r = await repo.insertRule(w, { ...input, descriptionKey: `ops.rule.${input.ruleKey}`, paramsSchemaVersion: 1 });
        if (!r.ok) return r;
        await audit(ctx, 'create', 'ts_rule', r.value.ruleId, { rule_key: input.ruleKey, version_no: r.value.versionNo, inputs: input.inputs });
        return ok(r.value);
      }),
    );
  },
});

export const ActivateTsRule = defineCommand({
  name: 'ops.ActivateTsRule',
  consequential: false,
  input: z.object({ ruleId: uuid }),
  output: z.object({ ruleId: uuid, retiredRuleId: uuid.nullable() }),
  errors: errorsOf('ruleInputForbidden', 'ruleInputNotDisclosed', 'notFound', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ['ts_lead']),
  handler: async (ctx, input) => {
    const rule = await repo.findRule(ctx.tx, input.ruleId);
    if (!rule) return ofail('notFound');
    if (rule.status !== 'draft') return ofail('conflict', { status: rule.status });
    const check = checkRuleInputs(rule.inputs, await repo.catalogue(ctx.tx));
    if (!check.ok) return ofail(check.reason === 'not_disclosed' ? 'ruleInputNotDisclosed' : check.reason === 'unknown' ? 'unknownInput' : 'ruleInputForbidden', { keys: check.keys });
    return ctx.asWriter('ops', async (w) => {
      const previous = await repo.activeRuleByKey(w, rule.ruleKey);
      if (previous) {
        const retired = await repo.setRuleStatus(w, previous.id, 'active', 'retired', ctx.actor.userId);
        if (!retired.ok) return retired;
      }
      const r = await repo.setRuleStatus(w, rule.id, 'draft', 'active', ctx.actor.userId);
      if (!r.ok) return r;
      if (r.value.length === 0) return ofail('conflict');
      await audit(ctx, 'activate', 'ts_rule', rule.id, { rule_key: rule.ruleKey, retired: previous?.id ?? null });
      return ok({ ruleId: rule.id, retiredRuleId: previous?.id ?? null });
    });
  },
});

export const RetireTsRule = defineCommand({
  name: 'ops.RetireTsRule',
  consequential: false,
  input: z.object({ ruleId: uuid, reason: z.string().trim().min(10).max(1000) }),
  output: z.object({ ruleId: uuid }),
  errors: errorsOf('conflict', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['ts_lead']),
  handler: async (ctx, input) =>
    ctx.asWriter('ops', async (w) => {
      const r = await repo.setRuleStatus(w, input.ruleId, 'active', 'retired', ctx.actor.userId);
      if (!r.ok) return r;
      if (r.value.length === 0) return ofail('conflict');
      await audit(ctx, 'retire', 'ts_rule', input.ruleId, { reason: input.reason });
      return ok({ ruleId: input.ruleId });
    }),
});

/** Two-person (data_owner + legal_approver); seeded spyware keys can never leave `forbidden` (C9). */
export const SetSignalInputClass = defineCommand({
  name: 'ops.SetSignalInputClass',
  consequential: true,
  reasonFamily: 'COMMIT',
  commitments: ['C9'],
  input: z.object({
    inputKey: z.string().regex(/^[a-z_]+\.[a-z_]+$/),
    c9Class: z.enum(['allowed', 'disclosure_required', 'forbidden']),
    disclosedOnM11Version: z.string().min(1).max(40).nullable().default(null),
    decisionRef: z.string().regex(/^D-[0-9]{2,3}$/).nullable().default(null),
    reasoning: z.string().trim().min(40).max(4000),
    secondApproverUserId: uuid,
    secondApproverRoles: z.array(z.string()).default([]),
    idempotencyKey,
  }),
  output: z.object({ inputKey: z.string(), retiredRuleIds: z.array(uuid), decisionRecordId: z.string() }),
  errors: errorsOf('spywareInputImmutable', 'secondApproverRequired', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const cat = await repo.catalogue(ctx.tx);
    const current = cat.find((c) => c.inputKey === input.inputKey);
    if (!current) return ofail('notFound');
    if (!reclassificationAllowed(input.inputKey, current.c9Class, input.c9Class as C9Class)) return ofail('spywareInputImmutable');
    const sod = assertSeparationOfDuties({ ruleKey: 'signal_input.reclassify', actorUserId: ctx.actor.userId as string, actorRoles: ctx.actor.staffRoles ?? [], secondApproverUserId: input.secondApproverUserId, secondApproverRoles: input.secondApproverRoles });
    if (!sod.ok) return ofail(sod.code === 'OPS.APPROVER_ROLE_NOT_PERMITTED' ? 'approverRoleNotPermitted' : 'secondApproverRequired');
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const dr = await ctx.recordDecision({
          action: 'COMMIT/monitoring_input', reasonCode: OPS_REASON.commitMonitoringInput, reasoning: input.reasoning,
          subject: { type: 'signal_input', id: await inputId(ctx, input.inputKey) },
          secondApproverUserId: input.secondApproverUserId, commitments: ['C9'], facts: { input_key: input.inputKey, from: current.c9Class, to: input.c9Class },
        });
        if (!dr.ok) return dr;
        const retired: string[] = [];
        if (input.c9Class === 'forbidden') {
          for (const ruleId of await repo.activeRulesUsing(w, input.inputKey)) {
            const r = await repo.setRuleStatus(w, ruleId, 'active', 'retired', ctx.actor.userId);
            if (!r.ok) return r;
            retired.push(ruleId);
          }
        }
        const u = await repo.updateInputClass(w, input.inputKey, input.c9Class, input.disclosedOnM11Version, input.decisionRef);
        if (!u.ok) return u;
        await audit(ctx, 'update', 'signal_input', u.value[0]?.id as string, { input_key: input.inputKey, from: current.c9Class, to: input.c9Class, retired });
        return ok({ inputKey: input.inputKey, retiredRuleIds: retired, decisionRecordId: dr.value.decisionRecordId });
      }),
    );
  },
});

async function inputId(ctx: CommandContext, key: string): Promise<string> {
  const rows = await sql(ctx.tx)<{ id: string }[]>`select id from ops.signal_input_catalogue where input_key = ${key}`;
  return rows[0]?.id as string;
}

// ---- Signals --------------------------------------------------------------------------------------------------

const origin = z.object({ module: z.string().regex(/^[a-z]+$/), ref: z.string().min(1).max(120) });

export const recordSignalInput = z.object({
  sourceKind: z.enum(['rule', 'report', 'staff', 'module_event']),
  ruleId: uuid.optional(),
  signalType,
  severity,
  subjectPractitionerId: uuid,
  labOrgId: uuid.optional(),
  facts: z.record(z.string(), z.unknown()).default({}),
  reporterKind: z.enum(['practitioner', 'lab_member', 'staff', 'public']).optional(),
  reporterUserId: uuid.optional(),
  reportText: z.string().trim().min(1).max(5000).optional(),
  dedupeKey: z.string().min(1).max(300),
  sourceEventId: uuid.optional(),
  sourceRef: z.string().max(120).optional(),
  detectedAt: z.iso.datetime({ offset: true }).optional(),
  origin: origin.optional(),
});

/** Idempotent on `dedupe_key`: a seen key returns the existing signal and appends nothing (25 §4.1 "append facts to audit only"). */
export const RecordSignal = defineCommand({
  name: 'ops.RecordSignal',
  consequential: false,
  input: recordSignalInput,
  output: z.object({ signalId: uuid, isExisting: z.boolean(), triageClockId: uuid.nullable() }),
  errors: errorsOf('ruleInactive', 'ruleInputForbidden'),
  authorize: (actor, input) => isOpsSystem(actor) || isStaffWith(actor, ['ts_investigator', 'ts_lead']) || (isStaffWith(actor, ['support_agent']) && input.sourceKind === 'report'),
  handler: async (ctx, input) => recordSignal(ctx, input),
});

export async function recordSignal(ctx: CommandContext, input: z.output<typeof recordSignalInput>): Promise<Result<{ signalId: string; isExisting: boolean; triageClockId: string | null }>> {
  const seen = await repo.findSignalByDedupe(ctx.tx, input.dedupeKey);
  if (seen) {
    if (ctx.actor.kind !== 'anonymous') await ctx.asWriter('ops', () => audit(ctx, 'dedupe', 'ts_signal', seen.id, { dedupe_key: input.dedupeKey }));
    return ok({ signalId: seen.id, isExisting: true, triageClockId: null });
  }
  let ruleKey: string | null = null;
  let ruleVersion: number | null = null;
  if (input.sourceKind === 'rule') {
    if (!input.ruleId) return ofail('validation', { field: 'ruleId' });
    const rule = await repo.findRule(ctx.tx, input.ruleId);
    if (!rule || rule.status !== 'active') return ofail('ruleInactive');
    const check = checkRuleInputs(rule.inputs, await repo.catalogue(ctx.tx));
    if (!check.ok) return ofail('ruleInputForbidden', { keys: check.keys });
    ruleKey = rule.ruleKey;
    ruleVersion = rule.versionNo;
  }
  return ctx.asWriter('ops', async (w) => {
    const ins = await repo.insertSignal(w, {
      sourceKind: input.sourceKind, ruleId: input.ruleId ?? null, sourceEventId: input.sourceEventId ?? null, sourceRef: input.sourceRef ?? null,
      signalType: input.signalType, severity: input.severity, subjectPractitionerId: input.subjectPractitionerId, labOrgId: input.labOrgId ?? null,
      reporterKind: input.reporterKind ?? null, reporterUserId: input.reporterUserId ?? null, reportText: input.reportText ?? null,
      facts: input.facts, detectedAt: input.detectedAt ?? ctx.now, dedupeKey: input.dedupeKey,
    });
    if (!ins.ok) return ins;
    const signalId = ins.value[0]?.id;
    if (!signalId) {
      const existing = await repo.findSignalByDedupe(w, input.dedupeKey);
      return ok({ signalId: existing?.id as string, isExisting: true, triageClockId: null });
    }
    // [decided in build] The triage clock is started when 26 has the SLA-TS-TRIAGE definition and its parameter;
    // a missing clock never loses a signal (ops.signal_triage_ageing still escalates it).
    const clock = await startOpsClock(w, { clockCode: 'SLA-TS-TRIAGE', subjectType: 'ts_signal', subjectId: signalId, practitionerId: input.subjectPractitionerId, labOrgId: input.labOrgId ?? null, decisionRecordId: null, actor: ctx.actor, now: ctx.now });
    const emitted = await ctx.emit(
      OpsSignalRecorded,
      { signal_id: formatTypedId('tss', signalId), signal_type: input.signalType, severity: input.severity, source_kind: input.sourceKind, rule_key: ruleKey, rule_version: ruleVersion, ...(input.origin ? { origin: input.origin } : {}) },
      { aggregateId: signalId, subjectPractitionerId: input.subjectPractitionerId, tenantId: input.labOrgId ?? null },
    );
    if (!emitted.ok) return emitted;
    await audit(ctx, 'create', 'ts_signal', signalId, { source_kind: input.sourceKind, signal_type: input.signalType, severity: input.severity, triage_clock: clock.ok ? clock.value.clockId : clock.error.code });
    return ok({ signalId, isExisting: false, triageClockId: clock.ok ? clock.value.clockId : null });
  });
}

export const DismissSignal = defineCommand({
  name: 'ops.DismissSignal',
  consequential: true,
  reasonFamily: 'TS-SIGNAL',
  input: z.object({ signalIds: z.array(uuid).min(1).max(100), reasonCode: z.string().regex(/^TS-SIGNAL\/[a-z][a-z0-9_]+$/), reasoning: z.string().trim().min(40).max(4000), idempotencyKey }),
  output: z.object({ dismissed: z.array(z.object({ signalId: uuid, decisionRecordId: z.string() })) }),
  errors: errorsOf('bulkDismissSeverity', 'signalNotOpen', 'actorExcluded', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['ts_investigator', 'ts_lead']),
  handler: async (ctx, input) => {
    const signals: repo.SignalRow[] = [];
    for (const id of input.signalIds) {
      const s = await repo.findSignal(ctx.tx, id);
      if (!s) return ofail('notFound', { signalId: id });
      if (s.status !== 'new') return ofail('signalNotOpen', { signalId: id });
      const subject = await practitionerFacts(ctx.tx, s.subjectPractitionerId);
      if (subject.userId === ctx.actor.userId) return ofail('actorExcluded');
      signals.push(s);
    }
    if (signals.length > 1 && signals.some((s) => s.severity !== 'low')) return ofail('bulkDismissSeverity');
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const dismissed: { signalId: string; decisionRecordId: string }[] = [];
        for (const s of signals) {
          const dr = await ctx.recordDecision({
            action: 'TS-SIGNAL/dismiss', reasonCode: input.reasonCode, reasoning: input.reasoning, subject: { type: 'ts_signal', id: s.id },
            subjectPractitionerId: s.subjectPractitionerId, ...(s.labOrgId ? { labOrgId: s.labOrgId } : {}), commitments: [],
          });
          if (!dr.ok) return dr;
          const u = await repo.dismissSignal(w, s.id, input.reasonCode, toUuid(dr.value.decisionRecordId));
          if (!u.ok) return u;
          if (u.value.length === 0) return ofail('signalNotOpen', { signalId: s.id });
          const stopped = await stopOpsClock(w, await repo.openClockOf(w, 'SLA-TS-TRIAGE', 'ts_signal', s.id), 'dismissed', ctx.actor);
          if (!stopped.ok) return stopped;
          const e = await ctx.emit(OpsSignalDismissed, { signal_id: formatTypedId('tss', s.id), reason_code: input.reasonCode, decision_record_id: dr.value.decisionRecordId }, { aggregateId: s.id, subjectPractitionerId: s.subjectPractitionerId, decisionRecordId: dr.value.decisionRecordId });
          if (!e.ok) return e;
          dismissed.push({ signalId: s.id, decisionRecordId: dr.value.decisionRecordId });
        }
        return ok({ dismissed });
      }),
    );
  },
});

export const ReopenSignal = defineCommand({
  name: 'ops.ReopenSignal',
  consequential: true,
  reasonFamily: 'TS-SIGNAL',
  input: z.object({ signalId: uuid, reasoning: z.string().trim().min(40).max(4000), idempotencyKey }),
  output: z.object({ signalId: uuid, decisionRecordId: z.string() }),
  errors: errorsOf('conflict', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['ts_lead']),
  handler: async (ctx, input) => {
    const s = await repo.findSignal(ctx.tx, input.signalId);
    if (!s) return ofail('notFound');
    if (s.status !== 'dismissed' || s.dismissedDrId === null) return ofail('conflict', { status: s.status });
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const dr = await ctx.recordDecision({
          action: 'TS-SIGNAL/reopen', reasonCode: OPS_REASON.signalReopened, reasoning: input.reasoning, subject: { type: 'ts_signal', id: s.id },
          subjectPractitionerId: s.subjectPractitionerId, reversesDrId: s.dismissedDrId as string,  reversalKind: 'reopen', commitments: [],
        });
        if (!dr.ok) return dr;
        const u = await repo.reopenSignal(w, s.id);
        if (!u.ok) return u;
        if (u.value.length === 0) return ofail('conflict');
        await audit(ctx, 'reopen', 'ts_signal', s.id);
        return ok({ signalId: s.id, decisionRecordId: dr.value.decisionRecordId });
      }),
    );
  },
});

export const MergeSignal = defineCommand({
  name: 'ops.MergeSignal',
  consequential: false,
  input: z.object({ signalId: uuid, intoSignalId: uuid }),
  output: z.object({ signalId: uuid, intoSignalId: uuid }),
  errors: errorsOf('mergeSubjectMismatch', 'signalNotOpen', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['ts_investigator', 'ts_lead']),
  handler: async (ctx, input) => {
    if (input.signalId === input.intoSignalId) return ofail('validation');
    const [a, b] = [await repo.findSignal(ctx.tx, input.signalId), await repo.findSignal(ctx.tx, input.intoSignalId)];
    if (!a || !b) return ofail('notFound');
    if (a.status !== 'new' || !(b.status === 'new' || b.status === 'triaged_to_case')) return ofail('signalNotOpen');
    if (a.subjectPractitionerId !== b.subjectPractitionerId) return ofail('mergeSubjectMismatch');
    return ctx.asWriter('ops', async (w) => {
      const u = await repo.mergeSignal(w, a.id, b.id);
      if (!u.ok) return u;
      if (u.value.length === 0) return ofail('signalNotOpen');
      const stopped = await stopOpsClock(w, await repo.openClockOf(w, 'SLA-TS-TRIAGE', 'ts_signal', a.id), 'merged', ctx.actor);
      if (!stopped.ok) return stopped;
      await audit(ctx, 'merge', 'ts_signal', a.id, { into: b.id });
      return ok({ signalId: a.id, intoSignalId: b.id });
    });
  },
});

export { hasRole, isAnyStaff };
