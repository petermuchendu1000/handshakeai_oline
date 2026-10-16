/**
 * SQL for the account-state side of module 10 (10 §2.2, §3.1, §3.11, §3.12, §4.11): the limited-access flag,
 * protective locks, session revocation in bulk, account closures and data export requests.
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export type RevokeReason =
  | 'signed_out'
  | 'revoked_by_user'
  | 'revoked_other_sessions'
  | 'unrecognised_sign_in'
  | 'membership_suspended'
  | 'grant_revoked'
  | 'protective_lock'
  | 'account_deleted'
  | 'policy_expired'
  | 'security_admin';

/** Revokes every live session of a user and returns the provider session ids the after-commit step signs out. */
export async function revokeAllSessions(writer: DbTransaction, userId: string, reason: RevokeReason): Promise<string[]> {
  const rows = await sqlOf(writer)<{ session_id: string }[]>`
    update iam.session_contexts set revoked_at = now(), revoked_reason = ${reason}
     where user_id = ${userId} and revoked_at is null
    returning session_id`;
  return rows.map((r) => r.session_id);
}

/** Revokes a user's live sessions on one host only (a suspended membership ends lab sessions, not app ones). */
export async function revokeSessionsOnHost(writer: DbTransaction, userId: string, host: 'app' | 'labs' | 'ops', reason: RevokeReason): Promise<string[]> {
  const rows = await sqlOf(writer)<{ session_id: string }[]>`
    update iam.session_contexts set revoked_at = now(), revoked_reason = ${reason}
     where user_id = ${userId} and host = ${host} and revoked_at is null
    returning session_id`;
  return rows.map((r) => r.session_id);
}

/** 18 reports an account-scope restriction: IAM reflects it, never decides it (C4, 10 §4.11). */
export async function setAccessLimited(writer: DbTransaction, userId: string, limited: boolean): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.users
       set access_limited_at = case when ${limited} then coalesce(access_limited_at, now()) else null end
     where id = ${userId}
       and (${limited}) <> (access_limited_at is not null)
    returning id`;
  return rows.length === 1;
}

export async function setProtectiveLock(writer: DbTransaction, userId: string, lockId: string | null): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.users
       set protective_lock_id = ${lockId},
           lock_recovery_requirements = case when ${lockId}::uuid is null then null else lock_recovery_requirements end
     where id = ${userId} and protective_lock_id is distinct from ${lockId}
    returning id`;
  return rows.length === 1;
}

/** The recovery requirements the reviewer set on `ops.protective_lock.reviewed` (`35` R-043). */
export async function setLockRecoveryRequirements(
  writer: DbTransaction,
  userId: string,
  lockId: string,
  requirements: Readonly<Record<string, boolean>>,
): Promise<boolean> {
  const sql = sqlOf(writer);
  const rows = await sql<{ id: string }[]>`
    update iam.users
       set lock_recovery_requirements = ${sql.json(requirements as never)},
           protective_lock_id = coalesce(protective_lock_id, ${lockId})
     where id = ${userId}
    returning id`;
  return rows.length === 1;
}

export interface UserAccountRow {
  readonly userId: string;
  readonly status: 'active' | 'limited' | 'deletion_scheduled' | 'deleted';
  readonly protectiveLockId: string | null;
  readonly lockRecoveryRequirements: Readonly<Record<string, boolean>> | null;
  readonly actorKindsHeld: readonly string[];
  readonly practitionerId: string | null;
}

