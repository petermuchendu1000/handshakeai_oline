-- The clock catalogue of 31 §9.7, seeded by 26 (35 R-136). Twelve codes were in use by modules with no
-- definition, so `platform.start_clock` failed closed; this asserts every code exists, that a C-linked clock
-- cannot be `active` without an A-27 sign-off, and that each clock's owner matches the catalogue.
begin;
select plan(13);

-- Fixtures first: tests.make_practitioner() writes auth.users, which only the suite's own role may do.
select tests.make_practitioner() as prc_1 \gset

-- 1. Every code 31 §9.7 lists has a definition.
select is_empty($$
  select code from (values
    ('SLA-APP-DECIDE'),('SLA-QUAL-RESULT'),('SLA-CRED-VERIFY'),('SLA-IDV-REVIEW'),('SLA-CHALLENGE'),
    ('SLA-LAB-ISSUE'),('SLA-APPEAL'),('SLA-RELEASE'),('SLA-HOLD-REVIEW'),('SLA-DISPUTE'),('SLA-PAY-RUN'),
    ('SLA-NOTICE'),('SLA-RULE-GRACE'),('SLA-LEAD-REPLY'),('SLA-SOW-DRAFT'),('SLA-PROBLEM-ACK'),
    ('SLA-PROMOTION'),('SLA-WELFARE'),('SLA-TS-TRIAGE'),('SLA-LOCK-NOTIFY'),('SLA-LOCK-REVIEW'),
    ('SLA-BREAK-GLASS-REVIEW'),('SLA-SUPPORT-HUMAN'),('SLA-SUPPORT-URGENT'),('SLA-SUPPORT-LAB-P1'),
    ('SLA-SUPPORT-LAB-P2'),('SLA-SUPPORT-LAB-P3'),('SLA-SUPPORT-LAB-P4'),('SLA-PRIVACY-RESPONSE'),
    ('SLA-PRIVACY-EXTENSION'),('SLA-LEDGER-PUBLISH'),('SLA-BREACH-AUTHORITY'),('SLA-BREACH-NOTICE')
  ) as wanted(code)
  where not exists (select 1 from platform.sla_definitions d where d.clock_code = wanted.code)
$$, 'platform.sla_catalogue.every_31_9_7_code_is_seeded');

-- 2. Owners match 31 §9.7, including SLA-BREAK-GLASS-REVIEW, which 26 now claims from 10's stopgap seed.
select is_empty($$
  select d.clock_code || ' owned by ' || d.owner_module
    from platform.sla_definitions d
    join (values
      ('SLA-APP-DECIDE','vetting'),('SLA-QUAL-RESULT','vetting'),('SLA-CRED-VERIFY','profile'),
      ('SLA-IDV-REVIEW','profile'),('SLA-CHALLENGE','quality'),('SLA-LAB-ISSUE','quality'),
      ('SLA-APPEAL','standing'),('SLA-RELEASE','pay'),('SLA-HOLD-REVIEW','pay'),('SLA-DISPUTE','pay'),
      ('SLA-PAY-RUN','pay'),('SLA-NOTICE','staffing'),('SLA-RULE-GRACE','labs'),('SLA-LEAD-REPLY','labs'),
      ('SLA-SOW-DRAFT','labs'),('SLA-PROBLEM-ACK','work'),('SLA-PROMOTION','record'),('SLA-WELFARE','ops'),
      ('SLA-TS-TRIAGE','ops'),('SLA-LOCK-NOTIFY','ops'),('SLA-LOCK-REVIEW','ops'),
      ('SLA-BREAK-GLASS-REVIEW','iam'),('SLA-LEDGER-PUBLISH','ledger'),
      ('SLA-BREACH-AUTHORITY','platform'),('SLA-BREACH-NOTICE','platform')
    ) as wanted(code, owner) on wanted.code = d.clock_code
   where d.owner_module <> wanted.owner
$$, 'platform.sla_catalogue.owner_modules_match_31_9_7');

-- 3. C-linked clocks are never `active` without a sign-off reference (26 §3.7; the hard control behind C4/C5).
select is_empty($$
  select clock_code from platform.sla_definitions
   where status = 'active' and cardinality(commitment_ids) > 0 and signoff_ref is null
$$, 'platform.sla_catalogue.c_linked_clocks_need_signoff_to_be_active');
select ok((select count(*)::int from platform.sla_definitions where cardinality(commitment_ids) > 0 and status = 'draft') >= 8,
          'platform.sla_catalogue.commitment_clocks_wait_for_signoff');

-- 4. Operational clocks are active and resolve their target parameter, so StartClock cannot fail on the target.
select is_empty($$
  select d.clock_code
    from platform.sla_definitions d
   where d.status = 'active' and d.target_parameter_key !~ '^C[0-9]+\.'
     and not exists (select 1 from platform.get_parameter(d.target_parameter_key, now()))
$$, 'platform.sla_catalogue.active_operational_clocks_resolve_their_parameter');

-- 5. Only one active version per code, and an active definition is immutable.
select is_empty($$
  select clock_code from platform.sla_definitions where status = 'active' group by clock_code having count(*) > 1
$$, 'platform.sla_catalogue.one_active_version_per_code');
select throws_ok(
  $$ update platform.sla_definitions set name = 'changed' where clock_code = 'SLA-TS-TRIAGE' and status = 'active' $$,
  '23001', null, 'platform.sla_catalogue.active_definition_is_immutable');

-- 6. SLA-HOLD-REVIEW is the definition 17 Pay needs; it exists, is C5-linked, and names C5's parameter.
select is((select target_parameter_key from platform.sla_definitions where clock_code = 'SLA-HOLD-REVIEW'),
          'C5.hold_review_sla_business_days', 'platform.sla_catalogue.hold_review_names_c5_parameter');
select is((select unit from platform.sla_definitions where clock_code = 'SLA-HOLD-REVIEW'), 'business_days',
          'platform.sla_catalogue.hold_review_counts_business_days');
select ok((select commitment_ids from platform.sla_definitions where clock_code = 'SLA-HOLD-REVIEW') @> array['C5'],
          'platform.sla_catalogue.hold_review_is_c5_linked');

-- 7. A clock with no definition still fails closed, so a typo can never silently skip a promise.
select tests.act_as_writer('pay');
select throws_ok(
  $$ select platform.start_clock('SLA-NOT-A-CLOCK', 'pay_hold', '00000000-0000-7000-8000-000000000001'::uuid, 5, 'x') $$,
  'P0001', null, 'platform.sla_catalogue.unknown_clock_code_fails_closed');

-- 8. A draft definition cannot be started either: the sign-off gate is real at the kernel, not only in copy.
select throws_ok(
  $$ select platform.start_clock('SLA-HOLD-REVIEW', 'pay_hold', '00000000-0000-7000-8000-000000000002'::uuid, 5, 'C5.hold_review_sla_business_days@1') $$,
  'P0001', null, 'platform.sla_catalogue.draft_definition_cannot_start_a_clock');

-- 9. Definitions are readable by any authenticated actor (pages explain clocks), but a DRAFT definition is not:
--    a clock awaiting its A-27 sign-off must not appear to a practitioner as something we already promise.
select tests.act_as_practitioner(:'prc_1');
select is_empty($$ select clock_code from platform.sla_definitions where status = 'draft' $$,
                'platform.sla_catalogue.authenticated_cannot_read_draft_definitions');

select * from finish();
rollback;
