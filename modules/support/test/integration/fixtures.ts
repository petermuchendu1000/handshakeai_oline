/**
 * Fixtures for 24's integration tests (real Postgres, rolled back). Users, sessions, staff grants and lab orgs are
 * inserted as the connection's own role; every value is synthetic (33 §3.5). Upstream queries (10, 23) are stubbed
 * and registered in the harness only.
 */
import { ok, type ActorContext, type QueryDefinition, type StaffRole } from '@pantheons/kernel';
import { dbActors, type Harness } from '@pantheons/testing/db';
import { GetDeliveryAddress, GetHelpArticle, ListEligibleStaff, SearchHelpArticles } from '../../src/infra/upstream';

const uuid = (): string => crypto.randomUUID();

export interface PractitionerFixture {
  readonly userId: string;
  readonly sessionId: string;
  readonly practitionerId: string;
  readonly actor: ActorContext;
}

export async function makePractitioner(h: Harness, aal: 'aal1' | 'aal2' = 'aal2'): Promise<PractitionerFixture> {
  const userId = uuid();
  const sessionId = uuid();
  const practitionerId = uuid();
  const tag = userId.slice(0, 8);
  await h.sql('app_system', `reset role;
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
      values ('${userId}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'canary-${tag}@example.test', now(), now(), now());
    insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held) values ('${userId}', 'app', now(), now(), array['practitioner']);
    insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
      values ('${sessionId}', '${userId}', 'practitioner', 'app', 'email_code', '${aal}', now(), now() + interval '12 hours', now() + interval '30 days');
    insert into profile.practitioners (id, user_id, professional_name) values ('${practitionerId}', '${userId}', 'Sample practitioner ${tag}');`);
  return { userId, sessionId, practitionerId, actor: dbActors.practitioner({ userId, sessionId, practitionerId, correlationId: uuid() }, aal) };
}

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

export const system = (job: `support.${string}` = 'support.int_test'): ActorContext => dbActors.system(job);

const err = (module: string) => ({ ok: false as const, error: { code: `${module}.DEPENDENCY_UNAVAILABLE`, category: 'dependency', messageKey: 'x', refCode: 'ERR-000000' } });

export interface UpstreamState {
  readonly deliveryByUser: Record<string, { recipientKind: 'practitioner' | 'lab_member' | 'staff'; closed?: boolean }>;
  readonly eligibleStaff: { userId: string; staffMemberId: string; firstName?: string }[];
  readonly articles: { documentVersionId: string; slug: string; title: string; snippet: string; score: number; bodyText: string }[];
}

export function upstreamFakes(state: UpstreamState): QueryDefinition[] {
  const def = (d: unknown, handler: (input: Record<string, unknown>) => unknown): QueryDefinition =>
    ({ descriptor: d, authorize: () => true, handler: async (_ctx: unknown, input: Record<string, unknown>) => handler(input) }) as unknown as QueryDefinition;
  return [
    def(GetDeliveryAddress, (input) => {
      const userId = String(input['userId'] ?? '');
      const d = state.deliveryByUser[userId];
      if (!d) return ok(null);
      return ok({ userId, recipientKind: d.recipientKind, practitionerId: null, labOrgId: null, locale: 'en', timeZone: 'UTC', address: `canary-${userId.slice(0, 8)}@example.test`, addressSha256: 'a'.repeat(64), contactPointId: null, changedAt: null, closed: d.closed ?? false });
    }),
    def(ListEligibleStaff, () => ok({ staff: state.eligibleStaff })),
    def(SearchHelpArticles, () => ok({ results: state.articles })),
    def(GetHelpArticle, (input) => {
      const a = state.articles.find((x) => x.slug === input['slug']);
      return ok(a ? { documentVersionId: a.documentVersionId, slug: a.slug, title: a.title, summary: a.snippet, bodyMarkdown: a.bodyText, category: null, accountPanels: [] } : null);
    }),
    def({ name: 'content.SearchHelpArticlesFallback' }, () => err('CONTENT')),
  ];
}
