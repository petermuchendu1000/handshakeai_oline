/** Fixtures for 22's integration tests (real Postgres, rolled back). Synthetic values only (33 §3.5). */
import { type ActorContext, type StaffRole } from '@pantheons/kernel';
import { dbActors, type Harness } from '@pantheons/testing/db';

const uuid = (): string => crypto.randomUUID();

export async function makeStaff(h: Harness, roles: readonly StaffRole[]): Promise<ActorContext & { staffMemberId: string }> {
  const userId = uuid();
  const sessionId = uuid();
  const tag = userId.slice(0, 8);
  const grants = roles
    .map(
      (r) => `insert into iam.access_grants (staff_member_id, role_id, client_scope, client_lab_org_ids, field_scope, field_ids, starts_at, expires_at, decision_record_id, recorded_by)
      select (select id from iam.staff_members where user_id = '${userId}'), r.id, 'all', '{}', 'all', '{}', now() - interval '1 minute', now() + interval '30 days', gen_random_uuid(), '${userId}' from iam.roles r where r.code = '${r}';`,
    )
    .join('\n');
  await h.sql('app_system', `reset role;
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
      values ('${userId}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'canary-staff-${tag}@example.test', now(), now(), now());
    insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held) values ('${userId}', 'ops', now(), now(), array['staff']);
    insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
      values ('${sessionId}', '${userId}', 'staff', 'ops', 'email_code', 'aal2', now(), now() + interval '12 hours', now() + interval '30 days');
    insert into iam.staff_members (user_id, display_name, team, status, started_on) values ('${userId}', 'Sample staff ${tag}', 'support', 'active', current_date);
    ${grants}`);
  const rows = await h.sql<{ id: string }>('app_system', `select id from iam.staff_members where user_id = '${userId}'`);
  return { ...dbActors.staff({ userId, sessionId, correlationId: uuid() }, roles), staffMemberId: rows[0]?.id as string };
}

/** A non-rights email template for a seeded notification type (pay.statement_ready), ready for a draft. */
export async function makeTemplate(h: Harness, typeKey = 'pay.statement_ready', channel = 'email'): Promise<string> {
  const rows = await h.sql<{ id: string }>('writer_comms', `
    insert into comms.templates (notification_type_id, channel, shell_key, is_rights_template, owner_staff_id)
    select id, '${channel}', 'email_paper', false, '00000000-0000-0000-0000-000000000000' from comms.notification_types where key = '${typeKey}'
    returning id`);
  return rows[0]?.id as string;
}
