/**
 * staffing.ExportPractitionerData (14 §5.2; 10 exporter; 34 §9.4, R-125): every staffing part for one practitioner,
 * read-only, as `app_system`. Signature texts are the person's own entries; no other person's data.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { ExportPractitionerData } from '@pantheons/contracts/staffing';
import { isSystemActor } from '../domain/authz';
import { sql } from '../infra/db';

const PARTS: Readonly<Record<string, string>> = {
  panel_memberships: 'select id, panel_id, status, waitlisted_at, admitted_at, expected_admission_on, inactive_reason from staffing.panel_memberships where practitioner_id = $1',
  waitlist_links: 'select id, panel_id, status, confirmed_at, unsubscribed_at from staffing.waitlist_subscriptions where converted_practitioner_id = $1',
  offers: 'select id, ref, engagement_id, status, sent_at, accepted_at, declined_at, decline_reason_codes, expires_at from staffing.offers where practitioner_id = $1',
  offer_revisions: 'select r.offer_id, r.revision_no, r.terms, r.terms_sha256, r.pays_less, r.recorded_at from staffing.offer_revisions r join staffing.offers o on o.id = r.offer_id where o.practitioner_id = $1',
  signatures: `select s.offer_id, s.document_kind, s.document_sha256, s.signed_at, t.body as typed_name from staffing.document_signatures s join staffing.offers o on o.id = s.offer_id
               left join staffing.document_signature_texts t on t.sha256 = s.typed_name_sha256 where o.practitioner_id = $1 and s.signer_kind = 'practitioner'`,
  placements: 'select id, engagement_id, status, locked_rate_minor::text, currency, rate_unit, notice_days, start_on, planned_end_on, ended_on, end_kind from staffing.placements where practitioner_id = $1',
  rate_changes: 'select c.placement_id, c.change_kind, c.old_rate_minor::text, c.new_rate_minor::text, c.effective_on from staffing.placement_rate_changes c join staffing.placements p on p.id = c.placement_id where p.practitioner_id = $1',
  onboarding_steps: 'select s.placement_id, s.kind, s.status, s.completed_at from staffing.placement_onboarding_steps s join staffing.placements p on p.id = s.placement_id where p.practitioner_id = $1',
  ending_notices: 'select id, ref, kind, reason_code, status, issued_on, end_on, shortfall_days, wind_down_minor::text, currency, acknowledged_at from staffing.ending_notices where practitioner_id = $1',
  ending_notice_amendments: 'select a.ending_notice_id, a.amendment_no, a.old_end_on, a.new_end_on, a.old_wind_down_minor::text, a.new_wind_down_minor::text from staffing.ending_notice_amendments a join staffing.ending_notices n on n.id = a.ending_notice_id where n.practitioner_id = $1',
  referrals: 'select r.id, r.status, r.attributed_at, r.qualified_at from staffing.referrals r join staffing.referral_codes c on c.id = r.referral_code_id where c.referrer_practitioner_id = $1 or r.invitee_practitioner_id = $1',
};

export const exportPractitionerData = defineQuery(ExportPractitionerData, {
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const parts: Record<string, Record<string, unknown>[]> = {};
    for (const [name, text] of Object.entries(PARTS)) {
      const rows = await sql(ctx.tx).unsafe<Record<string, unknown>[]>(text, [input.practitionerId]);
      parts[name] = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])));
    }
    return ok({ parts });
  },
});
