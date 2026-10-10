/** SQL for leads and lab orgs (13 §2.2 `labs.leads`, `labs.lab_orgs`; §3.1, §3.2). */
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { LeadStatus, OrgStatus } from '../domain/enums';
import { iso, isoReq, sqlOf } from './sql';

export interface LeadRow {
  readonly id: string;
  readonly ref: string;
  readonly workEmail: string;
  readonly emailDomain: string;
  readonly fullName: string;
  readonly roleTitle: string | null;
  readonly organisationName: string;
  readonly organisationType: string;
  readonly needs: string[];
  readonly fieldIds: string[];
  readonly timeline: string | null;
  readonly securityNeed: string | null;
  readonly notes: string | null;
  readonly status: LeadStatus;
  readonly disqualifiedReason: string | null;
  readonly ownerStaffUserId: string | null;
  readonly bookingRef: string | null;
  readonly slaClockId: string | null;
  readonly convertedLabOrgId: string | null;
  readonly submittedAt: Instant;
  readonly lockVersion: number;
}

const LEAD_COLUMNS = `id, ref, work_email, email_domain, full_name, role_title, organisation_name, organisation_type, needs, field_ids::text[] as field_ids,
  timeline, security_need, notes, status, disqualified_reason, owner_staff_user_id, booking_ref, sla_clock_id, converted_lab_org_id, submitted_at, lock_version`;

interface LeadDb {
  id: string; ref: string; work_email: string; email_domain: string; full_name: string; role_title: string | null; organisation_name: string;
  organisation_type: string; needs: string[]; field_ids: string[]; timeline: string | null; security_need: string | null; notes: string | null;
  status: LeadStatus; disqualified_reason: string | null; owner_staff_user_id: string | null; booking_ref: string | null; sla_clock_id: string | null;
  converted_lab_org_id: string | null; submitted_at: Date; lock_version: number;
}

function toLead(r: LeadDb): LeadRow {
  return {
    id: r.id, ref: r.ref, workEmail: r.work_email, emailDomain: r.email_domain, fullName: r.full_name, roleTitle: r.role_title,
    organisationName: r.organisation_name, organisationType: r.organisation_type, needs: r.needs, fieldIds: r.field_ids, timeline: r.timeline,
    securityNeed: r.security_need, notes: r.notes, status: r.status, disqualifiedReason: r.disqualified_reason, ownerStaffUserId: r.owner_staff_user_id,
    bookingRef: r.booking_ref, slaClockId: r.sla_clock_id, convertedLabOrgId: r.converted_lab_org_id, submittedAt: isoReq(r.submitted_at), lockVersion: r.lock_version,
  };
}

/** The open lead for an address (dedupe, `uq_leads__open_email`), read as writer_labs. */
export async function findOpenLeadByEmail(tx: DbTransaction, email: string): Promise<LeadRow | null> {
  const rows = await sqlOf(tx).unsafe<LeadDb[]>(`select ${LEAD_COLUMNS} from labs.leads where lower(work_email) = lower($1) and status in ('new','contacted','qualified') limit 1`, [email]);
  return rows[0] ? toLead(rows[0]) : null;
}

