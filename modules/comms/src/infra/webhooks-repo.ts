/** SQL for lab webhook endpoints, deliveries and attempts (22 §2.2, §3.4, §3.5). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface EndpointRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly url: string;
  readonly description: string | null;
  readonly eventTypes: string[];
  readonly projectIds: string[];
  readonly apiVersion: string;
  readonly secretVersion: number;
  readonly previousSecretExpiresAt: Date | null;
  readonly status: 'pending_verification' | 'active' | 'disabled' | 'revoked';
  readonly verifiedAt: Date | null;
  readonly failureStreak: number;
  readonly disabledReason: string | null;
  readonly createdAt: Date;
  readonly lockVersion: number;
}

const ENDPOINT_COLUMNS = `id, lab_org_id as "labOrgId", url, description, event_types as "eventTypes", project_ids as "projectIds",
  api_version as "apiVersion", secret_version as "secretVersion", previous_secret_expires_at as "previousSecretExpiresAt", status,
  verified_at as "verifiedAt", failure_streak as "failureStreak", disabled_reason as "disabledReason", created_at as "createdAt",
  lock_version as "lockVersion"`;

export async function endpointsOfLab(tx: DbTransaction, labOrgId: string): Promise<(EndpointRow & { lastDeliveryAt: Date | null; lastStatusCode: number | null })[]> {
  return sqlOf(tx).unsafe(
    `select ${ENDPOINT_COLUMNS.split(',').map((c) => 'e.' + c.trim()).join(', ')},
            (select max(d.updated_at) from comms.webhook_deliveries d where d.endpoint_id = e.id) as "lastDeliveryAt",
            (select d.last_status_code from comms.webhook_deliveries d where d.endpoint_id = e.id order by d.updated_at desc limit 1) as "lastStatusCode"
       from comms.webhook_endpoints e where e.lab_org_id = $1 and e.status <> 'revoked' order by e.created_at`,
    [labOrgId],
  );
}

export async function endpointById(tx: DbTransaction, id: string): Promise<EndpointRow | null> {
  const rows = await sqlOf(tx).unsafe<EndpointRow[]>(`select ${ENDPOINT_COLUMNS} from comms.webhook_endpoints where id = $1`, [id]);
  return rows[0] ?? null;
}

export async function countEndpoints(tx: DbTransaction, labOrgId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select count(*)::int as n from comms.webhook_endpoints where lab_org_id = ${labOrgId} and status <> 'revoked'`;
  return rows[0]?.n ?? 0;
}

export async function insertEndpoint(w: DbTransaction, e: { id: string; labOrgId: string; url: string; description: string | null; eventTypes: readonly string[]; projectIds: readonly string[]; secretCiphertext: Uint8Array; secretKeyId: string }): Promise<void> {
  await sqlOf(w)`
    insert into comms.webhook_endpoints (id, lab_org_id, url, description, event_types, project_ids, secret_ciphertext, secret_key_id)
    values (${e.id}, ${e.labOrgId}, ${e.url}, ${e.description}, ${e.eventTypes as string[]}, ${e.projectIds as string[]}::uuid[],
            ${Buffer.from(e.secretCiphertext)}, ${e.secretKeyId})`;
}

/** Ciphertexts for signing (writer_comms only: COM-9 keeps them from request and job roles). */
export async function endpointSecrets(w: DbTransaction, id: string): Promise<{ current: Uint8Array; keyId: string; previous: Uint8Array | null; previousExpiresAt: Date | null } | null> {
  const rows = await sqlOf(w)<{ current: Buffer; keyId: string; previous: Buffer | null; previousExpiresAt: Date | null }[]>`
    select secret_ciphertext as current, secret_key_id as "keyId", previous_secret_ciphertext as previous, previous_secret_expires_at as "previousExpiresAt"
      from comms.webhook_endpoints where id = ${id}`;
  const r = rows[0];
  return r ? { current: new Uint8Array(r.current), keyId: r.keyId, previous: r.previous ? new Uint8Array(r.previous) : null, previousExpiresAt: r.previousExpiresAt } : null;
}

