/**
 * Platform kernel calls module 13 makes outside the clock helpers: rate limits (26 §4.9), legal hold and deletion
 * receipts (26 §4.8).
 */
import type { DbTransaction, Instant } from '@pantheons/kernel';
import { sqlOf } from './sql';

/**
 * The rate-limit policies this module registers with 26. A policy key is `<module>.<policy>` — exactly **one**
 * dot (`ck_rate_limit_counters__policy_key`, `^[a-z_]+\.[a-z0-9_]+$`; 26 §2.2 `platform.rate_limit_counters`
 * states the same check and gives `api.requests_per_key`, `ledger.project_export`, `record.verify_lookup` and
 * `platform.search_anon` as the registered examples, all two-segment).
 *
 * 13 §4.1 and M-43 ask `SubmitLead` for a per-IP limit and name no policy key, so **this name is the build's**,
 * chosen in the documented shape rather than taken from a document.
 *
 * **Owed, and not invented here:** 26 §2.2 and §4.9 step 2 put a policy's limit and window in
 * `platform.rate_limit.<policy_key>.limit` and `.window_seconds`, and no migration seeds either for any policy —
 * there is no registry of valid policy keys at all, which is why two malformed ones survived. 13 keeps reading its
 * own `labs.lead_submissions_per_ip_per_hour` until that registry exists; the window stays the hour 13 §4.1 names.
 */
export type LabsRateLimitPolicy = 'labs.submit_lead_ip';

/** A subject is `<kind>:<id or keyed hash>` (`ck_rate_limit_counters__subject_key`); never a raw IP or e-mail. */
export interface RateLimitSubject {
  readonly kind: 'ip';
  /** Keyed sha256 of the IP — hashed by the flow, so the address never reaches this module. */
  readonly hash: string;
}

/**
 * `platform.check_rate_limit` (26 §4.9 step 2), in the caller's transaction.
 *
 * Policy and subject are **typed** rather than taken as two strings, which is how this went wrong: the call
 * passed `'labs.submit_lead.ip'` (two dots) and a bare sha256 with no `<kind>:` prefix, so the kernel's
 * `insert … on conflict` violated `ck_rate_limit_counters__policy_key` and
 * `ck_rate_limit_counters__subject_key` (23514) before any counter existed. That aborted the command
 * transaction, so **every** genuine submission of the M-43 lead form — any `SubmitLead` carrying an
 * `ipSha256`, which is every real one — died as `LABS.INTERNAL` instead of being counted and, at the limit,
 * answered `LABS.LEAD_RATE_LIMITED`. Same defect and same cure as `vetting.StartApplicationIntent` (commit
 * `fe31436`): make the malformed key unrepresentable at the call site.
 */
export async function checkRateLimit(
  tx: DbTransaction,
  policyKey: LabsRateLimitPolicy,
  subject: RateLimitSubject,
  limit: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; retryAt: Instant | null }> {
  const subjectKey = `${subject.kind}:${subject.hash}`;
  const rows = await sqlOf(tx)<{ allowed: boolean; retry_at: Date | null }[]>`select allowed, retry_at from platform.check_rate_limit(${policyKey}, ${subjectKey}, ${limit}, ${windowSeconds})`;
  const r = rows[0];
  return { allowed: r?.allowed ?? false, retryAt: r?.retry_at ? (r.retry_at.toISOString() as Instant) : null };
}

export async function isUnderLegalHold(tx: DbTransaction, practitionerId: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ held: boolean }[]>`select platform.is_under_legal_hold('practitioner', ${practitionerId}) as held`;
  return rows[0]?.held === true;
}

/** Receipt for 13's part of an account deletion (as writer_labs; grant in 13's migration). */
export async function recordDeletionReceipt(w: DbTransaction, r: { practitionerId: string; ids: readonly string[]; status: 'executed' | 'held'; rowCount: number }): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`select platform.record_deletion_receipt(
      p_kind => 'account_deletion', p_owner_module => 'labs', p_scope_digest_sha256 => platform.scope_digest(${r.ids as string[]}::uuid[]),
      p_status => ${r.status}, p_subject_practitioner_id => ${r.practitionerId}, p_row_count => ${r.rowCount},
      p_is_practitioner_visible => true) as id`;
  return rows[0]!.id;
}