export async function findUserAccount(tx: DbTransaction, userId: string): Promise<UserAccountRow | null> {
  const rows = await sqlOf(tx)<
    { id: string; status: UserAccountRow['status']; protective_lock_id: string | null; lock_recovery_requirements: Record<string, boolean> | null; actor_kinds_held: string[]; practitioner_id: string | null }[]
  >`
    select u.id, u.status, u.protective_lock_id, u.lock_recovery_requirements, u.actor_kinds_held,
           (select p.id from profile.practitioners p where p.user_id = u.id) as practitioner_id
      from iam.users u where u.id = ${userId}`;
  const r = rows[0];
  if (!r) return null;
  return {
    userId: r.id,
    status: r.status,
    protectiveLockId: r.protective_lock_id,
    lockRecoveryRequirements: r.lock_recovery_requirements,
    actorKindsHeld: r.actor_kinds_held,
    practitionerId: r.practitioner_id,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Account closures (10 §2.2, §3.11; E-51)
// ---------------------------------------------------------------------------------------------------------

export type ClosureStatus = 'blocked' | 'scheduled' | 'executing' | 'erasing' | 'closed' | 'cancelled';

export interface ClosureRow {
  readonly closureId: string;
  readonly userId: string;
  readonly practitionerId: string | null;
  readonly status: ClosureStatus;
  readonly requestedAt: string;
  readonly coolingOffEndsAt: string;
  readonly blockers: readonly Readonly<Record<string, unknown>>[];
  readonly lastCheckedAt: string;
  readonly executedAt: string | null;
  readonly erasingAt: string | null;
  readonly closedAt: string | null;
  readonly deletionReceiptId: string | null;
  readonly erasureAlertedAt: string | null;
}

interface ClosureDbRow {
  id: string;
  user_id: string;
  practitioner_id: string | null;
  status: ClosureStatus;
  requested_at: Date;
  cooling_off_ends_at: Date;
  blockers: Record<string, unknown>[];
  last_checked_at: Date;
  executed_at: Date | null;
  erasing_at: Date | null;
  closed_at: Date | null;
  deletion_receipt_id: string | null;
  erasure_alerted_at: Date | null;
}

const toClosure = (r: ClosureDbRow): ClosureRow => ({
  closureId: r.id,
  userId: r.user_id,
  practitionerId: r.practitioner_id,
  status: r.status,
  requestedAt: r.requested_at.toISOString(),
  coolingOffEndsAt: r.cooling_off_ends_at.toISOString(),
  blockers: r.blockers,
  lastCheckedAt: r.last_checked_at.toISOString(),
  executedAt: r.executed_at === null ? null : r.executed_at.toISOString(),
  erasingAt: r.erasing_at === null ? null : r.erasing_at.toISOString(),
  closedAt: r.closed_at === null ? null : r.closed_at.toISOString(),
  deletionReceiptId: r.deletion_receipt_id,
  erasureAlertedAt: r.erasure_alerted_at === null ? null : r.erasure_alerted_at.toISOString(),
});

export async function findOpenClosure(tx: DbTransaction, userId: string): Promise<ClosureRow | null> {
  const rows = await sqlOf(tx)<ClosureDbRow[]>`
    select c.* from iam.account_closures c
     where c.user_id = ${userId} and c.status in ('blocked','scheduled','executing','erasing')
     order by c.requested_at desc limit 1`;
  const r = rows[0];
  return r === undefined ? null : toClosure(r);
}

export async function findClosure(tx: DbTransaction, closureId: string): Promise<ClosureRow | null> {
  const rows = await sqlOf(tx)<ClosureDbRow[]>`
    select c.* from iam.account_closures c where c.id = ${closureId}`;
  const r = rows[0];
  return r === undefined ? null : toClosure(r);
}

/** The latest closure of a user whatever its state (E-51 shows a cancelled or closed one too). */
export async function findLatestClosure(tx: DbTransaction, userId: string): Promise<ClosureRow | null> {
  const rows = await sqlOf(tx)<ClosureDbRow[]>`
    select c.* from iam.account_closures c
     where c.user_id = ${userId} order by c.requested_at desc limit 1`;
  const r = rows[0];
  return r === undefined ? null : toClosure(r);
}

export async function insertClosure(
  writer: DbTransaction,
  input: {
    readonly userId: string;
    readonly practitionerId: string | null;
    readonly status: 'blocked' | 'scheduled';
    readonly coolingOffDays: number;
    readonly blockers: readonly unknown[];
    readonly reasonChoice: string | null;
    readonly reasonText: string | null;
  },
): Promise<ClosureRow> {
  const sql = sqlOf(writer);
  const rows = await sql<ClosureDbRow[]>`
    insert into iam.account_closures (user_id, practitioner_id, status, cooling_off_ends_at, blockers,
                                      reason_choice, reason_text, created_by)
    values (${input.userId}, ${input.practitionerId}, ${input.status},
            now() + make_interval(days => ${input.coolingOffDays}), ${sql.json(input.blockers as never)},
            ${input.reasonChoice}, ${input.reasonText}, ${input.userId})
    returning *`;
  const r = rows[0];
  if (r === undefined) throw new Error('iam.ScheduleAccountDeletion: closure row not inserted');
  return toClosure(r);
}

export async function updateClosureBlockers(
  writer: DbTransaction,
  closureId: string,
  status: 'blocked' | 'scheduled',
  blockers: readonly unknown[],
): Promise<boolean> {
  const sql = sqlOf(writer);
  const rows = await sql<{ id: string }[]>`
    update iam.account_closures
       set status = ${status}, blockers = ${sql.json(blockers as never)}, last_checked_at = now()
     where id = ${closureId} and status in ('blocked','scheduled')
    returning id`;
  return rows.length === 1;
}

export async function cancelClosure(writer: DbTransaction, closureId: string, by: 'user' | 'staff'): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.account_closures set status = 'cancelled', cancelled_at = now(), cancelled_by = ${by}
     where id = ${closureId} and status in ('blocked','scheduled')
    returning id`;
  return rows.length === 1;
}

export async function markClosureExecuting(writer: DbTransaction, closureId: string): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.account_closures set status = 'executing', executed_at = now(), last_checked_at = now()
     where id = ${closureId} and status = 'scheduled' and cooling_off_ends_at <= now()
    returning id`;
  return rows.length === 1;
}

export async function markClosureErasing(writer: DbTransaction, closureId: string, deletionReceiptId: string | null): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.account_closures
       set status = 'erasing', erasing_at = now(), deletion_receipt_id = ${deletionReceiptId}
     where id = ${closureId} and status = 'executing'
    returning id`;
  return rows.length === 1;
}

export async function markClosureClosed(writer: DbTransaction, closureId: string): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.account_closures set status = 'closed', closed_at = now()
     where id = ${closureId} and status = 'erasing'
    returning id`;
  return rows.length === 1;
}

