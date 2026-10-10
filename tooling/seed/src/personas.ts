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
 */
import { CompleteSignIn } from '@pantheons/iam';
import type { ActorContext, StaffRole } from '@pantheons/kernel';
import type { SeedRuntime } from './composition';

export interface PersonaSpec {
  /** Stable key: the id and e-mail are derived from it, so the same key is the same person on every run. */
  readonly key: string;
  readonly displayName: string;
  readonly host: 'app' | 'labs' | 'ops';
  readonly staffRoles?: readonly StaffRole[];
  readonly team?: string;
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
  const userId = rt.newId();
  const sessionId = rt.newId();
  const email = `canary-${spec.key}@example.test`;
  const emailSha256 = await sha256Hex(email);

  // GoTrue scans these token columns into Go `string`s, so a NULL in any of them makes every
  // `/auth/v1/admin/users/*` and token call fail with `500 Database error loading user`
  // ("converting NULL to string is unsupported") — a seeded user could not sign in at all. GoTrue's own
  // convention is the empty string, so the seeder writes `''`.
  await rt.sql(
    'postgres',
    `insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at,
        raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous,
        confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current,
        phone_change, phone_change_token, reauthentication_token)
       values ($1, $2, 'authenticated', 'authenticated', $3, now(), now(), now(),
        '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, false, false,
        '', '', '', '', '', '', '', '')
       on conflict (id) do nothing`,
    [userId, EMPTY_UUID, email],
  );

  // A staff sign-in on `ops` is refused unless the person is already an active staff member with a grant
  // (10 §4.1, `IAM.HOST_NOT_ALLOWED`), and no MVP command hires one — A-24 does it by hand. So the staff rows go
  // in first, which also means `iam.users` must exist before CompleteSignIn runs for those personas.
  if (spec.staffRoles?.length) {
    await rt.sql(
      'postgres',
      `insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held)
         values ($1, 'ops', now(), now(), array['staff']) on conflict (id) do nothing`,
      [userId],
    );
    await rt.sql(
      'postgres',
      `insert into iam.staff_members (user_id, display_name, team, status, started_on)
         values ($1, $2, $3, 'active', current_date) on conflict (user_id) do nothing`,
      [userId, `Sample ${spec.displayName}`, spec.team ?? 'delivery'],
    );
    for (const role of spec.staffRoles) {
      await rt.sql(
        'postgres',
        `insert into iam.access_grants (staff_member_id, role_id, client_scope, client_lab_org_ids, field_scope, field_ids, starts_at, expires_at, decision_record_id, recorded_by)
           select sm.id, r.id, 'all', '{}', 'all', '{}', now() - interval '1 minute', now() + interval '365 days', gen_random_uuid(), sm.user_id
             from iam.staff_members sm, iam.roles r where sm.user_id = $1 and r.code = $2`,
        [userId, role],
      );
    }
  }

  if (spec.skipSignIn) {
    await rt.sql(
      'postgres',
      `insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held)
         values ($1, $2, now(), now(), array['lab_member']) on conflict (id) do nothing`,
      [userId, spec.host],
    );
    await rt.sql(
      'postgres',
      `insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at, lab_org_id)
         values ($1, $2, 'lab_member', $3, 'email_code', 'aal2', now(), now() + interval '12 hours', now() + interval '30 days', $4)
         on conflict (session_id) do nothing`,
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

  const aal = spec.host === 'ops' ? 'aal2' : 'aal1';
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

  const actor: ActorContext = spec.staffRoles?.length
    ? { kind: 'staff', userId, staffRoles: [...spec.staffRoles], sessionId, aal: 'aal2', correlationId, locale: 'en', timeZone: 'UTC' }
    : { kind: 'practitioner', userId, practitionerId: '', sessionId, aal: 'aal1', correlationId, locale: 'en', timeZone: 'UTC' };

  return { key: spec.key, userId, sessionId, email, displayName: `Sample ${spec.displayName}`, emailSha256, actor };
}

/** After the `iam.user.created` → `profile.practitioner.created` hand-off, bind the practitioner id to the actor. */
export async function bindPractitioner(rt: SeedRuntime, persona: Persona): Promise<string | null> {
  const rows = await rt.sql<{ id: string }>('app_system', `select id from profile.practitioners where user_id = $1`, [persona.userId]);
  const id = rows[0]?.id ?? null;
  if (id) {
    persona.practitionerId = id;
    persona.actor = { ...persona.actor, kind: 'practitioner', practitionerId: id } as ActorContext;
  }
  return id;
}
