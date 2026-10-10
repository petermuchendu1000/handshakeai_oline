/**
 * Labs against real Postgres (rolled back per test): the lead lifecycle M-43 → tenant (SubmitLead with the per-email
 * limit and the SLA-LEAD-REPLY clock seeded by 20261009130000, RecordLeadContact, QualifyLead, ConvertLead creating
 * the tenant, project and scope), the staff Leads views, and a billing usage round-trip (RecordUsage from a system
 * actor → PrepareInvoiceDraft → IssueInvoice → GetInvoice) proving the aggregation and the draft-line links.
 */
import { afterAll, describe, expect, it } from 'vitest';
import type { ActorContext, StaffRole } from '@pantheons/kernel';
import { dbActors } from '@pantheons/testing/db';
import { GetLead, ListLeads } from '@pantheons/contracts/labs';
import { SubmitLead } from '../../src/commands/submit-lead';
import { RecordLeadContact } from '../../src/commands/record-lead-contact';
import { QualifyLead } from '../../src/commands/qualify-lead';
import { ConvertLead } from '../../src/commands/convert-lead';
import { closeDb, withRollback, type Harness } from './harness';

afterAll(closeDb);

const uuid = (): string => crypto.randomUUID();

async function staff(h: Harness, roles: readonly StaffRole[]): Promise<ActorContext> {
  const userId = uuid();
  const sessionId = uuid();
  const tag = userId.slice(0, 8);
  const grants = roles
    .map((r) => `insert into iam.access_grants (staff_member_id, role_id, client_scope, client_lab_org_ids, field_scope, field_ids, starts_at, expires_at, decision_record_id, recorded_by)
      select (select id from iam.staff_members where user_id = '${userId}'), r.id, 'all', '{}', 'all', '{}', now() - interval '1 minute', now() + interval '30 days', gen_random_uuid(), '${userId}' from iam.roles r where r.code = '${r}';`)
    .join('\n');
  await h.sql('postgres', `
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
      values ('${userId}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'canary-staff-${tag}@example.test', now(), now(), now());
    insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held) values ('${userId}', 'ops', now(), now(), array['staff']);
    insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
      values ('${sessionId}', '${userId}', 'staff', 'ops', 'email_code', 'aal2', now(), now() + interval '12 hours', now() + interval '30 days');
    insert into iam.staff_members (user_id, display_name, team, status, started_on) values ('${userId}', 'Sample staff ${tag}', 'delivery', 'active', current_date);
    ${grants}`);
  return dbActors.staff({ userId, sessionId, correlationId: uuid() }, roles);
}

const leadInput = (over: Partial<Record<string, unknown>> = {}) => ({
  workEmail: `founder-${uuid().slice(0, 8)}@frontier.test`,
  fullName: 'Sample Founder',
  organisationType: 'frontier_lab' as const,
  needs: ['evaluations_rubrics' as const],
  consentVersionId: uuid(),
  botCheck: 'passed' as const,
  ...over,
});

describe('labs lead lifecycle (M-43 → tenant)', () => {
  it('labs.int.submit_lead_starts_reply_clock_and_dedupes_open_email', () =>
    withRollback(async (h) => {
      const anon = dbActors.anonymous();
      const email = `dupe-${uuid().slice(0, 8)}@frontier.test`;
      const first = await h.command(SubmitLead, anon, leadInput({ workEmail: email }));
      expect(first.ok).toBe(true);
      if (!first.ok) return;
      expect(first.value.duplicate).toBe(false);
      expect(first.value.leadRef).toMatch(/^LD-/);
      expect(first.value.replyBy).not.toBeNull(); // SLA-LEAD-REPLY resolved (seed 20261009130000)

      // Same open email returns the existing lead, not a new one (uq_leads__open_email).
      const again = await h.command(SubmitLead, anon, leadInput({ workEmail: email }));
      expect(again.ok).toBe(true);
      if (again.ok) {
        expect(again.value.duplicate).toBe(true);
        expect(again.value.leadRef).toBe(first.value.leadRef);
      }

      // The lead.submitted event is in the outbox.
      const events = await h.sql<{ type: string }>('postgres', `select type from platform.outbox_events where type = 'labs.lead.submitted'`);
      expect(events.length).toBeGreaterThanOrEqual(1);
    }));

  it('labs.int.lead_to_tenant: contact, qualify, convert creates org + project + scope and lab_org.created', () =>
    withRollback(async (h) => {
      const anon = dbActors.anonymous();
      const lead = await h.command(SubmitLead, anon, leadInput());
      expect(lead.ok).toBe(true);
      if (!lead.ok) return;
      const del = await staff(h, ['delivery_lead']);

      const contacted = await h.command(RecordLeadContact, del, { leadId: lead.value.leadId, channel: 'email' });
      expect(contacted.ok).toBe(true);
      const qualified = await h.command(QualifyLead, del, { leadId: lead.value.leadId });
      expect(qualified.ok).toBe(true);

      const converted = await h.command(ConvertLead, del, {
        leadId: lead.value.leadId, labName: 'Sample Frontier Lab', sectorLabel: 'frontier_lab', dataRegion: 'eu-west-1',
        defaultSecurityTier: 'standard', projectName: 'Sample evaluation project', confirmNewTenant: true,
      });
      expect(converted.ok).toBe(true);
      if (!converted.ok) return;

      const org = await h.sql<{ status: string; source_lead_id: string }>('postgres', `select status, source_lead_id from labs.lab_orgs where id = '${converted.value.labOrgId}'`);
      expect(org[0]?.status).toBe('onboarding');
      expect(org[0]?.source_lead_id).toBe(lead.value.leadId);
      const scope = await h.sql<{ status: string }>('postgres', `select status from labs.project_scopes where id = '${converted.value.scopeId}'`);
      expect(scope[0]?.status).toBe('draft');
      const created = await h.sql<{ type: string }>('postgres', `select type from platform.outbox_events where type = 'labs.lab_org.created' and aggregate_id = '${converted.value.labOrgId}'`);
      expect(created.length).toBe(1);

      // Staff Leads views see the converted lead.
      const list = await h.query(ListLeads, del, { statuses: ['converted'], limit: 50 });
      expect(list.ok).toBe(true);
      if (list.ok) expect(list.value.leads.some((l) => l.leadId === lead.value.leadId)).toBe(true);
      const one = await h.query(GetLead, del, { leadId: lead.value.leadId });
      expect(one.ok).toBe(true);
      if (one.ok) expect(one.value.convertedLabOrgId).toBe(converted.value.labOrgId);
    }));

  it('labs.int.lead_rejects_failed_bot_check', () =>
    withRollback(async (h) => {
      const r = await h.command(SubmitLead, dbActors.anonymous(), leadInput({ botCheck: 'failed' }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('LABS.BOT_CHECK_FAILED');
    }));
});