export async function markClosureErasureAlerted(writer: DbTransaction, closureId: string): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.account_closures set erasure_alerted_at = now()
     where id = ${closureId} and status = 'erasing' and erasure_alerted_at is null
    returning id`;
  return rows.length === 1;
}

/** Closures whose cooling-off has ended and which the hourly job should execute (10 §7). */
export async function findExecutableClosures(tx: DbTransaction, limit: number): Promise<ClosureRow[]> {
  const rows = await sqlOf(tx)<ClosureDbRow[]>`
    select c.* from iam.account_closures c
     where c.status = 'scheduled' and c.cooling_off_ends_at <= now()
     order by c.cooling_off_ends_at limit ${limit}`;
  return rows.map(toClosure);
}

export async function findClosuresInState(tx: DbTransaction, status: ClosureStatus, limit: number): Promise<ClosureRow[]> {
  const rows = await sqlOf(tx)<ClosureDbRow[]>`
    select c.* from iam.account_closures c
     where c.status = ${status} order by c.requested_at limit ${limit}`;
  return rows.map(toClosure);
}

/** Erases the IAM personal data of a closed account, keeping the keyed hashes the ledgers' IDs rely on. */
export async function eraseIamPersonalData(writer: DbTransaction, userId: string): Promise<{ contactPoints: number }> {
  const sql = sqlOf(writer);
  const points = await sql<{ id: string }[]>`
    update iam.contact_points
       set status = 'erased', value_normalised = null, removed_at = coalesce(removed_at, now())
     where user_id = ${userId} and status <> 'erased'
    returning id`;
  await sql`update iam.account_closures set reason_text = null where user_id = ${userId}`;
  await sql`delete from iam.mfa_recovery_codes where user_id = ${userId}`;
  return { contactPoints: points.length };
}

export async function markUserDeleted(writer: DbTransaction, userId: string): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.users set deleted_at = now(), access_limited_at = null, protective_lock_id = null,
                         lock_recovery_requirements = null
     where id = ${userId} and deleted_at is null
    returning id`;
  return rows.length === 1;
}

// ---------------------------------------------------------------------------------------------------------
// Data export requests (10 §2.2, §3.12; E-49)
// ---------------------------------------------------------------------------------------------------------

export type ExportStatus = 'requested' | 'preparing' | 'ready' | 'expired' | 'failed';

export interface ExportRow {
  readonly requestId: string;
  readonly userId: string;
  readonly practitionerId: string | null;
  readonly status: ExportStatus;
  readonly requestedAt: string;
  readonly dueAt: string;
  readonly readyAt: string | null;
  readonly fileId: string | null;
  readonly fileSha256: string | null;
  readonly linkExpiresAt: string | null;
  readonly downloadCount: number;
  readonly lastDownloadedAt: string | null;
  readonly attemptCount: number;
  readonly failureCode: string | null;
}

