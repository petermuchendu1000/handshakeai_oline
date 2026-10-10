/**
 * 26's deletion-receipt and legal-hold kernel surface, as module 10 uses it (10 §4.7 item 3; `35` R-122, R-123).
 *
 * `platform.deletion_receipts` has no `closure_id` column, so a closure is identified by
 * `platform.scope_digest(array[closure_id])` in `scope_digest_sha256` — a stable, non-personal key every
 * eraser can compute from the `closure_id` the event carries, and which `ConfirmAccountErasures` matches on.
 * [decided in build: 10 §3.11 names `closure_id` on the receipt; 26's table keys the scope by digest, and a
 * schema change in another module's table is not ours to make. Reported to 26.]
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

/** `platform.IsUnderLegalHold` (kernel read helper): nothing is erased before this says it may be. */
export async function isUnderLegalHold(tx: DbTransaction, scopeType: string, scopeId: string, categoryCode: string | null = null): Promise<boolean> {
  const rows = await sqlOf(tx)<{ held: boolean }[]>`
    select platform.is_under_legal_hold(${scopeType}, ${scopeId}, ${categoryCode}) as held`;
  // Fail closed: if the kernel cannot answer, we treat the rows as held rather than erase them.
  return rows[0]?.held ?? true;
}

/** The digest that stands for one closure across every module's receipt (see the file comment). */
export async function closureScopeDigest(tx: DbTransaction, closureId: string): Promise<string> {
  const rows = await sqlOf(tx)<{ digest: string }[]>`select platform.scope_digest(array[${closureId}]::uuid[]) as digest`;
  const digest = rows[0]?.digest;
  if (digest === undefined) throw new Error('iam: platform.scope_digest returned no row');
  return digest;
}

/** `platform.RecordDeletionReceipt(kind = 'account_deletion', …)` for one module's part of one closure. */
export async function recordClosureDeletionReceipt(
  writer: DbTransaction,
  input: {
    readonly closureId: string;
    readonly module: string;
    readonly practitionerId: string | null;
    readonly status: 'executed' | 'held';
    readonly rowCount: number;
  },
): Promise<string> {
  const digest = await closureScopeDigest(writer, input.closureId);
  const rows = await sqlOf(writer)<{ id: string }[]>`
    select platform.record_deletion_receipt(
      p_kind => 'account_deletion', p_owner_module => ${input.module}, p_scope_digest_sha256 => ${digest},
      p_status => ${input.status}, p_subject_practitioner_id => ${input.practitionerId},
      p_row_count => ${input.rowCount},
      p_is_practitioner_visible => ${input.practitionerId !== null}) as id`;
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('iam: platform.record_deletion_receipt returned no id');
  return id;
}

/** Which modules have already written an `account_deletion` receipt for this closure (I-10-18). */
export async function closureReceiptModules(tx: DbTransaction, closureId: string): Promise<string[]> {
  const digest = await closureScopeDigest(tx, closureId);
  const rows = await sqlOf(tx)<{ owner_module: string }[]>`
    select distinct d.owner_module from platform.deletion_receipts d
     where d.kind = 'account_deletion' and d.scope_digest_sha256 = ${digest}`;
  return rows.map((r) => r.owner_module);
}

export interface ClosureReceiptView {
  readonly ref: string;
  readonly module: string;
  readonly status: 'executed' | 'held';
  readonly executedAt: string;
  readonly rowCount: number;
}

/**
 * The per-category receipts the signed-out confirmation page and E-51 show (D-08): which categories are
 * erased, which are held and when each happened. No personal data, by construction.
 */
export async function listClosureReceipts(tx: DbTransaction, closureId: string): Promise<ClosureReceiptView[]> {
  const digest = await closureScopeDigest(tx, closureId);
  const rows = await sqlOf(tx)<{ ref: string; owner_module: string; status: 'executed' | 'held'; executed_at: Date; row_count: string | number }[]>`
    select d.ref, d.owner_module, d.status, d.executed_at, d.row_count from platform.deletion_receipts d
     where d.kind = 'account_deletion' and d.scope_digest_sha256 = ${digest}
     order by d.owner_module`;
  return rows.map((r) => ({
    ref: r.ref,
    module: r.owner_module,
    status: r.status,
    executedAt: r.executed_at.toISOString(),
    rowCount: Number(r.row_count),
  }));
}
