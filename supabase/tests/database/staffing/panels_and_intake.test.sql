-- Panels, memberships, intake settings, demand forecasts and published waits (14 §2.2, §3.1–§3.3, §4.1–§4.2, §6.2,
-- §10.1). Test IDs: staffing.admit_beyond_intake_becomes_waitlist, staffing.no_forecast_forces_waitlist_only,
-- staffing.published_wait_never_shorter, staffing.no_staff_panel_removal, plus per-table RLS and append-only checks.
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.make_tenant('A') as lab_a \gset
select tests.make_staff(array['supply_ops']) as sops \gset
select tests.make_staff(array['finance_approver']) as fin \gset
select tests.make_staff(array['finance_preparer']) as fprep \gset
select tests.stf_panel(true, 2) as pnl_open \gset
select tests.stf_panel(false) as pnl_wait \gset

-- ---------------------------------------------------------------------------------------------------------
-- X9 / C7: capacity applied atomically; no forecast means waitlist only
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('staffing');
select ok(staffing.claim_panel_place(:'pnl_open'), 'staffing.admit_beyond_intake_becomes_waitlist: first place taken');
select ok(staffing.claim_panel_place(:'pnl_open'), 'staffing.admit_beyond_intake_becomes_waitlist: last place taken');
select ok(not staffing.claim_panel_place(:'pnl_open'), 'staffing.admit_beyond_intake_becomes_waitlist: no place left, the caller waitlists');
select ok(not staffing.claim_panel_place(:'pnl_wait'), 'staffing.admit_beyond_intake_becomes_waitlist: a waitlist-only panel gives no place');
select tests.reset_actor();
select is((select intake_status || ':' || places_remaining from staffing.panels where id = :'pnl_open'), 'waitlist_only:0',
          'staffing.admit_beyond_intake_becomes_waitlist: the last place flips intake to waitlist_only');
select throws_like($$ update staffing.panels set places_remaining = -1 where id = '$$ || :'pnl_open' || $$' $$,
                   '%ck_panels__places_remaining%', 'staffing.admit_beyond_intake_becomes_waitlist: places never go negative');
select throws_like($$ update staffing.panels set intake_status = 'open', places_remaining = 0 where id = '$$ || :'pnl_open' || $$' $$,
                   '%ck_panels__open_requires_places%', 'staffing.admit_beyond_intake_becomes_waitlist: an open intake always has a place');
select throws_like($$ update staffing.panels set intake_status = 'open', places_remaining = 5 where id = '$$ || :'pnl_wait' || $$' $$,
                   '%ck_panels__open_requires_forecast%', 'staffing.no_forecast_forces_waitlist_only: no forecast, no open intake');
update staffing.panels set intake_status = 'open', places_remaining = 3, forecast_status = 'current', forecast_as_of = now() where id = :'pnl_open';
select throws_like($$ update staffing.panels set forecast_status = 'stale' where id = '$$ || :'pnl_open' || $$' $$,
                   '%ck_panels__open_requires_forecast%', 'staffing.no_forecast_forces_waitlist_only: a stale forecast cannot leave intake open');
select lives_ok($$ update staffing.panels set forecast_status = 'stale', intake_status = 'waitlist_only' where id = '$$ || :'pnl_open' || $$' $$,
                'staffing.no_forecast_forces_waitlist_only: the job closes intake in the same update that marks the forecast stale');

-- I-4: published wait never shorter than computed
select throws_like($$ update staffing.panels set computed_expected_on = current_date + 30, published_expected_on = current_date + 20
                      where id = '$$ || :'pnl_wait' || $$' $$,
                   '%ck_panels__published_wait%', 'staffing.published_wait_never_shorter: on the panel');
select throws_like($$ insert into staffing.expected_wait_publications (panel_id, computed_expected_on, published_expected_on, horizon_weeks,
                        reason_sha256, actor_kind) values ('$$ || :'pnl_wait' || $$', current_date + 30, current_date + 20, 8, repeat('a',64), 'system') $$,
                   '%never_shorter%', 'staffing.published_wait_never_shorter: on a publication');
select throws_like($$ insert into staffing.expected_wait_publications (panel_id, computed_expected_on, published_expected_on, horizon_weeks,
                        reason_sha256, actor_kind) values ('$$ || :'pnl_wait' || $$', current_date + 20, current_date + 30, 8, repeat('a',64), 'staff') $$,
                   '%ck_expected_wait_publications__staff_dr%', 'staffing.published_wait_never_shorter: staff lengthening needs a DR');
