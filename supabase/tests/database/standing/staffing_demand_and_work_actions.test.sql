-- 18 §2.2 `standing.decision_action_types` for the demand half of module 14 and both of module 15's actions
-- (migrations `20261016170000_standing_seed_staffing_demand_decision_actions.sql` and
-- `20261016170100_standing_seed_work_decision_actions.sql`; `35` R-112).
--
-- The sibling of `published_taxonomy_and_labs_actions.test.sql` section 2-3 and `vetting/decision_actions.test.sql`:
-- a catalogue row is not the claim worth testing — the claim is that the Decision Record each command records now
-- WRITES, through the real `standing.record_decision`, with the action, reason code, commitments and actor kind
-- that command actually passes. Before these migrations all fourteen answered
-- `STANDING.UNKNOWN_ACTION`, and because no `consequential` command may write without its DR (14 §8, 15 §5.1),
-- not one of them could complete: the whole offer → signature → placement path (E-17 → E-18 → E-20), every rate
-- raise and extension, the engagement wind-down's amendment, withdrawal, practitioner agreement, batch approval
-- and hours reduction, both referral outcomes, the matching-method publication, the brief-configuration publish
-- and the C1 outage credit.
--
-- `plan(n)` is explicit, per 37 §15 and the working agreement: a `no_plan()` file that loses its tail to one
-- un-trapped error still reports "all subtests passed".
begin;
select plan(36);

-- ---------------------------------------------------------------------------------------
-- 1. The rows exist, and own the flags the migration headers argue from the documents.
-- ---------------------------------------------------------------------------------------
select is((select count(*)::int from standing.decision_action_types
            where action = any (array['ENG-END/amend','ENG-END/approve_batch','ENG-END/hours_reduced',
                                      'ENG-END/practitioner_agreement','ENG-END/withdraw','MATCH-POLICY/publish',
                                      'PLACEMENT/extend','PLACEMENT/rate_raise','PLACEMENT/start',
                                      'REFERRAL/disqualify','REFERRAL/qualify','SIGN/engagement_document'])
              and owning_module = 'staffing'), 12,
          'standing.staffing_demand_decision_actions_seeded: all twelve demand-side actions of 14 §5.1 are catalogued to staffing');
select is((select count(*)::int from standing.decision_action_types
            where action = any (array['CONFIG/publish','TIME-CREDIT/outage']) and owning_module = 'work'), 2,
          'standing.work_decision_actions_seeded: both actions of 15 §3.4 and §5.1 are catalogued to work');

-- `is_adverse` is the flag that decides whether a `system` actor needs a human's authorising DR (18 §2.2, X6).
-- SIX of 14's and 15's actions are adverse to the practitioner. Three were here from the start: the partial
-- ending that takes contracted hours (14 §3.10, §4.9, D-03), the human-only referral disqualification
-- (14 §3.15, §4.12), and the rejection of a correction to the practitioner's own Work log, whose route to
-- contest it is 17's pay query from E-31 (15 §3.7, `20261016170200`).
--
-- Three more arrived with `20261016180100`, which catalogued the per-notice ending actions 14 builds at run time:
-- `ENG-END/client_paused`, `ENG-END/client_scope_reduced` and `ENG-END/quality`. They are adverse for the same
-- reason `hours_reduced` is, and they travel the same `_endings.ts` code path: each takes work away from the
-- practitioner, the first two for the client's reasons and the third as a judgement about them. The two that are
-- NOT adverse are the two that take nothing away — `ENG-END/engagement_complete` is the planned end date
-- arriving (like `project_complete`, already false) and `ENG-END/practitioner_request` is the practitioner's own
-- request. That migration's header argues each one from 14 §3.9, §4.11, §4.13 and §9.1.
--
-- The enumeration stays exact on purpose: a SEVENTH that appears without being argued for in a migration header
-- is a flag someone set by analogy, which is exactly what this assertion exists to catch — it caught these three
-- the moment they landed.
select results_eq(
  $$ select action from standing.decision_action_types
      where owning_module in ('staffing','work') and is_adverse and action not like 'INTAKE/%' and action not like 'PANEL/%'
      order by action $$,
  $$ values ('ENG-END/client_paused'), ('ENG-END/client_scope_reduced'), ('ENG-END/hours_reduced'),
            ('ENG-END/quality'), ('REFERRAL/disqualify'), ('TIME-CORR/reject') $$,
  'standing.staffing_demand_decision_actions_seeded: exactly the four endings that take work away, the referral disqualification and the rejected time correction are adverse');

