-- 25 Trust & Safety: rule inputs (C9), cases and separation of duties (OTS-15), restriction proposals and approvals
-- (C4, G1–G10), the C16 authenticity gate, fraud findings (C5), protective locks (C4) and lab isolation (C20).
begin;
create extension if not exists pgtap with schema extensions;
select plan(48);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.practitioner_user(:'prc') as prc_user \gset
select tests.make_staff(array['ts_investigator']) as inv \gset
select tests.make_staff(array['ts_investigator']) as inv_conflicted \gset
select tests.make_staff(array['ts_lead']) as lead \gset
select tests.make_staff(array['legal_approver']) as legal \gset
select tests.make_staff(array['support_agent']) as support \gset

-- Erasable case text; returns its hash (00 §8.4).
create function pg_temp.txt(p_body text) returns text language plpgsql as $$
declare v text := encode(sha256(convert_to(p_body, 'UTF8')), 'hex');
begin
  perform set_config('role', 'writer_ops', true);
  insert into ops.case_texts (sha256, body) values (v, p_body) on conflict (sha256) do nothing;
  perform set_config('role', 'none', true);
  return v;
end $$;
grant execute on function pg_temp.txt(text) to public;

-- ---------------------------------------------------------------------------------------
-- C9: rule inputs come from the catalogue only; spyware inputs are seeded forbidden
-- ---------------------------------------------------------------------------------------
select ok((select count(*) >= 12 from ops.signal_input_catalogue where c9_class = 'forbidden'),
          'ops.c9.forbidden_inputs_seeded: the spyware inputs are seeded as forbidden');
select ok((select bool_and(c9_class = 'forbidden') from ops.signal_input_catalogue
            where input_key in ('input.keystrokes','screen.screenshot','screen.capture','media.webcam','media.microphone')),
          'ops.c9.forbidden_inputs_seeded: keystrokes, screenshots, screen capture, webcam and microphone are forbidden');
select throws_like($$ update ops.signal_input_catalogue set c9_class = 'allowed', source_module = 'work' where input_key = 'input.keystrokes' $$,
                   'OPS.RULE_INPUT_FORBIDDEN%', 'ops.c9.forbidden_inputs_seeded: a forbidden input is never reclassified');

select tests.act_as_writer('ops');
insert into ops.ts_rules (rule_key, version_no, signal_type, severity_default, detector_kind, description_key, params,
                          params_schema_version, evaluation_mode)
values ('keystroke_rule', 1, 'account_sharing', 'medium', 'heuristic', 'ops.rule.keystroke', '{}', 1, 'event'),
       ('paste_rule', 1, 'account_sharing', 'medium', 'heuristic', 'ops.rule.paste', '{}', 1, 'event'),
       ('session_overlap', 1, 'overlapping_work_sessions', 'medium', 'threshold', 'ops.rule.overlap', '{}', 1, 'batch');
insert into ops.ts_rule_inputs (rule_id, input_key)
select id, case rule_key when 'keystroke_rule' then 'input.keystrokes' when 'paste_rule' then 'work.paste_event_count'
                         else 'work_log.session_intervals' end
  from ops.ts_rules;
select throws_like($$ update ops.ts_rules set status = 'active', activated_at = now(), activated_by = gen_random_uuid() where rule_key = 'keystroke_rule' $$,
                   'OPS.RULE_INPUT_FORBIDDEN%', 'ops.c9.rule_inputs_allowed_only: a rule reading a forbidden input cannot be activated');
select throws_like($$ update ops.ts_rules set status = 'active', activated_at = now(), activated_by = gen_random_uuid() where rule_key = 'paste_rule' $$,
                   'OPS.RULE_INPUT_FORBIDDEN%', 'ops.c9.rule_inputs_allowed_only: an undisclosed disclosure_required input cannot be activated');
select lives_ok($$ update ops.ts_rules set status = 'active', activated_at = now(), activated_by = gen_random_uuid() where rule_key = 'session_overlap' $$,
                'ops.c9.rule_inputs_allowed_only: a rule reading only allowed inputs activates');
select throws_like($$ insert into ops.ts_rule_inputs (rule_id, input_key)
                      select id, 'auth.sign_in_events' from ops.ts_rules where rule_key = 'session_overlap' $$,
                   'OPS.RULE_IMMUTABLE%', 'ops.c9.rule_inputs_allowed_only: an active rule''s inputs never change');