export async function rotateSecret(w: DbTransaction, id: string, ciphertext: Uint8Array, keyId: string, overlapHours: number): Promise<boolean> {
  const r = await sqlOf(w)`
    update comms.webhook_endpoints set previous_secret_ciphertext = secret_ciphertext,
      previous_secret_expires_at = now() + make_interval(hours => ${overlapHours}), secret_ciphertext = ${Buffer.from(ciphertext)},
      secret_key_id = ${keyId}, secret_version = secret_version + 1
     where id = ${id} and status in ('active','disabled','pending_verification')`;
  return r.count === 1;
}

export async function setEndpointStatus(w: DbTransaction, id: string, from: readonly string[], to: EndpointRow['status'], disabledReason: string | null): Promise<boolean> {
  const sql = sqlOf(w);
  const r =
    to === 'revoked'
      ? await sql`update comms.webhook_endpoints set status = 'revoked', disabled_reason = null, secret_ciphertext = '\\x00'::bytea,
                    previous_secret_ciphertext = null, previous_secret_expires_at = null where id = ${id} and status = any (${from as string[]})`
      : await sql`update comms.webhook_endpoints set status = ${to}, disabled_reason = ${to === 'disabled' ? disabledReason : null},
                    verified_at = case when ${to} = 'active' then now() else verified_at end,
                    failure_streak = case when ${to} = 'active' then 0 else failure_streak end
                   where id = ${id} and status = any (${from as string[]})`;
  return r.count === 1;
}

export async function cancelPendingDeliveries(w: DbTransaction, endpointId: string): Promise<number> {
  const r = await sqlOf(w)`update comms.webhook_deliveries set status = 'cancelled' where endpoint_id = ${endpointId} and status in ('pending','retrying')`;
  return r.count;
}

export async function setFailureStreak(w: DbTransaction, id: string, streak: number): Promise<void> {
  await sqlOf(w)`update comms.webhook_endpoints set failure_streak = ${streak} where id = ${id}`;
}

/** Active endpoints of a tenant subscribed to a webhook type (project scope: empty list = all projects). */
export async function subscribedEndpoints(tx: DbTransaction, labOrgId: string, eventType: string, projectId: string | null): Promise<{ id: string }[]> {
  return sqlOf(tx)`
    select id from comms.webhook_endpoints where lab_org_id = ${labOrgId} and status = 'active' and ${eventType} = any (event_types)
       and (cardinality(project_ids) = 0 or ${projectId}::uuid is null or ${projectId}::uuid = any (project_ids))`;
}

export async function insertDelivery(w: DbTransaction, d: { id: string; labOrgId: string; endpointId: string; eventId: string; eventType: string; payload: Record<string, unknown>; payloadSha256: string }): Promise<boolean> {
  const sql = sqlOf(w);
  const rows = await sql`
    insert into comms.webhook_deliveries (id, lab_org_id, endpoint_id, event_id, event_type, payload, payload_sha256)
    values (${d.id}, ${d.labOrgId}, ${d.endpointId}, ${d.eventId}, ${d.eventType}, ${sql.json(d.payload as never)}, ${d.payloadSha256})
    on conflict (endpoint_id, event_id) do nothing returning id`;
  return rows.length === 1;
}

export interface DeliveryRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly endpointId: string;
  readonly eventId: string;
  readonly eventType: string;
  readonly payload: Record<string, unknown>;
  readonly status: string;
  readonly attemptCount: number;
  readonly nextAttemptAt: Date | null;
  readonly lastStatusCode: number | null;
  readonly lastErrorClass: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly succeededAt: Date | null;
  readonly endpointUrl: string;
  readonly endpointStatus: string;
}

const DELIVERY_COLUMNS = `d.id, d.lab_org_id as "labOrgId", d.endpoint_id as "endpointId", d.event_id as "eventId", d.event_type as "eventType",
  d.payload, d.status, d.attempt_count as "attemptCount", d.next_attempt_at as "nextAttemptAt", d.last_status_code as "lastStatusCode",
  d.last_error_class as "lastErrorClass", d.created_at as "createdAt", d.updated_at as "updatedAt", d.succeeded_at as "succeededAt",
  e.url as "endpointUrl", e.status as "endpointStatus"`;