-- `requires_second_approver` is true only where the document makes the two-person rule UNCONDITIONAL on the
-- transition that records the DR: 14 §3.6 (two approvers, always) and 15 §5.1/§6.1 + D-44. 14's other two-person
-- rules are conditional (Ops §0.5 `engagement.end_early` is scoped to "(early)", 25 §4.12), so an unconditional
-- flag would refuse the unconditional path.
select results_eq(
  $$ select action from standing.decision_action_types
      where owning_module in ('staffing','work') and requires_second_approver order by action $$,
  $$ values ('CONFIG/publish'), ('MATCH-POLICY/publish') $$,
  'standing.staffing_demand_decision_actions_seeded: only the two unconditional two-person publications require a second approver');

-- `is_c4`, `is_c10`, `requires_snapshot` and `requires_field_qualification` make the kernel demand evidence, a
-- review route, a rendered snapshot or a field qualification ON THE DR (18 §4.1 step 2). No staffing or work
-- command passes any of them — `modules/staffing/src/commands/_shared.ts` `DrInput` has no such field — so a true
-- flag would refuse the command outright. 14 §1.3 claims C4 for `ENG-END/quality` alone, which is not seeded.
select ok((select bool_and(not is_c4 and not is_c10 and not requires_snapshot and not requires_field_qualification)
             from standing.decision_action_types where owning_module in ('staffing','work')),
          'standing.staffing_demand_decision_actions_seeded: no staffing or work action demands evidence, a review route, a snapshot or a field gate');

-- `min_reasoning_chars` is the floor each command already enforces on its own `reasoning` input, so the database
-- never refuses reasoning a command accepted (the rule `20261010500000` set for labs); the catalogue default of 40
-- would refuse the ending commands' `min(20)`.
select is((select min_reasoning_chars from standing.decision_action_types where action = 'ENG-END/amend'), 20,
          'standing.staffing_demand_decision_actions_seeded: the ending actions accept the 20-character reasoning their commands accept');

-- ---------------------------------------------------------------------------------------
-- 2. The reason codes those actions pass are in the PUBLISHED taxonomy (18 §2.2; a published version is frozen,
--    so `standing.seed_reason_codes` publishes the next one). A missing code is `STANDING.REASON_CODE_NOT_CURRENT`
--    and refuses the command just as surely as a missing action.
-- ---------------------------------------------------------------------------------------
select is((select count(*)::int from standing.reason_codes c
             join standing.reason_code_versions v on v.id = c.reason_code_version_id
            where v.status = 'published' and c.is_active
              and (c.family, c.code) in (('MATCH-POLICY','publish'), ('PLACEMENT','start'), ('PLACEMENT','rate_raise'),
                                         ('PLACEMENT','extend'), ('SIGN','engagement_document'), ('REFERRAL','qualify'),
                                         ('REFERRAL','self_referral'), ('REFERRAL','spam'), ('REFERRAL','outside_window'),
                                         ('CONFIG','publish'), ('TIME-CREDIT','outage'))), 11,
          'standing.staffing_demand_reason_codes_seeded: all eleven new codes are live in the published taxonomy');
-- The five ending actions carry the NOTICE's own Ops §0.6 reason code and need no code of their own.
select is((select count(*)::int from standing.reason_codes c
             join standing.reason_code_versions v on v.id = c.reason_code_version_id
            where v.status = 'published' and c.is_active and c.family = 'ENG-END'
              and c.code = any (array['client_scope_reduced','client_paused','engagement_complete','quality','practitioner_request'])), 5,
          'standing.staffing_demand_reason_codes_seeded: the five Ops §0.6 ENG-END notice codes the ending actions pass are live');
-- Every reason code is `FAMILY/code`: `_record_decision` splits on `/` to resolve it, so a code that is not of
-- that shape can never resolve, and `ck_reason_codes__code` cannot even hold one.
select ok((select bool_and(code ~ '^[a-z][a-z0-9_]*$') from standing.reason_codes c
             join standing.reason_code_versions v on v.id = c.reason_code_version_id
            where v.status = 'published' and c.family in ('CONFIG','TIME-CREDIT','PLACEMENT','REFERRAL','SIGN','MATCH-POLICY')),
          'standing.staffing_demand_reason_codes_seeded: every code in these families is a resolvable FAMILY/code half');