select throws_ok($$ insert into ops.ts_rule_inputs (rule_id, input_key)
                    select id, 'device.gyroscope' from ops.ts_rules where rule_key = 'paste_rule' $$,
                 '23503', null, 'ops.c9.rule_inputs_allowed_only: an input outside the catalogue is refused');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------
-- Signal and case (lab A); separation of duties
-- ---------------------------------------------------------------------------------------
select tests.act_as_writer('ops');
insert into ops.ts_signals (source_kind, signal_type, severity, subject_practitioner_id, lab_org_id, reporter_kind, facts,
                            facts_schema_version, detected_at, dedupe_key)
values ('report', 'account_sharing', 'medium', :'prc', :'lab_a', 'lab_member', '{"brief":"B-1"}', 1, now(), 'test:sig:1')
returning id as sig \gset
insert into ops.ts_cases (ref, case_type, subject_practitioner_id, lab_org_id, origin, assigned_investigator_id, opened_dr_id)
values ('TS-AAAAA1', 'account_sharing', :'prc', :'lab_a', 'signal', :'inv', gen_random_uuid())
returning id as tsc \gset
insert into ops.case_signals (case_id, signal_id) values (:'tsc', :'sig');
select lives_ok(format($$ select standing.compute_conflict_exclusions('ts_case', %L,
                          jsonb_build_array(jsonb_build_object('userId', %L, 'rule', 'declared_conflict'),
                                            jsonb_build_object('userId', %L, 'rule', 'is_subject')), 'test') $$,
                       :'tsc', :'inv_conflicted', :'prc_user'),
                'ops.sod.self_and_excluded_refused: the case''s exclusion set is computed');
select throws_like(format($$ update ops.ts_cases set assigned_investigator_id = %L where id = %L $$, :'inv_conflicted', :'tsc'),
                   'OPS.ACTOR_EXCLUDED%', 'ops.sod.self_and_excluded_refused: an excluded investigator cannot be assigned');
select throws_like(format($$ update ops.ts_cases set assigned_investigator_id = %L where id = %L $$, :'prc_user', :'tsc'),
                   'OPS.ACTOR_EXCLUDED%', 'ops.sod.self_and_excluded_refused: the subject is never assigned their own case');
select throws_like(format($$ update ops.ts_cases set case_type = 'fraud' where id = %L $$, :'tsc'),
                   'OPS.CASE_IMMUTABLE%', 'ops.ts_cases: the facts of a case never change');
select tests.reset_actor();

select pg_temp.txt('Two identities worked on brief B-1 from one account during the week of 3 March.') as stmt \gset
select pg_temp.txt('The account was shared; new briefs are paused while the review runs.') as rsn \gset
select tests.act_as_writer('ops');
insert into ops.case_findings (case_id, finding_no, kind, finding_category, rule_ref_kind, rule_ref, statement_sha256)
values (:'tsc', 1, 'assert', 'conduct', 'agreement_clause', 'PA 7.2', :'stmt') returning id as fnd \gset
insert into ops.case_findings (case_id, finding_no, kind, finding_category, rule_ref_kind, rule_ref, statement_sha256)
values (:'tsc', 2, 'assert', 'identity', 'agreement_clause', 'PA 3.1', :'stmt') returning id as fnd_identity \gset
select tests.reset_actor();

-- Proposal input; each case breaks one guard.
create temp table pin on commit drop as
select jsonb_build_object('reason_specific', true, 'evidence_visible_or_redacted', true, 'review_route_shown', true,
                          'pay_effect_stated', true, 'no_banned_words', true, 'dr_id_placeholder', true) as checklist;
grant select on pin to public;
create function pg_temp.propose(p_case uuid, p_by uuid, p_version int, p_checklist jsonb default null, p_scope text default 'new_briefs')
returns uuid language plpgsql as $$
declare v uuid;
begin
  perform set_config('role', 'writer_ops', true);
  insert into ops.proposed_actions (case_id, version_no, status, restriction_scope, is_interim, review_on, reason_code, reason_code_version,
    reasoning_sha256, evidence_item_ids, pay_effect, notice_template_version_id, practitioner_snapshot_sha256, preview_checklist,
    preview_checklist_schema_version, proposed_by, proposed_at)
  values (p_case, p_version, 'proposed', p_scope, false, current_date + 10, 'RESTRICT/account_sharing', 1,
    current_setting('test.rsn'), array[gen_random_uuid()], 'none', gen_random_uuid(), repeat('c', 64),
    coalesce(p_checklist, (select checklist from pin)), 1, p_by, now())
  returning id into v;
  perform set_config('role', 'none', true);
  return v;
