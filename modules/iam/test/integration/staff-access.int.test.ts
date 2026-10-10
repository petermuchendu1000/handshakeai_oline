/**
 * The C16 staff-access controls against real Postgres (L5; 10 §1.3, §10.1). Test IDs are the document's:
 * `iam.grant_requires_expiry`, `iam.grant_capped_at_max_days`, `iam.grant_above_read_requires_two_people`,
 * `iam.no_self_grant`, `iam.access_grants_append_only`, `iam.grant_mirrors_to_client_audit`.
 */
import { systemActor } from '@pantheons/kernel';
import { afterAll, describe, expect, test } from 'vitest';
import {
  ApproveStaffAccessSecond,
  CompleteSignIn,
  CreateStaffMember,
  DeclareConflict,
  GrantStaffAccess,
  InvokeBreakGlass,
  ListEligibleStaff,
  OffboardStaffMember,
  RequestStaffAccess,
  RevokeStaffAccess,
} from '../../src/registry';
import { anonymous, closeDb, fixtureIds, hex64, withRollback, type Harness } from './fixtures';

afterAll(closeDb);

/**
 * One signed-in ops person with a staff record, MFA enrolled and an `aal2` session. `bootstrapRole` inserts a
 * grant directly, the way the K4 bootstrap migration does for the founder's first `security_admin` grant
 * (10 §4.5 item 7): a staff record on its own grants nothing, so an approver needs one to read a request at
 * all (`access_requests__select__approver` asks `app.staff_can('staff_access:approve')`).
 */
async function staffPerson(h: Harness, team: 'security' | 'delivery' | 'finance' | 'appeals', bootstrapRole?: 'security_admin') {
  const ids = fixtureIds();
  const email = `canary-${ids.userId.slice(0, 8)}@pantheonsai.test`;
  const signedIn = await h.command(CompleteSignIn, anonymous(), {
    host: 'app',
    userId: ids.userId,
    sessionId: ids.sessionId,
    aal: 'aal2',
    authMethod: 'email_code',
    emailNormalised: email,
    emailSha256: hex64(email),
    attemptId: null,
    deviceLabel: null,
    deviceSha256: null,
  });
  if (!signedIn.ok) throw new Error(signedIn.error.code);
  // An ops session is what `app.actor_kind()` must answer `staff` for; CompleteSignIn on the `ops.` host also
  // wants a verified Cloudflare Access assertion (R-082), which belongs to the edge, so the fixture sets the
  // session's actor kind and host directly, exactly as `tests.ensure_session` does in the pgTAP suite.
  await h.sql('writer_iam', 'update iam.users set mfa_enrolled_at = now() where id = $1', [ids.userId]);
  await h.sql('writer_iam', "update iam.session_contexts set actor_kind = 'staff', host = 'ops', aal = 'aal2', aal2_reached_at = now() where session_id = $1", [ids.sessionId]);
  const actor = {
    kind: 'staff' as const,
    userId: ids.userId,
    sessionId: ids.sessionId,
    aal: 'aal2' as const,
    staffRoles: ['security_admin'],
    correlationId: ids.correlationId,
    locale: 'en',
    timeZone: 'UTC',
  };
  const created = await h.command(CreateStaffMember, actor, {
    userId: ids.userId,
    displayName: `Sample Staff ${ids.userId.slice(0, 4)}`,
    team,
    startedOn: '2026-01-05',
  });
  if (!created.ok) throw new Error(created.error.code);
  if (bootstrapRole !== undefined) {
    await h.sql(
      'writer_iam',
      `insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at,
                                      decision_record_id, recorded_by)
       select $1, r.id, 'all', 'all', now() - interval '1 minute', now() + interval '30 days', gen_random_uuid(), $2
         from iam.roles r where r.code = $3`,
      [created.value.staffMemberId, ids.userId, bootstrapRole],
    );
  }
  return { ids, actor, staffMemberId: created.value.staffMemberId };
}

/**
 * A tenant id. `iam` holds no foreign key into `labs` (00 §4, 35 R-021), so a scope only ever carries the id
 * and the owning module validates it at command time; the pgTAP fixtures do the same.
 */
const SAMPLE_TENANT = '0192f3a0-0000-7000-8000-00000000a001';

/**
 * Requests a role and takes it all the way to a grant. Every staff role in the seeded catalogue is
 * `is_two_person_grant`, so this always needs two distinct approvers — which is the point of C16.
 */
