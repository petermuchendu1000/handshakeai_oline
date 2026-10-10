/** SQL for privacy requests and their history (24 §2.2, §3.2). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import type { PrivacyStatus, Regime } from '../domain/privacy';
import { iso } from './db';

export interface PrivacyRow {
  readonly id: string;
  readonly ref: string;
  readonly requestType: 'access' | 'correct' | 'restrict' | 'object' | 'erase';
  readonly regime: Regime;
  readonly requesterKind: 'practitioner' | 'lab_member' | 'visitor' | 'authorised_agent';
  readonly requesterUserId: string | null;
  readonly subjectPractitionerId: string | null;
  readonly requesterEmail: string | null;
  readonly description: string | null;
  readonly dataCategories: string[];
  readonly identityStatus: 'verified_session' | 'pending' | 'verified' | 'failed';
  readonly identityMethod: string | null;
  readonly status: PrivacyStatus;
  readonly receivedAt: string;
  readonly clockId: string;
  readonly dueAt: string;
  readonly extensionReasonCode: string | null;
  readonly fulfilmentRefs: { module: string; kind: string; id: string }[];
  readonly decisionRecordId: string | null;
  readonly ticketId: string | null;
  readonly assigneeStaffId: string | null;
  readonly closedAt: string | null;
  readonly lockVersion: number;
}

const COLUMNS = `id, ref, request_type as "requestType", regime, requester_kind as "requesterKind", requester_user_id as "requesterUserId",
  subject_practitioner_id as "subjectPractitionerId", requester_email as "requesterEmail", description, data_categories as "dataCategories",
  identity_status as "identityStatus", identity_method as "identityMethod", status, received_at as "receivedAt", clock_id as "clockId", due_at as "dueAt",
  extension_reason_code as "extensionReasonCode", fulfilment_refs as "fulfilmentRefs", decision_record_id as "decisionRecordId", ticket_id as "ticketId",
  assignee_staff_id as "assigneeStaffId", closed_at as "closedAt", lock_version as "lockVersion"`;

type Raw = Omit<PrivacyRow, 'receivedAt' | 'dueAt' | 'closedAt'> & { receivedAt: Date; dueAt: Date; closedAt: Date | null };
const map = (r: Raw): PrivacyRow => ({ ...r, receivedAt: iso(r.receivedAt) as string, dueAt: iso(r.dueAt) as string, closedAt: iso(r.closedAt) });

export async function privacyById(tx: DbTransaction, id: string, forUpdate = false): Promise<PrivacyRow | null> {
  const rows = await sqlOf(tx).unsafe<Raw[]>(`select ${COLUMNS} from support.privacy_requests where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return rows[0] ? map(rows[0]) : null;
}

export async function privacyByRef(tx: DbTransaction, ref: string): Promise<PrivacyRow | null> {
  const rows = await sqlOf(tx).unsafe<Raw[]>(`select ${COLUMNS} from support.privacy_requests where ref = $1`, [ref.toUpperCase()]);
  return rows[0] ? map(rows[0]) : null;
}

export async function privacyWhere(tx: DbTransaction, where: string, params: unknown[], limit = 100): Promise<PrivacyRow[]> {
  const rows = await sqlOf(tx).unsafe<Raw[]>(`select ${COLUMNS} from support.privacy_requests where ${where} order by due_at limit ${Math.max(1, Math.min(500, limit))}`, params as never[]);
  return rows.map(map);
}

export async function insertPrivacy(w: DbTransaction, p: { id: string; ref: string; requestType: PrivacyRow['requestType']; regime: Regime; requesterKind: PrivacyRow['requesterKind']; requesterUserId: string | null; subjectPractitionerId: string | null; requesterEmail: string | null; description: string | null; dataCategories: string[]; identityStatus: PrivacyRow['identityStatus']; identityMethod: string | null; receivedAt: string; clockId: string; dueAt: string; ticketId: string | null }): Promise<void> {
  await sqlOf(w)`
    insert into support.privacy_requests (id, ref, request_type, regime, requester_kind, requester_user_id, subject_practitioner_id, requester_email,
      description, data_categories, identity_status, identity_method, status, received_at, clock_id, due_at, ticket_id)
    values (${p.id}, ${p.ref}, ${p.requestType}, ${p.regime}, ${p.requesterKind}, ${p.requesterUserId}, ${p.subjectPractitionerId}, ${p.requesterEmail},
      ${p.description}, ${p.dataCategories}, ${p.identityStatus}, ${p.identityMethod}, 'received', ${p.receivedAt}, ${p.clockId}, ${p.dueAt}, ${p.ticketId})`;
}

/**
 * `fulfilment_refs` is the one jsonb column here and its value goes in as a JS array, never pre-stringified:
 * postgres.js resolves the parameter to jsonb (from the cast, or from the column when there is none) and encodes
 * it itself, so a `JSON.stringify` first lands a JSON *string* and breaks
 * `ck_privacy_requests__fulfilment_refs` (`jsonb_typeof(fulfilment_refs) = 'array'`).
 */
export async function updatePrivacy(w: DbTransaction, id: string, patch: Readonly<Record<string, unknown>>): Promise<boolean> {
  const entries = Object.entries(patch);
  const sets = entries.map(([k], i) => (k === 'fulfilment_refs' ? `${k} = $${i + 2}::jsonb` : `${k} = $${i + 2}`)).join(', ');
  const r = await sqlOf(w).unsafe(`update support.privacy_requests set ${sets}, lock_version = lock_version + 1 where id = $1`, [id, ...entries.map(([, v]) => v)] as never[]);
  return r.count === 1;
}

export async function insertPrivacyEvent(w: DbTransaction, e: { privacyRequestId: string; eventType: string; fromStatus: string | null; toStatus: string | null; decisionRecordId: string | null; detail: Record<string, unknown>; actorKind: string; actorId: string | null }): Promise<void> {
  const sql = sqlOf(w);
  await sql`
    insert into support.privacy_request_events (privacy_request_id, event_type, from_status, to_status, decision_record_id, detail, actor_kind, actor_id, recorded_by)
    values (${e.privacyRequestId}, ${e.eventType}, ${e.fromStatus}, ${e.toStatus}, ${e.decisionRecordId}, ${sql.json(e.detail as never)}, ${e.actorKind}, ${e.actorId}, ${e.actorId})`;
}

export async function privacyEventsOf(tx: DbTransaction, id: string, requesterView: boolean): Promise<{ eventType: string; toStatus: string | null; recordedAt: string }[]> {
  const rows = await sqlOf(tx)<{ eventType: string; toStatus: string | null; recordedAt: Date }[]>`
    select event_type as "eventType", to_status as "toStatus", recorded_at as "recordedAt" from support.privacy_request_events
     where privacy_request_id = ${id} and (not ${requesterView} or event_type in ('received','identity_checked','started','extended','decided','withdrawn'))
     order by recorded_at, id`;
  return rows.map((r) => ({ ...r, recordedAt: iso(r.recordedAt) as string }));
}
