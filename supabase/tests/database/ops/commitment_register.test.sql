-- The Commitment Register (25 §2.2.20–§2.2.24, §3.9–§3.11, §10.1 OTS-12, OTS-13) and the 90 §4.2 gate test
-- ops.params.immutable_after_approval.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(29);

select tests.make_staff(array['data_owner']) as proposer \gset
select tests.make_staff(array['finance_approver']) as approver \gset
select tests.make_practitioner() as prc \gset

-- Reference rows: C1–C22 from the playbook, all not claimable (SP4: every commitment renders pre-live).
select is((select count(*)::int from ops.commitments), 22, 'ops.register.seeded: the 22 commitments C1–C22');
select is((select count(*)::int from ops.commitments where claimability = 'not_claimable'), 22,
          'ops.register.claimability_gate: every commitment starts not_claimable');
select results_eq($$ select code, name_key from ops.commitments where code in ('C1','C4','C5','C22') order by substr(code, 2)::int $$,
                  $$ values ('C1','Whole-Time Pay'), ('C4','Reasons and Review'), ('C5','Paid in Full, On Time'), ('C22','Independent Outcomes Study') $$,
                  'ops.register.seeded: names exactly as the playbook §3.4');
select is((select policy_sha256::text from ops.commitment_versions v join ops.commitments c on c.id = v.commitment_id where c.code = 'C4'),
          encode(sha256(convert_to('Every removal or restriction comes in writing with the specific reason and the evidence behind it. The practitioner can request review, and a qualified human who was not involved in the original decision decides within N business days.', 'UTF8')), 'hex'),
          'ops.register.seeded: version 1 drafts hash the playbook operational definition verbatim');
select is((select count(*)::int from ops.commitments where requires_two_person_controls), 2,
          'ops.register.staffing_sufficiency: C4 and C5 depend on two-person controls');

-- The gate's database floor: claimable or claimed needs a named owner and an effective version.
select tests.act_as_writer('ops');
select throws_like($$ update ops.commitments set claimability = 'claimable' where code = 'C1' $$, 'OPS.NOT_CLAIMABLE%',
                   'ops.register.claimability_gate: no owner and no effective version, not claimable');
select throws_like($$ update ops.commitments set claimability = 'claimed' where code = 'C1' $$, 'OPS.CLAIMABILITY_TRANSITION_INVALID%',
                   'ops.register.live_copy_only_when_claimed: claimed is reached only from claimable (announcement, 35 R-116)');
select throws_like($$ insert into ops.commitments (code, name_key, phase, owner_function, claimability, fallback_copy_key)
                      values ('C1', 'x', 'mvp', 'ops', 'claimed', 'k') $$, '%',
                   'ops.register.claimability_gate: a commitment cannot be inserted claimed');
select throws_like($$ update ops.commitment_versions set policy_sha256 = repeat('f', 64), status = 'in_signoff'
                      where commitment_id = (select id from ops.commitments where code = 'C4') $$,
                   '%ck_commitment_versions__submitted%', 'ops.register.claimability_gate: a version goes to sign-off only with a Ledger metric');
update ops.commitment_versions set status = 'in_signoff', metric_keys = '{LG-APPEALS}', parameter_keys = '{C4.test_sla_business_days}',
       enforcing_pages = '{A-22,A-24,A-25}'
 where commitment_id = (select id from ops.commitments where code = 'C4');
select throws_like($$ update ops.commitment_versions set metric_keys = '{LG-REMOVALS}' where commitment_id = (select id from ops.commitments where code = 'C4') $$,
                   'OPS.VERSION_IMMUTABLE%', 'ops.register.claimability_gate: a version is immutable after draft');
select throws_like($$ update ops.commitment_versions set status = 'superseded' where commitment_id = (select id from ops.commitments where code = 'C4') $$,
                   'OPS.VERSION_TRANSITION_INVALID%', 'ops.register.claimability_gate: versions move along 25 §3.10');
select tests.reset_actor();

-- Commitment parameters: proposed -> approved by a second person; immutable afterwards (OTS-12). Test-only keys
-- (C4.test_*): the real keys carry the seeded build-default proposals of 20261009000600 at version 1.
create function pg_temp.propose(p_key text, p_version int, p_value jsonb, p_type text, p_effective timestamptz, p_allowed jsonb default null)
returns uuid language plpgsql as $$
declare v uuid;
begin
  perform set_config('role', 'writer_ops', true);
  insert into ops.commitment_parameters (param_key, commitment_id, version_no, value, value_type, allowed_values, is_weakening,
                                         effective_from, rationale_sha256, proposed_by)
  values (p_key, (select id from ops.commitments where code = split_part(p_key, '.', 1)), p_version, p_value, p_type, p_allowed,
          false, p_effective, repeat('a', 64), current_setting('test.proposer')::uuid)
  returning id into v;
  perform set_config('role', 'none', true);
  return v;
end $$;
grant execute on all functions in schema pg_temp to public;
select set_config('test.proposer', :'proposer', true) as ignored \gset

select throws_like($$ select pg_temp.propose('C4.test_sla_business_days', 1, '"ten"', 'business_days', now()) $$,
                   '%ck_commitment_parameters__value%', 'ops.params.value_validated_by_type: a business-days value is a non-negative integer');