interface ExportDbRow {
  id: string;
  user_id: string;
  practitioner_id: string | null;
  status: ExportStatus;
  requested_at: Date;
  due_at: Date;
  ready_at: Date | null;
  file_id: string | null;
  file_sha256: string | null;
  link_expires_at: Date | null;
  download_count: number;
  last_downloaded_at: Date | null;
  attempt_count: number;
  failure_code: string | null;
}

const toExport = (r: ExportDbRow): ExportRow => ({
  requestId: r.id,
  userId: r.user_id,
  practitionerId: r.practitioner_id,
  status: r.status,
  requestedAt: r.requested_at.toISOString(),
  dueAt: r.due_at.toISOString(),
  readyAt: r.ready_at === null ? null : r.ready_at.toISOString(),
  fileId: r.file_id,
  fileSha256: r.file_sha256,
  linkExpiresAt: r.link_expires_at === null ? null : r.link_expires_at.toISOString(),
  downloadCount: r.download_count,
  lastDownloadedAt: r.last_downloaded_at === null ? null : r.last_downloaded_at.toISOString(),
  attemptCount: r.attempt_count,
  failureCode: r.failure_code,
});

export async function findOpenExport(tx: DbTransaction, userId: string): Promise<ExportRow | null> {
  const rows = await sqlOf(tx)<ExportDbRow[]>`
    select * from iam.data_export_requests
     where user_id = ${userId} and status in ('requested','preparing')
     order by requested_at desc limit 1`;
  const r = rows[0];
  return r === undefined ? null : toExport(r);
}

export async function findLatestExport(tx: DbTransaction, userId: string): Promise<ExportRow | null> {
  const rows = await sqlOf(tx)<ExportDbRow[]>`
    select * from iam.data_export_requests where user_id = ${userId} order by requested_at desc limit 1`;
  const r = rows[0];
  return r === undefined ? null : toExport(r);
}

export async function findExport(tx: DbTransaction, requestId: string): Promise<ExportRow | null> {
  const rows = await sqlOf(tx)<ExportDbRow[]>`select * from iam.data_export_requests where id = ${requestId}`;
  const r = rows[0];
  return r === undefined ? null : toExport(r);
}

export async function insertExportRequest(
  writer: DbTransaction,
  input: { readonly userId: string; readonly practitionerId: string | null; readonly dueHours: number },
): Promise<ExportRow> {
  const rows = await sqlOf(writer)<ExportDbRow[]>`
    insert into iam.data_export_requests (user_id, practitioner_id, status, due_at, created_by)
    values (${input.userId}, ${input.practitionerId}, 'requested',
            now() + make_interval(hours => ${input.dueHours}), ${input.userId})
    returning *`;
  const r = rows[0];
  if (r === undefined) throw new Error('iam.RequestDataExport: export row not inserted');
  return toExport(r);
}

export async function markExportPreparing(writer: DbTransaction, requestId: string): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.data_export_requests set status = 'preparing', attempt_count = attempt_count + 1
     where id = ${requestId} and status in ('requested','failed')
    returning id`;
  return rows.length === 1;
}

export async function markExportReady(
  writer: DbTransaction,
  requestId: string,
  fileId: string,
  fileSha256: string,
  linkDays: number,
): Promise<ExportRow | null> {
  const rows = await sqlOf(writer)<ExportDbRow[]>`
    update iam.data_export_requests
       set status = 'ready', ready_at = now(), file_id = ${fileId}, file_sha256 = ${fileSha256},
           link_expires_at = now() + make_interval(days => ${linkDays}), failure_code = null
     where id = ${requestId} and status = 'preparing'
    returning *`;
  const r = rows[0];
  return r === undefined ? null : toExport(r);
}

export async function markExportFailed(writer: DbTransaction, requestId: string, failureCode: string): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.data_export_requests set status = 'failed', failure_code = ${failureCode}
     where id = ${requestId} and status in ('requested','preparing')
    returning id`;
  return rows.length === 1;
}

export async function countExportDownload(writer: DbTransaction, requestId: string): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.data_export_requests
       set download_count = download_count + 1, last_downloaded_at = now()
     where id = ${requestId} and status = 'ready' and link_expires_at > now()
    returning id`;
  return rows.length === 1;
}

export async function expireExportLinks(writer: DbTransaction, limit: number): Promise<string[]> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.data_export_requests set status = 'expired'
     where id in (select id from iam.data_export_requests
                   where status = 'ready' and link_expires_at <= now()
                   order by link_expires_at limit ${limit})
    returning id`;
  return rows.map((r) => r.id);
}