select throws_like($$ insert into staffing.expected_wait_publications (panel_id, computed_expected_on, published_expected_on, horizon_weeks,
                        actor_kind) values ('$$ || :'pnl_wait' || $$', current_date + 20, current_date + 30, 8, 'system') $$,
                   '%ck_expected_wait_publications__reason%', 'staffing.published_wait_never_shorter: a longer published wait states a reason');
insert into staffing.expected_wait_publications (panel_id, computed_expected_on, published_expected_on, horizon_weeks, actor_kind)
values (:'pnl_wait', current_date + 20, current_date + 20, 8, 'system');
select tests.assert_append_only('staffing.expected_wait_publications');

-- ---------------------------------------------------------------------------------------------------------
-- Intake settings: append-only, two-person above recommendation, idle override reason
-- ---------------------------------------------------------------------------------------------------------
select throws_like($$ insert into staffing.intake_settings (panel_id, version_no, intake_status, places_recommended, places_set,
                        idle_practitioners_n, waitlist_order_rule, reason_sha256, actor_id, decision_record_id, effective_at)
                      values ('$$ || :'pnl_wait' || $$', 1, 'open', 2, 5, 0, 'first_come', repeat('a',64), gen_random_uuid(), gen_random_uuid(), now()) $$,
                   '%ck_intake_settings__second_approver%', 'staffing.intake_settings: above the recommendation needs a second approver');
select throws_like($$ insert into staffing.intake_settings (panel_id, version_no, intake_status, places_recommended, places_set,
                        idle_practitioners_n, waitlist_order_rule, reason_sha256, actor_id, decision_record_id, effective_at)
                      values ('$$ || :'pnl_wait' || $$', 1, 'open', 5, 5, 3, 'first_come', repeat('a',64), gen_random_uuid(), gen_random_uuid(), now()) $$,
                   '%ck_intake_settings__idle_override%', 'staffing.intake_settings: opening while practitioners are idle needs a reason');
select throws_like($$ insert into staffing.intake_settings (panel_id, version_no, intake_status, places_recommended, places_set,
                        idle_practitioners_n, waitlist_order_rule, reason_sha256, actor_id, second_approver_id, decision_record_id, effective_at)
                      values ('$$ || :'pnl_wait' || $$', 1, 'open', 2, 5, 0, 'first_come', repeat('a',64), '$$ || :'sops' || $$', '$$ || :'sops' || $$', gen_random_uuid(), now()) $$,
                   '%ck_intake_settings__second_approver%', 'staffing.intake_settings: the second approver is another person');
insert into staffing.intake_settings (panel_id, version_no, intake_status, places_recommended, places_set, idle_practitioners_n,
                                      waitlist_order_rule, reason_sha256, actor_id, second_approver_id, decision_record_id, effective_at)
values (:'pnl_wait', 1, 'open', 2, 5, 0, 'first_come', repeat('a', 64), :'sops', :'fin', gen_random_uuid(), now());
select is((select above_recommendation from staffing.intake_settings where panel_id = :'pnl_wait'), true,
          'staffing.intake_settings: above_recommendation is derived');
select tests.assert_append_only('staffing.intake_settings');

-- ---------------------------------------------------------------------------------------------------------
-- Demand forecasts: insert-only, actual hours written once by the definer function
-- ---------------------------------------------------------------------------------------------------------
insert into staffing.demand_forecasts (id, forecast_run_id, panel_id, week_on, horizon_week, signed_sow_seconds, pipeline_weighted_seconds,
                                       capacity_seconds, availability_factor_bps, median_weekly_seconds_per_active, new_places_forecast, method_version)
values ('0192f2a0-0000-7000-8000-0000000df001', gen_random_uuid(), :'pnl_wait', date_trunc('week', now())::date, 1, 360000, 72000, 180000, 7000,
        36000, 3, 'wfi-1.0');
select throws_like($$ insert into staffing.demand_forecasts (forecast_run_id, panel_id, week_on, horizon_week, signed_sow_seconds,
                        pipeline_weighted_seconds, capacity_seconds, availability_factor_bps, median_weekly_seconds_per_active,
                        new_places_forecast, method_version)
                      values (gen_random_uuid(), '$$ || :'pnl_wait' || $$', date_trunc('week', now())::date + 2, 1, 0, 0, 0, 0, 1, 0, 'wfi-1.0') $$,
                   '%ck_demand_forecasts__week_on%', 'staffing.demand_forecasts: weeks start on Monday');
select tests.act_as_writer('staffing');
select throws_ok($$ update staffing.demand_forecasts set actual_worked_seconds = 1 $$, '42501', null,
                 'staffing.demand_forecasts: writers hold no update privilege');
