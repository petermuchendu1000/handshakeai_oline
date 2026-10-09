/**
 * Shared SQL helpers for 19's infra: the driver handle, value conversions, audit (26 §4.6) and the erasable
 * companion texts (`record.record_texts`, salted hash, 00 §8.4).
 */
import { sqlOf, type TransactionSql } from '@pantheons/db';
import type { ActorContext, DbTransaction } from '@pantheons/kernel';

export function sql(tx: DbTransaction): TransactionSql {
  return sqlOf(tx);
}

/** postgres.js returns Date for timestamptz; the domain speaks ISO strings. */
export function iso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : value;
}

/** `date` columns are selected as text (`col::text`) so no time zone shifts them. */
export function day(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

export function json<T>(tx: DbTransaction, value: T) {
  return sql(tx).json(value as never);
}

export interface AuditInput {
  readonly action: 'create' | 'edit' | 'delete' | 'view' | 'export' | 'permission_change' | 'publish' | 'download';
  readonly objectType: string;
  readonly objectId: string | null;
  readonly actor: ActorContext;
  readonly subjectPractitionerId?: string | null;
  readonly labOrgId?: string | null;
  readonly decisionRecordId?: string | null;
  readonly details?: Record<string, string | number | boolean | null>;
}

/** RecordAudit in the command's transaction; the caller is writer_record or app_system. */
export async function recordAudit(tx: DbTransaction, a: AuditInput): Promise<void> {
  const s = sql(tx);
  await s`select platform.record_audit(
    p_action => ${a.action}, p_object_type => ${a.objectType}, p_correlation_id => ${a.actor.correlationId},
    p_actor_kind => ${a.actor.kind}, p_object_id => ${a.objectId}, p_actor_user_id => ${a.actor.userId},
    p_actor_job => ${a.actor.job ?? null}, p_subject_practitioner_id => ${a.subjectPractitionerId ?? null},
    p_lab_org_id => ${a.labOrgId ?? null}, p_decision_record_id => ${a.decisionRecordId ?? null},
    p_details => ${s.json((a.details ?? {}) as never)})`;
}

export const TEXT_KINDS = ['letter_body', 'addressee', 'emphasis', 'note_to_signer', 'decline_text', 'verify_payload', 'typed_signature', 'promotion_reason'] as const;
export type TextKind = (typeof TEXT_KINDS)[number];

/** Stores an erasable text and returns its salted sha256 (the column value other tables keep). Writer only. */
export async function putText(w: DbTransaction, kind: TextKind, body: string, practitionerId: string | null): Promise<string> {
  const rows = await sql(w)<{ text_sha256: string }[]>`
    with s as (select extensions.gen_random_bytes(16) as salt)
    insert into record.record_texts (text_sha256, salt, kind, body, practitioner_id, recorded_by)
    select encode(sha256(s.salt || convert_to(${body}, 'UTF8')), 'hex'), s.salt, ${kind}, ${body}, ${practitionerId}, app.uid()
      from s
    returning text_sha256`;
  return rows[0]!.text_sha256;
}

export async function readText(tx: DbTransaction, sha256: string | null): Promise<string | null> {
  if (sha256 === null) return null;
  const rows = await sql(tx)<{ body: string }[]>`select body from record.record_texts where text_sha256 = ${sha256}`;
  return rows[0]?.body ?? null;
}
