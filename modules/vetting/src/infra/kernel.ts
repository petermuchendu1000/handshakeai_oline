/**
 * Platform kernel calls from vetting commands, in the command's own transaction (03 §2.6 rule 3): audit, SLA clocks,
 * rate limits, file registration and deletion receipts. Clock and file functions check that the calling role is
 * `writer_vetting`, so these run inside `ctx.asWriter('vetting', …)`.
 */
import { toUuid, type ActorContext, type DbTransaction, type Instant } from '@pantheons/kernel';
import { at, sql } from './rows';

// ---- SLA clocks (26 §3.8) ---------------------------------------------------------------------------------------

export interface ClockDefinitionFacts {
  readonly targetParameterKey: string;
  readonly unit: string;
}

/**
 * The active definition's target parameter (31 §9.7 catalogue; seeded by 26). Null when not defined yet, or when
 * the calling role cannot read `platform.sla_definitions` (granted to `authenticated` only today; reported to 26).
 * Read in a SAVEPOINT so a refused read never aborts the command, and BEFORE `asWriter` (the writer role has no grant).
 */
export async function clockDefinition(tx: DbTransaction, clockCode: 'SLA-APP-DECIDE' | 'SLA-QUAL-RESULT'): Promise<ClockDefinitionFacts | null> {
  try {
    return await sql(tx).savepoint(async (sp) => {
      const rows = await sp<{ target_parameter_key: string; unit: string }[]>`
        select target_parameter_key, unit from platform.sla_definitions where clock_code = ${clockCode} and status = 'active'`;
      const r = rows[0];
      return r ? { targetParameterKey: r.target_parameter_key, unit: r.unit } : null;
    });
  } catch {
    return null;
  }
}

export async function startClock(
  writer: DbTransaction,
  c: { clockCode: string; subjectType: string; subjectId: string; targetValue: number; parameterVersionRef: string; practitionerId: string; actor: ActorContext },
): Promise<{ clockId: string; dueAt: Instant }> {
  const s = sql(writer);
  const rows = await s<{ id: string }[]>`
    select platform.start_clock(p_clock_code => ${c.clockCode}, p_subject_type => ${c.subjectType}, p_subject_id => ${c.subjectId},
      p_target_value => ${c.targetValue}, p_parameter_version_ref => ${c.parameterVersionRef},
      p_subject_practitioner_id => ${c.practitionerId}, p_actor_kind => ${c.actor.kind}, p_actor_id => ${c.actor.userId},
      p_correlation_id => ${c.actor.correlationId}) as id`;
  const clockId = rows[0]?.id as string;
  // The writer role cannot read platform.sla_clocks (reported to 26); the kernel's own preview gives the same due
  // time for the same start instant, target and (default) calendar.
  const due = await s<{ due_at: Date }[]>`select platform.preview_due_at(${c.clockCode}, now(), ${c.targetValue}::int, null) as due_at`;
  return { clockId, dueAt: at(due[0]?.due_at ?? null) as Instant };
}

/**
 * `platform.pause_clock` and `resume_clock` both take `p_decision_record_id uuid`, and the decision record arrives
 * here in the **typed** form from more than one direction: fresh from `ctx.recordDecision` (`dcr_…`), and read back
 * out of an application event's `facts.pause_decision_record_id`, where it was stored as jsonb. Converting in these
 * two functions covers every caller, which a call-site fix would not: a typed id raised `invalid input syntax for
 * type uuid`, and the aborted transaction then surfaced as `VETTING.INTERNAL` with the real cause hidden.
 */
export async function pauseClock(writer: DbTransaction, clockId: string, reasonCode: string, decisionRecordId: string, actor: ActorContext): Promise<void> {
  await sql(writer)`select platform.pause_clock(${clockId}, ${reasonCode}, ${toUuid(decisionRecordId)}, ${actor.kind}, ${actor.userId}, ${actor.correlationId})`;
}

export async function resumeClock(writer: DbTransaction, clockId: string, decisionRecordId: string, actor: ActorContext): Promise<Instant> {
  const rows = await sql(writer)<{ due: Date }[]>`select platform.resume_clock(${clockId}, ${toUuid(decisionRecordId)}, ${actor.kind}, ${actor.userId}, ${actor.correlationId}) as due`;
  return at(rows[0]?.due ?? null) as Instant;
}

export async function stopClock(writer: DbTransaction, clockId: string, reason: string, actor: ActorContext): Promise<'met' | 'missed'> {
  const rows = await sql(writer)<{ outcome: 'met' | 'missed' }[]>`select platform.stop_clock(${clockId}, ${reason}, ${actor.kind}, ${actor.userId}, ${actor.correlationId}) as outcome`;
  return rows[0]?.outcome as 'met' | 'missed';
}