select lives_ok($$ select staffing.record_forecast_actual('0192f2a0-0000-7000-8000-0000000df001', 345600) $$,
                'staffing.demand_forecasts: the closed week''s actual hours are recorded once');
select throws_like($$ select staffing.record_forecast_actual('0192f2a0-0000-7000-8000-0000000df001', 1) $$,
                   'STAFFING.ACTUAL_ALREADY_RECORDED%', 'staffing.demand_forecasts: and never rewritten');
select tests.reset_actor();
select throws_like($$ update staffing.demand_forecasts set signed_sow_seconds = 0 $$, 'APPEND_ONLY_VIOLATION%',
                   'staffing.demand_forecasts: forecast values never change, even for the migration role');
select throws_like($$ delete from staffing.demand_forecasts $$, 'APPEND_ONLY_VIOLATION%', 'staffing.demand_forecasts: rows are never deleted');
select throws_like($$ truncate staffing.demand_forecasts $$, 'APPEND_ONLY_VIOLATION%', 'staffing.demand_forecasts: truncate is refused');

-- ---------------------------------------------------------------------------------------------------------
-- Memberships: transitions, never a staff removal, RLS
-- ---------------------------------------------------------------------------------------------------------
select tests.stf_membership(:'pnl_wait', :'prc', 'admitted') as pmb \gset
select tests.stf_membership(:'pnl_wait', :'prc2', 'waitlisted') as pmb2 \gset
select throws_like($$ update staffing.panel_memberships set status = 'inactive', inactive_reason = 'removed_by_staff' where id = '$$ || :'pmb' || $$' $$,
                   '%ck_panel_memberships__inactive_reason%', 'staffing.no_staff_panel_removal: no removal reason exists');
select throws_like($$ update staffing.panel_memberships set status = 'waitlisted', waitlisted_at = now() where id = '$$ || :'pmb' || $$' $$,
                   'STAFFING.INVALID_TRANSITION%', 'staffing.no_staff_panel_removal: admitted members are never moved back to the waitlist');
select throws_like($$ insert into staffing.panel_memberships (panel_id, practitioner_id, status, vetting_decision_id, application_id,
                        admitted_at, decision_record_id) values ('$$ || :'pnl_wait' || $$', '$$ || :'prc' || $$', 'admitted', gen_random_uuid(),
                        gen_random_uuid(), now(), gen_random_uuid()) $$,
                   '%uq_panel_memberships__panel_practitioner%', 'staffing.uniqueness_constraints: one membership per panel and practitioner');
select tests.act_as_staff(:'sops');
select throws_ok($$ update staffing.panel_memberships set status = 'inactive', inactive_reason = 'practitioner_left' $$, '42501', null,
                 'staffing.no_staff_panel_removal: staff sessions hold no update on memberships');
select is((select count(*)::int from staffing.panel_memberships where panel_id = :'pnl_wait'), 2,
          'staffing.rls.panel_memberships_staff_with_grant_reads');
select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from staffing.panel_memberships), 1, 'staffing.rls.panel_memberships_owner_reads_own');
select is((select count(*)::int from staffing.intake_settings), 0, 'staffing.rls.intake_settings_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from staffing.panel_memberships), 0, 'staffing.rls.panel_memberships_lab_denied');
select tests.act_as_staff(:'fprep');
select is((select count(*)::int from staffing.panel_memberships), 0, 'staffing.rls.panel_memberships_staff_without_grant_denied');
select is((select count(*)::int from staffing.demand_forecasts), 0, 'staffing.rls.demand_forecasts_staff_without_grant_denied');
select tests.act_as_staff(:'sops');
select ok((select count(*)::int from staffing.demand_forecasts) >= 1, 'staffing.rls.demand_forecasts_staff_with_grant_reads');
select ok((select count(*)::int from staffing.intake_settings) >= 1, 'staffing.rls.intake_settings_staff_with_grant_reads');

-- Panels: public rows to anon (public columns only), staff see operational columns.
select tests.act_as_anon();
select ok((select count(*)::int from staffing.panels where is_listed) >= 2, 'staffing.rls.panels_public_reads_listed');
select throws_ok($$ select places_remaining from staffing.panels $$, '42501', null, 'staffing.rls.panels_public_operational_columns_hidden');
select throws_ok($$ select * from staffing.intake_settings $$, '42501', null, 'staffing.rls.intake_settings_anon_denied');
select tests.act_as_system();
select ok((select count(*)::int from staffing.panels) >= 2, 'staffing.rls.panels_system_reads');
select tests.reset_actor();

select * from finish();
rollback;
