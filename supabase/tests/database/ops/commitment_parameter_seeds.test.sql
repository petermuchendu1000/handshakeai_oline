-- ops.commitment_parameters build-default proposals (20261009000600; 25 §2.2.24, §3.11): documented values are seeded as
-- version 1 `proposed`, never approved by a migration, so getParameter keeps failing closed until two people act.
--   ops.params.seeded_as_proposals_only, ops.params.seeded_values_documented, ops.params.seeds_fail_closed_until_approved.
begin;
select plan(6);

create temporary view seeded as
  select p.* from ops.commitment_parameters p
   where p.proposed_by = '00000000-0000-0000-0000-000000000000' and p.version_no = 1;
grant select on seeded to public;

select ok((select count(*) from seeded) >= 39, 'ops.params.seeded_as_proposals_only: the documented build defaults are seeded');
select is_empty($$ select param_key from seeded where status <> 'proposed' or approved_by is not null or dr_id is not null $$,
                'ops.params.seeded_as_proposals_only: no seeded value is approved by a migration (two-person rule, 25 §3.11)');
select is_empty($$ select param_key from seeded s join ops.commitments c on c.id = s.commitment_id
                    where c.code <> split_part(s.param_key, '.', 1) $$,
                'ops.params.seeded_as_proposals_only: each proposal belongs to the commitment its key names');
select results_eq($$ select value from seeded where param_key in ('C4.appeal_sla_business_days','C19.terms_change_notice_days','C2.max_pause_business_days')
                     order by param_key $$,
                  $$ values ('30'::jsonb), ('10'::jsonb), ('10'::jsonb) $$,
                  'ops.params.seeded_values_documented: C19 30 days, C2 pause 10 business days, C4 appeal SLA 10 business days');
select is((select value from seeded where param_key = 'C4.permitted_interim_scopes'), '["engagement","new_briefs","referee"]'::jsonb,
          'ops.params.seeded_values_documented: interim scopes per 35 R-108 (account only as final or protective)');
select throws_like($$ select * from ops.get_commitment_parameter('C19.terms_change_notice_days', now() + interval '60 days') $$,
                   'OPS.PARAMETER_NOT_SET%', 'ops.params.seeds_fail_closed_until_approved');

select * from finish();
rollback;