/** Stops a clock unless it is already stopped (the kernel raises CONFLICT then); runs in a SAVEPOINT. */
export async function stopClockIfOpen(writer: DbTransaction, clockId: string, reason: string, actor: ActorContext): Promise<'met' | 'missed' | 'already_stopped'> {
  try {
    return await sql(writer).savepoint(async (sp) => {
      const rows = await sp<{ outcome: 'met' | 'missed' }[]>`select platform.stop_clock(${clockId}, ${reason}, ${actor.kind}, ${actor.userId}, ${actor.correlationId}) as outcome`;
      return rows[0]?.outcome as 'met' | 'missed';
    });
  } catch (error) {
    if (String((error as { message?: string }).message ?? '').includes('clock is stopped')) return 'already_stopped';
    throw error;
  }
}

export interface ClockState {
  readonly id: string;
  readonly status: 'running' | 'paused' | 'breached' | 'stopped';
  readonly dueAt: Instant;
  readonly pausedAt: Instant | null;
  readonly pausedReason: string | null;
}

/** A clock as the caller may read it (RLS: subject practitioner, tenant, staff). Null when unreadable (system roles have no grant). */
export async function readClock(tx: DbTransaction, clockId: string): Promise<ClockState | null> {
  try {
    return await sql(tx).savepoint(async (sp) => {
      const rows = await sp<{ id: string; status: ClockState['status']; due_at: Date; paused_at: Date | null; paused_reason: string | null }[]>`
        select id, status, due_at, paused_at, paused_reason from platform.sla_clocks where id = ${clockId}`;
      const r = rows[0];
      return r ? { id: r.id, status: r.status, dueAt: at(r.due_at) as Instant, pausedAt: at(r.paused_at), pausedReason: r.paused_reason } : null;
    });
  } catch {
    return null;
  }
}

// ---- Rate limits, legal holds, files, receipts -----------------------------------------------------------------

/**
 * The policies this module registers with 26. A policy key is `<module>.<policy>` — exactly **one** dot
 * (`ck_rate_limit_counters__policy_key`, `^[a-z_]+\.[a-z0-9_]+$`; 26 §2.2 `platform.rate_limit_counters` states
 * the same check and gives `api.requests_per_key`, `ledger.project_export`, `record.verify_lookup`,
 * `platform.search_anon` as the registered examples). 12 §5.1 asks `StartApplicationIntent` for a "rate limit per
 * email hash and IP bucket" and names neither policy, so these two names are this module's, in that shape.
 */
export type VettingRateLimitPolicy = 'vetting.intent_email' | 'vetting.intent_ip';

/** A subject is `<kind>:<id or keyed hash>` (`ck_rate_limit_counters__subject_key`); never a raw IP or email. */
export interface RateLimitSubject {
  readonly kind: 'email' | 'ip';
  /** Peppered sha256 of the address or IP — hashed by the route, so the raw value never reaches this module. */
  readonly hash: string;
}

/**
 * `platform.check_rate_limit` (26 §4.9 step 2), in the caller's transaction.
 *
 * Policy and subject are **typed** rather than taken as two strings, which is how this went wrong: the call passed
 * `'vetting.intent.email'` (two dots) and a bare sha256 with no `<kind>:` prefix, so the kernel's insert violated
 * `ck_rate_limit_counters__policy_key` (23514) before any counter existed. That aborted the command transaction,
 * so **every** attempt to start an engagement application — E-01's Apply path, and seed steps 09 and 11 — died as
 * `VETTING.INTERNAL` with the real cause hidden. Same class of defect, and the same cure, as `claimIdempotencyKey`
 * in `modules/platform/src/infra/request-pipeline.ts`: make the malformed key unrepresentable at the call site.
 */
export async function checkRateLimit(
  tx: DbTransaction,
  policyKey: VettingRateLimitPolicy,
  subject: RateLimitSubject,
  limit: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; retryAt: Instant | null }> {
  const subjectKey = `${subject.kind}:${subject.hash}`;
  const rows = await sql(tx)<{ allowed: boolean; retry_at: Date | null }[]>`select allowed, retry_at from platform.check_rate_limit(${policyKey}, ${subjectKey}, ${limit}, ${windowSeconds})`;
  const r = rows[0];
  return { allowed: r?.allowed ?? false, retryAt: at(r?.retry_at ?? null) };
}

export async function isUnderLegalHold(tx: DbTransaction, scopeType: 'practitioner' | 'object', scopeId: string): Promise<boolean> {
  const rows = await sql(tx)<{ held: boolean }[]>`select platform.is_under_legal_hold(${scopeType}, ${scopeId}) as held`;
  return rows[0]?.held === true;
}

