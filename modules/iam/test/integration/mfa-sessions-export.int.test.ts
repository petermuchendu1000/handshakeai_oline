/**
 * The second half of module 10 against real Postgres (L5): the MFA commands beyond enrolment (10 §4.2),
 * "Was this you?" (E-50), `CheckPermission` (10 §5.2) and the `DataExportWorkflow` runner (10 §4.8).
 *
 * The things worth proving here are the ones a unit test cannot: that a recovery code is consumed exactly once
 * under a real unique constraint, that the throttle counter survives a refused command, that `CheckPermission`
 * agrees with the RLS helper that will decide the write, and that the export workflow refuses to say `ready`
 * when the archive was never written.
 */
import { fail, ok, type Result } from '@pantheons/kernel';
import { afterAll, describe, expect, test } from 'vitest';
import {
  CheckPermission,
  CompleteSignIn,
  CountRecoveryCodeAttempt,
  EnrollMfaFactor,
  GetDataExportStatus,
  RegenerateRecoveryCodes,
  RegisterDataExportFile,
  RemoveMfaFactor,
  ReportUnrecognisedSignIn,
  RequestDataExport,
  StartDataExport,
  UseRecoveryCode,
} from '../../src/registry';
import { EXPORTER_MODULES } from '../../src/domain/registries';
import { runDataExportWorkflow, type ArchiveStorePort, type RegisteredExporter } from '../../src/flows/data-export';
import { anonymous, closeDb, fixtureIds, hex64, withRollback, type Harness } from './fixtures';

afterAll(closeDb);