end $$;
grant execute on function pg_temp.propose(uuid, uuid, int, jsonb, text) to public;
select set_config('test.rsn', :'rsn', true) as _r \gset

select throws_like(format($$ select pg_temp.propose(%L, %L, 1) $$, :'tsc', :'inv'), 'OPS.FINDING_REQUIRES_EVIDENCE%',
                   'ops.c4.restriction_requires_evidence_reasoning_review_route: a finding rests on evidence that is not a rule output');
select tests.act_as_writer('ops');
insert into ops.case_evidence_links (case_id, finding_id, evidence_item_id, evidence_role, action)
values (:'tsc', :'fnd', gen_random_uuid(), 'primary', 'link'), (:'tsc', :'fnd_identity', gen_random_uuid(), 'primary', 'link');
select tests.reset_actor();
select throws_like(format($$ select pg_temp.propose(%L, %L, 1) $$, :'tsc', :'inv'), 'OPS.PRACTITIONER_ACCOUNT_MISSING%',
                   'ops.c4.restriction_requires_evidence_reasoning_review_route: the practitioner''s account is asked for first');
select tests.act_as_writer('ops');
update ops.ts_cases set account_request_status = 'requested', account_requested_at = now() - interval '3 days',
                        account_response_due_at = now() - interval '1 day' where id = :'tsc';
select tests.reset_actor();
select throws_like(format($$ select pg_temp.propose(%L, %L, 1, '{"reason_specific":true}') $$, :'tsc', :'inv'), 'OPS.PREVIEW_CHECKLIST_INCOMPLETE%',
                   'ops.c4.restriction_requires_evidence_reasoning_review_route: every preview check passes before proposing');
select throws_like(format($$ select pg_temp.propose(%L, %L, 1, null, 'account') $$, :'tsc', :'inv'), 'OPS.SCOPE_NOT_LEAST_RESTRICTIVE%',
                   'ops.c4.restriction_requires_evidence_reasoning_review_route: an account-wide proposal states the least-restrictive rationale');
select throws_like(format($$ select pg_temp.propose(%L, %L, 1) $$, :'tsc', :'inv_conflicted'), 'OPS.ACTOR_EXCLUDED%',
                   'ops.sod.self_and_excluded_refused: an excluded person cannot propose');
select pg_temp.propose(:'tsc', :'inv', 1) as pa \gset
select tests.act_as_writer('ops');
update ops.ts_cases set stage = 'restriction_proposed', active_proposal_id = :'pa' where id = :'tsc';
select throws_like(format($$ update ops.proposed_actions set restriction_scope = 'referee' where id = %L $$, :'pa'),
                   'OPS.PROPOSAL_IMMUTABLE%', 'ops.c4.two_person_restriction: a proposal is frozen once proposed');
select throws_like(format($$ update ops.proposed_actions set status = 'approved', approved_by = %L, approved_at = now(), decision_dr_id = gen_random_uuid(),
                             account_review_id = gen_random_uuid(), restriction_id = gen_random_uuid() where id = %L $$, :'inv', :'pa'),
                   'OPS.SECOND_APPROVER_REQUIRED%', 'ops.c4.two_person_restriction: the proposer cannot approve their own proposal');
select throws_like(format($$ update ops.proposed_actions set status = 'approved', approved_by = %L, approved_at = now(), decision_dr_id = gen_random_uuid(),
                             account_review_id = gen_random_uuid(), restriction_id = gen_random_uuid() where id = %L $$, :'inv_conflicted', :'pa'),
                   'OPS.ACTOR_EXCLUDED%', 'ops.sod.self_and_excluded_refused: an excluded person cannot approve');
select throws_like(format($$ update ops.proposed_actions set status = 'approved', approved_by = %L, approved_at = now() where id = %L $$, :'lead', :'pa'),
                   '%ck_proposed_actions__approved%', 'ops.c4.restriction_requires_evidence_reasoning_review_route: an approval leaves a DR, an account review and a restriction');
