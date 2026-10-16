/**
 * Fixtures for Standing's real-Postgres tests, inside the rolled-back test transaction (as the migration owner):
 * users with live session contexts, practitioners, staff with grants, the published taxonomy with restriction
 * scopes, the SLA-APPEAL definition, and fakes for the other modules' queries Standing calls. Canary values only
 * (33 §3.5): no real personal data.
 */
import { defineQuery, ok, type ActorContext, type StaffRole } from '@pantheons/kernel';
import { RenderPractitionerNotice } from '@pantheons/contracts/comms';
import { GetReportingLine, ListDeclaredConflicts } from '../../src/queries/upstream';
import { registerTestQuery, setTestParameter, type Harness } from './harness';

async function makeUser(h: Harness, host: 'app' | 'ops', kind: 'practitioner' | 'staff'): Promise<{ userId: string; sessionId: string }> {
  const userId = crypto.randomUUID();
  const sessionId = crypto.randomUUID();
  const tag = userId.slice(0, 8);
  await h.admin(`insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
                 values ($1::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, now(), now(), now())`, [userId, `canary-${tag}@example.test`]);
  await h.admin(`insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held) values ($1::uuid, $2, now(), now(), array[$3])`, [userId, host, kind]);
  await h.admin(`insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
                 values ($1::uuid, $2::uuid, $3, $4, 'email_code', $5, now(), now() + interval '12 hours', now() + interval '30 days')`, [sessionId, userId, kind, host, kind === 'staff' ? 'aal2' : 'aal1']);
  return { userId, sessionId };
}

