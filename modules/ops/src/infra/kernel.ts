/**
 * Kernel calls from ops commands, in the command's own transaction (03 §2.6 rule 3): 18's OpenAccountReview,
 * ImposeRestriction, AttachEvidence and ComputeConflictExclusions, and 26's clocks, legal holds and deletion receipts.
 * Each call runs as `writer_ops` (callers are inside `ctx.asWriter('ops', …)`) and in a savepoint, so a kernel guard
 * failure comes back as an error Result and the command rolls everything back (PLT-1).
 *
 * Integration round 4 ruling: `imposeRestriction` accepts only kinds `interim` and `final`. A protective lock never
 * reaches it; 18's `protective` kind stays reserved and unused by ops.
 */
import { fail, toUuid, type ActorContext, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import { RESTRICTION_KINDS_OPS_MAY_IMPOSE } from '../domain/locks';
import { at, guarded, sql } from './db';

const actorJson = (actor: ActorContext, role: string | null) => ({
  kind: actor.kind,
  userId: actor.userId,
  role,
  systemJob: actor.kind === 'system' ? (actor.job ?? null) : null,
});

/** The staff role recorded on kernel DRs: the first of the preferred roles the actor holds. */
export function roleOf(actor: ActorContext, preferred: readonly string[]): string | null {
  const roles = actor.staffRoles ?? [];
  return preferred.find((r) => roles.includes(r)) ?? (actor.kind === 'staff' ? (roles[0] ?? null) : null);
}

// ---- 18 Standing --------------------------------------------------------------------------------------------------

export interface KernelEvidence {
  readonly evidenceItemId: string;
  readonly visible: boolean;
  readonly redactionReasonCode?: string | null;
}

export async function openAccountReview(
  writer: DbTransaction,
  input: {
    readonly commandExecutionId: string;
    readonly practitionerId: string;
    readonly subjectUserId: string | null;
    readonly kind: 'review' | 'information_request';
    readonly category: string;
    readonly caseId: string;
    readonly openedByRole: string | null;
    readonly respondByAt: string;
    readonly decisionPromisedOn: string;
    readonly reasoning: string;
    readonly linkedHoldIds: readonly string[];
    readonly reasons: readonly { reasonCode: string; sentence: string; clauseRef: string; resolutionHint: string; evidence: readonly KernelEvidence[] }[];
    readonly snapshot?: { templateVersionId: string; channel: string; text: string } | null;
    readonly secondApproverUserId?: string | null;
    readonly secondApproverRole?: string | null;
    readonly commitments: readonly string[];
    readonly actor: ActorContext;
  },
): Promise<Result<{ accountReviewId: string; ref: string; decisionRecordId: string }>> {
  const payload = {
    commandExecutionId: input.commandExecutionId,
    correlationId: input.actor.correlationId,
    practitionerId: input.practitionerId,
    subjectUserId: input.subjectUserId,
    kind: input.kind,
    category: input.category,
    origin: { module: 'ops', refType: 'ts_case', refId: input.caseId },
    openedByRole: input.openedByRole,
    respondByAt: input.respondByAt,
    decisionPromisedOn: input.decisionPromisedOn,
    reasoning: input.reasoning,
    locale: 'en',
    linkedHoldIds: input.linkedHoldIds,
    reasons: input.reasons.map((r) => ({ ...r, evidence: r.evidence.map((e) => ({ evidenceItemId: toUuid(e.evidenceItemId), visible: e.visible, redactionReasonCode: e.redactionReasonCode ?? null })) })),
    snapshot: input.snapshot ?? null,
    actor: actorJson(input.actor, input.openedByRole),
    secondApproverUserId: input.secondApproverUserId ?? null,
    secondApproverRole: input.secondApproverRole ?? null,
    commitments: input.commitments,
  };
  const r = await guarded(writer, (s) => s<{ account_review_id: string; account_review_ref: string; decision_record_id: string }[]>`
    select account_review_id, account_review_ref, decision_record_id from standing.open_account_review(${s.json(payload as never)})`);
  if (!r.ok) return r;
  const row = r.value[0];
  if (!row) throw new Error('standing.open_account_review returned no row');
  return { ok: true, value: { accountReviewId: row.account_review_id, ref: row.account_review_ref, decisionRecordId: row.decision_record_id } };
}

export async function imposeRestriction(
  writer: DbTransaction,
  input: {
    readonly commandExecutionId: string;
    readonly accountReviewId: string;
    readonly scope: string;
    readonly engagementId: string | null;
    readonly kind: (typeof RESTRICTION_KINDS_OPS_MAY_IMPOSE)[number];
    readonly reviewOn: string;
    readonly reasonCode: string;
    readonly reasoning: string;
    readonly leastRestrictiveNote: string | null;
    readonly evidence: readonly KernelEvidence[];
    readonly secondApproverUserId: string;
    readonly secondApproverRole: string | null;
    readonly snapshot: { templateVersionId: string; channel: string; text: string };
    readonly commitments: readonly string[];
    readonly actor: ActorContext;
    readonly actorRole: string | null;
  },
): Promise<Result<{ restrictionId: string; decisionRecordId: string }>> {
  if (!(RESTRICTION_KINDS_OPS_MAY_IMPOSE as readonly string[]).includes(input.kind)) throw new Error('ops never imposes a protective restriction (integration round 4)');
  const payload = {
    commandExecutionId: input.commandExecutionId,
    correlationId: input.actor.correlationId,
    accountReviewId: input.accountReviewId,
    scope: input.scope,
    engagementId: input.engagementId,
    kind: input.kind,
    reviewOn: input.reviewOn,
    reasonCode: input.reasonCode,
    reasoning: input.reasoning,
    locale: 'en',
    leastRestrictiveNote: input.leastRestrictiveNote,
    evidence: input.evidence.map((e) => ({ evidenceItemId: toUuid(e.evidenceItemId), visible: e.visible, redactionReasonCode: e.redactionReasonCode ?? null })),
    actor: actorJson(input.actor, input.actorRole),
    secondApproverUserId: input.secondApproverUserId,
    secondApproverRole: input.secondApproverRole,
    snapshot: input.snapshot,
    commitments: input.commitments,
  };
  const r = await guarded(writer, (s) => s<{ restriction_id: string; decision_record_id: string }[]>`
    select restriction_id, decision_record_id from standing.impose_restriction(${s.json(payload as never)})`);
  if (!r.ok) return r;
  const row = r.value[0];
  if (!row) throw new Error('standing.impose_restriction returned no row');
  return { ok: true, value: { restrictionId: row.restriction_id, decisionRecordId: row.decision_record_id } };
}

export async function attachEvidence(
  writer: DbTransaction,
  input: { fileId: string; mediaKind: string; description: string | null; subjectPractitionerId: string; labOrgId: string | null; caseId: string; actor: ActorContext },
): Promise<Result<{ evidenceItemId: string; isExisting: boolean }>> {
  const payload = {
    fileId: input.fileId,
    source: 'ts_case',
    sourceRef: { type: 'ts_case', id: input.caseId },
    mediaKind: input.mediaKind,
    description: input.description,
    locale: 'en',
    capturedBy: { kind: input.actor.kind, userId: input.actor.userId },
    actor: { kind: input.actor.kind, systemJob: input.actor.job ?? null },
    subjectPractitionerId: input.subjectPractitionerId,
    labOrgId: input.labOrgId,
    correlationId: input.actor.correlationId,
  };
  const r = await guarded(writer, (s) => s<{ evidence_item_id: string; is_existing: boolean }[]>`select evidence_item_id, is_existing from standing.attach_evidence(${s.json(payload as never)})`);
  if (!r.ok) return r;
  const row = r.value[0];
  if (!row) throw new Error('standing.attach_evidence returned no row');
  return { ok: true, value: { evidenceItemId: row.evidence_item_id, isExisting: row.is_existing } };
}

export async function computeConflictExclusions(writer: DbTransaction, caseId: string, facts: readonly { userId: string; rule: string; sourceRefType?: string; sourceRefId?: string }[]): Promise<Result<number>> {
  const r = await guarded(writer, (s) => s<{ n: number }[]>`select standing.compute_conflict_exclusions('ts_case', ${caseId}::uuid, ${s.json(facts as never)}, 'ops.compute_case_exclusions') as n`);
  return r.ok ? { ok: true, value: r.value[0]?.n ?? 0 } : r;
}

export async function caseExclusions(tx: DbTransaction, caseId: string): Promise<Result<{ excludedUserId: string; rule: string }[]>> {
  const r = await guarded(tx, (s) => s<{ excluded_user_id: string; rule: string }[]>`select excluded_user_id, rule from standing.get_conflict_exclusions('ts_case', ${caseId}::uuid)`);
  return r.ok ? { ok: true, value: r.value.map((x) => ({ excludedUserId: x.excluded_user_id, rule: x.rule })) } : r;
}

/** `app.user_excluded_from_case('ts_case', case, user)`: readable by every role (the RLS helper). */
export async function isExcluded(tx: DbTransaction, caseId: string, userId: string | null): Promise<boolean> {
  if (userId === null) return false;
  const rows = await sql(tx)<{ x: boolean }[]>`select app.user_excluded_from_case('ts_case', ${caseId}::uuid, ${userId}::uuid) as x`;
  return rows[0]?.x === true;
}

// ---- 26 Platform --------------------------------------------------------------------------------------------------

export type OpsClock = 'SLA-WELFARE' | 'SLA-LOCK-NOTIFY' | 'SLA-LOCK-REVIEW' | 'SLA-TS-TRIAGE';

export async function clockDefinition(tx: DbTransaction, clockCode: OpsClock): Promise<{ targetParameterKey: string; unit: string } | null> {
  const rows = await sql(tx)<{ target_parameter_key: string; unit: string }[]>`
    select target_parameter_key, unit from platform.sla_definitions where clock_code = ${clockCode} and status = 'active'`;
  const r = rows[0];
  return r ? { targetParameterKey: r.target_parameter_key, unit: r.unit } : null;
}

/**
 * StartClock with the target read from its parameter (commitment parameter for C-keys, config otherwise). Fails
 * closed when the definition or the parameter is missing (PLATFORM.DEFINITION_MISSING / OPS.PARAMETER_NOT_SET).
 */
export async function startOpsClock(
  writer: DbTransaction,
  c: { clockCode: OpsClock; subjectType: string; subjectId: string; practitionerId: string | null; labOrgId: string | null; decisionRecordId: string | null; actor: ActorContext; now: Instant },
): Promise<Result<{ clockId: string; dueAt: Instant | null }>> {
  const def = await clockDefinition(writer, c.clockCode);
  if (!def) return fail({ code: 'PLATFORM.DEFINITION_MISSING', category: 'precondition', details: { clock: c.clockCode } });
  let target: number | null = null;
  let ref: string | null = null;
  if (/^C[0-9]+\./.test(def.targetParameterKey)) {
    const p = await guarded(writer, (s) => s<{ value: unknown; version_no: number; parameter_id: string }[]>`select value, version_no, parameter_id from ops.get_commitment_parameter(${def.targetParameterKey}, ${c.now}::timestamptz)`);
    const row = p.ok ? p.value[0] : undefined;
    if (row && typeof row.value === 'number') {
      target = row.value;
      ref = `${def.targetParameterKey}@${row.version_no}`;
    }
  } else {
    const p = await guarded(writer, (s) => s<{ value: unknown; version_no: number }[]>`select value, version_no from platform.get_parameter(${def.targetParameterKey}, ${c.now}::timestamptz)`);
    const row = p.ok ? p.value[0] : undefined;
    if (row && typeof row.value === 'number') {
      target = row.value;
      ref = `${def.targetParameterKey}@${row.version_no}`;
    }
  }
  if (target === null || ref === null) return fail({ code: 'OPS.PARAMETER_NOT_SET', category: 'precondition', details: { key: def.targetParameterKey } });
  const r = await guarded(writer, (s) => s<{ id: string }[]>`
    select platform.start_clock(p_clock_code => ${c.clockCode}, p_subject_type => ${c.subjectType}, p_subject_id => ${c.subjectId}::uuid,
      p_target_value => ${target}, p_parameter_version_ref => ${ref}, p_lab_org_id => ${c.labOrgId}::uuid,
      p_subject_practitioner_id => ${c.practitionerId}::uuid, p_start_decision_record_id => ${c.decisionRecordId === null ? null : toUuid(c.decisionRecordId)}::uuid,
      p_actor_kind => ${c.actor.kind}, p_actor_id => ${c.actor.userId}::uuid, p_correlation_id => ${c.actor.correlationId}::uuid) as id`);
  if (!r.ok) return r;
  const clockId = r.value[0]?.id as string;
  const due = await sql(writer)<{ due_at: Date | null }[]>`select due_at from platform.sla_clocks where id = ${clockId}`;
  return { ok: true, value: { clockId, dueAt: at(due[0]?.due_at ?? null) } };
}

/** StopClock; a clock already stopped is left alone (idempotent stops from consumers). */
export async function stopOpsClock(writer: DbTransaction, clockId: string | null, reason: string, actor: ActorContext): Promise<Result<'met' | 'missed' | 'already_stopped' | 'none'>> {
  if (clockId === null) return { ok: true, value: 'none' };
  const st = await sql(writer)<{ status: string }[]>`select status from platform.sla_clocks where id = ${clockId}`;
  if (!st[0]) return { ok: true, value: 'none' };
  if (st[0].status === 'stopped') return { ok: true, value: 'already_stopped' };
  const r = await guarded(writer, (s) => s<{ outcome: 'met' | 'missed' }[]>`select platform.stop_clock(${clockId}::uuid, ${reason}, ${actor.kind}, ${actor.userId}::uuid, ${actor.correlationId}::uuid) as outcome`);
  return r.ok ? { ok: true, value: r.value[0]?.outcome ?? 'met' } : r;
}

export async function clockDueAt(tx: DbTransaction, clockId: string): Promise<Instant | null> {
  const rows = await sql(tx)<{ due_at: Date | null }[]>`select due_at from platform.sla_clocks where id = ${clockId}`;
  return at(rows[0]?.due_at ?? null);
}

export async function isUnderLegalHold(tx: DbTransaction, practitionerId: string): Promise<boolean> {
  const rows = await sql(tx)<{ held: boolean }[]>`select platform.is_under_legal_hold('practitioner', ${practitionerId}::uuid) as held`;
  return rows[0]?.held === true;
}

export async function recordDeletionReceipt(
  tx: DbTransaction,
  r: { kind: 'account_deletion' | 'retention'; ids: readonly string[]; status: 'executed' | 'held'; practitionerId: string; rowCount: number },
): Promise<string> {
  const rows = await sql(tx)<{ id: string }[]>`
    select platform.record_deletion_receipt(
      p_kind => ${r.kind}, p_owner_module => 'ops', p_scope_digest_sha256 => platform.scope_digest(${r.ids as string[]}::uuid[]),
      p_status => ${r.status}, p_subject_practitioner_id => ${r.practitionerId}::uuid, p_row_count => ${r.rowCount},
      p_is_practitioner_visible => true) as id`;
  return rows[0]?.id as string;
}