select tests.act_as_system();
select tests.act_as_writer('ops');
select throws_like(format($$ update ops.proposed_actions set status = 'approved', approved_by = %L, approved_at = now(), decision_dr_id = gen_random_uuid(),
                             account_review_id = gen_random_uuid(), restriction_id = gen_random_uuid() where id = %L $$, :'lead', :'pa'),
                   'OPS.AUTOMATED_ACTOR_NOT_ALLOWED%', 'ops.c4.no_automated_restriction: a system actor cannot approve a restriction');
select tests.act_as_staff(:'lead');
select tests.act_as_writer('ops');
select lives_ok(format($$ update ops.proposed_actions set status = 'approved', approved_by = %L, approved_at = now(), decision_dr_id = gen_random_uuid(),
                          account_review_id = gen_random_uuid(), restriction_id = gen_random_uuid() where id = %L $$, :'lead', :'pa'),
                'ops.c4.two_person_restriction: a second, unconflicted person approves');
select tests.reset_actor();

-- C16: an undisclosed-AI-use case does not advance on detector output alone.
select tests.act_as_writer('ops');
insert into ops.ts_cases (ref, case_type, subject_practitioner_id, lab_org_id, origin, assigned_investigator_id, opened_dr_id,
                          account_request_status, account_requested_at, account_response_due_at)
values ('TS-AAAAA2', 'undisclosed_ai_use', :'prc', :'lab_a', 'quality_investigation', :'inv', gen_random_uuid(),
        'requested', now() - interval '3 days', now() - interval '1 day')
returning id as tsc_ai \gset
insert into ops.case_signals (case_id, signal_id) values (:'tsc_ai', :'sig');
insert into ops.case_findings (case_id, finding_no, kind, finding_category, rule_ref_kind, rule_ref, statement_sha256)
values (:'tsc_ai', 1, 'assert', 'authenticity', 'standard_clause', 'STD 4.1', :'stmt') returning id as fnd_ai \gset
insert into ops.case_evidence_links (case_id, finding_id, evidence_item_id, evidence_role, is_detector_output, action)
values (:'tsc_ai', :'fnd_ai', gen_random_uuid(), 'corroborating', true, 'link');
select tests.reset_actor();
select throws_like(format($$ select pg_temp.propose(%L, %L, 1) $$, :'tsc_ai', :'inv'), 'OPS.DETECTOR_ONLY_EVIDENCE%',
                   'ops.c16.detector_only_cannot_advance: detector output and one signal never support a proposal');

-- ---------------------------------------------------------------------------------------
-- C5: fraud findings are two-person and rest on active findings
-- ---------------------------------------------------------------------------------------
select tests.act_as_writer('ops');
insert into ops.commitment_parameters (param_key, commitment_id, version_no, value, value_type, is_weakening, effective_from,
                                       rationale_sha256, proposed_by)
values ('C5.fraud_standard_of_proof', (select id from ops.commitments where code = 'C5'), 1, '"balance_of_probabilities"', 'text',
        false, now(), repeat('a', 64), :'lead')
returning id as sop \gset
select throws_like(format($$ insert into ops.fraud_findings (case_id, basis_finding_ids, affected_pay_line_ids, amount_minor, currency,
                               standard_of_proof_param_id, reasoning_sha256, proposed_by, proposed_at)
                             values (%L, array[%L::uuid], array[gen_random_uuid()], 1000, 'USD', %L, %L, %L, now()) $$,
                          :'tsc', :'fnd_identity', :'sop', :'rsn', :'inv'),
                   'OPS.FRAUD_FINDING_BASIS_INVALID%', 'ops.c5.fraud_finding_two_person: a fraud finding rests on payment, conduct or authenticity findings');
insert into ops.fraud_findings (case_id, basis_finding_ids, affected_pay_line_ids, amount_minor, currency, standard_of_proof_param_id,
                                reasoning_sha256, proposed_by, proposed_at)
values (:'tsc', array[:'fnd'::uuid], array[gen_random_uuid()], 1000, 'USD', :'sop', :'rsn', :'inv', now())
returning id as ff \gset
select throws_like(format($$ update ops.fraud_findings set status = 'approved', approved_by = %L, approver_role = 'ts_lead', approved_at = now(),
                             dr_id = gen_random_uuid() where id = %L $$, :'inv', :'ff'),
                   'OPS.SECOND_APPROVER_REQUIRED%', 'ops.c5.fraud_finding_two_person: the proposer cannot approve the finding');