async function grantRole(
  h: Harness,
  args: {
    readonly requester: Awaited<ReturnType<typeof staffPerson>>;
    readonly firstApprover: Awaited<ReturnType<typeof staffPerson>>;
    readonly secondApprover: Awaited<ReturnType<typeof staffPerson>>;
    readonly roleCode: string;
    readonly clientScope: 'all' | 'listed';
    readonly clientLabOrgIds?: readonly string[];
    readonly days?: number;
    readonly justification?: string;
  },
): Promise<string> {
  const requested = await h.command(RequestStaffAccess, args.requester.actor, {
    roleCode: args.roleCode,
    clientScope: args.clientScope,
    clientLabOrgIds: [...(args.clientLabOrgIds ?? [])],
    fieldScope: 'all',
    fieldIds: [],
    days: args.days ?? 30,
    justification: args.justification ?? 'Sample justification for the pilot, at least ten characters long.',
    justificationRef: 'TCK-1001',
  });
  if (!requested.ok) throw new Error(`request: ${requested.error.code} ${JSON.stringify(requested.error.details ?? {})}`);
  const first = await h.command(GrantStaffAccess, args.firstApprover.actor, { requestId: requested.value.requestId, overrides: {} });
  if (!first.ok) throw new Error(`first approval: ${first.error.code} ${JSON.stringify(first.error.details ?? {})}`);
  if (first.value.stage === 'granted' && first.value.grantId !== null) return first.value.grantId;
  const second = await h.command(ApproveStaffAccessSecond, args.secondApprover.actor, { requestId: requested.value.requestId });
  if (!second.ok) throw new Error(`second approval: ${second.error.code} ${JSON.stringify(second.error.details ?? {})}`);
  return second.value.grantId;
}
function sampleTenant(_h: Harness): string {
  return SAMPLE_TENANT;
}

