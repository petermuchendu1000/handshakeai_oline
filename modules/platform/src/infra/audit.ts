/**
 * Audit reads (26 §4.6): the tenant slice L-19 renders, the summary strip, one object's trail for the ops audit
 * drawer, the daily rollup projection and the `ERR-` reference lookup. Writes go through `ctx.recordAudit`
 * (kernel `platform.record_audit`), never from here.
 */
import type { DbTransaction, Instant } from '@pantheons/kernel';
import { at, atReq, num, sql } from './db';

export interface AuditRow {
  id: string;
  recordedAt: Instant;
  actorKind: 'anonymous' | 'practitioner' | 'lab_member' | 'staff' | 'api_key' | 'system';
  actorRole: string | null;
  action: string;
  objectType: string;
  objectId: string | null;
  purposeCode: string | null;
  justificationRef: string | null;
  result: 'success' | 'denied';
  denialCode: string | null;
}

interface AuditRaw {
  id: string;
  recorded_at: Date;
  actor_kind: AuditRow['actorKind'];
  actor_role: string | null;
  action: string;
  object_type: string;
  object_id: string | null;
  purpose_code: string | null;
  justification_ref: string | null;
  result: 'success' | 'denied';
  denial_code: string | null;
}

function toRow(r: AuditRaw): AuditRow {
  return {
    id: r.id,
    recordedAt: atReq(r.recorded_at),
    actorKind: r.actor_kind,
    actorRole: r.actor_role,
    action: r.action,
    objectType: r.object_type,
    objectId: r.object_id,
    purposeCode: r.purpose_code,
    justificationRef: r.justification_ref,
    result: r.result,
    denialCode: r.denial_code,
  };
}

const TENANT_COLUMNS = 'id, recorded_at, actor_kind, actor_role, action, object_type, object_id, purpose_code, justification_ref, result, denial_code';

/**
 * The tenant slice through `platform.audit_log_tenant_v` (26 §4.6 step 4). The view is `security_invoker`, so
 * `audit_log` RLS still decides which tenant's rows come back; the filters only narrow.
 */
export async function tenantAuditRows(
  tx: DbTransaction,
  input: { labOrgId: string | null; from: Instant | null; to: Instant | null; actorKind: string | null; action: string | null; result: string | null; cursor: string | null; limit: number },
): Promise<AuditRow[]> {
  const rows = await sql(tx).unsafe<AuditRaw[]>(
    `select ${TENANT_COLUMNS} from platform.audit_log_tenant_v
      where ($1::uuid is null or lab_org_id = $1::uuid)
        and ($2::timestamptz is null or recorded_at >= $2::timestamptz)
        and ($3::timestamptz is null or recorded_at < $3::timestamptz)
        and ($4::text is null or actor_kind = $4::text)
        and ($5::text is null or action = $5::text)
        and ($6::text is null or result = $6::text)
        and ($7::timestamptz is null or recorded_at < $7::timestamptz)
      order by recorded_at desc, id desc
      limit $8`,
    [input.labOrgId, input.from, input.to, input.actorKind, input.action, input.result, input.cursor, input.limit],
  );
  return rows.map(toRow);
}

/** Staff reads the whole log (26 §6.2 `audit_log__select__staff`); the same filters, no tenant narrowing. */
export async function staffAuditRows(
  tx: DbTransaction,
  input: { labOrgId: string | null; from: Instant | null; to: Instant | null; actorKind: string | null; action: string | null; result: string | null; cursor: string | null; limit: number },
): Promise<AuditRow[]> {
  const rows = await sql(tx).unsafe<AuditRaw[]>(
    `select ${TENANT_COLUMNS} from platform.audit_log
      where ($1::uuid is null or lab_org_id = $1::uuid)
        and ($2::timestamptz is null or recorded_at >= $2::timestamptz)
        and ($3::timestamptz is null or recorded_at < $3::timestamptz)
        and ($4::text is null or actor_kind = $4::text)
        and ($5::text is null or action = $5::text)
        and ($6::text is null or result = $6::text)
        and ($7::timestamptz is null or recorded_at < $7::timestamptz)
      order by recorded_at desc, id desc
      limit $8`,
    [input.labOrgId, input.from, input.to, input.actorKind, input.action, input.result, input.cursor, input.limit],
  );
  return rows.map(toRow);
}