export async function makePractitioner(h: Harness): Promise<ActorContext & { practitionerId: string; userId: string }> {
  const u = await makeUser(h, 'app', 'practitioner');
  const rows = await h.admin<{ id: string }>(`insert into profile.practitioners (user_id, professional_name) values ($1::uuid, $2) returning id`, [u.userId, `CANARY-NAME-${u.userId.slice(0, 4).toUpperCase()}`]);
  const practitionerId = (rows[0] as { id: string }).id;
  return { kind: 'practitioner', userId: u.userId, practitionerId, sessionId: u.sessionId, aal: 'aal1', correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' };
}

export async function makeStaff(h: Harness, roles: readonly StaffRole[], fieldScope: readonly string[] | null = null): Promise<ActorContext & { userId: string }> {
  const u = await makeUser(h, 'ops', 'staff');
  const sm = await h.admin<{ id: string }>(`insert into iam.staff_members (user_id, display_name, team, status, started_on) values ($1::uuid, $2, 'security', 'active', current_date) returning id`, [u.userId, `CANARY-STAFF-${u.userId.slice(0, 4).toUpperCase()}`]);
  for (const role of roles) {
    await h.admin(`insert into iam.access_grants (staff_member_id, role_id, client_scope, client_lab_org_ids, field_scope, field_ids, starts_at, expires_at, decision_record_id, recorded_by)
                   select $1::uuid, r.id, 'all', '{}', $3, $4::uuid[], now() - interval '1 minute', now() + interval '30 days', gen_random_uuid(), $2::uuid from iam.roles r where r.code = $5`,
      [(sm[0] as { id: string }).id, u.userId, fieldScope ? 'listed' : 'all', fieldScope ?? [], role]);
  }
  return { kind: 'staff', userId: u.userId, staffRoles: roles, sessionId: u.sessionId, aal: 'aal2', correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' };
}

/** Publishes taxonomy v1 with the restriction scopes and in-flight policies Legal and T&S would set (test values). */
export async function publishTaxonomy(h: Harness): Promise<void> {
  await h.admin(`update standing.reason_codes c set allowed_scopes = '{engagement,new_briefs,referee,account}', in_flight_policy = 'finish_and_pay'
                   from standing.reason_code_versions v where v.id = c.reason_code_version_id and v.version_no = 1 and v.status = 'draft' and c.family = 'RESTRICT'`);
  await h.admin(`update standing.reason_code_versions set status = 'published', effective_from = now() - interval '1 minute' where version_no = 1 and status = 'draft'`);
}

/**
 * An ACTIVE `SLA-APPEAL` definition for the test (`platform.start_clock` takes only
 * `status = 'active'`, 26 §…; 35 R-136).
 *
 * 26's clock catalogue (`20261010400000_platform_calendar_readers_and_clock_catalogue.sql`) now seeds
 * `SLA-APPEAL` v1 as **`draft`** — every C-linked clock stays draft until A-27 signs its commitment parameter
 * off — so the blind `insert … on conflict (clock_code, version_no) do nothing` this used to do became a
 * silent no-op from the moment that seed landed, and `start_clock` then raised
 * `PLATFORM.DEFINITION_MISSING: SLA-APPEAL` inside every appeal command. It supersedes the active definition
 * if there is one (`sla_definitions__immutable_after_active` allows `active -> superseded` and nothing else)
 * and takes the next free `version_no`, so it collides with neither `uq_sla_definitions__active` (partial
 * unique on `clock_code where status = 'active'`) nor `uq_sla_definitions__clock_code__version_no`. The
 * seeded draft is left exactly as it is: whether SLA-APPEAL goes active in production is A-27's call, not a
 * test's. Both statements are inside the test transaction and roll back with it.
 */
export async function appealClock(h: Harness): Promise<void> {
  await h.admin(`update platform.sla_definitions set status = 'superseded' where clock_code = 'SLA-APPEAL' and status = 'active'`);
  await h.admin(`insert into platform.sla_definitions (clock_code, version_no, status, name, starts_on, stops_on, unit, target_parameter_key, calendar_rule,
                   allowed_extension_reasons, commitment_ids, owner_module, signoff_ref, effective_from)
                 select 'SLA-APPEAL', coalesce(max(version_no), 0) + 1, 'active', 'Appeal decided (test)', 'Appeal submitted', 'Decision published', 'business_days',
                   'C4.appeal_sla_business_days', 'contracting_entity', '{practitioner_agreed_extension}', '{C4}', 'standing', 'A-27-TEST', now()
                   from platform.sla_definitions where clock_code = 'SLA-APPEAL'`);
}

export async function evidence(h: Harness, practitionerId: string, source = 'ts_case'): Promise<string> {
  const fileId = crypto.randomUUID();
  await h.admin(`insert into platform.files (id, bucket, object_path, path_scope, practitioner_id, owner_module, owner_type, owner_id, classification,
                   declared_mime_type, size_bytes, max_size_bytes, sha256, status, scan_status, available_at)
                 values ($1::uuid, 'evidence', $3, 'practitioner', $2::uuid, 'standing', 'evidence_item', $1::uuid, 'pii_indirect', 'application/pdf', 10, 1000,
                   encode(sha256($1::text::bytea), 'hex'), 'available', 'clean', now())`, [fileId, practitionerId, `p/${practitionerId}/standing/evidence/${fileId}/sample.pdf`]);
  const rows = await h.sql<{ evidence_item_id: string }>('writer_standing', `select evidence_item_id from standing.attach_evidence(jsonb_build_object('fileId', $1::text, 'source', $2::text, 'mediaKind', 'document', 'capturedBy', jsonb_build_object('kind', 'system'), 'subjectPractitionerId', $3::text))`, [fileId, source, practitionerId]);
  return (rows[0] as { evidence_item_id: string }).evidence_item_id;
}

/** 25's C4 proposals approved for the test (the kernel SQL reads C4.permitted_interim_scopes through ops.get_commitment_parameter). */
export async function approveC4(h: Harness): Promise<void> {
  // 25's seeded proposals take effect 14 days after seeding; the test proposes the same values effective now and
  // approves them (two different people, a DR id), as A-27 would.
  await h.admin(`insert into ops.commitment_parameters (param_key, commitment_id, version_no, value, value_type, unit_key, allowed_values, is_weakening,
                   effective_from, status, rationale_sha256, proposed_by, proposed_at, decision_ref)
                 select p.param_key, p.commitment_id, p.version_no + 100, p.value, p.value_type, p.unit_key, p.allowed_values, false, now(), 'proposed',
                        p.rationale_sha256, p.proposed_by, now(), p.decision_ref
                   from ops.commitment_parameters p where p.param_key like 'C4.%' and p.status = 'proposed' and p.version_no < 100
                 on conflict (param_key, version_no) do nothing`);
  await h.admin(`update ops.commitment_parameters set status = 'approved', approved_by = gen_random_uuid(), approved_at = now(), dr_id = gen_random_uuid()
                  where param_key like 'C4.%' and status = 'proposed' and version_no > 100`);
}

/** The C4 values 25 seeds as proposals (D-39, D-50, D-04), set for tests because the reader does not route C keys yet. */
export function c4Parameters(): void {
  setTestParameter('C4.account_response_window_days', 7);
  setTestParameter('C4.appeal_sla_business_days', 10);
  setTestParameter('C4.appeal_levels_max', 1);
  setTestParameter('C4.appeal_extension_max_business_days', 5);
  setTestParameter('C4.interim_breach_action', 'auto_lift_unless_renewed');
}

const managers = new Map<string, string[]>();
export function setManagers(userId: string, managerUserIds: string[]): void {
  managers.set(userId, managerUserIds);
}

/** Fakes for 10's conflict facts and 22's notice rendering (contracts only; behaviour is the test's). */
export function registerUpstreamFakes(): void {
  // 10 answers the staff-member ids beside the user ids, and takes `userId` or `staffMemberId` as its question.
  registerTestQuery(defineQuery(GetReportingLine, { handler: async (_ctx, input) => ok({ userId: input.userId as string, staffMemberId: null, managerUserIds: managers.get(input.userId as string) ?? [], managerStaffMemberIds: [] }) }) as never);
  registerTestQuery(defineQuery(ListDeclaredConflicts, { handler: async () => ok([]) }) as never);
  registerTestQuery(defineQuery(RenderPractitionerNotice, {
    handler: async (_ctx, input) => {
      const text = `Sample notice ${input.typeKey}: ${JSON.stringify(input.facts)}`;
      const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('');
      return ok({ templateVersionId: '00000000-0000-7000-8000-00000000c0de', subject: null, textBody: text, htmlBody: null, facts: [], bodySha256: sha });
    },
  }) as never);
}