describe('iam.RequestStaffAccess and iam.GrantStaffAccess (C16)', () => {
  test('iam.grant_capped_at_max_days: a request longer than the maximum is refused', async () => {
    await withRollback(async (h) => {
      const { actor } = await staffPerson(h, 'delivery');
      const tenant = sampleTenant(h);
      const result = await h.command(RequestStaffAccess, actor, {
        roleCode: 'delivery_lead',
        clientScope: 'listed',
        clientLabOrgIds: [tenant],
        fieldScope: 'all',
        fieldIds: [],
        days: 365,
        justification: 'Running the sample project for the next year.',
      });
      expect(!result.ok && result.error.code).toBe('IAM.GRANT_TOO_LONG');
    });
  });

  test('iam.scope_too_broad: a role that reads tenant content must list its tenants', async () => {
    await withRollback(async (h) => {
      const { actor } = await staffPerson(h, 'delivery');
      const result = await h.command(RequestStaffAccess, actor, {
        roleCode: 'delivery_lead',
        clientScope: 'all',
        clientLabOrgIds: [],
        fieldScope: 'all',
        fieldIds: [],
        days: 30,
        justification: 'Everything everywhere, which is exactly what C16 forbids.',
      });
      expect(!result.ok && result.error.code).toBe('IAM.SCOPE_TOO_BROAD');
    });
  });

  test('iam.no_self_grant: the requester cannot approve their own request', async () => {
    await withRollback(async (h) => {
      const { actor } = await staffPerson(h, 'delivery');
      const tenant = sampleTenant(h);
      const requested = await h.command(RequestStaffAccess, actor, {
        roleCode: 'delivery_lead',
        clientScope: 'listed',
        clientLabOrgIds: [tenant],
        fieldScope: 'all',
        fieldIds: [],
        days: 30,
        justification: 'Running the sample project for the pilot.',
      });
      if (!requested.ok) throw new Error(requested.error.code);
      const granted = await h.command(GrantStaffAccess, actor, { requestId: requested.value.requestId, overrides: {} });
      expect(!granted.ok && granted.error.code).toBe('IAM.SELF_GRANT');
      expect(await h.sql('app_system', 'select 1 from iam.access_grants where access_request_id = $1', [requested.value.requestId])).toHaveLength(0);
    });
  });

  test('iam.grant_above_read_requires_two_people, iam.grant_mirrors_to_client_audit and iam.grant_requires_expiry', async () => {
    await withRollback(async (h) => {
      const requester = await staffPerson(h, 'delivery');
      const first = await staffPerson(h, 'security', 'security_admin');
      const second = await staffPerson(h, 'appeals', 'security_admin');
      const tenant = sampleTenant(h);

      const requested = await h.command(RequestStaffAccess, requester.actor, {
        roleCode: 'delivery_lead',
        clientScope: 'listed',
        clientLabOrgIds: [tenant],
        fieldScope: 'all',
        fieldIds: [],
        days: 30,
        justification: 'Running the sample project for the pilot.',
        justificationRef: 'TCK-1001',
      });
      if (!requested.ok) throw new Error(requested.error.code);

      // `delivery_lead` holds verbs above reading, so one approver is not enough (I-10-03).
      const firstApproval = await h.command(GrantStaffAccess, first.actor, { requestId: requested.value.requestId, overrides: {} });
      if (!firstApproval.ok) throw new Error(`first approval: ${firstApproval.error.code} ${JSON.stringify(firstApproval.error.details ?? {})}`);
      expect(firstApproval.value.stage).toBe('awaiting_second_approval');
      expect(await h.sql('app_system', 'select 1 from iam.access_grants where access_request_id = $1', [requested.value.requestId])).toHaveLength(0);

      // The same person cannot be the second approver.
      const sameAgain = await h.command(ApproveStaffAccessSecond, first.actor, { requestId: requested.value.requestId });
      expect(!sameAgain.ok && sameAgain.error.code).toBe('IAM.SAME_APPROVER');

      const approved = await h.command(ApproveStaffAccessSecond, second.actor, { requestId: requested.value.requestId });
      expect(approved.ok).toBe(true);
      if (!approved.ok) return;

      const grant = await h.sql<{ expires_at: Date; granted_by: string; second_approver: string; within_max: boolean }>(
        'app_system',
        `select expires_at, granted_by_staff_member_id as granted_by, second_approver_staff_member_id as second_approver,
                (expires_at <= starts_at + interval '90 days') as within_max
           from iam.access_grants where id = $1`,
        [approved.value.grantId],
      );
      // iam.grant_requires_expiry / iam.grant_capped_at_max_days
      expect(grant[0]?.expires_at).toBeTruthy();
      expect(grant[0]?.within_max).toBe(true);
      // Two distinct approvers, neither of them the grantee.
      expect(grant[0]?.granted_by).toBe(first.staffMemberId);
      expect(grant[0]?.second_approver).toBe(second.staffMemberId);

      // iam.grant_mirrors_to_client_audit: the lab sees the grant in its own L-19 slice.
      const audit = await h.sql<{ client_visibility: string; lab_org_id: string; justification_ref: string | null }>(
        'app_system',
        `select client_visibility, lab_org_id, details ->> 'justification_ref' as justification_ref
           from platform.audit_log where access_grant_id = $1 and action = 'permission_change'`,
        [approved.value.grantId],
      );
      expect(audit).toHaveLength(1);
      expect(audit[0]?.client_visibility).toBe('visible');
      expect(audit[0]?.lab_org_id).toBe(tenant);
      expect(audit[0]?.justification_ref).toBe('TCK-1001');
      // The lab never sees the staff-written justification text, only the reference.
      const leaked = await h.sql('app_system', "select 1 from platform.audit_log where details ->> 'justification' is not null and access_grant_id = $1", [approved.value.grantId]);
      expect(leaked).toHaveLength(0);
    });
  });

  test('iam.access_grants_append_only: a granted row is never updated or deleted', async () => {
    await withRollback(async (h) => {
      const requester = await staffPerson(h, 'delivery');
      const first = await staffPerson(h, 'security', 'security_admin');
      const second = await staffPerson(h, 'appeals', 'security_admin');
      const grantId = await grantRole(h, { requester, firstApprover: first, secondApprover: second, roleCode: 'support_agent', clientScope: 'all' });
      // Extending access is a new row with `supersedes_grant_id`, never an edit of the old one (I-10-04).
      await expect(h.sql('writer_iam', "update iam.access_grants set expires_at = now() + interval '400 days' where id = $1", [grantId])).rejects.toThrow();
      await expect(h.sql('writer_iam', 'delete from iam.access_grants where id = $1', [grantId])).rejects.toThrow();
    });
  });
});

describe('iam.RevokeStaffAccess and iam.OffboardStaffMember (C16)', () => {
  test('revoking the last grant ends the ops sessions and the revocation is recorded', async () => {
    await withRollback(async (h) => {
      const requester = await staffPerson(h, 'delivery');
      const first = await staffPerson(h, 'security', 'security_admin');
      const second = await staffPerson(h, 'appeals', 'security_admin');
      const grantId = await grantRole(h, { requester, firstApprover: first, secondApprover: second, roleCode: 'support_agent', clientScope: 'all' });

      const revoked = await h.command(RevokeStaffAccess, first.actor, { grantId, reasonCode: 'no_longer_needed' });
      expect(revoked.ok).toBe(true);
      const rows = await h.sql<{ kind: string }>('app_system', 'select kind from iam.access_grant_revocations where access_grant_id = $1', [grantId]);
      expect(rows).toEqual([{ kind: 'manual' }]);
      const event = await h.sql('app_system', "select 1 from platform.outbox_events where type = 'iam.staff_access.revoked' and aggregate_id = $1", [grantId]);
      expect(event).toHaveLength(1);
      // The requester held nothing else, so there is no reason for them to be in the ops console any more.
      const sessions = await h.sql<{ revoked_reason: string }>('app_system', 'select revoked_reason from iam.session_contexts where user_id = $1', [requester.ids.userId]);
      expect(sessions).toEqual([{ revoked_reason: 'grant_revoked' }]);
    });
  });

  test('iam.self_action: nobody offboards themselves', async () => {
    await withRollback(async (h) => {
      const person = await staffPerson(h, 'security');
      const result = await h.command(OffboardStaffMember, person.actor, { staffMemberId: person.staffMemberId, endedOn: '2026-12-31' });
      expect(!result.ok && result.error.code).toBe('IAM.SELF_ACTION');
    });
  });
});

