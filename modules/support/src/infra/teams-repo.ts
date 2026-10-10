/** SQL for lab account teams (24 §2.2, §3.5) and the Practitioner Advocate ledger (§2.2, §4.8). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import { iso } from './db';

export interface TeamRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly status: 'active' | 'archived';
  readonly sharedChannelKind: 'none' | 'slack' | 'teams';
  readonly sharedChannelLabel: string | null;
}

export async function teamOf(tx: DbTransaction, labOrgId: string): Promise<TeamRow | null> {
  const rows = await sqlOf(tx)<TeamRow[]>`select id, lab_org_id as "labOrgId", status, shared_channel_kind as "sharedChannelKind", shared_channel_label as "sharedChannelLabel" from support.account_teams where lab_org_id = ${labOrgId}`;
  return rows[0] ?? null;
}

export async function insertTeam(w: DbTransaction, labOrgId: string): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`insert into support.account_teams (lab_org_id, status) values (${labOrgId}, 'active') returning id`;
  return (rows[0] as { id: string }).id;
}

export async function setTeam(w: DbTransaction, id: string, patch: { status?: 'archived'; sharedChannelKind?: string; sharedChannelLabel?: string | null; acknowledgedBy?: string | null }): Promise<void> {
  await sqlOf(w)`update support.account_teams set
    status = coalesce(${patch.status ?? null}, status),
    shared_channel_kind = coalesce(${patch.sharedChannelKind ?? null}, shared_channel_kind),
    shared_channel_label = case when ${patch.sharedChannelKind ?? null}::text is null then shared_channel_label else ${patch.sharedChannelLabel ?? null} end,
    shared_channel_acknowledged_by = case when ${patch.sharedChannelKind ?? null}::text is null then shared_channel_acknowledged_by when ${patch.sharedChannelKind ?? null} = 'none' then null else ${patch.acknowledgedBy ?? null}::uuid end,
    shared_channel_acknowledged_at = case when ${patch.sharedChannelKind ?? null}::text is null then shared_channel_acknowledged_at when ${patch.sharedChannelKind ?? null} = 'none' then null else now() end,
    lock_version = lock_version + 1 where id = ${id}`;
}

export interface MemberRow {
  readonly id: string;
  readonly accountTeamId: string;
  readonly labOrgId: string;
  readonly slot: 'delivery_lead' | 'research_liaison' | 'security_contact' | 'account_executive';
  readonly projectId: string | null;
  readonly memberKind: 'staff' | 'practitioner';
  readonly staffMemberId: string | null;
  readonly practitionerId: string | null;
  readonly labDisplayMode: 'name' | 'role_and_pseudonym';
  readonly isDeputy: boolean;
  readonly deputyForMemberId: string | null;
  readonly workingDays: number[];
  readonly hoursStart: string;
  readonly hoursEnd: string;
  readonly timeZone: string;
  readonly preferredChannel: 'in_app' | 'email' | 'shared_channel';
  readonly bookingUrl: string | null;
  readonly awayFromOn: string | null;
  readonly awayUntilOn: string | null;
  readonly status: 'active' | 'ended';
}

export async function membersOf(tx: DbTransaction, labOrgId: string, activeOnly = true): Promise<MemberRow[]> {
  return sqlOf(tx)<MemberRow[]>`
    select id, account_team_id as "accountTeamId", lab_org_id as "labOrgId", slot, project_id as "projectId", member_kind as "memberKind",
           staff_member_id as "staffMemberId", practitioner_id as "practitionerId", lab_display_mode as "labDisplayMode", is_deputy as "isDeputy",
           deputy_for_member_id as "deputyForMemberId", working_days as "workingDays", to_char(hours_start, 'HH24:MI') as "hoursStart",
           to_char(hours_end, 'HH24:MI') as "hoursEnd", time_zone as "timeZone", preferred_channel as "preferredChannel", booking_url as "bookingUrl",
           to_char(away_from_on, 'YYYY-MM-DD') as "awayFromOn", to_char(away_until_on, 'YYYY-MM-DD') as "awayUntilOn", status
      from support.account_team_members where lab_org_id = ${labOrgId} and (not ${activeOnly} or status = 'active') order by slot, is_deputy, created_at`;
}

export async function memberById(tx: DbTransaction, id: string): Promise<MemberRow | null> {
  const rows = await sqlOf(tx)<{ labOrgId: string }[]>`select lab_org_id as "labOrgId" from support.account_team_members where id = ${id}`;
  if (!rows[0]) return null;
  return (await membersOf(tx, rows[0].labOrgId, false)).find((m) => m.id === id) ?? null;
}

export async function insertMember(w: DbTransaction, m: Omit<MemberRow, 'id' | 'status' | 'awayFromOn' | 'awayUntilOn'> & { namedToClientConsentId: string | null }): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`
    insert into support.account_team_members (account_team_id, lab_org_id, slot, project_id, member_kind, staff_member_id, practitioner_id, lab_display_mode,
      named_to_client_consent_id, is_deputy, deputy_for_member_id, working_days, hours_start, hours_end, time_zone, preferred_channel, booking_url, status)
    values (${m.accountTeamId}, ${m.labOrgId}, ${m.slot}, ${m.projectId}, ${m.memberKind}, ${m.staffMemberId}, ${m.practitionerId}, ${m.labDisplayMode},
      ${m.namedToClientConsentId}, ${m.isDeputy}, ${m.deputyForMemberId}, ${m.workingDays}, ${m.hoursStart}::time, ${m.hoursEnd}::time, ${m.timeZone},
      ${m.preferredChannel}, ${m.bookingUrl}, 'active') returning id`;
  return (rows[0] as { id: string }).id;
}

export async function endMember(w: DbTransaction, id: string): Promise<boolean> {
  const r = await sqlOf(w)`update support.account_team_members set status = 'ended', lock_version = lock_version + 1 where id = ${id} and status = 'active'`;
  return r.count === 1;
}

export async function updateMember(w: DbTransaction, id: string, patch: { awayFromOn?: string | null; awayUntilOn?: string | null; workingDays?: number[] | undefined; hoursStart?: string | undefined; hoursEnd?: string | undefined; timeZone?: string | undefined; preferredChannel?: string | undefined; bookingUrl?: string | null | undefined }): Promise<boolean> {
  const sql = sqlOf(w);
  const r = await sql`update support.account_team_members set
      away_from_on = case when ${'awayFromOn' in patch} then ${patch.awayFromOn ?? null}::date else away_from_on end,
      away_until_on = case when ${'awayUntilOn' in patch} then ${patch.awayUntilOn ?? null}::date else away_until_on end,
      working_days = coalesce(${patch.workingDays ?? null}::smallint[], working_days),
      hours_start = coalesce(${patch.hoursStart ?? null}::time, hours_start), hours_end = coalesce(${patch.hoursEnd ?? null}::time, hours_end),
      time_zone = coalesce(${patch.timeZone ?? null}, time_zone), preferred_channel = coalesce(${patch.preferredChannel ?? null}, preferred_channel),
      booking_url = case when ${'bookingUrl' in patch} then ${patch.bookingUrl ?? null} else booking_url end,
      lock_version = lock_version + 1
    where id = ${id} and status = 'active'`;
  return r.count === 1;
}

export async function insertAdvocateRow(w: DbTransaction, a: { scopeKind: 'practitioner' | 'field' | 'default'; practitionerId: string | null; fieldId: string | null; advocateStaffMemberId: string; action: 'assign' | 'end'; reasonCode: string; effectiveAt: string; recordedBy: string | null }): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`
    insert into support.advocate_assignments (scope_kind, practitioner_id, field_id, advocate_staff_member_id, action, reason_code, effective_at, recorded_by)
    values (${a.scopeKind}, ${a.practitionerId}, ${a.fieldId}, ${a.advocateStaffMemberId}, ${a.action}, ${a.reasonCode}, ${a.effectiveAt}, ${a.recordedBy}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function currentAdvocate(tx: DbTransaction, scopeKey: string): Promise<{ advocateStaffMemberId: string; sinceAt: string } | null> {
  const rows = await sqlOf(tx)<{ a: string; s: Date }[]>`select advocate_staff_member_id as a, since_at as s from support.advocate_current where scope_key = ${scopeKey}`;
  return rows[0] ? { advocateStaffMemberId: rows[0].a, sinceAt: iso(rows[0].s) as string } : null;
}

/** The advocate for a practitioner: practitioner scope, else the default rule (field rules need 11's field; v1). */
export async function advocateFor(tx: DbTransaction, practitionerId: string): Promise<{ advocateStaffMemberId: string; sinceAt: string; scope: 'practitioner' | 'default' } | null> {
  const own = await currentAdvocate(tx, `p:${practitionerId}`);
  if (own) return { ...own, scope: 'practitioner' };
  const def = await currentAdvocate(tx, 'default');
  return def ? { ...def, scope: 'default' } : null;
}

export async function practitionerScopesOf(tx: DbTransaction, advocateStaffMemberId: string): Promise<string[]> {
  const rows = await sqlOf(tx)<{ p: string }[]>`select practitioner_id as p from support.advocate_current where scope_kind = 'practitioner' and advocate_staff_member_id = ${advocateStaffMemberId}`;
  return rows.map((r) => r.p);
}
