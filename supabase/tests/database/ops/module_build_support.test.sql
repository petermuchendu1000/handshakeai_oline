-- 25 build support: the evidence-locker visibility columns, public parameter keys and reads, ops-owned A-01 queues,
-- the operational parameters, module 25's decision actions and reason codes, and the app.* staffing/precision helpers.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- ---------------------------------------------------------------------------------------
-- Evidence-locker visibility (G7): a hidden item needs a redaction reason
-- ---------------------------------------------------------------------------------------
select has_column('ops', 'case_evidence_links', 'is_practitioner_visible', 'locker links record practitioner visibility');
select has_column('ops', 'case_evidence_links', 'redaction_reason_code', 'locker links carry a redaction reason');

-- ---------------------------------------------------------------------------------------
-- Operational parameters of 25 §2.2.24 (platform.config_parameters)
-- ---------------------------------------------------------------------------------------
select is((select value from platform.get_parameter('ops.welfare_small_n')), '5'::jsonb, 'ops.welfare_small_n defaults to 5');
select is((select value from platform.get_parameter('ops.signoff_min_distinct_people')), '2'::jsonb, 'ops.signoff_min_distinct_people is 2 (35 R-087)');
select is((select value from platform.get_parameter('ops.two_person_min_eligible_humans')), '2'::jsonb, 'ops.two_person_min_eligible_humans is 2 (K4, D-73)');
select ok((select value is not null from platform.get_parameter('ops.min_reasoning_chars')), 'ops.min_reasoning_chars is seeded');

-- ---------------------------------------------------------------------------------------
-- Public parameter keys and the public reads (anon)
-- ---------------------------------------------------------------------------------------
select ok((select count(*) >= 3 from ops.public_parameter_keys), 'public parameter keys are seeded');
select tests.act_as_anon();
select ok((select count(*) = 22 from ops.commitment_status_public_rows()), 'ops.commitment_status_public_rows returns all 22 commitments to anon');
select throws_like($$ select * from ops.get_public_commitment_parameter('C4.protective_lock_notify_minutes') $$,
                   'OPS.PARAMETER_NOT_PUBLIC%', 'a non-public key is refused through the public read');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------
-- Ops-owned A-01 queues
-- ---------------------------------------------------------------------------------------
select ok((select count(*) = 3 from ops.queue_definitions where owning_module = 'ops'),
          'the three ops queues (ts_signals, lock_reviews, welfare) are defined');
select is((select permission from ops.queue_definitions where queue_key = 'welfare'), 'welfare_individual:read',
          'the welfare queue needs welfare_individual:read');

-- ---------------------------------------------------------------------------------------
-- Module 25's decision actions and reason codes (35 R-112)
-- ---------------------------------------------------------------------------------------
select ok((select allowed_actor_kinds @> array['system'] from standing.decision_action_types where action = 'TS-CASE/close'),
          'TS-CASE/close may be recorded by the appeal system consumer');
select ok((select allowed_actor_kinds @> array['practitioner'] from standing.decision_action_types where action = 'PROTECT/lock'),
          'PROTECT/lock may be recorded by the practitioner (self-report)');
select ok((select count(*) >= 5 from standing.reason_codes c join standing.reason_code_versions v on v.id = c.reason_code_version_id where c.family = 'COMMIT'),
          'COMMIT reason codes are seeded');
select ok((select bool_or(practitioner_label_key is not null) from standing.reason_codes where family = 'FRAUD'),
          'FRAUD reason codes carry practitioner labels');

-- ---------------------------------------------------------------------------------------
-- Staffing-sufficiency and precision helpers
-- ---------------------------------------------------------------------------------------
select tests.make_staff(array['ts_lead']) as lead1 \gset
select tests.make_staff(array['ts_lead']) as lead2 \gset
select ok((select app.eligible_staff_count(array['ts_lead']) >= 2), 'app.eligible_staff_count counts distinct active ts_lead grants');
select is(app.eligible_staff_count(array['role_that_does_not_exist']), 0, 'an unknown role has no eligible people');
select ok((select count(*) = 0 from ops.rule_precision_v where triaged < 0), 'ops.rule_precision_v is readable and never negative');

select * from finish();
rollback;