export async function registerUpload(
  writer: DbTransaction,
  f: { ownerType: string; ownerId: string; practitionerId: string; mimeType: string; sizeBytes: number; maxSizeBytes: number; extension: string },
): Promise<{ fileId: string; objectPath: string }> {
  const rows = await sql(writer)<{ file_id: string; object_path: string }[]>`
    select file_id, object_path from platform.register_upload(
      p_bucket => 'screening', p_path_scope => 'practitioner', p_owner_module => 'vetting', p_owner_type => ${f.ownerType},
      p_owner_id => ${f.ownerId}, p_classification => 'pii:sensitive', p_declared_mime_type => ${f.mimeType},
      p_declared_size_bytes => ${f.sizeBytes}, p_max_size_bytes => ${f.maxSizeBytes}, p_practitioner_id => ${f.practitionerId},
      p_access_permission => 'screening:read', p_extension => ${f.extension})`;
  const r = rows[0];
  if (!r) throw new Error('register_upload returned nothing');
  return { fileId: r.file_id, objectPath: r.object_path };
}

export async function finaliseUpload(writer: DbTransaction, fileId: string, sizeBytes: number, sha256: string, mime: string): Promise<void> {
  await sql(writer)`select platform.finalise_upload(${fileId}, ${sizeBytes}, ${sha256}, ${mime})`;
}

export async function requestFileDeletion(writer: DbTransaction, fileId: string, kind: 'retention' | 'account_deletion'): Promise<'deletion_pending' | 'deferred'> {
  const rows = await sql(writer)<{ outcome: 'deletion_pending' | 'deferred' }[]>`select platform.request_file_deletion(${fileId}, ${kind}) as outcome`;
  return rows[0]?.outcome as 'deletion_pending' | 'deferred';
}

export async function recordDeletionReceipt(
  writer: DbTransaction,
  r: { kind: string; ids: readonly string[]; status: 'executed' | 'held'; practitionerId: string | null; rowCount: number; objectCount: number; practitionerVisible: boolean },
): Promise<string> {
  const s = sql(writer);
  const rows = await s<{ id: string }[]>`
    select platform.record_deletion_receipt(
      p_kind => ${r.kind}, p_owner_module => 'vetting',
      p_scope_digest_sha256 => (select platform.scope_digest(${s.array(r.ids as string[])}::uuid[])),
      p_status => ${r.status}, p_executed_at => case when ${r.status} = 'executed' then now() else null end,
      p_subject_practitioner_id => ${r.practitionerId}, p_row_count => ${r.rowCount}, p_object_count => ${r.objectCount},
      p_is_practitioner_visible => ${r.practitionerVisible}) as id`;
  return rows[0]?.id as string;
}

// ---- 18 Standing: the conflict-exclusion kernel (18 §4.4, 35 R-085) ---------------------------------------------

/**
 * `standing.compute_conflict_exclusions(case_type, case_id, facts, job)` — 18's OHS kernel function, called from
 * `writer_vetting` exactly as 25 calls it for `ts_case` (12 §1 lists it among the 18 calls this module makes).
 * Exclusions only grow, and the unique key `(case_type, case_id, excluded_user_id, rule)` makes a re-run a no-op,
 * so this is safe to call before every assignment and every decision (18 §4.4 step 2). Returns the rows added.
 *
 * 18's case types `application` and `qualification_attempt` are registered in `standing.conflict_case_types`; an
 * unregistered one is refused by the foreign key, not silently stored.
 */
export async function computeConflictExclusions(
  writer: DbTransaction,
  caseType: 'application' | 'qualification_attempt',
  caseId: string,
  facts: readonly { userId: string; rule: string; sourceRefType?: string; sourceRefId?: string }[],
): Promise<number> {
  const s = sql(writer);
  const rows = await s<{ n: number }[]>`
    select standing.compute_conflict_exclusions(${caseType}, ${caseId}::uuid, ${s.json(facts as never)}, 'vetting.compute_case_exclusions') as n`;
  return rows[0]?.n ?? 0;
}

/**
 * The case subject's user id, for the `is_subject` exclusion. 12 holds only `practitioner_id` (no foreign key
 * crosses a module schema, R-021), so this goes through the shared kernel helper
 * `app.practitioner_user_facts`, which `writer_vetting` alone may execute — the mapping is never readable from
 * the actor's own role.
 */
export async function subjectUserId(writer: DbTransaction, practitionerId: string): Promise<string | null> {
  const rows = await sql(writer)<{ user_id: string | null }[]>`select user_id from app.practitioner_user_facts(${practitionerId}::uuid)`;
  return rows[0]?.user_id ?? null;
}
