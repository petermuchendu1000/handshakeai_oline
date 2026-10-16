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
  ConfirmAccessReviewItem,
  CreateStaffMember,
  DeclareConflict,
  DenyStaffAccess,
  ExpireAccessRequests,
  GrantStaffAccess,
  InvokeBreakGlass,
  LapseUnconfirmedReviewItems,
  ListEligibleStaff,
  OffboardStaffMember,
  OpenQuarterlyAccessReview,
  RequestStaffAccess,
  RevokeAccessReviewItem,
  RevokeStaffAccess,
  ResetMfaForUser,
  WithdrawStaffAccessRequest,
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
        justification: 'Running the sample project for the next year, which is longer than the maximum grant allows.',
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
        justification: 'Everything everywhere, which is exactly what C16 forbids for a role that reads tenant content.',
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
        justification: 'Running the sample project for the pilot, with the tenants it covers listed explicitly.',
      });
      if (!requested.ok) throw new Error(requested.error.code);
      const granted = await h.command(GrantStaffAccess, actor, { requestId: requested.value.requestId, overrides: {} });
      expect(!granted.ok && granted.error.code).toBe('IAM.SELF_GRANT');
      expect(await h.sql('app_system', 'select 1 from iam.access_grants where access_request_id = $1', [requested.value.requestId])).toHaveLength(0);
    });
  });

  // 33 §7.2 "Carrying the ID": only the LEADING token of a title is read. This case once named all three of
  // `iam.grant_above_read_requires_two_people`, `iam.grant_mirrors_to_client_audit` and `iam.grant_requires_expiry`
  // in one title and carried NONE of them — not even the first, because the comma after it made the leading token
  // non-canonical. A-27 therefore recorded all three as never run. One case per control, each title starting with
  // its own ID; the arrangement they share (a request above `read`, approved by two distinct people) is here.
  const grantAboveRead = async (h: Harness) => {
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
      justification: 'Running the sample project for the pilot, with the tenants it covers listed explicitly.',
      justificationRef: 'TCK-1001',
    });
    if (!requested.ok) throw new Error(requested.error.code);
    return { requester, first, second, tenant, requestId: requested.value.requestId };
  };

  /** The same arrangement carried through both approvals, for the controls that assert on the granted row. */
  const grantedAboveRead = async (h: Harness) => {
    const w = await grantAboveRead(h);
    const firstApproval = await h.command(GrantStaffAccess, w.first.actor, { requestId: w.requestId, overrides: {} });
    if (!firstApproval.ok) throw new Error(`first approval: ${firstApproval.error.code} ${JSON.stringify(firstApproval.error.details ?? {})}`);
    const approved = await h.command(ApproveStaffAccessSecond, w.second.actor, { requestId: w.requestId });
    if (!approved.ok) throw new Error(`second approval: ${approved.error.code}`);
    return { ...w, grantId: approved.value.grantId };
  };

  test('iam.grant_above_read_requires_two_people: one approver grants nothing, and the same person cannot be the second', async () => {
    await withRollback(async (h) => {
      const w = await grantAboveRead(h);

      // `delivery_lead` holds verbs above reading, so one approver is not enough (I-10-03).
      const firstApproval = await h.command(GrantStaffAccess, w.first.actor, { requestId: w.requestId, overrides: {} });
      if (!firstApproval.ok) throw new Error(`first approval: ${firstApproval.error.code} ${JSON.stringify(firstApproval.error.details ?? {})}`);
      expect(firstApproval.value.stage).toBe('awaiting_second_approval');
      expect(await h.sql('app_system', 'select 1 from iam.access_grants where access_request_id = $1', [w.requestId])).toHaveLength(0);

      // The same person cannot be the second approver.
      const sameAgain = await h.command(ApproveStaffAccessSecond, w.first.actor, { requestId: w.requestId });
      expect(!sameAgain.ok && sameAgain.error.code).toBe('IAM.SAME_APPROVER');

      const approved = await h.command(ApproveStaffAccessSecond, w.second.actor, { requestId: w.requestId });
      expect(approved.ok).toBe(true);
      if (!approved.ok) return;
      // Two distinct approvers, neither of them the grantee.
      const grant = await h.sql<{ granted_by: string; second_approver: string }>(
        'app_system',
        `select granted_by_staff_member_id as granted_by, second_approver_staff_member_id as second_approver
           from iam.access_grants where id = $1`,
        [approved.value.grantId],
      );
      expect(grant[0]?.granted_by).toBe(w.first.staffMemberId);
      expect(grant[0]?.second_approver).toBe(w.second.staffMemberId);
    });
  });

  test('iam.grant_requires_expiry: the granted row always carries an expiry, inside the maximum', async () => {
    await withRollback(async (h) => {
      const w = await grantedAboveRead(h);
      const grant = await h.sql<{ expires_at: Date; within_max: boolean }>(
        'app_system',
        `select expires_at, (expires_at <= starts_at + interval '90 days') as within_max
           from iam.access_grants where id = $1`,
        [w.grantId],
      );
      // iam.grant_requires_expiry / iam.grant_capped_at_max_days
      expect(grant[0]?.expires_at).toBeTruthy();
      expect(grant[0]?.within_max).toBe(true);
    });
  });

  test('iam.grant_mirrors_to_client_audit: the lab sees the grant in its own L-19 slice, with the reference and not the justification', async () => {
    await withRollback(async (h) => {
      const w = await grantedAboveRead(h);
      const audit = await h.sql<{ client_visibility: string; lab_org_id: string; justification_ref: string | null }>(
        'app_system',
        `select client_visibility, lab_org_id, details ->> 'justification_ref' as justification_ref
           from platform.audit_log where access_grant_id = $1 and action = 'permission_change'`,
        [w.grantId],
      );
      expect(audit).toHaveLength(1);
      expect(audit[0]?.client_visibility).toBe('visible');
      expect(audit[0]?.lab_org_id).toBe(w.tenant);
      expect(audit[0]?.justification_ref).toBe('TCK-1001');
      // The lab never sees the staff-written justification text, only the reference.
      const leaked = await h.sql('app_system', "select 1 from platform.audit_log where details ->> 'justification' is not null and access_grant_id = $1", [w.grantId]);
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

      const revoked = await h.command(RevokeStaffAccess, first.actor, { grantId, reasonCode: 'ACCESS/no_longer_needed' });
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
        reasonCode: 'ACCESS/incident_response',
        incidentRef: 'INC-SAMPLE-7',
        hours: 2,
        justification: 'Sample incident: suspected account takeover under investigation by the security team.',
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
        reasonCode: 'ACCESS/incident_response',
        incidentRef: 'INC-SAMPLE-8',
        hours: 1,
        justification: 'Sample attempt to take a role that break-glass does not cover, which must be refused.',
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
          justification: 'Reviewing appeals for the sample pilot, as one of the two eligible reviewers the rule needs.',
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

describe('the quarterly access review (A-29; 10 §3.9, §4.5 item 5)', () => {
  test('a review opens once per period with one item per active grant, and a rerun adds nothing', async () => {
    await withRollback(async (h) => {
      const requester = await staffPerson(h, 'delivery');
      const first = await staffPerson(h, 'security', 'security_admin');
      const second = await staffPerson(h, 'appeals', 'security_admin');
      await grantRole(h, { requester, firstApprover: first, secondApprover: second, roleCode: 'support_agent', clientScope: 'all' });

      const job = systemActor('iam.open_quarterly_access_review', requester.ids.correlationId);
      const opened = await h.command(OpenQuarterlyAccessReview, job, { periodLabel: '2026-Q4' });
      expect(opened.ok).toBe(true);
      if (!opened.ok) return;
      expect(opened.value.items).toBeGreaterThanOrEqual(1);
      const event = await h.sql('app_system', "select 1 from platform.outbox_events where type = 'iam.access_review.opened' and aggregate_id = $1", [opened.value.accessReviewId]);
      expect(event).toHaveLength(1);

      // Idempotent per period label: the job runs on a cron and must not open a second review for a quarter.
      const again = await h.command(OpenQuarterlyAccessReview, job, { periodLabel: '2026-Q4' });
      expect(again.ok && again.value.accessReviewId).toBeNull();
      expect(again.ok && again.value.items).toBe(0);
    });
  });

  test('iam.self_action: a reviewer never confirms their own grant', async () => {
    await withRollback(async (h) => {
      const requester = await staffPerson(h, 'delivery');
      const first = await staffPerson(h, 'security', 'security_admin');
      const second = await staffPerson(h, 'appeals', 'security_admin');
      await grantRole(h, { requester, firstApprover: first, secondApprover: second, roleCode: 'support_agent', clientScope: 'all' });
      const job = systemActor('iam.open_quarterly_access_review', requester.ids.correlationId);
      const opened = await h.command(OpenQuarterlyAccessReview, job, { periodLabel: '2026-Q4' });
      if (!opened.ok) throw new Error(opened.error.code);
      /**
       * The self-action actor has to be a **reviewer** acting on their **own** grant (10 §5.1 "Reviewer ≠
       * grantee"). The requester is not one: `access_review_items__select__reviewer` asks for
       * `staff_access:approve`, which only `security_admin` holds, so a requester cannot see the item at all
       * and correctly gets IAM.NOT_FOUND — which would never reach the guard under test. `first` holds the
       * bootstrap `security_admin` grant, so the review contains an item for `first`'s own grant.
       */
      const ownGrantId = (
        await h.sql<{ id: string }>('app_system', 'select id from iam.access_grants where staff_member_id = $1', [first.staffMemberId])
      )[0]?.id as string;
      const itemId = (await h.sql<{ id: string }>('app_system', 'select id from iam.access_review_items where access_grant_id = $1', [ownGrantId]))[0]?.id as string;
      expect(itemId).toBeTruthy();

      const self = await h.command(ConfirmAccessReviewItem, first.actor, { itemId });
      expect(!self.ok && self.error.code, JSON.stringify(self)).toBe('IAM.SELF_ACTION');
      // Revoking one's own is refused by the same rule (10 §3.9 marks both "not own").
      const selfRevoke = await h.command(RevokeAccessReviewItem, first.actor, { itemId });
      expect(!selfRevoke.ok && selfRevoke.error.code, JSON.stringify(selfRevoke)).toBe('IAM.SELF_ACTION');
      // And nothing was written: no replacement grant, no revocation, and the item still waits for a reviewer.
      expect(await h.sql('app_system', 'select 1 from iam.access_grants where supersedes_grant_id = $1', [ownGrantId])).toHaveLength(0);
      expect(await h.sql('app_system', 'select 1 from iam.access_grant_revocations where access_grant_id = $1', [ownGrantId])).toHaveLength(0);
      const outcome = await h.sql<{ outcome: string }>('app_system', 'select outcome from iam.access_review_items where id = $1', [itemId]);
      expect(outcome).toEqual([{ outcome: 'pending' }]);
    });
  });

  test('confirming supersedes the grant rather than extending it (I-10-04), with a DR and a client-visible row', async () => {
    await withRollback(async (h) => {
      const requester = await staffPerson(h, 'delivery');
      const first = await staffPerson(h, 'security', 'security_admin');
      const second = await staffPerson(h, 'appeals', 'security_admin');
      const tenant = sampleTenant(h);
      const grantId = await grantRole(h, {
        requester,
        firstApprover: first,
        secondApprover: second,
        roleCode: 'delivery_lead',
        clientScope: 'listed',
        clientLabOrgIds: [tenant],
      });
      const job = systemActor('iam.open_quarterly_access_review', requester.ids.correlationId);
      const opened = await h.command(OpenQuarterlyAccessReview, job, { periodLabel: '2026-Q4' });
      if (!opened.ok) throw new Error(opened.error.code);
      const itemId = (await h.sql<{ id: string }>('app_system', 'select id from iam.access_review_items where access_grant_id = $1', [grantId]))[0]?.id as string;

      const confirmed = await h.command(ConfirmAccessReviewItem, first.actor, { itemId, days: 30 });
      expect(confirmed.ok).toBe(true);
      if (!confirmed.ok) return;
      const replacement = await h.sql<{ supersedes_grant_id: string; decision_record_id: string; access_review_item_id: string }>(
        'app_system',
        'select supersedes_grant_id, decision_record_id, access_review_item_id from iam.access_grants where id = $1',
        [confirmed.value.replacementGrantId],
      );
      expect(replacement[0]?.supersedes_grant_id).toBe(grantId);
      expect(replacement[0]?.access_review_item_id).toBe(itemId);
      // The DR id reached the uuid column as a uuid: a typed `dcr_…` here is the defect this assertion exists for.
      expect(replacement[0]?.decision_record_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(confirmed.value.decisionRecordId).toBe(replacement[0]?.decision_record_id);
      // The old grant is untouched: the history is append-only (principle 2).
      const old = await h.sql<{ expires_at: Date }>('app_system', 'select expires_at from iam.access_grants where id = $1', [grantId]);
      expect(old).toHaveLength(1);
      const audit = await h.sql<{ client_visibility: string; change: string }>(
        'app_system',
        "select client_visibility, details ->> 'change' as change from platform.audit_log where access_grant_id = $1",
        [confirmed.value.replacementGrantId],
      );
      expect(audit).toEqual([{ client_visibility: 'visible', change: 'review_confirmed' }]);
      // A decided item cannot be decided twice.
      const twice = await h.command(ConfirmAccessReviewItem, first.actor, { itemId, days: 30 });
      expect(!twice.ok && twice.error.code).toBe('IAM.INVALID_STATE');
    });
  });

  test('revoking a review item ends the grant with a DR, and closes the review when nothing is pending', async () => {
    await withRollback(async (h) => {
      const requester = await staffPerson(h, 'delivery');
      const first = await staffPerson(h, 'security', 'security_admin');
      const second = await staffPerson(h, 'appeals', 'security_admin');
      const grantId = await grantRole(h, { requester, firstApprover: first, secondApprover: second, roleCode: 'support_agent', clientScope: 'all' });
      const job = systemActor('iam.open_quarterly_access_review', requester.ids.correlationId);
      const opened = await h.command(OpenQuarterlyAccessReview, job, { periodLabel: '2026-Q4' });
      if (!opened.ok) throw new Error(opened.error.code);
      const pending = await h.sql<{ id: string; access_grant_id: string }>('app_system', 'select id, access_grant_id from iam.access_review_items where access_review_id = $1', [
        opened.value.accessReviewId,
      ]);
      for (const item of pending) {
        const result = await h.command(RevokeAccessReviewItem, first.actor, { itemId: item.id });
        // A reviewer's own item would be IAM.SELF_ACTION; the fixtures give each person one grant, so the
        // first approver's own item is decided by nobody here and that is the point of the next test.
        if (!result.ok) expect(result.error.code, JSON.stringify(result)).toBe('IAM.SELF_ACTION');
      }
      const revocation = await h.sql<{ kind: string; decision_record_id: string }>(
        'app_system',
        'select kind, decision_record_id from iam.access_grant_revocations where access_grant_id = $1',
        [grantId],
      );
      expect(revocation[0]?.kind).toBe('review_not_confirmed');
      expect(revocation[0]?.decision_record_id).toMatch(/^[0-9a-f]{8}-/);
      const event = await h.sql('app_system', "select 1 from platform.outbox_events where type = 'iam.staff_access.revoked' and aggregate_id = $1", [grantId]);
      expect(event).toHaveLength(1);
    });
  });

  test('an item nobody confirmed lapses and the grant is revoked by the job: silence is not confirmation', async () => {
    // The DRs this test writes are recorded by the job, not a person: `allowed_actor_kinds` differs.
    await withRollback(async (h) => {
      const requester = await staffPerson(h, 'delivery');
      const first = await staffPerson(h, 'security', 'security_admin');
      const second = await staffPerson(h, 'appeals', 'security_admin');
      const grantId = await grantRole(h, { requester, firstApprover: first, secondApprover: second, roleCode: 'support_agent', clientScope: 'all' });
      const opened = await h.command(OpenQuarterlyAccessReview, systemActor('iam.open_quarterly_access_review', requester.ids.correlationId), { periodLabel: '2026-Q4' });
      if (!opened.ok) throw new Error(opened.error.code);
      // `ck_access_reviews__due_at` is `due_at > opened_at`, so an overdue review is one that OPENED long
      // enough ago, not one whose due date was moved behind its own opening (20261008100100 line 552).
      await h.sql('writer_iam', "update iam.access_reviews set opened_at = now() - interval '91 days', due_at = now() - interval '1 day' where id = $1", [
        opened.value.accessReviewId,
      ]);

      const job = systemActor('iam.lapse_unconfirmed_review_items', requester.ids.correlationId);
      const lapsed = await h.command(LapseUnconfirmedReviewItems, job, { batchSize: 50 });
      expect(lapsed.ok).toBe(true);
      if (!lapsed.ok) return;
      expect(lapsed.value.lapsed).toBeGreaterThanOrEqual(1);
      const item = await h.sql<{ outcome: string }>('app_system', 'select outcome from iam.access_review_items where access_grant_id = $1', [grantId]);
      expect(item).toEqual([{ outcome: 'lapsed' }]);
      const revocation = await h.sql<{ kind: string; revoked_by_staff_member_id: string | null }>(
        'app_system',
        'select kind, revoked_by_staff_member_id from iam.access_grant_revocations where access_grant_id = $1',
        [grantId],
      );
      // Revoked by the job, so there is no human revoker; the DR's actor is the job (A-29).
      expect(revocation).toEqual([{ kind: 'review_not_confirmed', revoked_by_staff_member_id: null }]);
      // A second run lapses nothing: the items it would pick are no longer pending.
      const again = await h.command(LapseUnconfirmedReviewItems, job, { batchSize: 50 });
      expect(again.ok && again.value.lapsed, JSON.stringify(again)).toBe(0);
    }, { decisionActorKind: 'system' });
  });

  test('a request nobody decided expires, and the requester keeps no access from it', async () => {
    await withRollback(async (h) => {
      const requester = await staffPerson(h, 'delivery');
      const tenant = sampleTenant(h);
      const requested = await h.command(RequestStaffAccess, requester.actor, {
        roleCode: 'delivery_lead',
        clientScope: 'listed',
        clientLabOrgIds: [tenant],
        fieldScope: 'all',
        fieldIds: [],
        days: 30,
        justification: 'Running the sample project for the pilot, with the tenants it covers listed explicitly.',
      });
      if (!requested.ok) throw new Error(requested.error.code);
      await h.sql('writer_iam', "update iam.access_requests set expires_at = now() - interval '1 hour' where id = $1", [requested.value.requestId]);
      const job = systemActor('iam.expire_access_requests', requester.ids.correlationId);
      const expired = await h.command(ExpireAccessRequests, job, { batchSize: 50 });
      expect(expired.ok && expired.value.expired).toBe(1);
      const row = await h.sql<{ status: string }>('app_system', 'select status from iam.access_requests where id = $1', [requested.value.requestId]);
      expect(row).toEqual([{ status: 'expired' }]);
      expect(await h.sql('app_system', 'select 1 from iam.access_grants where access_request_id = $1', [requested.value.requestId])).toHaveLength(0);
    });
  });

  test('withdrawing and denying both close a request without granting anything', async () => {
    await withRollback(async (h) => {
      const requester = await staffPerson(h, 'delivery');
      const approver = await staffPerson(h, 'security', 'security_admin');
      const tenant = sampleTenant(h);
      const body = {
        roleCode: 'delivery_lead',
        clientScope: 'listed' as const,
        clientLabOrgIds: [tenant],
        fieldScope: 'all' as const,
        fieldIds: [],
        days: 30,
        justification: 'Running the sample project for the pilot, with the tenants it covers listed explicitly.',
      };
      const one = await h.command(RequestStaffAccess, requester.actor, body);
      if (!one.ok) throw new Error(one.error.code);
      const withdrawn = await h.command(WithdrawStaffAccessRequest, requester.actor, { requestId: one.value.requestId });
      expect(withdrawn.ok).toBe(true);
      expect((await h.sql<{ status: string }>('app_system', 'select status from iam.access_requests where id = $1', [one.value.requestId]))[0]?.status).toBe('withdrawn');
      // Withdrawn is final: a second withdrawal is not a silent no-op.
      const twice = await h.command(WithdrawStaffAccessRequest, requester.actor, { requestId: one.value.requestId });
      expect(!twice.ok && twice.error.code).toBe('IAM.INVALID_STATE');

      const two = await h.command(RequestStaffAccess, requester.actor, body);
      if (!two.ok) throw new Error(two.error.code);
      const denied = await h.command(DenyStaffAccess, approver.actor, { requestId: two.value.requestId, note: 'The sample project does not need this role.' });
      expect(denied.ok).toBe(true);
      expect((await h.sql<{ status: string }>('app_system', 'select status from iam.access_requests where id = $1', [two.value.requestId]))[0]?.status).toBe('denied');
      expect(await h.sql('app_system', 'select 1 from iam.access_grants where access_request_id = $1', [two.value.requestId])).toHaveLength(0);
    });
  });
});

describe('iam.OffboardStaffMember and iam.ResetMfaForUser (the remaining DR branches)', () => {
  test('offboarding ends every active grant with one DR and a client-visible row per tenant', async () => {
    await withRollback(async (h) => {
      const leaver = await staffPerson(h, 'delivery');
      const first = await staffPerson(h, 'security', 'security_admin');
      const second = await staffPerson(h, 'appeals', 'security_admin');
      const tenant = sampleTenant(h);
      const grantId = await grantRole(h, {
        requester: leaver,
        firstApprover: first,
        secondApprover: second,
        roleCode: 'delivery_lead',
        clientScope: 'listed',
        clientLabOrgIds: [tenant],
      });

      const offboarded = await h.command(OffboardStaffMember, first.actor, { staffMemberId: leaver.staffMemberId, endedOn: '2026-12-31' });
      expect(offboarded.ok).toBe(true);
      if (!offboarded.ok) return;
      expect(offboarded.value.grantsRevoked).toBe(1);
      const revocation = await h.sql<{ kind: string; reason_code: string }>('app_system', 'select kind, reason_code from iam.access_grant_revocations where access_grant_id = $1', [grantId]);
      expect(revocation).toEqual([{ kind: 'offboarding', reason_code: 'ACCESS/offboarding' }]);
      const member = await h.sql<{ status: string; ended_on: Date | null }>('app_system', 'select status, ended_on from iam.staff_members where id = $1', [leaver.staffMemberId]);
      expect(member[0]?.status).toBe('offboarded');
      expect(member[0]?.ended_on).toBeTruthy();
      const audit = await h.sql<{ client_visibility: string; lab_org_id: string }>(
        'app_system',
        "select client_visibility, lab_org_id from platform.audit_log where access_grant_id = $1 and details ->> 'kind' = 'offboarding'",
        [grantId],
      );
      expect(audit).toEqual([{ client_visibility: 'visible', lab_org_id: tenant }]);
    });
  });

  test('a staff MFA reset revokes every session and records ACCESS/mfa_reset against the account', async () => {
    await withRollback(async (h) => {
      const admin = await staffPerson(h, 'security', 'security_admin');
      const subject = await staffPerson(h, 'delivery');
      await h.sql('writer_iam', 'update iam.users set mfa_enrolled_at = now() where id = $1', [subject.ids.userId]);
      await h.sql(
        'writer_iam',
        `insert into iam.mfa_recovery_codes (user_id, batch_id, code_sha256) select $1, app.uuid_v7(), $2`,
        [subject.ids.userId, hex64('a-live-recovery-code')],
      );

      const reset = await h.command(ResetMfaForUser, admin.actor, {
        userId: subject.ids.userId,
        ticketRef: 'TCK-2001',
        identityVerificationRef: 'IDV-2001',
        justification: 'A person re-verified their identity through the identity check before this reset.',
      });
      expect(reset.ok).toBe(true);
      if (!reset.ok) return;
      expect(reset.value.decisionRecordId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(reset.value.sessionsRevoked).toBeGreaterThanOrEqual(1);
      const user = await h.sql<{ mfa_enrolled_at: Date | null }>('app_system', 'select mfa_enrolled_at from iam.users where id = $1', [subject.ids.userId]);
      expect(user).toEqual([{ mfa_enrolled_at: null }]);
      // The old codes go with the factors: one of them must not still be a way past the second step.
      const live = await h.sql('app_system', 'select 1 from iam.mfa_recovery_codes where user_id = $1 and used_at is null and superseded_at is null', [subject.ids.userId]);
      expect(live).toHaveLength(0);
      const sessions = await h.sql<{ revoked_reason: string }>('app_system', 'select distinct revoked_reason from iam.session_contexts where user_id = $1', [subject.ids.userId]);
      expect(sessions).toEqual([{ revoked_reason: 'security_admin' }]);
      const event = await h.sql<{ reason: string }>(
        'app_system',
        "select payload ->> 'reason' as reason from platform.outbox_events where type = 'iam.mfa_factor.removed' and aggregate_id = $1",
        [subject.ids.userId],
      );
      expect(event).toEqual([{ reason: 'staff_reset' }]);
    });
  });

  test('IAM.SELF_ACTION: nobody resets their own second factor', async () => {
    await withRollback(async (h) => {
      const admin = await staffPerson(h, 'security', 'security_admin');
      const refused = await h.command(ResetMfaForUser, admin.actor, {
        userId: admin.ids.userId,
        ticketRef: 'TCK-2002',
        identityVerificationRef: null,
        justification: 'An attempt to shed one own second factor, which must always be refused outright.',
      });
      expect(!refused.ok && refused.error.code).toBe('IAM.SELF_ACTION');
      const user = await h.sql<{ mfa_enrolled_at: Date | null }>('app_system', 'select mfa_enrolled_at from iam.users where id = $1', [admin.ids.userId]);
      expect(user[0]?.mfa_enrolled_at).toBeTruthy();
    });
  });
});