select throws_like(format($$ update ops.fraud_findings set status = 'approved', approved_by = %L, approver_role = 'ts_lead', approved_at = now(),
                             dr_id = gen_random_uuid() where id = %L $$, :'inv_conflicted', :'ff'),
                   'OPS.ACTOR_EXCLUDED%', 'ops.c5.fraud_finding_two_person: an excluded person cannot approve the finding');
select lives_ok(format($$ update ops.fraud_findings set status = 'approved', approved_by = %L, approver_role = 'legal_approver', approved_at = now(),
                          dr_id = gen_random_uuid() where id = %L $$, :'legal', :'ff'),
                'ops.c5.fraud_finding_two_person: a second person approves the finding with a DR');
select throws_like(format($$ update ops.fraud_findings set amount_minor = 5000 where id = %L $$, :'ff'),
                   'OPS.FRAUD_FINDING_IMMUTABLE%', 'ops.c5.fraud_finding_two_person: the facts of a finding are frozen');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------
-- C4: protective locks are applied and reviewed by people; the reviewer differs
-- ---------------------------------------------------------------------------------------
select tests.act_as_system();
select tests.act_as_writer('ops');
select throws_like(format($$ insert into ops.protective_locks (practitioner_id, trigger, applied_by, applied_at, applied_dr_id, notify_clock_id, review_clock_id)
                             values (%L, 'self_report', %L, now(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()) $$, :'prc', :'prc_user'),
                   'OPS.AUTOMATED_ACTOR_NOT_ALLOWED%', 'ops.c4.no_automated_lock: a system actor cannot apply a protective lock');
select tests.act_as_staff(:'inv');
select tests.act_as_writer('ops');
insert into ops.protective_locks (practitioner_id, trigger, signal_id, applied_by, applied_at, applied_dr_id, notify_clock_id, review_clock_id)
values (:'prc', 'staff_confirmed_takeover', :'sig', :'inv', now(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid())
returning id as lck \gset
select throws_ok(format($$ update ops.protective_locks set status = 'confirmed', reviewed_by = %L, reviewed_at = now(),
                           review_outcome = 'takeover_confirmed', review_dr_id = gen_random_uuid() where id = %L $$, :'inv', :'lck'),
                 '23514', null, 'ops.c4.protective_lock_human_review: the applier never reviews their own lock');
select throws_like(format($$ update ops.protective_locks set status = 'released', released_at = now(), release_dr_id = gen_random_uuid() where id = %L $$, :'lck'),
                   'OPS.LOCK_REVIEW_REQUIRED%', 'ops.c4.protective_lock_human_review: a lock leaves active only through a person''s review');
select tests.act_as_staff(:'lead');
select tests.act_as_writer('ops');
select lives_ok(format($$ update ops.protective_locks set status = 'confirmed', reviewed_by = %L, reviewed_at = now(),
                          review_outcome = 'takeover_confirmed', review_dr_id = gen_random_uuid() where id = %L $$, :'lead', :'lck'),
                'ops.c4.protective_lock_human_review: a different person reviews the lock');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------
-- RLS, C20 and append-only
-- ---------------------------------------------------------------------------------------
select tests.act_as_staff(:'inv');
select is(tests.visible_count('ops.ts_cases', format('id = %L', :'tsc')), 1, 'ops.rls.ts_cases_investigator_reads');
select tests.act_as_staff(:'support');
select is(tests.visible_count('ops.ts_cases'), 0, 'ops.rls.ts_cases_staff_without_grant_denied');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('ops.ts_cases'), 0, 'ops.rls.ts_cases_subject_denied');
select is(tests.visible_count('ops.protective_locks'), 0, 'ops.rls.protective_locks_owner_reads_view_only');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('ops.ts_cases') + tests.visible_count('ops.ts_signals') + tests.visible_count('ops.fraud_findings')
          + tests.visible_count('ops.proposed_actions'), 0, 'ops.c20.no_lab_access: a lab never reads T&S data, even about its own tenant');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('ops.ts_cases', :'lab_a', :'lab_b');
select tests.assert_append_only('ops.case_findings');
select tests.assert_append_only('ops.case_evidence_links');

select * from finish();
rollback;
