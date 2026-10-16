/**
 * Personas for the seeded worlds. Everything is obviously synthetic (33 §3.5 "Fictional only"): names begin with
 * "Sample", e-mail addresses are `@example.test`, and every direct-identifier field carries the `CANARY-` prefix
 * the contract and e2e scans look for (X10).
 *
 * `auth.users` is GoTrue's table, not ours, so the seeder inserts it directly (no Pantheons command owns it) with
 * deterministic ids; everything downstream — `iam.users`, `iam.session_contexts`, `profile.practitioners` — is
 * produced by the real `iam.CompleteSignIn` command and the real `iam.user.created` subscriber chain.
 *
 * Staff members and their access grants are inserted directly for the same reason: 10 has no command that hires a
 * staff member (A-24 does it by hand in production, outside the MVP code path), and `iam.access_grants` rows are
 * reference data for the vetting/finance/ops personas the slice needs.
 *
 * **Idempotent against a half-wiped database.** Twelve agents share one local stack and reset it at different
 * times, so the normal state is "`auth.users` still has last run's personas, every domain table is empty" (or the
 * reverse). Every persona therefore has a *stable* id derived from the run seed and its key — not from the clock —
 * and `createPersona` adopts whatever already exists at that id instead of inserting beside it: a surviving
 * `auth.users` row is reused and normalised, a stale row holding the same address under a different id is
 * removed, and a persona whose `iam.users` row outlived its `profile.practitioners` row has the practitioner
 * re-created through `profile.CreatePractitioner` (the same command the `iam.user.created` subscriber runs).
 */
import { CompleteSignIn } from '@pantheons/iam';
import { CreatePractitioner } from '@pantheons/profile';
import type { ActorContext, StaffRole } from '@pantheons/kernel';
import type { SeedRuntime } from './composition';
import { stableId } from './determinism';

/**
 * One access grant's scope and life. `listed` with an empty list is refused by
 * `ck_access_grants__client_lab_org_ids` / `ck_access_grants__field_ids`, so a scope of `listed` must bring ids.
 */
export interface PersonaGrant {
  readonly clientScope: 'all' | 'listed';
  readonly clientLabOrgIds?: readonly string[];
  readonly fieldScope: 'all' | 'listed';
  readonly fieldIds?: readonly string[];
  /** Days from the seeded clock until the grant lapses; `ck_access_grants__expires_after_start` needs > 0. */
  readonly expiresInDays: number;
  /**
   * The staff member who granted it, and the second who approved it. `ck_access_grants__no_self_grant` refuses a
   * grant whose granter is its holder, and `ck_access_grants__second_approver` refuses a second approver equal to
   * either. 10 §4 line 1351 makes the granter-less grant the bootstrap one only — "this is the only grant without
   * a human granter" — so a seeded world that leaves every grant unattributed is not the world the document
   * describes.
   */
  readonly grantedByUserId?: string;
  readonly secondApproverUserId?: string;
}

export interface PersonaSpec {
  /** Stable key: the id and e-mail are derived from it, so the same key is the same person on every run. */
  readonly key: string;
  readonly displayName: string;
  readonly host: 'app' | 'labs' | 'ops';
  readonly staffRoles?: readonly StaffRole[];
  readonly team?: string;
  /**
   * `iam.staff_members.is_external` (35 R-087): a contracted person, not an employee. R-087 is MVP-blocking and
   * names exactly who they are — one `appeals_reviewer`, one `finance_approver` (a fractional bookkeeper), one
   * QA/Standards approver, and the Advocate once C4 is claimed — because a two-person control cannot run with one
   * founder, and A-27 keeps every commitment that depends on one `not_claimable` until two eligible humans exist.
   * `demo` therefore needs them as people, not as a note. 10 §2 line 619 puts them in `iam.staff_members`
   * ("People acting for Pantheons AI, including contracted external reviewers and the auditor (K4, Q-8)").
   */
  readonly isExternal?: boolean;
  /** `iam.staff_members.external_affiliation`; fictional, like every other seeded identifier (33 §3.5). */
  readonly externalAffiliation?: string;
  /**
   * The access grant's scope and life (10 §3). Omitted means what `minimal` and `slice` need: everything, for a
   * year. `demo` passes it because §3.5 asks for "scoped, expiring grants" — a grant that reaches every client
   * and every field for a year is neither, and a seeded world that only ever exercises `all`/`all` cannot show
   * that the scope checks do anything.
   */
  readonly grant?: PersonaGrant;
  /** Lab members: no MVP command creates a lab membership, and `labs` sign-in needs one, so skip CompleteSignIn. */
  readonly skipSignIn?: boolean;
  /** The lab org a seeded lab-member session is bound to (`iam.session_contexts` requires it). */
  readonly labOrgId?: string;
}

export interface Persona {
  readonly key: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly email: string;
  readonly displayName: string;
  readonly emailSha256: string;
  practitionerId?: string;
  actor: ActorContext;
}