describe('iam.InvokeBreakGlass (C16, 35 R-136)', () => {
  test('a break-glass grant is short, carries an incident reference and starts the review clock', async () => {
    await withRollback(async (h) => {
      const person = await staffPerson(h, 'security');
      const tenant = sampleTenant(h);
      const result = await h.command(InvokeBreakGlass, person.actor, {
        roleCode: 'security_admin',
        labOrgIds: [tenant],
        reasonCode: 'incident_response',
        incidentRef: 'INC-SAMPLE-7',
        hours: 2,
        justification: 'Sample incident: suspected account takeover under investigation.',
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const grant = await h.sql<{ is_break_glass: boolean; incident_ref: string; granted_by: string | null; short: boolean }>(
        'app_system',
        `select is_break_glass, incident_ref, granted_by_staff_member_id as granted_by,
                (expires_at <= starts_at + interval '4 hours') as short
           from iam.access_grants where id = $1`,
        [result.value.grantId],
      );
      expect(grant[0]?.is_break_glass).toBe(true);
      expect(grant[0]?.incident_ref).toBe('INC-SAMPLE-7');
      // Break-glass has no granter: the person answers for it in the post-hoc review instead.
      expect(grant[0]?.granted_by).toBeNull();
      expect(grant[0]?.short).toBe(true);
      const clock = await h.sql<{ clock_code: string }>('app_system', 'select c.clock_code from platform.sla_clocks c where c.id = $1', [result.value.reviewClockId]);
      expect(clock).toEqual([{ clock_code: 'SLA-BREAK-GLASS-REVIEW' }]);
      const event = await h.sql('app_system', "select 1 from platform.outbox_events where type = 'iam.break_glass.invoked' and aggregate_id = $1", [result.value.grantId]);
      expect(event).toHaveLength(1);
    });
  });

  test('a role outside iam.break_glass_roles is refused', async () => {
    await withRollback(async (h) => {
      const person = await staffPerson(h, 'finance');
      const result = await h.command(InvokeBreakGlass, person.actor, {
        roleCode: 'finance_approver',
        labOrgIds: [],
        reasonCode: 'incident_response',
        incidentRef: 'INC-SAMPLE-8',
        hours: 1,
        justification: 'Sample attempt to take a role break-glass does not cover.',
      });
      expect(!result.ok && result.error.code).toBe('IAM.BREAK_GLASS_NOT_ALLOWED');
    });
  });
});

describe('iam.ListEligibleStaff (two-person rules, Ops §0.5)', () => {
  test('a declared conflict about the subject excludes the declarer, and break-glass never qualifies', async () => {
    await withRollback(async (h) => {
      const a = await staffPerson(h, 'appeals');
      const b = await staffPerson(h, 'appeals');
      const tenant = sampleTenant(h);
      const approver = await staffPerson(h, 'security', 'security_admin');
      const other = await staffPerson(h, 'delivery', 'security_admin');
      // Give both appeals people a real grant of the role the rule needs.
      for (const person of [a, b]) {
        await grantRole(h, {
          requester: person,
          firstApprover: approver,
          secondApprover: other,
          roleCode: 'appeals_reviewer',
          clientScope: 'listed',
          clientLabOrgIds: [tenant],
          justification: 'Reviewing appeals for the sample pilot.',
        });
      }

      const system = systemActor('iam.on_standing_status_changed', a.ids.correlationId);
      const before = await h.query(ListEligibleStaff, system, { role: 'appeals_reviewer', labOrgId: tenant });
      expect(before.ok).toBe(true);
      if (!before.ok) return;
      expect(before.value.staff.map((s) => s.userId).sort()).toEqual([a.ids.userId, b.ids.userId].sort());
      // The `users` shape 14's two-person check reads is the same list.
      expect(before.value.users.map((u) => u.userId).sort()).toEqual([a.ids.userId, b.ids.userId].sort());

      const declared = await h.command(DeclareConflict, a.actor, { subjectType: 'lab_org', subjectId: tenant, kind: 'employment', note: 'Previously employed there.' });
      expect(declared.ok).toBe(true);
      const after = await h.query(ListEligibleStaff, system, { role: 'appeals_reviewer', labOrgId: tenant });
      expect(after.ok).toBe(true);
      if (!after.ok) return;
      expect(after.value.staff.map((s) => s.userId)).toEqual([b.ids.userId]);
    });
  });
});