-- ---------------------------------------------------------------------------------------
-- 3. End to end: the real `standing.record_decision`, with each command's own action, reason code, commitments,
--    subject type and actor kind. A returned `DR-…` ref is the proof; before the migrations each of these raised
--    STANDING.UNKNOWN_ACTION.
-- ---------------------------------------------------------------------------------------
select tests.make_staff(array['delivery_lead']) as lead \gset
select tests.make_staff(array['finance_approver']) as fin \gset
select tests.make_staff(array['supply_ops']) as supply \gset
select tests.make_staff(array['data_owner']) as owner \gset
select tests.make_practitioner() as prc \gset
select tests.practitioner_user(:'prc'::uuid) as prc_user \gset
select tests.make_tenant('CANARY-LAB-DRACT') as lab \gset

create function pg_temp.dr(p_module text, p_action text, p_reason text, p_subject text, p_actor jsonb,
                           p_commitments text[], p_reasoning text, p_extra jsonb default '{}'::jsonb)
returns text language plpgsql as $$
declare
  r text;
begin
  perform set_config('role', 'writer_' || p_module, true);
  select decision_record_ref into r from standing.record_decision(
    jsonb_build_object(
      'action', p_action, 'producerModule', p_module, 'commandName', p_module || '.Canary',
      'actor', p_actor, 'reasonCode', p_reason, 'reasoning', p_reasoning,
      'subject', jsonb_build_object('type', p_subject, 'id', gen_random_uuid()),
      'commitments', to_jsonb(p_commitments),
      'commandExecutionId', gen_random_uuid()) || p_extra);
  perform set_config('role', 'none', true);
  return r;
end $$;
grant execute on function pg_temp.dr(text, text, text, text, jsonb, text[], text, jsonb) to public;

\set staff_lead 'jsonb_build_object(''kind'', ''staff'', ''userId'', :\'lead\'::uuid, ''role'', ''delivery_lead'')'
\set DRREF '^DR-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$'