select throws_like($$ insert into ops.commitment_parameters (param_key, commitment_id, version_no, value, value_type, is_weakening,
                                                                effective_from, rationale_sha256, proposed_by)
                      values ('C5.appeal_sla_business_days', (select id from ops.commitments where code = 'C4'), 1, '10', 'business_days',
                              false, now(), repeat('a', 64), gen_random_uuid()) $$,
                   'OPS.PARAMETER_COMMITMENT_MISMATCH%', 'ops.params.key_names_its_commitment: the key prefix names the commitment');
select throws_like($$ select pg_temp.propose('C4.test_breach_action', 1, '"auto_lift"', 'enum', now(), '["auto_lift_unless_renewed"]') $$,
                   '%ck_commitment_parameters__value%', 'ops.params.value_validated_by_type: an enum value is one of its allowed values');
select pg_temp.propose('C4.test_sla_business_days', 1, '10', 'business_days', now() + interval '1 hour') as p1 \gset
select pg_temp.propose('C4.test_sla_business_days', 2, '8', 'business_days', now() + interval '3 days') as p2 \gset

select tests.act_as_writer('ops');
select throws_like(format($$ update ops.commitment_parameters set status = 'approved', approved_by = %L, approved_at = now(), dr_id = gen_random_uuid()
                             where id = %L $$, :'proposer', :'p1'),
                   '%ck_commitment_parameters__two_person%', 'ops.params.immutable_after_approval: the approver differs from the proposer');
select throws_like(format($$ update ops.commitment_parameters set status = 'approved', approved_by = %L, approved_at = now()
                             where id = %L $$, :'approver', :'p1'),
                   '%ck_commitment_parameters__approved%', 'ops.params.immutable_after_approval: approval records its DR');
select throws_like(format($$ update ops.commitment_parameters set status = 'approved', approved_by = %L, approved_at = now() + interval '2 hours',
                             dr_id = gen_random_uuid() where id = %L $$, :'approver', :'p1'),
                   '%ck_commitment_parameters__approved%', 'ops.params.effective_at_reads: a value never takes effect before its approval');
select throws_like(format($$ update ops.commitment_parameters set status = 'approved', approved_by = %L, approved_at = now(),
                             dr_id = gen_random_uuid(), value = '12' where id = %L $$, :'approver', :'p1'),
                   'OPS.PARAMETER_TRANSITION_INVALID%', 'ops.params.immutable_after_approval: approval cannot change the value');
select lives_ok(format($$ update ops.commitment_parameters set status = 'approved', approved_by = %L, approved_at = now(), dr_id = gen_random_uuid()
                          where id = %L $$, :'approver', :'p1'),
                'ops.params.immutable_after_approval: a second person approves a proposed value');
select throws_like(format($$ update ops.commitment_parameters set value = '12' where id = %L $$, :'p1'),
                   'OPS.PARAMETER_IMMUTABLE%', 'ops.params.immutable_after_approval: an approved value is never edited');
select throws_like(format($$ update ops.commitment_parameters set status = 'withdrawn' where id = %L $$, :'p1'),
                   'OPS.PARAMETER_IMMUTABLE%', 'ops.params.immutable_after_approval: an approved version never changes status');
select tests.reset_actor();
select throws_like(format($$ delete from ops.commitment_parameters where id = %L $$, :'p1'),
                   'OPS.PARAMETER_IMMUTABLE%', 'ops.params.immutable_after_approval: parameter versions are never deleted');
select tests.act_as_writer('ops');
select throws_like(format($$ delete from ops.commitment_parameters where id = %L $$, :'p1'), '%permission denied%',
                   'ops.params.immutable_after_approval: writer_ops holds no DELETE');
update ops.commitment_parameters set status = 'approved', approved_by = :'approver', approved_at = now(), dr_id = gen_random_uuid() where id = :'p2';
select tests.reset_actor();

-- getParameter is effective-dated; nothing effective fails closed.
select throws_like($$ select * from ops.get_commitment_parameter('C4.test_sla_business_days', now()) $$, 'OPS.PARAMETER_NOT_SET%',
                   'ops.params.effective_at_reads: before the first effective instant the read fails closed');
select results_eq($$ select value, version_no from ops.get_commitment_parameter('C4.test_sla_business_days', now() + interval '2 hours') $$,
                  $$ values ('10'::jsonb, 1) $$, 'ops.params.effective_at_reads: the version effective at the instant');
select results_eq($$ select value, version_no from ops.get_commitment_parameter('C4.test_sla_business_days', now() + interval '4 days') $$,
                  $$ values ('8'::jsonb, 2) $$, 'ops.params.effective_at_reads: a later version takes over at its effective instant');
select tests.act_as_anon();
select results_eq($$ select value from ops.get_commitment_parameter('C4.test_sla_business_days', now() + interval '2 hours') $$,
                  $$ values ('10'::jsonb) $$, 'ops.params.effective_at_reads: public pages read approved values');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('ops.commitment_parameters'), 0, 'ops.rls.commitment_parameters_practitioner_denied');
select tests.act_as_staff(:'approver');
select is(tests.visible_count('ops.commitments'), 22, 'ops.rls.commitments_staff_reads');
select tests.reset_actor();

select * from finish();
rollback;