/** The "Practitioners on project (aggregated): 412 item views" lines (D-19) from `audit_daily_rollups`. */
export async function aggregatedLines(
  tx: DbTransaction,
  input: { labOrgId: string | null; from: Instant | null; to: Instant | null },
): Promise<{ dayOn: string; actorKind: string; action: string; eventCount: number }[]> {
  const rows = await sql(tx).unsafe<{ day_on: string; actor_kind: string; action: string; event_count: bigint }[]>(
    `select day_on::text as day_on, actor_kind, action, sum(event_count)::bigint as event_count
       from platform.audit_daily_rollups
      where ($1::uuid is null or lab_org_id = $1::uuid)
        and ($2::timestamptz is null or day_on >= $2::timestamptz::date)
        and ($3::timestamptz is null or day_on <= $3::timestamptz::date)
      group by day_on, actor_kind, action
      order by day_on desc, action
      limit 400`,
    [input.labOrgId, input.from, input.to],
  );
  return rows.map((r) => ({ dayOn: r.day_on, actorKind: r.actor_kind, action: r.action, eventCount: num(r.event_count) }));
}

/** The L-19 summary strip (26 §4.6 step 4). */
export async function auditSummary(
  tx: DbTransaction,
  input: { labOrgId: string | null; from: Instant | null; to: Instant | null },
): Promise<{ staffAccessByPurpose: { purposeCode: string; eventCount: number }[]; exportCount: number; permissionChangeCount: number; deniedCount: number }> {
  const byPurpose = await sql(tx).unsafe<{ purpose_code: string | null; n: bigint }[]>(
    `select purpose_code, count(*)::bigint as n from platform.audit_log_tenant_v
      where ($1::uuid is null or lab_org_id = $1::uuid)
        and ($2::timestamptz is null or recorded_at >= $2::timestamptz)
        and ($3::timestamptz is null or recorded_at < $3::timestamptz)
        and actor_kind = 'staff'
      group by purpose_code order by n desc`,
    [input.labOrgId, input.from, input.to],
  );
  const counts = await sql(tx).unsafe<{ exports: bigint; permission_changes: bigint; denied: bigint }[]>(
    `select count(*) filter (where action = 'export')::bigint as exports,
            count(*) filter (where action = 'permission_change')::bigint as permission_changes,
            count(*) filter (where result = 'denied')::bigint as denied
       from platform.audit_log_tenant_v
      where ($1::uuid is null or lab_org_id = $1::uuid)
        and ($2::timestamptz is null or recorded_at >= $2::timestamptz)
        and ($3::timestamptz is null or recorded_at < $3::timestamptz)`,
    [input.labOrgId, input.from, input.to],
  );
  return {
    staffAccessByPurpose: byPurpose.filter((r) => r.purpose_code !== null).map((r) => ({ purposeCode: r.purpose_code as string, eventCount: num(r.n) })),
    exportCount: num(counts[0]?.exports),
    permissionChangeCount: num(counts[0]?.permission_changes),
    deniedCount: num(counts[0]?.denied),
  };
}

export async function auditTrail(tx: DbTransaction, input: { objectType: string; objectId: string; limit: number }): Promise<AuditRow[]> {
  const rows = await sql(tx).unsafe<AuditRaw[]>(
    `select ${TENANT_COLUMNS} from platform.audit_log
      where object_type = $1 and object_id = $2::uuid order by recorded_at desc, id desc limit $3`,
    [input.objectType, input.objectId, input.limit],
  );
  return rows.map(toRow);
}

/** `platform.rollup_audit_daily` (26 §7): yesterday's rollup, plus today's partial row every hour. */
export async function rollupAuditDaily(system: DbTransaction, dayOn: string): Promise<number> {
  const rows = await sql(system)<{ n: number }[]>`select platform.rollup_audit_daily(${dayOn}::date) as n`;
  return num(rows[0]?.n);
}

export async function errorReference(tx: DbTransaction, code: string): Promise<{ code: string; correlationId: string; errorCode: string; httpStatus: number; pageId: string | null; component: string | null; recordedAt: Instant } | null> {
  const rows = await sql(tx)<{ code: string; correlation_id: string; error_code: string; http_status: number; page_id: string | null; component: string | null; recorded_at: Date }[]>`
    select code, correlation_id, error_code, http_status, page_id, component, recorded_at
      from platform.reference_codes where code = ${code}`;
  const row = rows[0];
  return row
    ? { code: row.code, correlationId: row.correlation_id, errorCode: row.error_code, httpStatus: row.http_status, pageId: row.page_id, component: row.component, recordedAt: atReq(row.recorded_at) }
    : null;
}

export { at };