/** Requests that will miss, or have missed, the 48-hour promise and are not ready (10 §7 watcher). */
export async function findExportsNearingDue(tx: DbTransaction, withinHours: number, limit: number): Promise<ExportRow[]> {
  const rows = await sqlOf(tx)<ExportDbRow[]>`
    select * from iam.data_export_requests
     where status in ('requested','preparing')
       and due_at <= now() + make_interval(hours => ${withinHours})
     order by due_at limit ${limit}`;
  return rows.map(toExport);
}

/**
 * The user behind a practitioner id (`app.practitioner_user_facts`, 26's helper): several of 10's subscribers
 * receive events whose envelope names the practitioner, not the user (`ops.protective_lock.*`,
 * `standing.status.changed`, `pay.payout_method.changed`).
 */
export async function userIdForPractitioner(tx: DbTransaction, practitionerId: string): Promise<string | null> {
  const rows = await sqlOf(tx)<{ user_id: string }[]>`select user_id from app.practitioner_user_facts(${practitionerId})`;
  return rows[0]?.user_id ?? null;
}

/**
 * Requests the `DataExportWorkflow` may start: never started, or a failed attempt still under
 * `iam.data_export_max_attempts`. Ordered by `due_at`, so the request closest to its 48-hour promise is
 * prepared first (I-10-16).
 *
 * `excludeIds` are the requests the **current sweep** has already attempted. Without it a request that just
 * failed is still the startable row closest to its due date, so the next turn of the sweep's loop claims it
 * again and one run spends the entire retry budget on one transient cause.
 */
export async function findStartableExports(tx: DbTransaction, maxAttempts: number, limit: number, excludeIds: readonly string[] = []): Promise<ExportRow[]> {
  const rows = await sqlOf(tx)<ExportDbRow[]>`
    select * from iam.data_export_requests
     where status in ('requested','failed') and attempt_count < ${maxAttempts}
       and id <> all (${[...excludeIds]}::uuid[])
     order by due_at
     limit ${limit}`;
  return rows.map(toExport);
}

/**
 * `platform.register_upload` for the archive (26 §4.3; ADR-0007: bucket `data-exports`, owner 10, practitioner
 * path scope, retention category `data_export`). The path is built by 26, never passed in.
 *
 * `pii_sensitive` because an export is everything we hold about one person in one object: the strictest
 * classification the catalogue has is the only honest one for it.
 */
export async function registerExportFile(
  writer: DbTransaction,
  f: { readonly requestId: string; readonly practitionerId: string; readonly sizeBytes: number; readonly maxSizeBytes: number; readonly userId: string },
): Promise<{ fileId: string; bucket: string; objectPath: string; uploadExpiresAt: string }> {
  const rows = await sqlOf(writer)<{ file_id: string; object_path: string; upload_expires_at: Date }[]>`
    select file_id, object_path, upload_expires_at from platform.register_upload(
      p_bucket => 'data-exports', p_path_scope => 'practitioner', p_owner_module => 'iam',
      p_owner_type => 'data_export_request', p_owner_id => ${f.requestId}, p_classification => 'pii_sensitive',
      p_declared_mime_type => 'application/zip', p_declared_size_bytes => ${f.sizeBytes},
      p_max_size_bytes => ${f.maxSizeBytes}, p_practitioner_id => ${f.practitionerId},
      p_original_filename => 'pantheons-data-export.zip', p_extension => 'zip',
      p_uploaded_by_user_id => ${f.userId})`;
  const r = rows[0];
  if (r === undefined) throw new Error('iam.RegisterDataExportFile: register_upload returned no row');
  return { fileId: r.file_id, bucket: 'data-exports', objectPath: r.object_path, uploadExpiresAt: r.upload_expires_at.toISOString() };
}

/** `platform.finalise_upload`: the bytes are in the bucket, so the file carries its real size and checksum. */
export async function finaliseExportFile(writer: DbTransaction, fileId: string, sizeBytes: number, sha256: string): Promise<void> {
  await sqlOf(writer)`select platform.finalise_upload(${fileId}, ${sizeBytes}, ${sha256}, 'application/zip')`;
}