/** Submissions from one address in the trailing window (the exact per-email counter of 13 §4.1 item 2). */
export async function countLeadsFromEmailSince(tx: DbTransaction, email: string, since: Instant): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select count(*)::int as n from labs.leads where lower(work_email) = lower(${email}) and submitted_at >= ${since}`;
  return rows[0]?.n ?? 0;
}

export async function insertLead(
  tx: DbTransaction,
  l: {
    workEmail: string; emailDomain: string; fullName: string; roleTitle: string | null; organisationName: string; organisationType: string;
    needs: readonly string[]; fieldIds: readonly string[]; timeline: string | null; securityNeed: string | null; notes: string | null;
    prefill: Record<string, unknown>; consentVersionId: string; status: 'new' | 'duplicate'; duplicateOfLeadId: string | null; submittedAt: Instant;
  },
): Promise<{ id: string; ref: string }> {
  const sql = sqlOf(tx);
  const rows = await sql<{ id: string; ref: string }[]>`
    insert into labs.leads (work_email, email_domain, full_name, role_title, organisation_name, organisation_type, needs, field_ids, timeline,
                            security_need, notes, prefill, consent_version_id, status, duplicate_of_lead_id, submitted_at)
    values (${l.workEmail}, ${l.emailDomain}, ${l.fullName}, ${l.roleTitle}, ${l.organisationName}, ${l.organisationType}, ${l.needs as string[]}::text[],
            ${l.fieldIds as string[]}::uuid[], ${l.timeline}, ${l.securityNeed}, ${l.notes}, ${sql.json(l.prefill as never)}, ${l.consentVersionId},
            ${l.status}, ${l.duplicateOfLeadId}, ${l.submittedAt})
    returning id, ref`;
  return rows[0] as { id: string; ref: string };
}

export async function setLeadClock(tx: DbTransaction, leadId: string, clockId: string): Promise<void> {
  await sqlOf(tx)`update labs.leads set sla_clock_id = ${clockId} where id = ${leadId}`;
}

export async function getLead(tx: DbTransaction, leadId: string): Promise<LeadRow | null> {
  const rows = await sqlOf(tx).unsafe<LeadDb[]>(`select ${LEAD_COLUMNS} from labs.leads where id = $1`, [leadId]);
  return rows[0] ? toLead(rows[0]) : null;
}

export async function getLeadByRef(tx: DbTransaction, ref: string): Promise<LeadRow | null> {
  const rows = await sqlOf(tx).unsafe<LeadDb[]>(`select ${LEAD_COLUMNS} from labs.leads where ref = $1`, [ref]);
  return rows[0] ? toLead(rows[0]) : null;
}

/** Conditional status move (00 §8.5): `where status = any(expected)`; returns false when the row was not in an expected state. */
export async function moveLead(
  tx: DbTransaction,
  leadId: string,
  expected: readonly LeadStatus[],
  set: { status: LeadStatus; disqualifiedReason?: string | null; ownerStaffUserId?: string | null; convertedLabOrgId?: string | null },
): Promise<boolean> {
  const rows = await sqlOf(tx)`
    update labs.leads
       set status = ${set.status},
           disqualified_reason = coalesce(${set.disqualifiedReason ?? null}, disqualified_reason),
           owner_staff_user_id = coalesce(${set.ownerStaffUserId ?? null}::uuid, owner_staff_user_id),
           converted_lab_org_id = coalesce(${set.convertedLabOrgId ?? null}::uuid, converted_lab_org_id)
     where id = ${leadId} and status = any(${expected as string[]}::text[])
    returning id`;
  return rows.length === 1;
}

export async function setLeadBooking(tx: DbTransaction, leadId: string, bookingRef: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.leads set booking_ref = ${bookingRef}
     where id = ${leadId} and status not in ('converted','disqualified') and (booking_ref is null or booking_ref <> ${bookingRef}) returning id`;
  return rows.length === 1;
}

export interface LeadListRow {
  readonly id: string;
  readonly ref: string;
  readonly organisationName: string;
  readonly organisationType: string;
  readonly emailDomain: string;
  readonly needs: string[];
  readonly status: LeadStatus;
  readonly submittedAt: Instant;
  readonly bookingRef: string | null;
  readonly clockDueAt: Instant | null;
  readonly clockStatus: string | null;
}

/** A-06 "Leads" view (RLS: staff `leads:read`). Contact details are read only on the lead detail. */
export async function listLeads(tx: DbTransaction, statuses: readonly string[], limit: number): Promise<LeadListRow[]> {
  const rows = await sqlOf(tx)<
    { id: string; ref: string; organisation_name: string; organisation_type: string; email_domain: string; needs: string[]; status: LeadStatus; submitted_at: Date; booking_ref: string | null; due_at: Date | null; clock_status: string | null }[]
  >`
    select l.id, l.ref, l.organisation_name, l.organisation_type, l.email_domain, l.needs, l.status, l.submitted_at, l.booking_ref,
           c.due_at, c.status as clock_status
      from labs.leads l
      left join platform.sla_clocks c on c.id = l.sla_clock_id
     where l.status = any(${statuses as string[]}::text[])
     order by l.submitted_at desc
     limit ${limit}`;
  return rows.map((r) => ({
    id: r.id, ref: r.ref, organisationName: r.organisation_name, organisationType: r.organisation_type, emailDomain: r.email_domain, needs: r.needs,
    status: r.status, submittedAt: isoReq(r.submitted_at), bookingRef: r.booking_ref, clockDueAt: iso(r.due_at), clockStatus: r.clock_status,
  }));
}

// ---------------------------------------------------------------------------------------------------------------
// lab orgs
// ---------------------------------------------------------------------------------------------------------------
export interface LabOrgRow {
  readonly id: string;
  readonly name: string;
  readonly legalName: string | null;
  readonly publicDisplayName: string | null;
  readonly sectorLabel: string;
  readonly sectorRegion: string | null;
  readonly clientNameDisclosure: 'withheld' | 'after_contract' | 'permitted';
  readonly disclosurePermissionFileId: string | null;
  readonly defaultSecurityTier: string;
  readonly dataRegion: string;
  readonly status: OrgStatus;
  readonly sourceLeadId: string | null;
  readonly lockVersion: number;
  readonly createdAt: Instant;
}

interface OrgDb {
  id: string; name: string; legal_name: string | null; public_display_name: string | null; sector_label: string; sector_region: string | null;
  client_name_disclosure: LabOrgRow['clientNameDisclosure']; disclosure_permission_file_id: string | null; default_security_tier: string; data_region: string;
  status: OrgStatus; source_lead_id: string | null; lock_version: number; created_at: Date;
}

