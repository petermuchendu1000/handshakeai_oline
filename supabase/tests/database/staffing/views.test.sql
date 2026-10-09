-- Access and reporting views of 14 (14 §2.2 "Reporting views", §6.2; 34 §6.3; 35 R-007, R-008): invoker and barrier
-- options, grants (reporting views to app_system only), the catalogue columns 20's dry_run reads, and the public panel
-- list. staffing.rv_rate_changes can never show a decrease (LG-RATE-CHG, C3).
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

select tests.make_tenant('A') as lab_a \gset
select tests.make_practitioner() as prc \gset
select tests.stf_panel(true, 2) as pnl \gset
update staffing.panels set is_listed = false where id = (select tests.stf_panel(false));
select tests.stf_placement(:'lab_a', :'prc', 9500) as plc \gset
select tests.act_as_writer('staffing');
select staffing.raise_placement_rate(:'plc', 9900, current_date, gen_random_uuid()) as rc \gset
select tests.reset_actor();
insert into staffing.expected_wait_publications (panel_id, computed_expected_on, published_expected_on, horizon_weeks, actor_kind)
values (:'pnl', current_date + 14, current_date + 14, 8, 'system');
select tests.stf_membership(:'pnl', :'prc', 'admitted') as pmb \gset

select is_empty($$
  select c.relname from pg_class c
   where c.relnamespace = 'staffing'::regnamespace and c.relkind = 'v'
     and not (c.reloptions @> array['security_invoker=true'] and c.reloptions @> array['security_barrier=true'])
$$, 'staffing.views_invoker_and_barrier: every staffing view is security_invoker and security_barrier (35 R-007)');
select is_empty($$
  select c.relname from pg_class c
   where c.relnamespace = 'staffing'::regnamespace and c.relkind = 'v' and c.relname like 'rv\_%'
     and (has_table_privilege('authenticated', c.oid, 'select') or has_table_privilege('anon', c.oid, 'select')
          or not has_table_privilege('app_system', c.oid, 'select'))
$$, 'staffing.reporting_views_app_system_only: rv_* are granted to app_system only');

-- Column contracts of the catalogue (34 §6.3, 14 §2.2).
select columns_are('staffing', 'rv_offers', array['offer_id','engagement_id','lab_org_id','project_id','practitioner_id','status','sent_at',
                   'accepted_at','declined_at','pays_less','below_private_minimum'], 'staffing.rv_offers: catalogue columns');
select columns_are('staffing', 'rv_panel_memberships', array['membership_id','panel_id','practitioner_id','status','waitlisted_at','admitted_at',
                   'inactive_reason','recorded_at'], 'staffing.rv_panel_memberships: catalogue columns');
select columns_are('staffing', 'rv_placements', array['placement_id','engagement_id','lab_org_id','project_id','field_id','practitioner_id',
                   'status','start_on','ready_at','ended_on','end_kind','first_spec_confirmed_at'], 'staffing.rv_placements: catalogue columns');
select columns_are('staffing', 'rv_placement_endings', array['placement_id','ending_notice_id','lab_org_id','engagement_id','practitioner_id',
                   'kind','reason_code','notice_days_required','notice_days_given','shortfall_days','wind_down_minor','currency','issued_on',
                   'end_on','ended_on','end_kind'], 'staffing.rv_placement_endings: catalogue columns');
select columns_are('staffing', 'rv_rate_changes', array['placement_rate_change_id','placement_id','lab_org_id','change_kind','old_rate_minor',
                   'new_rate_minor','effective_on','source','recorded_at'], 'staffing.rv_rate_changes: catalogue columns (no practitioner_id)');
select columns_are('staffing', 'rv_expected_waits', array['publication_id','panel_id','computed_expected_on','published_expected_on',
                   'horizon_weeks','actor_kind','recorded_at'], 'staffing.rv_expected_waits: catalogue columns (no practitioner_id)');

select tests.act_as_system();
select is((select count(*)::int from staffing.rv_rate_changes where change_kind = 'rate_raise' and new_rate_minor <= old_rate_minor), 0,
          'staffing.placement_rate_never_decreases: LG-RATE-CHG counts no decrease');
select is((select count(*)::int from staffing.rv_rate_changes), 1, 'staffing.rv_rate_changes: system reads the raise');
select is((select count(*)::int from staffing.rv_placements), 1, 'staffing.rv_placements: system reads placements');
select is((select count(*)::int from staffing.rv_expected_waits), 1, 'staffing.rv_expected_waits: system reads publications');
select is((select count(*)::int from staffing.rv_panel_memberships where status = 'admitted'), 1,
          'staffing.rv_panel_memberships: one row per status reached');
select is((select count(*)::int from staffing.rv_offers), 1, 'staffing.rv_offers: sent offers only (drafts excluded)');
select tests.act_as_practitioner(:'prc');
select throws_ok($$ select * from staffing.rv_placements $$, '42501', null, 'staffing.reporting_views_app_system_only: practitioner denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select throws_ok($$ select * from staffing.rv_offers $$, '42501', null, 'staffing.reporting_views_app_system_only: lab denied');

-- Public panel list: listed panels only, public columns only.
select tests.act_as_anon();
select is((select count(*)::int from staffing.public_panels_v where panel_id = :'pnl'), 1, 'staffing.public_panels_v: anon reads listed panels');
select is((select count(*)::int from staffing.public_panels_v where panel_id not in (select id from staffing.panels where is_listed)), 0,
          'staffing.public_panels_v: unlisted panels are not shown');
select hasnt_column('staffing', 'public_panels_v', 'places_remaining', 'staffing.public_panels_v: no operational column');
select is((select published_expected_on >= current_date from staffing.public_panels_v where panel_id = :'pnl'), true,
          'staffing.public_panels_v: the published wait is exposed');
select tests.reset_actor();

select * from finish();
rollback;