const TEN = Array.from({ length: 10 }, (_, i) => hex64(`recovery-code-${i}`));
const system = (job: string) => ({ kind: 'system' as const, userId: null, job: job as never, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

/** A signed-in practitioner on an `aal2` session, with ten live recovery codes and MFA enrolled. */
async function enrolledPractitioner(h: Harness, codes: readonly string[] = TEN) {
  const ids = fixtureIds();
  const email = `canary-${ids.userId.slice(0, 8)}@example.test`;
  const signedIn = await h.command(CompleteSignIn, anonymous(), {
    host: 'app',
    userId: ids.userId,
    sessionId: ids.sessionId,
    aal: 'aal2',
    authMethod: 'email_code',
    emailNormalised: email,
    emailSha256: hex64(email),
    attemptId: null,
    deviceLabel: 'Sample laptop',
    deviceSha256: hex64(`device-${ids.userId}`),
  });
  if (!signedIn.ok) throw new Error(signedIn.error.code);
  const actor = {
    kind: 'practitioner' as const,
    userId: ids.userId,
    sessionId: ids.sessionId,
    aal: 'aal2' as const,
    correlationId: ids.correlationId,
    locale: 'en',
    timeZone: 'UTC',
  };
  const enrolled = await h.command(EnrollMfaFactor, actor, { factorId: crypto.randomUUID(), sessionAal: 'aal2', recoveryCodeSha256s: [...codes] });
  if (!enrolled.ok) throw new Error(enrolled.error.code);
  return { ids, actor, email };
}

describe('iam.RemoveMfaFactor (E-50; 10 §5.1)', () => {
  test('the last factor goes only when the policy does not require it; the codes go with it', async () => {
    await withRollback(async (h) => {
      const { ids, actor } = await enrolledPractitioner(h);
      const removed = await h.command(RemoveMfaFactor, actor, { factorId: crypto.randomUUID(), isLastFactor: true });
      expect(removed.ok).toBe(true);
      if (!removed.ok) return;
      expect(removed.value.mfaStillEnrolled).toBe(false);
      expect(removed.value.recoveryCodesSuperseded).toBe(10);
      const user = await h.sql<{ mfa_enrolled_at: Date | null }>('app_system', 'select mfa_enrolled_at from iam.users where id = $1', [ids.userId]);
      expect(user).toEqual([{ mfa_enrolled_at: null }]);
      // A code from the old batch must not survive the factor it was issued alongside.
      expect(await h.sql('app_system', 'select 1 from iam.mfa_recovery_codes where user_id = $1 and used_at is null and superseded_at is null', [ids.userId])).toHaveLength(0);
      // The session drops to aal1, so the next sensitive action asks for a step-up rather than trusting this one.
      const session = await h.sql<{ aal: string; aal2_reached_at: Date | null }>('app_system', 'select aal, aal2_reached_at from iam.session_contexts where session_id = $1', [ids.sessionId]);
      expect(session).toEqual([{ aal: 'aal1', aal2_reached_at: null }]);
      const event = await h.sql<{ reason: string }>(
        'app_system',
        "select payload ->> 'reason' as reason from platform.outbox_events where type = 'iam.mfa_factor.removed' and aggregate_id = $1",
        [ids.userId],
      );
      expect(event).toEqual([{ reason: 'user' }]);
    });
  });

  test('IAM.MFA_REQUIRED_BY_POLICY: a staff account cannot take its own last factor off (35 R-080)', async () => {
    await withRollback(async (h) => {
      const { ids, actor } = await enrolledPractitioner(h);
      // A staff session: the policy requires two-step sign-in for every one of them.
      await h.sql('writer_iam', "update iam.session_contexts set actor_kind = 'staff', host = 'ops' where session_id = $1", [ids.sessionId]);
      const staffActor = { ...actor, kind: 'staff' as const, staffRoles: ['security_admin'] };
      const refused = await h.command(RemoveMfaFactor, staffActor, { factorId: crypto.randomUUID(), isLastFactor: true });
      expect(!refused.ok && refused.error.code).toBe('IAM.MFA_REQUIRED_BY_POLICY');
      // Nothing moved: the account still has its second step.
      const user = await h.sql<{ mfa_enrolled_at: Date | null }>('app_system', 'select mfa_enrolled_at from iam.users where id = $1', [ids.userId]);
      expect(user[0]?.mfa_enrolled_at).toBeTruthy();
      // A second factor exists, so removing this one is allowed even for staff.
      const allowed = await h.command(RemoveMfaFactor, staffActor, { factorId: crypto.randomUUID(), isLastFactor: false });
      expect(allowed.ok && allowed.value.mfaStillEnrolled).toBe(true);
    });
  });

  test('IAM.REAUTH_REQUIRED: a session whose step-up is not recent cannot remove a factor', async () => {
    await withRollback(async (h) => {
      const { ids, actor } = await enrolledPractitioner(h);
      // `iam.step_up_max_age_seconds` is 600; an hour ago is not recent.
      await h.sql('writer_iam', "update iam.session_contexts set aal2_reached_at = now() - interval '1 hour' where session_id = $1", [ids.sessionId]);
      const refused = await h.command(RemoveMfaFactor, actor, { factorId: crypto.randomUUID(), isLastFactor: true });
      expect(!refused.ok && refused.error.code).toBe('IAM.REAUTH_REQUIRED');
      const refusedCodes = await h.command(RegenerateRecoveryCodes, actor, { recoveryCodeSha256s: TEN.map((_, i) => hex64(`fresh-${i}`)) });
      expect(!refusedCodes.ok && refusedCodes.error.code).toBe('IAM.REAUTH_REQUIRED');
    });
  });
});

describe('iam.UseRecoveryCode and iam.CountRecoveryCodeAttempt (S-04; 10 §4.2 item 2)', () => {
  test('one code is consumed exactly once, the factors go, and the session drops to aal1', async () => {
    await withRollback(async (h) => {
      const { ids, actor } = await enrolledPractitioner(h);
      const used = await h.command(UseRecoveryCode, actor, { codeSha256: TEN[0] as string });
      expect(used.ok).toBe(true);
      if (!used.ok) return;
      expect(used.value.mustReenrol).toBe(true);
      expect(used.value.alertsSecurityAdmin).toBe(false);
      // **No** live code is left. Using one code deletes the factors (10 §4.2 item 2), and the codes go with
      // the factors they were issued alongside — otherwise the other nine would still be ways past a second
      // step that no longer exists. So `codesRemaining` is 0 and the batch is accounted for exactly: one row
      // marked `used_at` (the audit trail keeps the fact, it is not deleted) and nine marked `superseded_at`.
      expect(used.value.codesRemaining).toBe(0);
      const batch = await h.sql<{ used: number; superseded: number; live: number }>(
        'app_system',
        `select count(*) filter (where used_at is not null)::int as used,
                count(*) filter (where used_at is null and superseded_at is not null)::int as superseded,
                count(*) filter (where used_at is null and superseded_at is null)::int as live
           from iam.mfa_recovery_codes where user_id = $1`,
        [ids.userId],
      );
      expect(batch).toEqual([{ used: 1, superseded: 9, live: 0 }]);
      const user = await h.sql<{ mfa_enrolled_at: Date | null }>('app_system', 'select mfa_enrolled_at from iam.users where id = $1', [ids.userId]);
      expect(user).toEqual([{ mfa_enrolled_at: null }]);
      const session = await h.sql<{ aal: string }>('app_system', 'select aal from iam.session_contexts where session_id = $1', [ids.sessionId]);
      expect(session).toEqual([{ aal: 'aal1' }]);

      // The same code again is simply invalid: one code is one way back in.
      const again = await h.command(UseRecoveryCode, actor, { codeSha256: TEN[0] as string });
      expect(!again.ok && again.error.code).toBe('IAM.CODE_INVALID');
    });
  });

  test('a staff account’s recovery-code use is flagged for security_admin (10 §4.2 item 2)', async () => {
    await withRollback(async (h) => {
      const { ids, actor } = await enrolledPractitioner(h);
      await h.sql('writer_iam', "update iam.session_contexts set actor_kind = 'staff', host = 'ops' where session_id = $1", [ids.sessionId]);
      const used = await h.command(UseRecoveryCode, { ...actor, kind: 'staff' as const, staffRoles: ['support_agent'] }, { codeSha256: TEN[1] as string });
      expect(used.ok && used.value.alertsSecurityAdmin).toBe(true);
      const audit = await h.sql<{ alerts: boolean }>(
        'app_system',
        "select (details ->> 'alerts_security_admin')::boolean as alerts from platform.audit_log where subject_user_id = $1 and details ->> 'security_event' = 'recovery_code_used'",
        [ids.userId],
      );
      expect(audit).toEqual([{ alerts: true }]);
    });
  });

  test('the ten-try limit is enforceable because a wrong code is counted in its own transaction', async () => {
    await withRollback(async (h) => {
      const { ids, actor } = await enrolledPractitioner(h);
      // A refused command rolls its own transaction back (37 §2), so the counter has to be a separate command;
      // without it the guesses below would each leave the counter at zero and the limit would not exist.
      for (let i = 0; i < 10; i += 1) {
        const wrong = await h.command(UseRecoveryCode, actor, { codeSha256: hex64(`guess-${i}`) });
        expect(!wrong.ok && wrong.error.code).toBe('IAM.CODE_INVALID');
        const counted = await h.command(CountRecoveryCodeAttempt, actor, {});
        expect(counted.ok && counted.value.attemptCount).toBe(i + 1);
      }
      const locked = await h.sql<{ attempt_count: number; locked_until: Date | null }>(
        'app_system',
        'select attempt_count, locked_until from iam.auth_throttles where throttle_key = $1',
        [`recovery:user:${ids.userId}`],
      );
      expect(locked[0]?.attempt_count).toBe(10);
      // The eleventh attempt is refused before the code is even looked at, with an absolute retry time (P5).
      const refused = await h.command(UseRecoveryCode, actor, { codeSha256: TEN[0] as string });
      expect(!refused.ok && refused.error.code).toBe('IAM.RATE_LIMITED');
      expect((refused as { error: { details?: Record<string, unknown> } }).error.details?.['retryAt']).toBeTruthy();
      // And the code it refused is still live: a locked-out owner has not lost their codes.
      const live = await h.sql<{ n: number }>('app_system', 'select count(*)::int as n from iam.mfa_recovery_codes where user_id = $1 and used_at is null and superseded_at is null', [ids.userId]);
      expect(live).toEqual([{ n: 10 }]);
    });
  });
});

describe('iam.RegenerateRecoveryCodes (E-50)', () => {
  test('a new batch supersedes the old one, so there is never a moment when twenty codes work', async () => {
    await withRollback(async (h) => {
      const { ids, actor } = await enrolledPractitioner(h);
      const fresh = TEN.map((_, i) => hex64(`fresh-code-${i}`));
      const stored = await h.command(RegenerateRecoveryCodes, actor, { recoveryCodeSha256s: fresh });
      expect(stored.ok && stored.value.recoveryCodesStored).toBe(10);
      const live = await h.sql<{ n: number }>('app_system', 'select count(*)::int as n from iam.mfa_recovery_codes where user_id = $1 and used_at is null and superseded_at is null', [ids.userId]);
      expect(live).toEqual([{ n: 10 }]);
      const old = await h.command(UseRecoveryCode, actor, { codeSha256: TEN[0] as string });
      expect(!old.ok && old.error.code).toBe('IAM.CODE_INVALID');
      const current = await h.command(UseRecoveryCode, actor, { codeSha256: fresh[0] as string });
      expect(current.ok).toBe(true);
    });
  });
});

describe('iam.ReportUnrecognisedSignIn (E-50 "Was this you?" → No)', () => {
  test('every session ends, including the current one, and 25 is told', async () => {
    await withRollback(async (h) => {
      const { ids, actor } = await enrolledPractitioner(h);
      const contextId = (await h.sql<{ id: string }>('app_system', 'select id from iam.session_contexts where session_id = $1', [ids.sessionId]))[0]?.id as string;
      const reported = await h.command(ReportUnrecognisedSignIn, actor, { sessionContextId: contextId, removeFactors: false });
      expect(reported.ok).toBe(true);
      if (!reported.ok) return;
      expect(reported.value.sessionsRevoked).toBe(1);
      expect(reported.value.factorsRemoved).toBe(false);
      const sessions = await h.sql<{ revoked_reason: string }>('app_system', 'select revoked_reason from iam.session_contexts where user_id = $1', [ids.userId]);
      expect(sessions).toEqual([{ revoked_reason: 'unrecognised_sign_in' }]);
      // The second step is left alone unless the person asked for it to go as well: an unrecognised sign-in on
      // an account whose factor is holding is a reason to end the sessions, not to strip the control.
      const user = await h.sql<{ mfa_enrolled_at: Date | null }>('app_system', 'select mfa_enrolled_at from iam.users where id = $1', [ids.userId]);
      expect(user[0]?.mfa_enrolled_at).toBeTruthy();
      const event = await h.sql('app_system', "select 1 from platform.outbox_events where type = 'iam.unrecognised_sign_in.reported' and aggregate_id = $1", [contextId]);
      expect(event).toHaveLength(1);
      // Revocation is immediate for reads as well (I-10-06): the actor is now anonymous to the database.
      expect(await h.sqlAs(actor, 'select 1 from iam.users')).toHaveLength(0);
    });
  });

  test('with the second tick, the factors and the live codes go too', async () => {
    await withRollback(async (h) => {
      const { ids, actor } = await enrolledPractitioner(h);
      const contextId = (await h.sql<{ id: string }>('app_system', 'select id from iam.session_contexts where session_id = $1', [ids.sessionId]))[0]?.id as string;
      const reported = await h.command(ReportUnrecognisedSignIn, actor, { sessionContextId: contextId, removeFactors: true });
      expect(reported.ok && reported.value.factorsRemoved).toBe(true);
      const user = await h.sql<{ mfa_enrolled_at: Date | null }>('app_system', 'select mfa_enrolled_at from iam.users where id = $1', [ids.userId]);
      expect(user).toEqual([{ mfa_enrolled_at: null }]);
      expect(await h.sql('app_system', 'select 1 from iam.mfa_recovery_codes where user_id = $1 and superseded_at is null', [ids.userId])).toHaveLength(0);
    });
  });

  test('IAM.NOT_FOUND: a session that is not the reporter’s own is refused and nothing is revoked', async () => {
    await withRollback(async (h) => {
      const mine = await enrolledPractitioner(h);
      const theirs = await enrolledPractitioner(h);
      const theirContextId = (await h.sql<{ id: string }>('app_system', 'select id from iam.session_contexts where session_id = $1', [theirs.ids.sessionId]))[0]?.id as string;
      const refused = await h.command(ReportUnrecognisedSignIn, mine.actor, { sessionContextId: theirContextId, removeFactors: true });
      expect(!refused.ok && refused.error.code).toBe('IAM.NOT_FOUND');
      const sessions = await h.sql<{ revoked_at: Date | null }>('app_system', 'select revoked_at from iam.session_contexts where user_id = $1', [theirs.ids.userId]);
      expect(sessions).toEqual([{ revoked_at: null }]);
    });
  });
});

describe('iam.CheckPermission (10 §5.2)', () => {
  test('an anonymous caller is told to sign in, never that a permission is missing', async () => {
    await withRollback(async (h) => {
      const result = await h.query(CheckPermission, anonymous(), { permission: 'accounts:read_masked' });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toEqual({ allowed: false, missing: 'not_signed_in', stepUpPath: null });
    });
  });

  test('a practitioner is the wrong kind of actor for a role permission, and is told so', async () => {
    await withRollback(async (h) => {
      const { actor } = await enrolledPractitioner(h);
      const result = await h.query(CheckPermission, actor, { permission: 'accounts:read_masked' });
      expect(result.ok && result.value).toEqual({ allowed: false, missing: 'wrong_actor_kind', stepUpPath: null });
    });
  });

  test('a staff actor with no grant is told the permission; with one, the answer agrees with app.staff_can', async () => {
    await withRollback(async (h) => {
      const { ids, actor } = await enrolledPractitioner(h);
      await h.sql('writer_iam', "update iam.session_contexts set actor_kind = 'staff', host = 'ops' where session_id = $1", [ids.sessionId]);
      await h.sql(
        'writer_iam',
        `insert into iam.staff_members (user_id, display_name, team, started_on, status) values ($1, 'Sample Staff', 'security', '2026-01-05', 'active')`,
        [ids.userId],
      );
      const staffActor = { ...actor, kind: 'staff' as const, staffRoles: ['security_admin'] };

      const before = await h.query(CheckPermission, staffActor, { permission: 'staff_access:read' });
      expect(before.ok && before.value.allowed).toBe(false);
      expect(before.ok && before.value.missing).toBe('permission');

      // A real grant of a role that carries the permission, as the K4 bootstrap migration writes one.
      await h.sql(
        'writer_iam',
        `insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, decision_record_id, recorded_by)
         select sm.id, r.id, 'all', 'all', now() - interval '1 minute', now() + interval '30 days', gen_random_uuid(), $1
           from iam.staff_members sm, iam.roles r where sm.user_id = $1 and r.code = 'security_admin'`,
        [ids.userId],
      );
      const after = await h.query(CheckPermission, staffActor, { permission: 'staff_access:read' });
      expect(after.ok && after.value).toEqual({ allowed: true, missing: 'none', stepUpPath: null });
      // And the answer is the RLS helper's own, so it cannot drift from the policy that decides the write.
      const helper = await h.sqlAs<{ allowed: boolean }>(staffActor, "select app.staff_can('staff_access:read') as allowed");
      expect(helper).toEqual([{ allowed: true }]);

      // aal1 is the one gap the person can close themselves, and it is named only when nothing else is missing.
      await h.sql('writer_iam', "update iam.session_contexts set aal = 'aal1', aal2_reached_at = null where session_id = $1", [ids.sessionId]);
      const atAal1 = await h.query(CheckPermission, { ...staffActor, aal: 'aal1' as const }, { permission: 'staff_access:read' });
      expect(atAal1.ok && atAal1.value).toEqual({ allowed: false, missing: 'aal2', stepUpPath: '/auth/mfa' });
    });
  });

  test('a grant scoped to listed tenants is told the client scope, not the permission', async () => {
    await withRollback(async (h) => {
      const { ids, actor } = await enrolledPractitioner(h);
      const tenant = crypto.randomUUID();
      const other = crypto.randomUUID();
      await h.sql('writer_iam', "update iam.session_contexts set actor_kind = 'staff', host = 'ops' where session_id = $1", [ids.sessionId]);
      await h.sql(
        'writer_iam',
        `insert into iam.staff_members (user_id, display_name, team, started_on, status) values ($1, 'Sample Staff', 'delivery', '2026-01-05', 'active')`,
        [ids.userId],
      );
      await h.sql(
        'writer_iam',
        `insert into iam.access_grants (staff_member_id, role_id, client_scope, client_lab_org_ids, field_scope, starts_at, expires_at, decision_record_id, recorded_by)
         select sm.id, r.id, 'listed', array[$2::uuid], 'all', now() - interval '1 minute', now() + interval '30 days', gen_random_uuid(), $1
           from iam.staff_members sm, iam.roles r where sm.user_id = $1 and r.code = 'delivery_lead'`,
        [ids.userId, tenant],
      );
      const staffActor = { ...actor, kind: 'staff' as const, staffRoles: ['delivery_lead'] };
      const inScope = await h.query(CheckPermission, staffActor, { permission: 'projects:read', labOrgId: tenant });
      expect(inScope.ok && inScope.value.allowed).toBe(true);
      const outOfScope = await h.query(CheckPermission, staffActor, { permission: 'projects:read', labOrgId: other });
      // "Not for this client" is a different fact from "not your permission", and C16 depends on the difference.
      expect(outOfScope.ok && outOfScope.value).toEqual({ allowed: false, missing: 'client_scope', stepUpPath: null });
    });
  });

  test('a lab member asking about another tenant is told the tenant', async () => {
    await withRollback(async (h) => {
      const { ids, actor } = await enrolledPractitioner(h);
      const mine = crypto.randomUUID();
      const theirs = crypto.randomUUID();
      await h.sql('writer_iam', 'insert into iam.lab_access_policies (lab_org_id, allow_google, mfa_required_all) values ($1, false, false), ($2, false, false)', [mine, theirs]);
      await h.sql(
        'writer_iam',
        `insert into iam.lab_memberships (lab_org_id, user_id, role_id, project_scope, status, joined_at)
         select $2, $1, r.id, 'all', 'active', now() from iam.roles r where r.code = 'lab_admin'`,
        [ids.userId, mine],
      );
      await h.sql('writer_iam', `update iam.session_contexts set actor_kind = 'lab_member', host = 'labs', lab_org_id = $2 where session_id = $1`, [ids.sessionId, mine]);
      const labActor = { ...actor, kind: 'lab_member' as const, labOrgId: mine };

      const own = await h.query(CheckPermission, labActor, { permission: 'org:configure', labOrgId: mine });
      expect(own.ok && own.value.allowed).toBe(true);
      const foreign = await h.query(CheckPermission, labActor, { permission: 'org:configure', labOrgId: theirs });
      expect(foreign.ok && foreign.value).toEqual({ allowed: false, missing: 'wrong_tenant', stepUpPath: null });
      // No tenant named at all is the same answer: a lab permission is always about one organisation.
      const unnamed = await h.query(CheckPermission, labActor, { permission: 'org:configure' });
      expect(unnamed.ok && unnamed.value.missing).toBe('wrong_tenant');
    });
  });

  test('a member whose membership covers only some projects is told the project scope', async () => {
    await withRollback(async (h) => {
      const { ids, actor } = await enrolledPractitioner(h);
      const labOrgId = crypto.randomUUID();
      const mineProject = crypto.randomUUID();
      const otherProject = crypto.randomUUID();
      await h.sql('writer_iam', 'insert into iam.lab_access_policies (lab_org_id, allow_google, mfa_required_all) values ($1, false, false)', [labOrgId]);
      const membership = await h.sql<{ id: string }>(
        'writer_iam',
        `insert into iam.lab_memberships (lab_org_id, user_id, role_id, project_scope, status, joined_at)
         select $2, $1, r.id, 'selected', 'active', now() from iam.roles r where r.code = 'lab_project_manager' returning id`,
        [ids.userId, labOrgId],
      );
      await h.sql('writer_iam', 'insert into iam.lab_membership_projects (lab_org_id, membership_id, project_id) values ($1, $2, $3)', [labOrgId, membership[0]?.id, mineProject]);
      await h.sql('writer_iam', `update iam.session_contexts set actor_kind = 'lab_member', host = 'labs', lab_org_id = $2 where session_id = $1`, [ids.sessionId, labOrgId]);
      const labActor = { ...actor, kind: 'lab_member' as const, labOrgId };

      const inScope = await h.query(CheckPermission, labActor, { permission: 'projects:read', labOrgId, projectId: mineProject });
      expect(inScope.ok && inScope.value.allowed).toBe(true);
      const outOfScope = await h.query(CheckPermission, labActor, { permission: 'projects:read', labOrgId, projectId: otherProject });
      // This is the answer `lab_membership_projects` is not readable by an ordinary member for, and the reason
      // the probe goes through a `security definer` helper rather than reading as the actor.
      expect(outOfScope.ok && outOfScope.value).toEqual({ allowed: false, missing: 'project_scope', stepUpPath: null });
    });
  });
});

describe('the DataExportWorkflow runner (10 §4.8; C15, I-10-16)', () => {
  /** A runtime with only what the workflow uses; everything else would be unused ceremony. */
  function workflowRuntime(
    h: Harness,
    options: { readonly exporters?: readonly RegisteredExporter[]; readonly archiveStore?: ArchiveStorePort } = {},
  ) {
    return {
      ...(options.exporters === undefined ? {} : { exporters: options.exporters }),
      ...(options.archiveStore === undefined ? {} : { archiveStore: options.archiveStore }),
      command: ((definition: never, actor: never, input: never) => h.command(definition, actor, input)) as never,
      query: (() => Promise.resolve(ok({}))) as never,
    } as never;
  }

  /** Every registered exporter, answering a small part. The registry is code, so all fifteen must be here. */
  const allExporters = (): RegisteredExporter[] =>
    EXPORTER_MODULES.map((module) => ({
      module,
      run: async () => ok({ parts: { sample: [{ id: 'canary' }] }, fileIds: [] }) as Result<{ parts: unknown; fileIds?: readonly string[] }>,
    }));

  function recordingStore(): { port: ArchiveStorePort; writes: { bucket: string; objectPath: string; bytes: number }[] } {
    const writes: { bucket: string; objectPath: string; bytes: number }[] = [];
    return {
      writes,
      port: {
        put: async (location, body) => {
          writes.push({ bucket: location.bucket, objectPath: location.objectPath, bytes: body.byteLength });
          return ok();
        },
      },
    };
  }

  async function practitionerWithExportRequest(h: Harness) {
    const { ids, actor } = await enrolledPractitioner(h);
    /*
     * 11 owns practitioners and there is no cross-schema FK (00 §4), but the join is NOT a column on
     * `iam.users` — that column does not exist and never has. 10 derives it with a correlated subquery on
     * `profile.practitioners` (`modules/iam/src/infra/directory-repo.ts:58`), so the fixture has to create the
     * practitioner 11 owns. The old `update iam.users set practitioner_id = …` asserted a schema fact that is
     * false and failed every one of these six tests with `column "practitioner_id" of relation "users" does not
     * exist`; a random uuid would not have been the answer anyway, because nothing would have pointed at it.
     * Canary name only (33 §3.5), as `tests.make_practitioner` uses in the pgTAP harness.
     */
    const inserted = await h.sql<{ id: string }>(
      'writer_profile',
      "insert into profile.practitioners (user_id, professional_name) values ($1, 'CANARY-NAME-EXPORT') returning id",
      [ids.userId],
    );
    const practitionerId = inserted[0]?.id;
    if (practitionerId === undefined) throw new Error('fixture: profile.practitioners insert returned no row');
    const requested = await h.command(RequestDataExport, actor, {});
    if (!requested.ok) throw new Error(requested.error.code);
    return { ids, actor, practitionerId, requestId: requested.value.requestId, dueAt: requested.value.dueAt };
  }

  test('the whole archive is built, registered, written and only then is the request ready', async () => {
    await withRollback(async (h) => {
      const { actor, practitionerId, requestId } = await practitionerWithExportRequest(h);
      const store = recordingStore();
      const outcome = await runDataExportWorkflow(workflowRuntime(h, { exporters: allExporters(), archiveStore: store.port }), crypto.randomUUID());
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) return;
      expect(outcome.value).toMatchObject({ requestsStarted: 1, requestsReady: 1, requestsFailed: 0 });

      // One object, in the practitioner-scoped path of the bucket ADR-0007 gives this export.
      expect(store.writes).toHaveLength(1);
      expect(store.writes[0]?.bucket).toBe('data-exports');
      expect(store.writes[0]?.objectPath.startsWith(`p/${practitionerId}/iam/data_export_request/${requestId}/`)).toBe(true);
      expect(store.writes[0]?.objectPath.endsWith('.zip')).toBe(true);

      const row = await h.sql<{ status: string; file_id: string; file_sha256: string; link_expires_at: Date }>(
        'app_system',
        'select status, file_id, file_sha256, link_expires_at from iam.data_export_requests where id = $1',
        [requestId],
      );
      expect(row[0]?.status).toBe('ready');
      expect(row[0]?.file_sha256).toMatch(/^[0-9a-f]{64}$/);
      // The file 26 holds carries the size and checksum of the bytes that were actually written.
      const file = await h.sql<{ status: string; size_bytes: string; sha256: string; bucket: string; classification: string }>(
        'app_system',
        'select status, size_bytes::text, sha256, bucket, classification from platform.files where id = $1',
        [row[0]?.file_id],
      );
      expect(file[0]?.status).toBe('uploaded');
      expect(Number(file[0]?.size_bytes)).toBe(store.writes[0]?.bytes);
      expect(file[0]?.sha256).toBe(row[0]?.file_sha256);
      expect(file[0]?.classification).toBe('pii_sensitive');
      const event = await h.sql('app_system', "select 1 from platform.outbox_events where type = 'iam.data_export.ready' and aggregate_id = $1", [requestId]);
      expect(event).toHaveLength(1);

      // E-49 can now offer the download, and the next sweep finds nothing to do.
      const status = await h.query(GetDataExportStatus, actor, {});
      expect(status.ok && status.value.request?.status).toBe('ready');
      const second = await runDataExportWorkflow(workflowRuntime(h, { exporters: allExporters(), archiveStore: store.port }), crypto.randomUUID());
      expect(second.ok && second.value.requestsStarted).toBe(0);
    });
  });

  test('no storage port means failed, never ready: a dead link is the one outcome C15 cannot tolerate', async () => {
    await withRollback(async (h) => {
      const { requestId } = await practitionerWithExportRequest(h);
      const outcome = await runDataExportWorkflow(workflowRuntime(h, { exporters: allExporters() }), crypto.randomUUID());
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) return;
      expect(outcome.value.requestsReady).toBe(0);
      expect(outcome.value.failures[0]?.failureCode).toBe('archive_store_unavailable');
      const row = await h.sql<{ status: string; failure_code: string; file_id: string | null }>(
        'app_system',
        'select status, failure_code, file_id from iam.data_export_requests where id = $1',
        [requestId],
      );
      expect(row[0]).toMatchObject({ status: 'failed', failure_code: 'archive_store_unavailable', file_id: null });
    });
  });

  test('a registered exporter that fails blocks ready: the promise is about the whole archive', async () => {
    await withRollback(async (h) => {
      const { requestId } = await practitionerWithExportRequest(h);
      const store = recordingStore();
      const exporters: RegisteredExporter[] = allExporters().map((e) =>
        e.module === 'pay' ? { ...e, run: async () => fail({ code: 'PAY.DEPENDENCY', category: 'dependency' }) } : e,
      );
      const outcome = await runDataExportWorkflow(workflowRuntime(h, { exporters, archiveStore: store.port }), crypto.randomUUID());
      expect(outcome.ok && outcome.value.failures[0]?.failureCode).toBe('exporter_failed:pay');
      expect(store.writes).toHaveLength(0);
      const row = await h.sql<{ status: string; failure_code: string }>('app_system', 'select status, failure_code from iam.data_export_requests where id = $1', [requestId]);
      expect(row[0]).toMatchObject({ status: 'failed', failure_code: 'exporter_failed:pay' });
    });
  });

  test('a module that is not wired at all fails the run rather than quietly dropping out of the archive', async () => {
    await withRollback(async (h) => {
      await practitionerWithExportRequest(h);
      const store = recordingStore();
      const exporters = allExporters().filter((e) => e.module !== 'quality');
      const outcome = await runDataExportWorkflow(workflowRuntime(h, { exporters, archiveStore: store.port }), crypto.randomUUID());
      expect(outcome.ok && outcome.value.failures[0]?.failureCode).toBe('exporter_not_registered:quality');
    });
  });

  test('the attempt counter stops the retries, and a failed request is retried until it does', async () => {
    await withRollback(async (h) => {
      const { requestId } = await practitionerWithExportRequest(h);
      const runtime = workflowRuntime(h, { exporters: allExporters() });
      // `iam.data_export_max_attempts` is 3.
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const outcome = await runDataExportWorkflow(runtime, crypto.randomUUID());
        expect(outcome.ok && outcome.value.requestsStarted).toBe(1);
        const row = await h.sql<{ attempt_count: number }>('app_system', 'select attempt_count from iam.data_export_requests where id = $1', [requestId]);
        expect(row[0]?.attempt_count).toBe(attempt);
      }
      const afterLimit = await runDataExportWorkflow(runtime, crypto.randomUUID());
      expect(afterLimit.ok && afterLimit.value.requestsStarted).toBe(0);
      const row = await h.sql<{ status: string; attempt_count: number }>('app_system', 'select status, attempt_count from iam.data_export_requests where id = $1', [requestId]);
      // Still `failed`, at the limit: E-49 shows the honest state and a route to a person, not a new deadline.
      expect(row[0]).toMatchObject({ status: 'failed', attempt_count: 3 });
    });
  });

  test('a request with no practitioner record says so instead of registering a file with no path', async () => {
    await withRollback(async (h) => {
      const { actor } = await enrolledPractitioner(h);
      const requested = await h.command(RequestDataExport, actor, {});
      if (!requested.ok) throw new Error(requested.error.code);
      const store = recordingStore();
      const outcome = await runDataExportWorkflow(workflowRuntime(h, { exporters: allExporters(), archiveStore: store.port }), crypto.randomUUID());
      expect(outcome.ok && outcome.value.failures[0]?.failureCode).toBe('no_practitioner_record');
      expect(store.writes).toHaveLength(0);
      // And the command behind it refuses on its own, so a caller that skips the workflow gets the same answer.
      const registered = await h.command(RegisterDataExportFile, system('iam.data_export'), { requestId: requested.value.requestId, sizeBytes: 1024, maxSizeBytes: 1024 * 1024 });
      expect(registered.ok).toBe(false);
    });
  });

  test('iam.StartDataExport claims one request at a time, so two sweeps cannot prepare the same one', async () => {
    await withRollback(async (h) => {
      const { requestId } = await practitionerWithExportRequest(h);
      const first = await h.command(StartDataExport, system('iam.data_export'), {});
      expect(first.ok && first.value).toMatchObject({ requestId, started: true, attempt: 1 });
      const second = await h.command(StartDataExport, system('iam.data_export'), {});
      expect(second.ok && second.value).toMatchObject({ requestId: null, started: false });
    });
  });
});
