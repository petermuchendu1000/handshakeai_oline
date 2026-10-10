-- module: quality (plus a platform.sla_definitions draft)
-- class: expand
-- forward-fix: the method is re-published through quality.PublishAgreementMethodVersion (a new version supersedes this
-- one); the SLA draft is activated by 25 once Legal signs the C10 wording (A-27). Neither row is deleted.
--
-- Two reference rows the module needs at rest:
--   1. The active agreement method `AGR-1` (16 §4.8.11). ComputeAgreement reads the active `AGR` method for every run,
--      so without it every run fails QUALITY.METHOD_NOT_ACTIVE. Normally PublishAgreementMethodVersion creates it, but
--      that is a two-person DR against a published reason-code taxonomy that does not exist in a fresh database, so the
--      canonical v1 is seeded directly as active. `spec_sha256` is the SHA-256 of the canonical JSON of `spec`
--      (16 §4.8.11, matching quality/domain/agreement.ts `canonicalJson`), so run seeds are stable.
--   2. `SLA-CHALLENGE` (C10, 16 §4.3): the challenge decision clock. It carries commitment C10, so it stays `draft`
--      until 25 records the A-27 sign-off with the Legal-approved wording; until then StartClock('SLA-CHALLENGE')
--      has no active definition and challenges record no clock (fail closed, reported).

-- 1. AGR-1 agreement method (active) ------------------------------------------------------------------------------
-- The status transition guard forbids inserting straight into `active` (draft → active only), so the row is created
-- as a draft and activated in place, exactly as PublishAgreementMethodVersion would.
insert into quality.agreement_methods (method_key, version_no, status, spec, spec_sha256, plain_summary)
values (
  'AGR', 1, 'draft',
  '{"ci":{"confidence":0.95,"method":"bootstrap_bca","replicates":2000},"method_key":"AGR","primary_coefficient":"krippendorff_alpha","thresholds":{"min_units":30,"preliminary_units":200},"version_no":1}'::jsonb,
  quality.sha256_hex('{"ci":{"confidence":0.95,"method":"bootstrap_bca","replicates":2000},"method_key":"AGR","primary_coefficient":"krippendorff_alpha","thresholds":{"min_units":30,"preliminary_units":200},"version_no":1}'),
  'Agreement is Krippendorff''s alpha on the rating units of each brief type, with 95% BCa bootstrap intervals clustered by item (16 §4.8). A figure is reportable at 30 or more units and 5 or more raters, preliminary below 200 units, and is always shown against its measured expert ceiling.'
)
on conflict (method_key, version_no) do nothing;
-- Activation needs approver + DR + activated_at (ck_agreement_methods__published). No DR exists in a fresh database,
-- so the platform nil actor stands in for the system activation of seeded reference data.
update quality.agreement_methods
   set status = 'active', activated_at = pg_catalog.now(),
       approved_by_user_id = '00000000-0000-0000-0000-000000000000', decision_record_id = '00000000-0000-0000-0000-000000000000'
 where method_key = 'AGR' and version_no = 1 and status = 'draft';

-- 2. SLA-CHALLENGE definition (draft; C10 needs A-27 sign-off before it is active) --------------------------------
insert into platform.sla_definitions (clock_code, version_no, status, name, starts_on, stops_on, unit,
    target_parameter_key, at_risk_fraction_bps, calendar_rule, allows_explicit_due_at, allowed_pause_reasons,
    allowed_extension_reasons, commitment_ids, owner_module, practitioner_page_id)
values (
  'SLA-CHALLENGE', 1, 'draft', 'Challenge decision by a second Referee', 'SubmitChallenge / AssignSecondReferee',
  'DecideChallenge', 'business_days', 'C10.challenge_sla_business_days', 8000, 'contracting_entity', false,
  '{}'::text[], '{}'::text[], '{C10}'::text[], 'quality', 'E-28'
)
on conflict (clock_code, version_no) do nothing;
