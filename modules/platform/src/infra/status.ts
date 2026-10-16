/**
 * Incidents, maintenance windows, tenant security profiles, findings and signing keys (26 §2.2, §3.9–§3.11,
 * §3.14, §4.12, §4.13). Incidents and windows are mutable; `incident_updates` and `breach_assessments` are
 * append-only.
 */
import { fail, ok, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import type { ServiceComponent } from '@pantheons/contracts/platform';
import { at, atReq, guarded, num, sql, uuidOf } from './db';

export type IncidentStatus = 'investigating' | 'identified' | 'monitoring' | 'resolved';
export type IncidentKind = 'service' | 'pay_run' | 'integrity' | 'personal_data_breach';
export type WindowStatus = 'scheduled' | 'in_progress' | 'overrunning' | 'completed' | 'cancelled';

export interface IncidentRow {
  incidentId: string;
  ref: string;
  kind: IncidentKind;
  providerIncidentId: string | null;
  title: string;
  status: IncidentStatus;
  impact: 'none' | 'minor' | 'major' | 'critical';
  affectedComponents: ServiceComponent[];
  whatItMeans: string;
  workLogCredit: boolean;
  affectsTenantData: boolean;
  affectedLabOrgIds: string[];
  startedAt: Instant;
  resolvedAt: Instant | null;
  lockVersion: number;
}

interface IncidentRaw {
  id: string;
  ref: string;
  kind: IncidentKind;
  provider_incident_id: string | null;
  title: string;
  status: IncidentStatus;
  impact: IncidentRow['impact'];
  affected_components: ServiceComponent[];
  what_it_means: string;
  work_log_credit: boolean;
  affects_tenant_data: boolean;
  affected_lab_org_ids: string[];
  started_at: Date;
  resolved_at: Date | null;
  lock_version: number;
}

function toIncident(r: IncidentRaw): IncidentRow {
  return {
    incidentId: r.id,
    ref: r.ref,
    kind: r.kind,
    providerIncidentId: r.provider_incident_id,
    title: r.title,
    status: r.status,
    impact: r.impact,
    affectedComponents: r.affected_components,
    whatItMeans: r.what_it_means,
    workLogCredit: r.work_log_credit,
    affectsTenantData: r.affects_tenant_data,
    affectedLabOrgIds: r.affected_lab_org_ids,
    startedAt: atReq(r.started_at),
    resolvedAt: at(r.resolved_at),
    lockVersion: r.lock_version,
  };
}

/** Public columns only: `affected_lab_org_ids` is withheld from anon and authenticated by column grant (26 §6.2). */
const PUBLIC_INCIDENT_COLUMNS =
  'id, ref, kind, title, status, impact, affected_components, what_it_means, work_log_credit, affects_tenant_data, started_at, resolved_at';

/**
 * Every column `IncidentRaw` declares, named rather than `select *`.
 *
 * `select *` here was unreadable by any human actor. 26 §6.2 grants anon and authenticated SELECT on fourteen
 * NAMED columns of `platform.incidents` (the migration's own comment: "public columns; affected_lab_org_ids
 * withheld"), which leaves `provider_incident_id`, `affected_lab_org_ids`, `created_by`, `updated_by` and
 * `lock_version` ungranted — and a `select *` touches all of them, so Postgres answers 42501
 * `permission denied for table incidents` before RLS is even consulted. A staff actor's base role IS
 * `authenticated` (`baseRoleFor`, there is no staff database role), so every read below is privileged:
 * call them with `asWriter`'s handle, the retention handle, or a system actor's transaction — never with a
 * command's `ctx.tx` under a human actor. `publicIncidentFacts` is the read for that case.
 */
const ALL_INCIDENT_COLUMNS = `${PUBLIC_INCIDENT_COLUMNS}, provider_incident_id, affected_lab_org_ids, lock_version`;

export async function incidentById(tx: DbTransaction, incidentId: string): Promise<IncidentRow | null> {
  const rows = await sql(tx).unsafe<IncidentRaw[]>(`select ${ALL_INCIDENT_COLUMNS} from platform.incidents where id = $1`, [incidentId]);
  const row = rows[0];
  return row ? toIncident(row) : null;
}

export async function incidentByProviderId(tx: DbTransaction, providerIncidentId: string): Promise<IncidentRow | null> {
  const rows = await sql(tx).unsafe<IncidentRaw[]>(`select ${ALL_INCIDENT_COLUMNS} from platform.incidents where provider_incident_id = $1`, [providerIncidentId]);
  const row = rows[0];
  return row ? toIncident(row) : null;
}

/** The open auto-incident on a component, used by OpenPayRunIncident / ResolvePayRunIncident idempotently. */
export async function openIncidentOfKind(tx: DbTransaction, kind: IncidentKind, component: string): Promise<IncidentRow | null> {
  const rows = await sql(tx).unsafe<IncidentRaw[]>(
    `select ${ALL_INCIDENT_COLUMNS} from platform.incidents
      where kind = $1 and status <> 'resolved' and $2 = any (affected_components)
      order by started_at desc limit 1`,
    [kind, component],
  );
  const row = rows[0];
  return row ? toIncident(row) : null;
}

/**
 * The facts about one incident that ANY actor may read, for a command precondition that runs before its writer
 * scope opens. `AssessPersonalDataBreach` needs `kind` and `ref` to refuse a non-breach incident, and it must
 * refuse BEFORE `recordDecision` writes a Decision Record — so it cannot wait for `asWriter`, and the privileged
 * reads above would fail it with 42501 for the security admin who is the only actor it authorises.
 */
export async function publicIncidentFacts(
  tx: DbTransaction,
  incidentId: string,
): Promise<{ incidentId: string; ref: string; kind: IncidentKind; status: IncidentStatus } | null> {
  const rows = await sql(tx)<{ id: string; ref: string; kind: IncidentKind; status: IncidentStatus }[]>`
    select id, ref, kind, status from platform.incidents where id = ${incidentId}`;
  const row = rows[0];
  return row ? { incidentId: row.id, ref: row.ref, kind: row.kind, status: row.status } : null;
}

export interface PublicIncident extends Omit<IncidentRow, 'providerIncidentId' | 'affectedLabOrgIds' | 'lockVersion'> {
  updates: { status: string; body: string; recordedAt: Instant }[];
}

export async function publicIncidents(
  tx: DbTransaction,
  input: { component: string | null; includeResolved: boolean; limit: number },
): Promise<PublicIncident[]> {
  const rows = await sql(tx).unsafe<Omit<IncidentRaw, 'provider_incident_id' | 'affected_lab_org_ids' | 'lock_version'>[]>(
    `select ${PUBLIC_INCIDENT_COLUMNS} from platform.incidents
      where ($1::text is null or $1::text = any (affected_components))
        and ($2::boolean or status <> 'resolved')
      order by started_at desc limit $3`,
    [input.component, input.includeResolved, input.limit],
  );
  const out: PublicIncident[] = [];
  for (const row of rows) {
    const updates = await sql(tx)<{ status: string; body: string; recorded_at: Date }[]>`
      select status, body, recorded_at from platform.incident_updates where incident_id = ${row.id} order by recorded_at desc limit 20`;
    out.push({
      incidentId: row.id,
      ref: row.ref,
      kind: row.kind,
      title: row.title,
      status: row.status,
      impact: row.impact,
      affectedComponents: row.affected_components,
      whatItMeans: row.what_it_means,
      workLogCredit: row.work_log_credit,
      affectsTenantData: row.affects_tenant_data,
      startedAt: atReq(row.started_at),
      resolvedAt: at(row.resolved_at),
      updates: updates.map((u) => ({ status: u.status, body: u.body, recordedAt: atReq(u.recorded_at) })),
    });
  }
  return out;
}

/** Whether an open incident lists this tenant (26 §4.13 item 3). Needs a role that may read the column. */
export async function openIncidentAffectsTenant(system: DbTransaction, labOrgId: string): Promise<boolean> {
  const rows = await sql(system)<{ n: number }[]>`
    select count(*)::int as n from platform.incidents
     where status <> 'resolved' and affects_tenant_data and ${labOrgId}::uuid = any (affected_lab_org_ids)`;
  return num(rows[0]?.n) > 0;
}

export async function insertIncident(
  writer: DbTransaction,
  input: {
    kind: IncidentKind;
    title: string;
    status: IncidentStatus;
    impact: IncidentRow['impact'];
    affectedComponents: readonly string[];
    whatItMeans: string;
    workLogCredit: boolean;
    affectsTenantData: boolean;
    affectedLabOrgIds: readonly string[];
    startedAt: Instant;
    resolvedAt: Instant | null;
    providerIncidentId: string | null;
  },
): Promise<Result<{ incidentId: string; ref: string }>> {
  const r = await guarded(writer, (s) => s<{ id: string; ref: string }[]>`
    insert into platform.incidents
      (ref, kind, provider_incident_id, title, status, impact, affected_components, what_it_means,
       work_log_credit, affects_tenant_data, affected_lab_org_ids, started_at, resolved_at)
    values (app.new_ref('INC'), ${input.kind}, ${input.providerIncidentId}, ${input.title}, ${input.status},
            ${input.impact}, ${[...input.affectedComponents] as string[]}, ${input.whatItMeans},
            ${input.workLogCredit}, ${input.affectsTenantData}, ${[...input.affectedLabOrgIds] as string[]}::uuid[],
            ${input.startedAt}::timestamptz, ${input.resolvedAt}::timestamptz)
    returning id, ref`);
  if (!r.ok) return r;
  const row = r.value[0];
  if (row === undefined) return fail({ code: 'PLATFORM.CONFLICT', category: 'conflict' });
  return ok({ incidentId: row.id, ref: row.ref });
}

export async function appendIncidentUpdate(
  writer: DbTransaction,
  input: { incidentId: string; status: IncidentStatus; body: string; providerUpdateId: string | null; recordedBy: string | null },
): Promise<Result<{ updateId: string }>> {
  const r = await guarded(writer, (s) => s<{ id: string }[]>`
    insert into platform.incident_updates (incident_id, status, body, provider_update_id, recorded_by)
    values (${input.incidentId}, ${input.status}, ${input.body}, ${input.providerUpdateId}, ${input.recordedBy}::uuid)
    on conflict (provider_update_id) do nothing
    returning id`);
  if (!r.ok) return r;
  const id = r.value[0]?.id;
  return ok({ updateId: id ?? '' });
}

/**
 * `resolvedAt` comes from the command's clock, not the database's.
 *
 * This read `coalesce(resolved_at, now())`, and `now()` is the transaction's database clock while `started_at`
 * was stamped from `ctx.now`. `ck_incidents__resolved_after_start` requires `resolved_at >= started_at`, so any
 * caller whose injected clock is even a second ahead of the database — which the seeder's default `--at` ALWAYS
 * is, being the next whole minute from the wall clock — could not resolve an incident it had just declared:
 * `PLATFORM.VALUE_INVALID` on the check constraint. It also meant the incident duration S-12 publishes was
 * measured on a clock no Decision Record or audit row refers to. Same class as `platform.sweep_clocks` reading
 * `pg_catalog.now()`. `now()` survives only as the fallback for a caller that has no instant to give.
 */
export async function updateIncidentStatus(
  writer: DbTransaction,
  input: { incidentId: string; status: IncidentStatus; impact?: IncidentRow['impact']; resolvedAt?: Instant; lockVersion: number },
): Promise<Result<void>> {
  const r = await guarded(writer, async (s) => {
    const rows = await s<{ id: string }[]>`
      update platform.incidents
         set status = ${input.status},
             impact = coalesce(${input.impact ?? null}, impact),
             resolved_at = case when ${input.status} = 'resolved'
                                then coalesce(resolved_at, ${input.resolvedAt ?? null}::timestamptz, now())
                                else null end
       where id = ${input.incidentId} and lock_version = ${input.lockVersion}
      returning id`;
    if (rows.length === 0) throw Object.assign(new Error('CONFLICT: incident moved'), { code: '40001' });
    return undefined;
  });
  if (!r.ok) return r;
  return ok(undefined);
}

export interface MaintenanceWindowRow {
  windowId: string;
  title: string;
  status: WindowStatus;
  startsAt: Instant;
  endsAt: Instant;
  expectedEndAt: Instant;
  affectedComponents: ServiceComponent[];
  affectedHosts: ('app' | 'labs' | 'ops' | 'api')[];
  announceFrom: Instant;
  deadlineShiftSeconds: number;
  lockVersion: number;
}

interface WindowRaw {
  id: string;
  title: string;
  status: WindowStatus;
  starts_at: Date;
  ends_at: Date;
  expected_end_at: Date;
  affected_components: ServiceComponent[];
  affected_hosts: ('app' | 'labs' | 'ops' | 'api')[];
  announce_from: Date;
  deadline_shift_seconds: number;
  lock_version?: number;
}

function toWindow(r: WindowRaw): MaintenanceWindowRow {
  return {
    windowId: r.id,
    title: r.title,
    status: r.status,
    startsAt: atReq(r.starts_at),
    endsAt: atReq(r.ends_at),
    expectedEndAt: atReq(r.expected_end_at),
    affectedComponents: r.affected_components,
    affectedHosts: r.affected_hosts,
    announceFrom: atReq(r.announce_from),
    deadlineShiftSeconds: r.deadline_shift_seconds,
    lockVersion: r.lock_version ?? 0,
  };
}

const PUBLIC_WINDOW_COLUMNS =
  'id, title, status, starts_at, ends_at, expected_end_at, affected_components, affected_hosts, announce_from, deadline_shift_seconds';

/**
 * The public window columns plus `lock_version`. Same 42501 as `ALL_INCIDENT_COLUMNS` above: 26 §6.2 grants anon
 * and authenticated thirteen named columns of `platform.maintenance_windows`, withholding `cancelled_reason`,
 * `created_by`, `updated_by` and `lock_version`, so `select *` was unreadable by any human actor and every
 * window-lifecycle command (`Extend`, `Cancel`, `Start`, `Complete`) died on its own precondition read.
 * Privileged: call under a writer, retention or system role, never a command's `ctx.tx` under a human actor.
 */
const WINDOW_COLUMNS_WITH_LOCK = `${PUBLIC_WINDOW_COLUMNS}, lock_version`;

export async function windowById(tx: DbTransaction, windowId: string): Promise<MaintenanceWindowRow | null> {
  const rows = await sql(tx).unsafe<WindowRaw[]>(`select ${WINDOW_COLUMNS_WITH_LOCK} from platform.maintenance_windows where id = $1`, [windowId]);
  const row = rows[0];
  return row ? toWindow(row) : null;
}

export async function activeWindows(tx: DbTransaction): Promise<MaintenanceWindowRow[]> {
  const rows = await sql(tx).unsafe<WindowRaw[]>(
    `select ${PUBLIC_WINDOW_COLUMNS} from platform.maintenance_windows
      where status in ('in_progress', 'overrunning') order by starts_at`);
  return rows.map(toWindow);
}

/** Announced but not started: S-08's advance banner reads these from `announce_from` (26 §4.12 item 5). */
export async function upcomingWindows(tx: DbTransaction): Promise<MaintenanceWindowRow[]> {
  const rows = await sql(tx).unsafe<WindowRaw[]>(
    `select ${PUBLIC_WINDOW_COLUMNS} from platform.maintenance_windows
      where status = 'scheduled' and announce_from <= now() and starts_at > now() order by starts_at`);
  return rows.map(toWindow);
}

export async function insertWindow(
  writer: DbTransaction,
  input: {
    title: string;
    startsAt: Instant;
    endsAt: Instant;
    affectedComponents: readonly string[];
    affectedHosts: readonly string[];
    announceFrom: Instant;
    deadlineShiftSeconds: number;
    providerRef: string | null;
  },
): Promise<Result<{ windowId: string }>> {
  const r = await guarded(writer, (s) => s<{ id: string }[]>`
    insert into platform.maintenance_windows
      (provider_ref, title, status, starts_at, ends_at, expected_end_at, affected_components, affected_hosts,
       announce_from, deadline_shift_seconds)
    values (${input.providerRef}, ${input.title}, 'scheduled', ${input.startsAt}::timestamptz, ${input.endsAt}::timestamptz,
            ${input.endsAt}::timestamptz, ${[...input.affectedComponents] as string[]}, ${[...input.affectedHosts] as string[]},
            ${input.announceFrom}::timestamptz, ${input.deadlineShiftSeconds})
    returning id`);
  if (!r.ok) return r;
  const id = r.value[0]?.id;
  if (id === undefined) return fail({ code: 'PLATFORM.CONFLICT', category: 'conflict' });
  return ok({ windowId: id });
}

export async function updateWindow(
  writer: DbTransaction,
  input: { windowId: string; status?: WindowStatus; expectedEndAt?: Instant; endsAt?: Instant; cancelledReason?: string | null; lockVersion: number },
): Promise<Result<void>> {
  const r = await guarded(writer, async (s) => {
    const rows = await s<{ id: string }[]>`
      update platform.maintenance_windows
         set status = coalesce(${input.status ?? null}, status),
             expected_end_at = coalesce(${input.expectedEndAt ?? null}::timestamptz, expected_end_at),
             ends_at = coalesce(${input.endsAt ?? null}::timestamptz, ends_at),
             cancelled_reason = coalesce(${input.cancelledReason ?? null}, cancelled_reason)
       where id = ${input.windowId} and lock_version = ${input.lockVersion}
      returning id`;
    if (rows.length === 0) throw Object.assign(new Error('CONFLICT: window moved'), { code: '40001' });
    return undefined;
  });
  if (!r.ok) return r;
  return ok(undefined);
}

/** Windows due to start, overrun or complete, for `platform.sweep_maintenance` (26 §7). */
export async function windowsToSweep(system: DbTransaction): Promise<{ windowId: string; status: WindowStatus; lockVersion: number; action: 'start' | 'overrun' | 'complete' }[]> {
  const rows = await sql(system)<{ id: string; status: WindowStatus; lock_version: number; action: 'start' | 'overrun' | 'complete' }[]>`
    select id, status, lock_version,
           case when status = 'scheduled' and starts_at <= now() then 'start'
                when status = 'in_progress' and now() > ends_at then 'overrun'
                when status = 'overrunning' and now() > expected_end_at + interval '6 hours' then 'complete'
           end as action
      from platform.maintenance_windows
     where (status = 'scheduled' and starts_at <= now())
        or (status = 'in_progress' and now() > ends_at)
        or (status = 'overrunning' and now() > expected_end_at + interval '6 hours')`;
  return rows
    .filter((r) => r.action !== null)
    .map((r) => ({ windowId: r.id, status: r.status, lockVersion: r.lock_version, action: r.action }));
}

export interface TenantSecurityProfileRow {
  labOrgId: string;
  dataRegion: string;
  storageRegion: string;
  securityContactStaffMemberId: string | null;
  lastSecurityReviewOn: string | null;
  openFindingsCount: number;
  incidentState: 'none' | 'investigating' | 'affected';
  lastContentDeletedOn: string | null;
  lockVersion: number;
}

export async function profileFor(tx: DbTransaction, labOrgId: string): Promise<TenantSecurityProfileRow | null> {
  const rows = await sql(tx)<{ lab_org_id: string; data_region: string; storage_region: string; security_contact_staff_member_id: string | null; last_security_review_on: string | null; open_findings_count: number; incident_state: TenantSecurityProfileRow['incidentState']; last_content_deleted_on: string | null; lock_version: number }[]>`
    select lab_org_id, data_region, storage_region, security_contact_staff_member_id,
           last_security_review_on::text as last_security_review_on, open_findings_count, incident_state,
           last_content_deleted_on::text as last_content_deleted_on, lock_version
      from platform.tenant_security_profiles where lab_org_id = ${labOrgId}`;
  const row = rows[0];
  return row
    ? {
        labOrgId: row.lab_org_id,
        dataRegion: row.data_region,
        storageRegion: row.storage_region,
        securityContactStaffMemberId: row.security_contact_staff_member_id,
        lastSecurityReviewOn: row.last_security_review_on,
        openFindingsCount: row.open_findings_count,
        incidentState: row.incident_state,
        lastContentDeletedOn: row.last_content_deleted_on,
        lockVersion: row.lock_version,
      }
    : null;
}

export async function upsertProfile(
  writer: DbTransaction,
  input: { labOrgId: string; dataRegion: string; storageRegion: string; securityContactStaffMemberId: string | null; lastSecurityReviewOn: string | null },
): Promise<Result<void>> {
  const r = await guarded(writer, (s) => s`
    insert into platform.tenant_security_profiles
      (lab_org_id, data_region, storage_region, security_contact_staff_member_id, last_security_review_on)
    values (${input.labOrgId}, ${input.dataRegion}, ${input.storageRegion}, ${uuidOf(input.securityContactStaffMemberId)}::uuid,
            ${input.lastSecurityReviewOn}::date)
    on conflict (lab_org_id) do update
      set data_region = excluded.data_region,
          storage_region = excluded.storage_region,
          security_contact_staff_member_id = excluded.security_contact_staff_member_id,
          last_security_review_on = excluded.last_security_review_on`);
  if (!r.ok) return r;
  return ok(undefined);
}

/**
 * RefreshTenantSecurityProfile (26 §4.13 item 2): recompute only the projected columns. Tiers, attestations and
 * SSO stay owned by 13, 23 and 10; nothing reads them from here.
 */
export async function refreshProfileProjection(system: DbTransaction, labOrgId: string): Promise<Result<void>> {
  const r = await guarded(system, (s) => s`
    update platform.tenant_security_profiles p
       set open_findings_count = (
             select count(*)::int from platform.security_findings f
              where f.status in ('open', 'mitigated')
                and (f.affected_scope = 'all_tenants' or p.lab_org_id = any (f.affected_lab_org_ids))),
           incident_state = (
             select case
               when exists (select 1 from platform.incidents i
                             where i.status <> 'resolved' and i.affects_tenant_data
                               and p.lab_org_id = any (i.affected_lab_org_ids)) then 'affected'
               when exists (select 1 from platform.incidents i
                             where i.status in ('investigating', 'identified') and i.affects_tenant_data) then 'investigating'
               else 'none' end),
           last_content_deleted_on = (
             select max(r.recorded_at)::date from platform.deletion_receipts r
              where r.lab_org_id = p.lab_org_id and r.status = 'executed')
     where p.lab_org_id = ${labOrgId}`);
  if (!r.ok) return r;
  return ok(undefined);
}

export async function allProfileLabOrgIds(system: DbTransaction): Promise<string[]> {
  const rows = await sql(system)<{ lab_org_id: string }[]>`select lab_org_id from platform.tenant_security_profiles`;
  return rows.map((r) => r.lab_org_id);
}

export async function listAssessments(tx: DbTransaction): Promise<{ assessmentId: string; kind: string; performedOn: string; performedBy: string; status: 'planned' | 'completed' }[]> {
  const rows = await sql(tx)<{ id: string; kind: string; performed_on: string; performed_by: string; status: 'planned' | 'completed' }[]>`
    select id, kind, performed_on::text as performed_on, performed_by, status
      from platform.security_assessments order by performed_on desc limit 50`;
  return rows.map((r) => ({ assessmentId: r.id, kind: r.kind, performedOn: r.performed_on, performedBy: r.performed_by, status: r.status }));
}

export async function insertAssessment(
  writer: DbTransaction,
  input: { kind: string; performedOn: string; performedBy: string; scope: string; summaryFileId: string | null; status: 'planned' | 'completed' },
): Promise<Result<{ assessmentId: string }>> {
  const r = await guarded(writer, (s) => s<{ id: string }[]>`
    insert into platform.security_assessments (kind, performed_on, performed_by, scope, summary_file_id, status)
    values (${input.kind}, ${input.performedOn}::date, ${input.performedBy}, ${input.scope}, ${input.summaryFileId}::uuid, ${input.status})
    returning id`);
  if (!r.ok) return r;
  const id = r.value[0]?.id;
  if (id === undefined) return fail({ code: 'PLATFORM.CONFLICT', category: 'conflict' });
  return ok({ assessmentId: id });
}

export async function insertFinding(
  writer: DbTransaction,
  input: {
    assessmentId: string | null;
    source: string;
    severity: string;
    title: string;
    affectedScope: string;
    affectedLabOrgIds: readonly string[];
    discoveredOn: string;
    dueOn: string;
  },
): Promise<Result<{ findingId: string }>> {
  const r = await guarded(writer, (s) => s<{ id: string }[]>`
    insert into platform.security_findings
      (assessment_id, source, severity, title, status, affected_scope, affected_lab_org_ids, discovered_on, due_on)
    values (${input.assessmentId}::uuid, ${input.source}, ${input.severity}, ${input.title}, 'open',
            ${input.affectedScope}, ${[...input.affectedLabOrgIds] as string[]}::uuid[], ${input.discoveredOn}::date, ${input.dueOn}::date)
    returning id`);
  if (!r.ok) return r;
  const id = r.value[0]?.id;
  if (id === undefined) return fail({ code: 'PLATFORM.CONFLICT', category: 'conflict' });
  return ok({ findingId: id });
}

export async function findingById(tx: DbTransaction, findingId: string): Promise<{ findingId: string; severity: string; status: string; lockVersion: number } | null> {
  const rows = await sql(tx)<{ id: string; severity: string; status: string; lock_version: number }[]>`
    select id, severity, status, lock_version from platform.security_findings where id = ${findingId}`;
  const row = rows[0];
  return row ? { findingId: row.id, severity: row.severity, status: row.status, lockVersion: row.lock_version } : null;
}

export async function updateFinding(
  writer: DbTransaction,
  input: { findingId: string; status: string; resolvedOn: string | null; acceptedDecisionRecordId: string | null; lockVersion: number },
): Promise<Result<void>> {
  const r = await guarded(writer, async (s) => {
    const rows = await s<{ id: string }[]>`
      update platform.security_findings
         set status = ${input.status},
             resolved_on = ${input.resolvedOn}::date,
             accepted_decision_record_id = coalesce(${uuidOf(input.acceptedDecisionRecordId)}::uuid, accepted_decision_record_id)
       where id = ${input.findingId} and lock_version = ${input.lockVersion}
      returning id`;
    if (rows.length === 0) throw Object.assign(new Error('CONFLICT: finding moved'), { code: '40001' });
    return undefined;
  });
  if (!r.ok) return r;
  return ok(undefined);
}

export async function insertBreachAssessment(
  writer: DbTransaction,
  input: {
    incidentId: string;
    supersedesAssessmentId: string | null;
    detectedAt: Instant;
    riskLevel: string;
    regimes: readonly string[];
    categoriesAffected: readonly string[];
    affectedPractitionerCount: number;
    affectedLabOrgIds: readonly string[];
    notifyAuthority: boolean;
    notifySubjects: boolean;
    rationaleCode: string;
    decisionRecordId: string;
    assessedByStaffMemberId: string;
    approvedByStaffMemberId: string;
  },
): Promise<Result<{ assessmentId: string }>> {
  const r = await guarded(writer, (s) => s<{ id: string }[]>`
    insert into platform.breach_assessments
      (incident_id, supersedes_assessment_id, detected_at, risk_level, regimes, categories_affected,
       affected_practitioner_count, affected_lab_org_ids, notify_authority, notify_subjects, rationale_code,
       decision_record_id, assessed_by_staff_member_id, approved_by_staff_member_id)
    values (${input.incidentId}, ${input.supersedesAssessmentId}::uuid, ${input.detectedAt}::timestamptz,
            ${input.riskLevel}, ${[...input.regimes] as string[]}, ${[...input.categoriesAffected] as string[]},
            ${input.affectedPractitionerCount}, ${[...input.affectedLabOrgIds] as string[]}::uuid[],
            ${input.notifyAuthority}, ${input.notifySubjects}, ${input.rationaleCode},
            ${uuidOf(input.decisionRecordId)}::uuid, ${uuidOf(input.assessedByStaffMemberId)}::uuid, ${uuidOf(input.approvedByStaffMemberId)}::uuid)
    returning id`);
  if (!r.ok) return r;
  const id = r.value[0]?.id;
  if (id === undefined) return fail({ code: 'PLATFORM.CONFLICT', category: 'conflict' });
  return ok({ assessmentId: id });
}

export async function listSigningKeys(tx: DbTransaction, purpose: string | null): Promise<{ keyRef: string; purpose: string; publicKey: string; fingerprintSha256: string | null; status: 'active' | 'retired' | 'compromised'; activatedAt: Instant | null; retiredAt: Instant | null }[]> {
  const rows = await sql(tx).unsafe<{ key_ref: string; purpose: string; public_key: string; fingerprint_sha256: string | null; status: 'active' | 'retired' | 'compromised'; activated_at: Date | null; retired_at: Date | null }[]>(
    `select key_ref, purpose, public_key, fingerprint_sha256, status, activated_at, retired_at
       from platform.signing_keys where ($1::text is null or purpose = $1::text)
      order by purpose, activated_at desc nulls last`,
    [purpose],
  );
  return rows.map((r) => ({
    keyRef: r.key_ref,
    purpose: r.purpose,
    publicKey: r.public_key,
    fingerprintSha256: r.fingerprint_sha256,
    status: r.status,
    activatedAt: at(r.activated_at),
    retiredAt: at(r.retired_at),
  }));
}