const EMPTY_UUID = '00000000-0000-0000-0000-000000000000';

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Inserts the GoTrue user (so the browser can sign in by magic link) and runs the real CompleteSignIn. */
export async function createPersona(rt: SeedRuntime, spec: PersonaSpec, correlationId: string): Promise<Persona> {
  const userId = stableId(rt.seed, `user:${spec.key}`);
  const sessionId = stableId(rt.seed, `session:${spec.key}`);
  /**
   * The address is scoped to the run seed, not just the persona key, and that is load-bearing rather than tidy.
   *
   * A persona key is the same in every profile — `minimal`, `demo` and `e2e` all have a `practitioner` — while
   * the user id comes from `stableId(seed, …)` and the seed is per-profile. With `canary-<key>@example.test` the
   * two profiles therefore claimed the SAME address under DIFFERENT user ids, and
   * `uq_contact_points__kind_value_sha256` admits only one of them: the second profile's `CompleteSignIn` failed
   * with `IAM.INTERNAL {"sqlstate":"23505","constraint":"uq_contact_points__kind_value_sha256"}`, an opaque
   * internal error for what is really "another profile's world is already here". Clearing the loser's row is not
   * a fix either: `CompleteSignIn` creates the contact point only on a first sign-in, and `iam.users` survives
   * between runs, so the robbed persona never gets its address back and ends up signed in with no e-mail — which
   * is what `minimal`'s X10 step then reported as "expected six token-carrying direct-identifier fields, read
   * back 5".
   *
   * **`main.yml` does exactly this.** It seeds `--profile=minimal` for `turbo run test:int` (line 97) and then
   * `--profile=e2e` for Playwright (line 116) against the same local Supabase, so the collision is a CI failure
   * waiting for `apps/e2e` to exist, not a local inconvenience. Scoping the local part removes the class: two
   * profiles now describe two sets of people, which is what they always were.
   *
   * Still every §3.5 rule: obviously fictional, `example.test`, `canary-` prefixed for the X10 scans, and
   * deterministic — the tag is derived from the seed alone, so a given `--seed` gives the same address on every
   * machine. The tag comes from the tail of `stableId`, because its leading characters are a fixed UUIDv7
   * timestamp prefix that is identical for every seed.
   */
  const seedTag = stableId(rt.seed, 'persona-address-scope').slice(-8);
  const email = `canary-${spec.key}-${seedTag}@example.test`;
  const emailSha256 = await sha256Hex(email);

  // A row left by an older run under a different id would collide on `auth.users.email`. These are this seeder's
  // own synthetic personas (the `canary-…@example.test` guard is deliberate), so the stale one goes.
  await rt.sql(`delete from auth.users where email = $1 and id <> $2 and email like 'canary-%@example.test'`, [email, userId]);


  // GoTrue scans these token columns into Go `string`s, so a NULL in any of them makes every
  // `/auth/v1/admin/users/*` and token call fail with `500 Database error loading user`
  // ("converting NULL to string is unsupported") — a seeded user could not sign in at all. GoTrue's own
  // convention is the empty string, so the seeder writes `''` on insert AND on an adopted row.
  await rt.sql(
    `insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at,
        raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous,
        confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current,
        phone_change, phone_change_token, reauthentication_token)
       values ($1, $2, 'authenticated', 'authenticated', $3, now(), now(), now(),
        '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, false, false,
        '', '', '', '', '', '', '', '')
       on conflict (id) do update set
         email = excluded.email,
         email_confirmed_at = coalesce(auth.users.email_confirmed_at, excluded.email_confirmed_at),
         confirmation_token = coalesce(auth.users.confirmation_token, ''),
         recovery_token = coalesce(auth.users.recovery_token, ''),
         email_change = coalesce(auth.users.email_change, ''),
         email_change_token_new = coalesce(auth.users.email_change_token_new, ''),
         email_change_token_current = coalesce(auth.users.email_change_token_current, ''),
         phone_change = coalesce(auth.users.phone_change, ''),
         phone_change_token = coalesce(auth.users.phone_change_token, ''),
         reauthentication_token = coalesce(auth.users.reauthentication_token, '')`,
    [userId, EMPTY_UUID, email],
  );

  // A staff sign-in on `ops` is refused unless the person is already an active staff member with a grant
  // (10 §4.1, `IAM.HOST_NOT_ALLOWED`), and no MVP command hires one — A-24 does it by hand. So the staff rows go
  // in first, which also means `iam.users` must exist before CompleteSignIn runs for those personas.
  if (spec.staffRoles?.length) {
    await rt.sql(
      `insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held)
         values ($1, 'ops', now(), now(), array['staff']) on conflict (id) do nothing`,
      [userId],
    );
    await rt.sql(
      `insert into iam.staff_members (user_id, display_name, team, status, started_on, is_external, external_affiliation)
         values ($1, $2, $3, 'active', current_date, $4, $5)
         on conflict (user_id) do update set status = 'active', display_name = excluded.display_name,
           is_external = excluded.is_external, external_affiliation = excluded.external_affiliation`,
      [userId, `Sample ${spec.displayName}`, spec.team ?? 'delivery', spec.isExternal ?? false, spec.externalAffiliation ?? null],
    );
    const g = spec.grant;
    for (const role of spec.staffRoles) {
      // An expired or missing grant is both possible after a partial wipe; refresh rather than duplicate.
      await rt.sql(
        `insert into iam.access_grants (staff_member_id, role_id, client_scope, client_lab_org_ids, field_scope, field_ids,
             starts_at, expires_at, decision_record_id, recorded_by, granted_by_staff_member_id, second_approver_staff_member_id)
           select sm.id, r.id, $3, $4::uuid[], $5, $6::uuid[], now() - interval '1 minute',
                  now() + ($7::int * interval '1 day'), gen_random_uuid(), sm.user_id,
                  (select id from iam.staff_members where user_id = $8::uuid),
                  (select id from iam.staff_members where user_id = $9::uuid)
             from iam.staff_members sm, iam.roles r
            where sm.user_id = $1 and r.code = $2
              and not exists (select 1 from iam.access_grants g where g.staff_member_id = sm.id and g.role_id = r.id and g.expires_at > now())`,
        [
          userId,
          role,
          g?.clientScope ?? 'all',
          [...(g?.clientLabOrgIds ?? [])],
          g?.fieldScope ?? 'all',
          [...(g?.fieldIds ?? [])],
          g?.expiresInDays ?? 365,
          g?.grantedByUserId ?? null,
          g?.secondApproverUserId ?? null,
        ],
      );
    }
  }

  if (spec.skipSignIn) {
    await rt.sql(
      `insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held)
         values ($1, $2, now(), now(), array['lab_member']) on conflict (id) do nothing`,
      [userId, spec.host],
    );
    await rt.sql(
      `insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at, lab_org_id)
         values ($1, $2, 'lab_member', $3, 'email_code', 'aal2', now(), now() + interval '12 hours', now() + interval '30 days', $4)
         on conflict (session_id) do update set lab_org_id = excluded.lab_org_id, idle_expires_at = excluded.idle_expires_at, absolute_expires_at = excluded.absolute_expires_at`,
      [sessionId, userId, spec.host, spec.labOrgId ?? null],
    );
    return {
      key: spec.key,
      userId,
      sessionId,
      email,
      displayName: `Sample ${spec.displayName}`,
      emailSha256,
      actor: { kind: 'lab_member', userId, labOrgId: spec.labOrgId ?? '', sessionId, aal: 'aal2', correlationId, locale: 'en', timeZone: 'UTC' } as ActorContext,
    };
  }

  // CompleteSignIn is idempotent for an existing user (it raises the session's AAL rather than re-creating it),
  // but a session context left by an earlier run would collide on `session_id`, so a surviving one is reused.
  const existingSession = await rt.sql<{ session_id: string }>(`select session_id from iam.session_contexts where session_id = $1`, [sessionId]);
  const aal = spec.host === 'ops' ? 'aal2' : 'aal1';
  if (existingSession.length === 0) {
    const signIn = await rt.command(CompleteSignIn, { kind: 'anonymous', userId: null, correlationId, locale: 'en', timeZone: 'UTC' }, {
      host: spec.host,
      userId,
      sessionId,
      aal,
      authMethod: 'email_code',
      emailNormalised: email,
      emailSha256,
      attemptId: null,
      deviceLabel: null,
      deviceSha256: null,
      locale: 'en',
      timeZone: 'UTC',
    });
    if (!signIn.ok) throw new Error(`CompleteSignIn(${spec.key}): ${signIn.error.code} ${JSON.stringify(signIn.error.details ?? {})}`);
  }

  const actor: ActorContext = spec.staffRoles?.length
    ? { kind: 'staff', userId, staffRoles: [...spec.staffRoles], sessionId, aal: 'aal2', correlationId, locale: 'en', timeZone: 'UTC' }
    : { kind: 'practitioner', userId, practitionerId: '', sessionId, aal: 'aal1', correlationId, locale: 'en', timeZone: 'UTC' };

  return { key: spec.key, userId, sessionId, email, displayName: `Sample ${spec.displayName}`, emailSha256, actor };
}

/**
 * After the `iam.user.created` → `profile.practitioner.created` hand-off, bind the practitioner id to the actor.
 * If `iam.users` survived a wipe that took `profile.practitioners` with it, no `iam.user.created` is emitted on a
 * re-run, so the practitioner is re-created through the very command that subscriber runs.
 */
export async function bindPractitioner(rt: SeedRuntime, persona: Persona): Promise<string | null> {
  let rows = await rt.sql<{ id: string }>(`select id from profile.practitioners where user_id = $1`, [persona.userId]);
  if (rows.length === 0) {
    const created = await rt.command(CreatePractitioner, rt.systemActor('profile.create_practitioner', persona.actor.correlationId), { userId: persona.userId, locale: 'en', timeZone: 'UTC' });
    if (!created.ok) return null;
    rows = await rt.sql<{ id: string }>(`select id from profile.practitioners where user_id = $1`, [persona.userId]);
  }
  const id = rows[0]?.id ?? null;
  if (id) {
    persona.practitionerId = id;
    persona.actor = { ...persona.actor, kind: 'practitioner', practitionerId: id } as ActorContext;
  }
  return id;
}