function toOrg(r: OrgDb): LabOrgRow {
  return {
    id: r.id, name: r.name, legalName: r.legal_name, publicDisplayName: r.public_display_name, sectorLabel: r.sector_label, sectorRegion: r.sector_region,
    clientNameDisclosure: r.client_name_disclosure, disclosurePermissionFileId: r.disclosure_permission_file_id, defaultSecurityTier: r.default_security_tier,
    dataRegion: r.data_region, status: r.status, sourceLeadId: r.source_lead_id, lockVersion: r.lock_version, createdAt: isoReq(r.created_at),
  };
}

export async function getLabOrg(tx: DbTransaction, labOrgId: string): Promise<LabOrgRow | null> {
  const rows = await sqlOf(tx)<OrgDb[]>`select * from labs.lab_orgs where id = ${labOrgId}`;
  return rows[0] ? toOrg(rows[0]) : null;
}

/** Tenants whose source lead had the same email domain (13 §5.1.1 ConvertLead: TENANT_DOMAIN_EXISTS). */
export async function activeOrgsForDomain(tx: DbTransaction, domain: string): Promise<string[]> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    select o.id from labs.lab_orgs o join labs.leads l on l.id = o.source_lead_id
     where l.email_domain = ${domain} and o.status <> 'closed'`;
  return rows.map((r) => r.id);
}

export async function insertLabOrg(
  tx: DbTransaction,
  o: { name: string; sectorLabel: string; sectorRegion: string | null; dataRegion: string; defaultSecurityTier: string; sourceLeadId: string | null },
): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    insert into labs.lab_orgs (name, sector_label, sector_region, data_region, default_security_tier, source_lead_id)
    values (${o.name}, ${o.sectorLabel}, ${o.sectorRegion}, ${o.dataRegion}, ${o.defaultSecurityTier}, ${o.sourceLeadId})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function updateLabOrg(
  tx: DbTransaction,
  labOrgId: string,
  lockVersion: number,
  set: { sectorLabel: string; sectorRegion: string | null; clientNameDisclosure: string; disclosurePermissionFileId: string | null; publicDisplayName: string | null; legalName: string | null },
): Promise<boolean> {
  const rows = await sqlOf(tx)`
    update labs.lab_orgs
       set sector_label = ${set.sectorLabel}, sector_region = ${set.sectorRegion}, client_name_disclosure = ${set.clientNameDisclosure},
           disclosure_permission_file_id = ${set.disclosurePermissionFileId}, public_display_name = ${set.publicDisplayName},
           legal_name = ${set.legalName}, lock_version = lock_version + 1
     where id = ${labOrgId} and lock_version = ${lockVersion}
    returning id`;
  return rows.length === 1;
}

export async function moveLabOrg(tx: DbTransaction, labOrgId: string, expected: readonly OrgStatus[], to: OrgStatus): Promise<boolean> {
  const rows = await sqlOf(tx)`
    update labs.lab_orgs set status = ${to}, closed_at = case when ${to} = 'closed' then now() else closed_at end
     where id = ${labOrgId} and status = any(${expected as string[]}::text[]) returning id`;
  return rows.length === 1;
}

/** Projects not yet `complete` or archived (CloseLabOrg guard). */
export async function countOpenProjects(tx: DbTransaction, labOrgId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`
    select count(*)::int as n from labs.projects where lab_org_id = ${labOrgId} and phase <> 'complete' and archived_at is null`;
  return rows[0]?.n ?? 0;
}

/**
 * GetLabOrgSetup (system): the org's own name, the conversion contact, data region and default tier for 10's
 * first-admin invite. The name is the tenant's `name`; `legal_name` is nullable and belongs on a contract, so the
 * invitation has something to print either way.
 */
export async function labOrgSetup(tx: DbTransaction, labOrgId: string): Promise<{ labOrgId: string; orgName: string; legalName: string | null; dataRegion: string; defaultSecurityTier: string; contactEmail: string | null; contactName: string | null; status: OrgStatus } | null> {
  const rows = await sqlOf(tx)<{ id: string; name: string; legal_name: string | null; data_region: string; default_security_tier: string; work_email: string | null; full_name: string | null; status: OrgStatus }[]>`
    select o.id, o.name, o.legal_name, o.data_region, o.default_security_tier, l.work_email, l.full_name, o.status
      from labs.lab_orgs o left join labs.leads l on l.id = o.source_lead_id
     where o.id = ${labOrgId}`;
  const r = rows[0];
  return r ? { labOrgId: r.id, orgName: r.name, legalName: r.legal_name, dataRegion: r.data_region, defaultSecurityTier: r.default_security_tier, contactEmail: r.work_email, contactName: r.full_name, status: r.status } : null;
}