export async function dueDeliveries(tx: DbTransaction, limit: number): Promise<DeliveryRow[]> {
  return sqlOf(tx).unsafe<DeliveryRow[]>(
    `select ${DELIVERY_COLUMNS} from comms.webhook_deliveries d join comms.webhook_endpoints e on e.id = d.endpoint_id
      where (d.status = 'pending' or (d.status = 'retrying' and d.next_attempt_at <= now())) and e.status = 'active'
      order by d.created_at limit $1 for update of d skip locked`,
    [limit],
  );
}

export async function deliveryById(tx: DbTransaction, id: string): Promise<DeliveryRow | null> {
  const rows = await sqlOf(tx).unsafe<DeliveryRow[]>(`select ${DELIVERY_COLUMNS} from comms.webhook_deliveries d join comms.webhook_endpoints e on e.id = d.endpoint_id where d.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function deliveriesOfLab(tx: DbTransaction, labOrgId: string, limit: number): Promise<DeliveryRow[]> {
  return sqlOf(tx).unsafe<DeliveryRow[]>(
    `select ${DELIVERY_COLUMNS} from comms.webhook_deliveries d join comms.webhook_endpoints e on e.id = d.endpoint_id
      where d.lab_org_id = $1 order by d.created_at desc limit $2`,
    [labOrgId, limit],
  );
}

export async function updateDelivery(w: DbTransaction, id: string, from: readonly string[], to: string, extra: { attemptDelta?: number; nextAttemptAt?: string | null; statusCode?: number | null; errorClass?: string | null; succeeded?: boolean }): Promise<boolean> {
  const r = await sqlOf(w)`
    update comms.webhook_deliveries set status = ${to}, attempt_count = attempt_count + ${extra.attemptDelta ?? 0},
      next_attempt_at = ${extra.nextAttemptAt ?? null}, last_status_code = coalesce(${extra.statusCode ?? null}, last_status_code),
      last_error_class = ${extra.errorClass ?? null}, succeeded_at = case when ${extra.succeeded ?? false} then now() else succeeded_at end
     where id = ${id} and status = any (${from as string[]})`;
  return r.count === 1;
}

export async function insertAttempt(w: DbTransaction, a: { labOrgId: string; deliveryId: string; attemptNo: number; requestedAt: string; statusCode: number | null; durationMs: number; errorClass: string | null; excerpt: string | null }): Promise<void> {
  await sqlOf(w)`
    insert into comms.webhook_delivery_attempts (lab_org_id, delivery_id, attempt_no, requested_at, status_code, duration_ms, error_class, response_excerpt)
    values (${a.labOrgId}, ${a.deliveryId}, ${a.attemptNo}, ${a.requestedAt}, ${a.statusCode}, ${a.durationMs}, ${a.errorClass}, ${a.excerpt?.slice(0, 200) ?? null})
    on conflict (delivery_id, attempt_no) do nothing`;
}

export async function attemptsOfDelivery(tx: DbTransaction, deliveryId: string): Promise<{ attemptNo: number; requestedAt: Date; statusCode: number | null; durationMs: number; errorClass: string | null }[]> {
  return sqlOf(tx)`select attempt_no as "attemptNo", requested_at as "requestedAt", status_code as "statusCode", duration_ms as "durationMs",
                          error_class as "errorClass" from comms.webhook_delivery_attempts where delivery_id = ${deliveryId} order by attempt_no`;
}

/** First failure of the current streak (for the ≥ 24 h disable rule). */
export async function firstFailureOfStreak(tx: DbTransaction, endpointId: string, streak: number): Promise<Date | null> {
  if (streak <= 0) return null;
  const rows = await sqlOf(tx)<{ at: Date }[]>`
    select a.requested_at as at from comms.webhook_delivery_attempts a join comms.webhook_deliveries d on d.id = a.delivery_id
     where d.endpoint_id = ${endpointId} order by a.requested_at desc offset ${streak - 1} limit 1`;
  return rows[0]?.at ?? null;
}
