/** SQL for panel specs, requirement rows and composition targets (14 §2.2; L-07). */
import type { DbTransaction } from '@pantheons/kernel';
import type { Criterion } from '../domain/matching';
import { sql } from './db';

export interface SpecRow {
  id: string; labOrgId: string; projectId: string; versionNo: number; status: 'draft' | 'confirmed' | 'superseded'; placesNeeded: number;
  targetReadyOn: string | null; confirmedAt: string | null; supersedesId: string | null;
}
export interface SpecRequirement { position: number; kind: Criterion['kind']; strength: 'must' | 'preferred'; criterion: Criterion; verificationMethodLabelKey: string | null }
export interface SpecTarget { dimension: 'practice_setting'; category: string; targetShareBps: number }

type Raw = { id: string; lab_org_id: string; project_id: string; version_no: number; status: SpecRow['status']; places_needed: number; target_ready_on: string | null; confirmed_at: Date | null; supersedes_id: string | null };
const COLS = `id, lab_org_id, project_id, version_no, status, places_needed, target_ready_on::text, confirmed_at, supersedes_id`;
const toRow = (r: Raw): SpecRow => ({ id: r.id, labOrgId: r.lab_org_id, projectId: r.project_id, versionNo: r.version_no, status: r.status, placesNeeded: r.places_needed, targetReadyOn: r.target_ready_on, confirmedAt: r.confirmed_at?.toISOString() ?? null, supersedesId: r.supersedes_id });

export async function findSpec(tx: DbTransaction, id: string): Promise<SpecRow | null> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.panel_specs where id = $1`, [id]);
  return rows[0] ? toRow(rows[0]) : null;
}
export async function specsOfProject(tx: DbTransaction, projectId: string): Promise<SpecRow[]> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.panel_specs where project_id = $1 order by version_no desc`, [projectId]);
  return rows.map(toRow);
}
export async function confirmedSpec(tx: DbTransaction, projectId: string): Promise<SpecRow | null> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.panel_specs where project_id = $1 and status = 'confirmed'`, [projectId]);
  return rows[0] ? toRow(rows[0]) : null;
}

export async function requirementsOf(tx: DbTransaction, specId: string): Promise<SpecRequirement[]> {
  const rows = await sql(tx)<{ position: number; kind: Criterion['kind']; strength: 'must' | 'preferred'; criterion: Criterion; verification_method_label_key: string | null }[]>`
    select position, kind, strength, criterion, verification_method_label_key from staffing.panel_spec_requirements where panel_spec_id = ${specId} order by position`;
  return rows.map((r) => ({ position: r.position, kind: r.kind, strength: r.strength, criterion: r.criterion, verificationMethodLabelKey: r.verification_method_label_key }));
}
export async function targetsOf(tx: DbTransaction, specId: string): Promise<SpecTarget[]> {
  const rows = await sql(tx)<{ category: string; target_share_bps: number }[]>`
    select category, target_share_bps from staffing.panel_spec_composition_targets where panel_spec_id = ${specId} order by category`;
  return rows.map((r) => ({ dimension: 'practice_setting', category: r.category, targetShareBps: r.target_share_bps }));
}

export async function insertSpec(w: DbTransaction, s: { labOrgId: string; projectId: string; versionNo: number; placesNeeded: number; targetReadyOn: string | null; supersedesId: string | null; changeNoteSha256: string | null }): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`insert into staffing.panel_specs (lab_org_id, project_id, version_no, places_needed, target_ready_on, supersedes_id, change_request_note_sha256)
    values (${s.labOrgId}, ${s.projectId}, ${s.versionNo}, ${s.placesNeeded}, ${s.targetReadyOn}::date, ${s.supersedesId}, ${s.changeNoteSha256}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function writeChildren(w: DbTransaction, spec: { id: string; labOrgId: string }, rows: readonly Omit<SpecRequirement, 'position' | 'kind'>[], targets: readonly SpecTarget[]): Promise<void> {
  const s = sql(w);
  await s`delete from staffing.panel_spec_requirements where panel_spec_id = ${spec.id}`;
  await s`delete from staffing.panel_spec_composition_targets where panel_spec_id = ${spec.id}`;
  for (const [i, r] of rows.entries()) {
    await s`insert into staffing.panel_spec_requirements (lab_org_id, panel_spec_id, position, kind, strength, criterion, verification_method_label_key)
      values (${spec.labOrgId}, ${spec.id}, ${i + 1}, ${r.criterion.kind}, ${r.strength}, ${s.json(r.criterion as never)}, ${r.verificationMethodLabelKey})`;
  }
  for (const t of targets) {
    await s`insert into staffing.panel_spec_composition_targets (lab_org_id, panel_spec_id, dimension, category, target_share_bps)
      values (${spec.labOrgId}, ${spec.id}, ${t.dimension}, ${t.category}, ${t.targetShareBps})`;
  }
}

export async function updateDraft(w: DbTransaction, id: string, placesNeeded: number, targetReadyOn: string | null): Promise<boolean> {
  const rows = await sql(w)`update staffing.panel_specs set places_needed = ${placesNeeded}, target_ready_on = ${targetReadyOn}::date where id = ${id} and status = 'draft' returning id`;
  return rows.length === 1;
}

export async function confirmSpec(w: DbTransaction, spec: SpecRow, userId: string, at: string): Promise<void> {
  const s = sql(w);
  await s`update staffing.panel_specs set status = 'superseded' where project_id = ${spec.projectId} and status = 'confirmed'`;
  await s`update staffing.panel_specs set status = 'confirmed', confirmed_at = ${at}, confirmed_by = ${userId} where id = ${spec.id} and status = 'draft'`;
}

export async function discardDraft(w: DbTransaction, id: string): Promise<boolean> {
  const s = sql(w);
  await s`delete from staffing.panel_spec_requirements where panel_spec_id = ${id}`;
  await s`delete from staffing.panel_spec_composition_targets where panel_spec_id = ${id}`;
  const rows = await s`delete from staffing.panel_specs where id = ${id} and status = 'draft' returning id`;
  return rows.length === 1;
}
