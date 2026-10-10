/**
 * Retention policies, legal holds, the executor and deletion receipts (26 §2.2, §3.5, §3.6, §4.7). The erasure
 * itself is always the owning module's `erase_function`, run as `app_retention`; Platform decides only what is
 * due, whether a legal hold covers it, and writes the receipt.
 */
import { fail, ok, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import { at, atReq, big, guarded, num, sql, uuidOf } from './db';

export interface RetentionPolicyRow {
  policyId: string;
  categoryCode: string;
  versionNo: number;
  status: 'draft' | 'published' | 'superseded';
  dataDescription: string;
  practitionerLabel: string;
  practitionerExample: string | null;
  purposeText: string;
  visibleToText: string;
  retainDays: number | null;
  triggerBasis: string;
  legalBasis: string | null;
  isProvisional: boolean;
  isPractitionerVisible: boolean;
  isLabVisible: boolean;
  effectiveFrom: Instant | null;
  lockVersion: number;
}

interface PolicyRaw {
  id: string;
  category_code: string;
  version_no: number;
  status: RetentionPolicyRow['status'];
  data_description: string;
  practitioner_label: string;
  practitioner_example: string | null;
  purpose_text: string;
  visible_to_text: string;
  retain_days: number | null;
  trigger_basis: string;
  legal_basis: string | null;
  is_provisional: boolean;
  is_practitioner_visible: boolean;
  is_lab_visible: boolean;
  effective_from: Date | null;
  lock_version: number;
}

function toPolicy(r: PolicyRaw): RetentionPolicyRow {
  return {
    policyId: r.id,
    categoryCode: r.category_code,
    versionNo: r.version_no,
    status: r.status,
    dataDescription: r.data_description,
    practitionerLabel: r.practitioner_label,
    practitionerExample: r.practitioner_example,
    purposeText: r.purpose_text,
    visibleToText: r.visible_to_text,
    retainDays: r.retain_days,
    triggerBasis: r.trigger_basis,
    legalBasis: r.legal_basis,
    isProvisional: r.is_provisional,
    isPractitionerVisible: r.is_practitioner_visible,
    isLabVisible: r.is_lab_visible,
    effectiveFrom: at(r.effective_from),
    lockVersion: r.lock_version,
  };
}

export async function policyById(tx: DbTransaction, policyId: string): Promise<RetentionPolicyRow | null> {
  const rows = await sql(tx)<PolicyRaw[]>`select * from platform.retention_policies where id = ${policyId}`;
  const row = rows[0];
  return row ? toPolicy(row) : null;
}

/** Published policies the given audience may see (26 §6.2 `retention_policies__select__public`). */
export async function listPublishedPolicies(tx: DbTransaction, audience: 'practitioner' | 'lab' | 'staff'): Promise<RetentionPolicyRow[]> {
  const rows = audience === 'staff'
    ? await sql(tx)<PolicyRaw[]>`select * from platform.retention_policies where status = 'published' order by category_code`
    : audience === 'lab'
      ? await sql(tx)<PolicyRaw[]>`select * from platform.retention_policies where status = 'published' and is_lab_visible order by category_code`
      : await sql(tx)<PolicyRaw[]>`select * from platform.retention_policies where status = 'published' and is_practitioner_visible order by category_code`;
  return rows.map(toPolicy);
}

export async function categoryIsRegistered(tx: DbTransaction, categoryCode: string): Promise<boolean> {
  const rows = await sql(tx)<{ n: number }[]>`select count(*)::int as n from platform.retention_targets where category_code = ${categoryCode}`;
  return num(rows[0]?.n) > 0;
}

export async function insertDraftPolicy(
  writer: DbTransaction,
  input: {
    categoryCode: string;
    dataDescription: string;
    practitionerLabel: string;
    practitionerExample: string | null;
    purposeText: string;
    visibleToText: string;
    retainDays: number | null;
    triggerBasis: string;
    legalBasis: string | null;
    isProvisional: boolean;
    isPractitionerVisible: boolean;
    isLabVisible: boolean;
  },
): Promise<Result<{ policyId: string; versionNo: number }>> {
  const r = await guarded(writer, async (s) => {
    const current = await s<{ version_no: number }[]>`
      select coalesce(max(version_no), 0) as version_no from platform.retention_policies where category_code = ${input.categoryCode}`;
    const versionNo = num(current[0]?.version_no) + 1;
    const rows = await s<{ id: string }[]>`
      insert into platform.retention_policies
        (category_code, version_no, status, data_description, practitioner_label, practitioner_example, purpose_text,
         visible_to_text, retain_days, trigger_basis, legal_basis, is_provisional, is_practitioner_visible, is_lab_visible)
      values (${input.categoryCode}, ${versionNo}, 'draft', ${input.dataDescription}, ${input.practitionerLabel},
              ${input.practitionerExample}, ${input.purposeText}, ${input.visibleToText}, ${input.retainDays},
              ${input.triggerBasis}, ${input.legalBasis}, ${input.isProvisional}, ${input.isPractitionerVisible}, ${input.isLabVisible})
      returning id`;
    return { policyId: rows[0]?.id as string, versionNo };
  });
  if (!r.ok) return r;
  if (r.value.policyId === undefined) return fail({ code: 'PLATFORM.CONFLICT', category: 'conflict' });
  return ok(r.value);
}

/** §3.5: publish supersedes the previous published version in the same transaction as the DR. */
export async function publishPolicy(
  writer: DbTransaction,
  input: { policyId: string; effectiveFrom: Instant; publishedBy: string | null; secondApprover: string | null; decisionRecordId: string; lockVersion: number },
): Promise<Result<{ supersededPolicyId: string | null }>> {
  return guarded(writer, async (s) => {
    const policy = await s<{ category_code: string }[]>`
      select category_code from platform.retention_policies where id = ${input.policyId} and status = 'draft' and lock_version = ${input.lockVersion}`;
    const category = policy[0]?.category_code;
    if (category === undefined) throw Object.assign(new Error('CONFLICT: policy is not a current draft'), { code: '40001' });
    const superseded = await s<{ id: string }[]>`
      update platform.retention_policies set status = 'superseded'
       where category_code = ${category} and status = 'published' returning id`;
    await s`
      update platform.retention_policies
         set status = 'published', effective_from = ${input.effectiveFrom}::timestamptz,
             published_by = ${input.publishedBy}::uuid, second_approver = ${input.secondApprover}::uuid,
             decision_record_id = ${uuidOf(input.decisionRecordId)}::uuid
       where id = ${input.policyId}`;
    return { supersededPolicyId: superseded[0]?.id ?? null };
  });
}

export interface LegalHoldRow {
  holdId: string;
  scopeType: string;
  scopeId: string | null;
  categoryCodes: string[];
  reasonCode: string;
  status: 'active' | 'released';
  placedAt: Instant;
  releasedAt: Instant | null;
  lockVersion: number;
}

export async function holdById(tx: DbTransaction, holdId: string): Promise<LegalHoldRow | null> {
  const rows = await sql(tx)<{ id: string; scope_type: string; scope_id: string | null; category_codes: string[]; reason_code: string; status: 'active' | 'released'; placed_at: Date; released_at: Date | null; lock_version: number }[]>`
    select id, scope_type, scope_id, category_codes, reason_code, status, placed_at, released_at, lock_version
      from platform.legal_holds where id = ${holdId}`;
  const row = rows[0];
  return row
    ? { holdId: row.id, scopeType: row.scope_type, scopeId: row.scope_id, categoryCodes: row.category_codes, reasonCode: row.reason_code, status: row.status, placedAt: atReq(row.placed_at), releasedAt: at(row.released_at), lockVersion: row.lock_version }
    : null;
}

export async function placeHold(
  writer: DbTransaction,
  input: { scopeType: string; scopeId: string | null; categoryCodes: readonly string[]; reasonCode: string; reference: string; placedByStaffMemberId: string | null },
): Promise<Result<{ holdId: string }>> {
  const r = await guarded(writer, (s) => s<{ id: string }[]>`
    insert into platform.legal_holds (scope_type, scope_id, category_codes, reason_code, reference, status, placed_by_staff_member_id, placed_at)
    values (${input.scopeType}, ${input.scopeId}::uuid, ${[...input.categoryCodes] as string[]}, ${input.reasonCode},
            ${input.reference}, 'active', ${uuidOf(input.placedByStaffMemberId)}::uuid, now())
    returning id`);
  if (!r.ok) return r;
  const id = r.value[0]?.id;
  if (id === undefined) return fail({ code: 'PLATFORM.CONFLICT', category: 'conflict' });
  return ok({ holdId: id });
}

export async function releaseHold(
  writer: DbTransaction,
  input: { holdId: string; releasedByStaffMemberId: string | null; lockVersion: number },
): Promise<Result<void>> {
  const r = await guarded(writer, async (s) => {
    const rows = await s<{ id: string }[]>`
      update platform.legal_holds
         set status = 'released', released_by_staff_member_id = ${uuidOf(input.releasedByStaffMemberId)}::uuid, released_at = now()
       where id = ${input.holdId} and status = 'active' and lock_version = ${input.lockVersion}
      returning id`;
    if (rows.length === 0) throw Object.assign(new Error('CONFLICT: hold already released'), { code: '40001' });
    return undefined;
  });
  if (!r.ok) return r;
  return ok(undefined);
}

/** `IsUnderLegalHold(scope)` (26 §5.2, 35 R-122). Never returns the matter reference. */
export async function isUnderLegalHold(
  tx: DbTransaction,
  input: { scopeType: string; scopeId: string | null; categoryCode: string | null },
): Promise<boolean> {
  const rows = await sql(tx)<{ held: boolean }[]>`
    select platform.is_under_legal_hold(${input.scopeType}, ${input.scopeId}::uuid, ${input.categoryCode}) as held`;
  return rows[0]?.held === true;
}

export interface RetentionTargetRow {
  targetId: string;
  categoryCode: string;
  ownerModule: string;
  targetKind: string;
  targetName: string;
  candidatesFunction: string | null;
  eraseFunction: string;
  eraseMode: string;
  batchSize: number;
  isEnabled: boolean;
}

export async function enabledTargetsForCategory(tx: DbTransaction, categoryCode: string): Promise<RetentionTargetRow[]> {
  const rows = await sql(tx)<{ id: string; category_code: string; owner_module: string; target_kind: string; target_name: string; candidates_function: string | null; erase_function: string; erase_mode: string; batch_size: number; is_enabled: boolean }[]>`
    select id, category_code, owner_module, target_kind, target_name, candidates_function, erase_function, erase_mode, batch_size, is_enabled
      from platform.retention_targets where category_code = ${categoryCode} and is_enabled order by owner_module, target_name`;
  return rows.map((r) => ({
    targetId: r.id,
    categoryCode: r.category_code,
    ownerModule: r.owner_module,
    targetKind: r.target_kind,
    targetName: r.target_name,
    candidatesFunction: r.candidates_function,
    eraseFunction: r.erase_function,
    eraseMode: r.erase_mode,
    batchSize: r.batch_size,
    isEnabled: r.is_enabled,
  }));
}

/**
 * One (policy, target) batch of the executor (26 §4.7 steps 1–4). The candidates function and the erase function
 * both belong to the owning module and are called by name; a target whose functions are not installed yet is
 * reported as `not_installed` rather than silently skipped.
 */
export async function runRetentionBatch(
  retention: DbTransaction,
  input: { policyId: string; target: RetentionTargetRow; asOf: Instant },
): Promise<Result<{ outcome: 'erased' | 'held' | 'nothing_due' | 'not_installed'; candidateCount: number; receiptId: string | null; heldCount: number; labOrgId: string | null; subjectPractitionerId: string | null }>> {
  const s = sql(retention);
  if (input.target.candidatesFunction === null) {
    return ok({ outcome: 'not_installed', candidateCount: 0, receiptId: null, heldCount: 0, labOrgId: null, subjectPractitionerId: null });
  }
  const installed = await s<{ candidates: string | null; eraser: string | null }[]>`
    select to_regprocedure(${`${input.target.candidatesFunction}(uuid,timestamptz,integer)`})::text as candidates,
           to_regprocedure(${`${input.target.eraseFunction}(uuid[])`})::text as eraser`;
  if (!installed[0]?.candidates || !installed[0]?.eraser) {
    return ok({ outcome: 'not_installed', candidateCount: 0, receiptId: null, heldCount: 0, labOrgId: null, subjectPractitionerId: null });
  }
  return guarded(retention, async (sp) => {
    const candidates = await sp.unsafe<{ id: string }[]>(
      `select id from ${input.target.candidatesFunction}($1, $2, $3)`,
      [input.policyId, input.asOf, input.target.batchSize],
    );
    if (candidates.length === 0) return { outcome: 'nothing_due' as const, candidateCount: 0, receiptId: null, heldCount: 0, labOrgId: null, subjectPractitionerId: null };
    const ids = candidates.map((c) => c.id);
    const held: string[] = [];
    const free: string[] = [];
    for (const id of ids) {
      const rows = await sp<{ held: boolean }[]>`
        select platform.is_under_legal_hold('object', ${id}::uuid, ${input.target.categoryCode}) as held`;
      (rows[0]?.held === true ? held : free).push(id);
    }
    if (held.length > 0) {
      const holdRows = await sp<{ hold_id: string | null }[]>`
        select platform.active_legal_hold_id('object', ${held[0] as string}::uuid, ${input.target.categoryCode}) as hold_id`;
      const holdId = holdRows[0]?.hold_id;
      if (holdId) {
        await sp`select platform.defer_erasure(${holdId}::uuid, 'retention', ${input.target.categoryCode},
          ${input.target.ownerModule}, ${input.target.eraseFunction}, ${held}::uuid[], ${input.target.targetId}::uuid)`;
      }
    }
    if (free.length === 0) return { outcome: 'held' as const, candidateCount: ids.length, receiptId: null, heldCount: held.length, labOrgId: null, subjectPractitionerId: null };
    const erased = await sp.unsafe<{ erased: number }[]>(`select ${input.target.eraseFunction}($1) as erased`, [free]);
    const digest = await sp<{ d: string }[]>`select platform.scope_digest(${free}::uuid[]) as d`;
    const receipt = await sp<{ id: string }[]>`
      select platform.record_deletion_receipt('retention', ${input.target.ownerModule}, ${digest[0]?.d as string},
        'executed', now(), ${input.target.categoryCode}, ${input.policyId}::uuid, ${input.target.targetId}::uuid,
        null, null, null, ${num(erased[0]?.erased, free.length)}::bigint, 0::bigint, 0::bigint,
        null, false, true) as id`;
    return {
      outcome: 'erased' as const,
      candidateCount: ids.length,
      receiptId: receipt[0]?.id ?? null,
      heldCount: held.length,
      // A generic (policy, target) batch spans whatever the owning module's candidates function returned, so it
      // names no single tenant or practitioner. 26 §5.3 sets those fields "when single-subject"; the executor
      // leaves them null and the caller withholds the event rather than inventing an id.
      labOrgId: null,
      subjectPractitionerId: null,
    };
  });
}

export interface DeletionReceiptRow {
  receiptId: string;
  ref: string;
  kind: string;
  status: 'executed' | 'held';
  categoryCode: string | null;
  rowCount: string;
  objectCount: string;
  scopeDigestSha256: string | null;
  certificateFileId: string | null;
  recordedAt: Instant;
}

interface ReceiptRaw {
  id: string;
  ref: string;
  kind: string;
  status: 'executed' | 'held';
  category_code: string | null;
  row_count: bigint;
  object_count: bigint;
  scope_digest_sha256: string | null;
  certificate_file_id: string | null;
  recorded_at: Date;
}

function toReceipt(r: ReceiptRaw): DeletionReceiptRow {
  return {
    receiptId: r.id,
    ref: r.ref,
    kind: r.kind,
    status: r.status,
    categoryCode: r.category_code,
    rowCount: big(r.row_count),
    objectCount: big(r.object_count),
    scopeDigestSha256: r.scope_digest_sha256,
    certificateFileId: r.certificate_file_id,
    recordedAt: atReq(r.recorded_at),
  };
}

const RECEIPT_COLUMNS = 'id, ref, kind, status, category_code, row_count, object_count, scope_digest_sha256, certificate_file_id, recorded_at';

export async function listReceipts(tx: DbTransaction, input: { labOrgId: string | null; categoryCode: string | null; limit: number }): Promise<DeletionReceiptRow[]> {
  const rows = await sql(tx).unsafe<ReceiptRaw[]>(
    `select ${RECEIPT_COLUMNS} from platform.deletion_receipts
      where ($1::uuid is null or lab_org_id = $1::uuid)
        and ($2::text is null or category_code = $2::text)
      order by recorded_at desc limit $3`,
    [input.labOrgId, input.categoryCode, input.limit],
  );
  return rows.map(toReceipt);
}

export async function receiptByRef(tx: DbTransaction, ref: string): Promise<DeletionReceiptRow | null> {
  const rows = await sql(tx).unsafe<ReceiptRaw[]>(`select ${RECEIPT_COLUMNS} from platform.deletion_receipts where ref = $1`, [ref]);
  const row = rows[0];
  return row ? toReceipt(row) : null;
}

/** The C15 control of 26 §4.7 step 7: how far behind the oldest due candidate is. */
export async function oldestDueLagDays(tx: DbTransaction): Promise<number> {
  const rows = await sql(tx)<{ lag: number | null }[]>`
    select max(extract(day from now() - f.retain_until))::int as lag
      from platform.files f
     where f.retain_until is not null and f.retain_until < now() and f.status not in ('deleted', 'deletion_pending')`;
  return num(rows[0]?.lag);
}
