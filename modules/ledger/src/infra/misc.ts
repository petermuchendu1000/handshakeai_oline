/**
 * SQL for metric consumers, project Ledger exports and artefact re-signatures (20 §2.2, §5.1).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, sql } from './sql';

export interface ConsumerInput {
  readonly metricKey: string;
  readonly pageId: string;
  readonly component: string;
  readonly surface: 'marketing' | 'app' | 'workspace' | 'labs' | 'ops' | 'email' | 'content';
  readonly source: 'code' | 'mdx' | 'template';
}

export async function replaceConsumers(w: DbTransaction, release: string, items: readonly (ConsumerInput & { metricId: string })[]): Promise<number> {
  await sql(w)`delete from ledger.metric_consumers`;
  for (const c of items) {
    await sql(w)`insert into ledger.metric_consumers (metric_definition_id, page_id, component, surface, source, release, is_active)
                 values (${c.metricId}, ${c.pageId}, ${c.component}, ${c.surface}, ${c.source}, ${release}, true)
                 on conflict (metric_definition_id, page_id, component, source) do nothing`;
  }
  return items.length;
}

export async function listConsumers(tx: DbTransaction, metricId?: string): Promise<{ metric_definition_id: string; page_id: string; component: string; surface: string; source: string; release: string }[]> {
  return sql(tx)`select metric_definition_id, page_id, component, surface, source, release from ledger.metric_consumers
                  where is_active and (${metricId ?? null}::uuid is null or metric_definition_id = ${metricId ?? null}::uuid) order by page_id`;
}

export interface ExportRow {
  id: string;
  lab_org_id: string;
  project_id: string;
  period_type: string;
  period_start: string;
  period_end: string;
  format: 'csv' | 'pdf';
  file_id: string;
  sha256: string;
  signature: string;
  signing_key_ref: string;
  requested_by: string;
  recorded_at: string;
}

export async function insertExport(
  w: DbTransaction,
  e: { id: string; labOrgId: string; projectId: string; periodType: string; periodStart: string; periodEnd: string; format: 'csv' | 'pdf'; fileId: string; sha256: string; signature: string; keyRef: string; requestedBy: string },
): Promise<void> {
  await sql(w)`insert into ledger.project_ledger_exports (id, lab_org_id, project_id, period_type, period_start, period_end, format, file_id, sha256,
      signature, signing_key_ref, requested_by)
    values (${e.id}, ${e.labOrgId}, ${e.projectId}, ${e.periodType}, ${e.periodStart}::date, ${e.periodEnd}::date, ${e.format}, ${e.fileId}, ${e.sha256},
      ${e.signature}, ${e.keyRef}, ${e.requestedBy})`;
}

export async function countRecentExports(tx: DbTransaction, userId: string, sinceIso: string): Promise<number> {
  const rows = await sql(tx)<{ n: number }[]>`select count(*)::int as n from ledger.project_ledger_exports where requested_by = ${userId} and recorded_at >= ${sinceIso}::timestamptz`;
  return rows[0]?.n ?? 0;
}

export async function listExportsSignedWith(tx: DbTransaction, keyRef: string, limit: number): Promise<ExportRow[]> {
  const rows = await sql(tx)<ExportRow[]>`
    select e.id, e.lab_org_id, e.project_id, e.period_type, e.period_start::text as period_start, e.period_end::text as period_end, e.format, e.file_id,
           e.sha256, e.signature, e.signing_key_ref, e.requested_by, e.recorded_at
      from ledger.project_ledger_exports e
     where e.signing_key_ref = ${keyRef}
       and not exists (select 1 from ledger.artifact_resignatures r where r.target_kind = 'project_ledger_export' and r.target_id = e.id and r.replaced_key_ref = ${keyRef})
     order by e.recorded_at limit ${limit}`;
  return rows.map((r) => ({ ...r, recorded_at: iso(r.recorded_at)! }));
}

export async function listArtifactsSignedWith(tx: DbTransaction, keyRef: string, limit: number): Promise<{ id: string; sha256: string }[]> {
  return sql(tx)<{ id: string; sha256: string }[]>`
    select a.id, a.sha256 from ledger.publication_artifacts a
     where a.kind = 'signature' and a.signing_key_ref = ${keyRef}
       and not exists (select 1 from ledger.artifact_resignatures r where r.target_kind = 'publication_artifact' and r.target_id = a.id and r.replaced_key_ref = ${keyRef})
     order by a.recorded_at limit ${limit}`;
}

export async function insertResignature(
  w: DbTransaction,
  r: { targetKind: 'publication_artifact' | 'project_ledger_export'; targetId: string; labOrgId: string | null; keyRef: string; replacedKeyRef: string; sha256: string; signature: string },
): Promise<void> {
  await sql(w)`insert into ledger.artifact_resignatures (target_kind, target_id, lab_org_id, signing_key_ref, replaced_key_ref, sha256, signature)
               values (${r.targetKind}, ${r.targetId}, ${r.labOrgId}, ${r.keyRef}, ${r.replacedKeyRef}, ${r.sha256}, ${r.signature})
               on conflict (target_kind, target_id, signing_key_ref) do nothing`;
}

export type ApprovalAction = 'publish_metric' | 'retire_metric' | 'schedule_publication' | 'publish_quarter';

export interface ApprovalRow {
  id: string;
  action: ApprovalAction;
  subject_id: string;
  requested_by: string;
  requested_role: string;
  payload: Record<string, unknown>;
  recorded_at: string;
}

export async function latestApprovals(tx: DbTransaction, action: ApprovalAction, subjectId: string, sinceIso: string): Promise<ApprovalRow[]> {
  const rows = await sql(tx)<ApprovalRow[]>`select id, action, subject_id, requested_by, requested_role, payload, recorded_at from ledger.pending_approvals
                                            where action = ${action} and subject_id = ${subjectId} and recorded_at >= ${sinceIso}::timestamptz
                                            order by recorded_at desc`;
  return rows.map((r) => ({ ...r, recorded_at: iso(r.recorded_at)! }));
}

export async function insertApproval(w: DbTransaction, a: { action: ApprovalAction; subjectId: string; userId: string; role: string; payload: Record<string, unknown> }): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`insert into ledger.pending_approvals (action, subject_id, requested_by, requested_role, payload)
                                             values (${a.action}, ${a.subjectId}, ${a.userId}, ${a.role}, ${sql(w).json(a.payload as never)}) returning id`;
  return rows[0]!.id;
}