-- 14 §3.13 AmendEndingNotice: a later end date or a higher amount, never lower (C2). Reasoning is the command's
-- 20-character floor exactly, which the catalogue default of 40 would have refused.
select matches(pg_temp.dr('staffing', 'ENG-END/amend', 'ENG-END/client_scope_reduced', 'ending_notice',
                          jsonb_build_object('kind', 'staff', 'userId', :'lead'::uuid, 'role', 'delivery_lead'),
                          array['C2'], 'Client moved the date',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: ENG-END/amend records (14 §3.13)');

-- 14 §3.12 IssueEndingNotices with no second-approver condition: the batch approval DR with no approver, which a
-- `requires_second_approver = true` flag would have refused (Ops §0.5 scopes the rule to an early ending).
select matches(pg_temp.dr('staffing', 'ENG-END/approve_batch', 'ENG-END/engagement_complete', 'ending_notice_batch',
                          jsonb_build_object('kind', 'staff', 'userId', :'lead'::uuid, 'role', 'delivery_lead'),
                          array['C2'], 'Batch checked and approved for issue.',
                          jsonb_build_object('labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: ENG-END/approve_batch records without a second approver (14 §3.12)');
-- …and with one, for ApproveEndingNotices (14 §3.12 `pending_approval → approved`).
select matches(pg_temp.dr('staffing', 'ENG-END/approve_batch', 'ENG-END/quality', 'ending_notice_batch',
                          jsonb_build_object('kind', 'staff', 'userId', :'lead'::uuid, 'role', 'delivery_lead'),
                          array['C2','C4'], 'Quality batch approved by the second person.',
                          jsonb_build_object('labOrgId', :'lab'::uuid, 'secondApproverUserId', :'fin'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: ENG-END/approve_batch records a quality batch with its second approver and no evidence on the approval (14 §4.10 item 4)');

-- 14 §3.10, §4.9 ReducePlacementHours: adverse, so a human actor — the `finance_approver` who approves.
select matches(pg_temp.dr('staffing', 'ENG-END/hours_reduced', 'ENG-END/client_scope_reduced', 'placement',
                          jsonb_build_object('kind', 'staff', 'userId', :'fin'::uuid, 'role', 'finance_approver'),
                          array['C2'], 'Client cut the scope of this engagement.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid,
                                             'secondApproverUserId', :'lead'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: ENG-END/hours_reduced records under a human actor (14 §4.9)');

-- 14 §3.13, `35` R-060 AgreeToWithdrawEndingNotice: the practitioner's own agreement is the DR.
select matches(pg_temp.dr('staffing', 'ENG-END/practitioner_agreement', 'ENG-END/client_paused', 'ending_notice',
                          jsonb_build_object('kind', 'practitioner', 'userId', :'prc_user'::uuid),
                          array['C2'], 'The practitioner agreed to keep the engagement and have this notice withdrawn.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: ENG-END/practitioner_agreement records under the practitioner (E-40, R-060)');

-- 14 §3.13 WithdrawEndingNotice, authorised by the practitioner's agreement DR.
select matches(pg_temp.dr('staffing', 'ENG-END/withdraw', 'ENG-END/client_paused', 'ending_notice',
                          jsonb_build_object('kind', 'staff', 'userId', :'lead'::uuid, 'role', 'delivery_lead'),
                          array['C2'], 'The practitioner asked to keep the engagement.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: ENG-END/withdraw records (14 §3.13)');

-- 14 §3.6 PublishMatchingPolicy: two people, always.
select matches(pg_temp.dr('staffing', 'MATCH-POLICY/publish', 'MATCH-POLICY/publish', 'matching_policy_version',
                          jsonb_build_object('kind', 'staff', 'userId', :'owner'::uuid, 'role', 'data_owner'),
                          array['C17','C20'], 'Published the new tier order after the parity review.',
                          jsonb_build_object('secondApproverUserId', :'supply'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: MATCH-POLICY/publish records with its approver (14 §3.6)');

-- 14 §4.11 ExtendPlacement, §4.9 RaisePlacementRate (both human and the system engagement-wide raise), §4.7
-- StartPlacement (practitioner on the last-signature path, system on the command path).
select matches(pg_temp.dr('staffing', 'PLACEMENT/extend', 'PLACEMENT/extend', 'placement',
                          jsonb_build_object('kind', 'staff', 'userId', :'lead'::uuid, 'role', 'delivery_lead'),
                          array['C2'], 'The lab extended the engagement to the end of the quarter.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: PLACEMENT/extend records (14 §4.11)');
select matches(pg_temp.dr('staffing', 'PLACEMENT/rate_raise', 'PLACEMENT/rate_raise', 'placement',
                          jsonb_build_object('kind', 'staff', 'userId', :'fin'::uuid, 'role', 'finance_approver'),
                          array['C3'], 'Individual raise approved on the delivery lead''s proposal.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid,
                                             'secondApproverUserId', :'lead'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: PLACEMENT/rate_raise records the individual two-person raise (14 §4.9)');
select matches(pg_temp.dr('staffing', 'PLACEMENT/rate_raise', 'PLACEMENT/rate_raise', 'placement',
                          jsonb_build_object('kind', 'system', 'systemJob', 'staffing.on_engagement_rate_raised'),
                          array['C3'], 'The engagement rate was raised, so every live placement follows.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: PLACEMENT/rate_raise records the system engagement-wide raise with no approver (14 §4.9)');
select matches(pg_temp.dr('staffing', 'PLACEMENT/start', 'PLACEMENT/start', 'offer',
                          jsonb_build_object('kind', 'practitioner', 'userId', :'prc_user'::uuid),
                          array['C3','C19'], 'All engagement documents are signed; the accepted terms are locked (Rate Lock).',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: PLACEMENT/start records under the practitioner signing last (14 §4.7)');
select matches(pg_temp.dr('staffing', 'PLACEMENT/start', 'PLACEMENT/start', 'offer',
                          jsonb_build_object('kind', 'system', 'systemJob', 'staffing.start_placements'),
                          array['C3','C19'], 'All engagement documents are signed; the accepted terms are locked (Rate Lock).',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: PLACEMENT/start records under the system StartPlacement command (14 §5.1)');

-- 14 §4.7 SignEngagementDocuments: one DR per document, under the practitioner (C19).
select matches(pg_temp.dr('staffing', 'SIGN/engagement_document', 'SIGN/engagement_document', 'offer',
                          jsonb_build_object('kind', 'practitioner', 'userId', :'prc_user'::uuid),
                          array['C19'], 'Typed signature of engagement_terms for the accepted terms.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: SIGN/engagement_document records under the practitioner (14 §4.7, C19)');

-- 14 §3.15 QualifyReferral (system, rule-proposed) and DisqualifyReferral (human only), with each of the three
-- reason codes 14 §3.15 names and `ck_referrals__not_eligible_reason_code` already constrains.
select matches(pg_temp.dr('staffing', 'REFERRAL/qualify', 'REFERRAL/qualify', 'referral',
                          jsonb_build_object('kind', 'system', 'systemJob', 'staffing.qualify_referrals'),
                          array['C7'], 'The invitee met the published bonus condition.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'proposedByRule', 'referral_bonus_condition')),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: REFERRAL/qualify records under the system with its rule id (14 §3.15)');
select matches(pg_temp.dr('staffing', 'REFERRAL/disqualify', 'REFERRAL/self_referral', 'referral',
                          jsonb_build_object('kind', 'staff', 'userId', :'supply'::uuid, 'role', 'supply_ops'),
                          array['C7'], 'Same verified contact point as the referrer.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: REFERRAL/disqualify records with REFERRAL/self_referral (14 §3.15)');
select matches(pg_temp.dr('staffing', 'REFERRAL/disqualify', 'REFERRAL/spam', 'referral',
                          jsonb_build_object('kind', 'staff', 'userId', :'supply'::uuid, 'role', 'supply_ops'),
                          array['C7'], 'Unsolicited bulk invitations from this code.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: REFERRAL/disqualify records with REFERRAL/spam (14 §3.15)');
select matches(pg_temp.dr('staffing', 'REFERRAL/disqualify', 'REFERRAL/outside_window', 'referral',
                          jsonb_build_object('kind', 'staff', 'userId', :'supply'::uuid, 'role', 'supply_ops'),
                          array['C7'], 'The invitee signed up after the window closed.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid)),
               :'DRREF', 'standing.staffing_demand_decision_actions_seeded: REFERRAL/disqualify records with REFERRAL/outside_window (14 §3.15)');

-- 15 §3.4 PublishBriefConfigVersion (`draft → scheduled`): the judgment change on an open engagement, two people
-- per D-44, under either actor kind 15 §3.4's guard allows.
select matches(pg_temp.dr('work', 'CONFIG/publish', 'CONFIG/publish', 'brief_config_version',
                          jsonb_build_object('kind', 'staff', 'userId', :'lead'::uuid, 'role', 'delivery_lead'),
                          array['C3'], 'A judgment change to the brief configuration of an open engagement, carried by a Standard release.',
                          jsonb_build_object('labOrgId', :'lab'::uuid, 'secondApproverUserId', :'owner'::uuid)),
               :'DRREF', 'standing.work_decision_actions_seeded: CONFIG/publish records with its D-44 second approver (15 §3.4)');
select matches(pg_temp.dr('work', 'CONFIG/publish', 'CONFIG/publish', 'brief_config_version',
                          jsonb_build_object('kind', 'lab_member', 'userId', tests.lab_admin(:'lab'::uuid)),
                          array['C3'], 'A judgment change to the brief configuration of an open engagement, carried by a Standard release.',
                          jsonb_build_object('labOrgId', :'lab'::uuid, 'secondApproverUserId', :'lead'::uuid)),
               :'DRREF', 'standing.work_decision_actions_seeded: CONFIG/publish records under the lab approver 15 §3.4 allows');

-- 15 §4.13, §5.1 CreditOutageTime: system, favourable, both of its subjects (the credited session and the
-- incident the check found nothing for).
select matches(pg_temp.dr('work', 'TIME-CREDIT/outage', 'TIME-CREDIT/outage', 'work_session',
                          jsonb_build_object('kind', 'system', 'systemJob', 'work.credit_outage_time'),
                          array['C1'], 'Work log credit for time lost to platform incident INC-7Q2M4X.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.work_decision_actions_seeded: TIME-CREDIT/outage records a credited session under the system actor (15 §4.13)');
select matches(pg_temp.dr('work', 'TIME-CREDIT/outage', 'TIME-CREDIT/outage', 'incident',
                          jsonb_build_object('kind', 'system', 'systemJob', 'work.credit_outage_time'),
                          array['C1'], 'No Work log gaps overlapped platform incident INC-7Q2M4X.'),
               :'DRREF', 'standing.work_decision_actions_seeded: TIME-CREDIT/outage records the nothing-to-credit decision (15 §4.13)');

-- ---------------------------------------------------------------------------------------
-- 4. The flags are live controls, not decoration: each refusal below is the control the document asks for.
-- ---------------------------------------------------------------------------------------
-- 14 §3.6: two people, always.
select throws_like($$ select pg_temp.dr('staffing', 'MATCH-POLICY/publish', 'MATCH-POLICY/publish',
                        'matching_policy_version',
                        jsonb_build_object('kind', 'staff', 'userId', tests.make_staff(array['data_owner']), 'role', 'data_owner'),
                        array['C17','C20'], 'Published without an approver.') $$,
                   '%STANDING.SECOND_APPROVER_REQUIRED%',
                   'standing.staffing_demand_decision_actions_seeded: MATCH-POLICY/publish is refused without a second approver (14 §3.6)');
-- 15 §5.1, D-44: the catalogue flag is the only place the two-person rule on a judgment publish is enforced.
select throws_like($$ select pg_temp.dr('work', 'CONFIG/publish', 'CONFIG/publish', 'brief_config_version',
                        jsonb_build_object('kind', 'staff', 'userId', tests.make_staff(array['delivery_lead']), 'role', 'delivery_lead'),
                        array['C3'], 'A judgment change with no approver named.') $$,
                   '%STANDING.SECOND_APPROVER_REQUIRED%',
                   'standing.work_decision_actions_seeded: CONFIG/publish is refused without the D-44 second approver (15 §5.1, §6.1)');
-- 14 §3.15, §4.12: "only a human `DisqualifyReferral` with a reason denies a bonus"; self-referral signals "are
-- only signals". Two flags say so here and the earlier of the two answers: `allowed_actor_kinds` is `{staff}`, so
-- a detector is refused by actor kind before `is_adverse` can ask it for an authorising human DR (18 §2.2, X6).
select throws_like($$ select pg_temp.dr('staffing', 'REFERRAL/disqualify', 'REFERRAL/spam', 'referral',
                        jsonb_build_object('kind', 'system', 'systemJob', 'staffing.detect_self_referrals'),
                        array['C7'], 'A detector decided this one on its own.') $$,
                   '%STANDING.ACTOR_KIND_NOT_ALLOWED%',
                   'standing.staffing_demand_decision_actions_seeded: REFERRAL/disqualify is refused to a detector: only a human denies a bonus (14 §3.15, §4.12)');
-- 14 §4.9/X6: the system may issue a blocked hours-reduction notice on retry, but only carrying the human
-- approval DR of its batch.
select throws_like($$ select pg_temp.dr('staffing', 'ENG-END/hours_reduced', 'ENG-END/client_scope_reduced', 'placement',
                        jsonb_build_object('kind', 'system', 'systemJob', 'staffing.issue_ending_notices'),
                        array['C2'], 'A job reduced the hours by itself.') $$,
                   '%STANDING.AUTOMATED_ACTOR_NOT_ALLOWED%',
                   'standing.staffing_demand_decision_actions_seeded: ENG-END/hours_reduced is refused to a system actor with no authorising human DR (X6)');
-- `default_commitments` ⊆ the command's commitments (18 §4.1 step 2): a command may add commitments, never drop one.
select throws_like($$ select pg_temp.dr('staffing', 'PLACEMENT/start', 'PLACEMENT/start', 'offer',
                        jsonb_build_object('kind', 'system', 'systemJob', 'staffing.start_placements'),
                        array['C3'], 'All engagement documents are signed; the accepted terms are locked (Rate Lock).') $$,
                   '%STANDING.COMMITMENTS_REMOVED%',
                   'standing.staffing_demand_decision_actions_seeded: PLACEMENT/start cannot drop C19 from its commitments');
-- An actor kind the document does not name is refused (18 §2.2 `allowed_actor_kinds`): a referral is never
-- qualified by a person on A-05, 14 §3.15 names `QualifyReferral (system)`.
select throws_like($$ select pg_temp.dr('staffing', 'REFERRAL/qualify', 'REFERRAL/qualify', 'referral',
                        jsonb_build_object('kind', 'staff', 'userId', tests.make_staff(array['supply_ops']), 'role', 'supply_ops'),
                        array['C7'], 'A staff member qualified this referral by hand.') $$,
                   '%STANDING.ACTOR_KIND_NOT_ALLOWED%',
                   'standing.staffing_demand_decision_actions_seeded: REFERRAL/qualify is refused to a staff actor (14 §3.15)');

select finish();
rollback;
