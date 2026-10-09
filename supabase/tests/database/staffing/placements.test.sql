-- Placements with Rate Lock, rate changes, onboarding steps and the RLS helper app.is_engaged_on (14 §2.2, §3.10–§3.11,
-- §4.9, §6.2, §10.1; 00 §5.3). Test IDs: staffing.placement_rate_never_decreases (X1, I-1, C3),
-- staffing.uniqueness_constraints (one placement per offer), app.is_engaged_on, RLS and append-only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.make_staff(array['finance_approver'], array[:'lab_a']::uuid[]) as fin_a \gset
select tests.make_staff(array['comms_editor']) as ce \gset
select tests.stf_placement(:'lab_a', :'prc', 9500) as plc \gset
select tests.stf_placement(:'lab_b', :'prc2', 7000) as plc_b \gset
select engagement_id as eng from staffing.placements where id = :'plc' \gset

-- ---------------------------------------------------------------------------------------------------------
-- X1 / C3: the locked rate never decreases; the only path up is staffing.raise_placement_rate
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('staffing');
select throws_ok(format('update staffing.placements set locked_rate_minor = 9000 where id = %L', :'plc'), '42501', null,
                 'staffing.placement_rate_never_decreases: writers hold no update privilege on the locked rate');
select throws_ok(format('update staffing.placements set locked_rate_minor = 12000 where id = %L', :'plc'), '42501', null,
                 'staffing.placement_rate_never_decreases: not even upward outside the raise function');
select throws_like(format('select staffing.raise_placement_rate(%L, 9000, current_date, gen_random_uuid())', :'plc'),
                   'STAFFING.RATE_DECREASE_FORBIDDEN%', 'staffing.placement_rate_never_decreases: the raise function refuses a lower rate');
select throws_like(format('select staffing.raise_placement_rate(%L, 9500, current_date, gen_random_uuid())', :'plc'),
                   'STAFFING.RATE_DECREASE_FORBIDDEN%', 'staffing.placement_rate_never_decreases: and an unchanged rate');
select lives_ok(format('select staffing.raise_placement_rate(%L, 10500, current_date, gen_random_uuid(), ''engagement_rate_raised'')', :'plc'),
                'staffing.placement_rate_never_decreases: a raise goes through the function');
select is((select locked_rate_minor from staffing.placements where id = :'plc'), 10500::bigint,
          'staffing.placement_rate_never_decreases: the raise is applied');
select is((select old_rate_minor || '>' || new_rate_minor from staffing.placement_rate_changes where placement_id = :'plc'), '9500>10500',
          'staffing.placement_rate_never_decreases: the raise is recorded with the rate it replaces');
select throws_like(format($f$insert into staffing.placement_rate_changes (lab_org_id, placement_id, change_kind, old_rate_minor, new_rate_minor,
                                effective_on, source, decision_record_id) values (%L, %L, 'rate_raise', 10500, 20000, current_date, 'individual_raise', gen_random_uuid())$f$,
                          :'lab_a', :'plc'),
                   'STAFFING.RATE_CHANGE_PATH%', 'staffing.placement_rate_never_decreases: rate rows are written only by the raise function');
select throws_ok(format('update staffing.placements set currency = ''EUR'' where id = %L', :'plc'), '42501', null,
                 'staffing.placement_rate_never_decreases: the currency is not writable');
select tests.reset_actor();
select throws_like(format('update staffing.placements set locked_rate_minor = 100 where id = %L', :'plc'), 'STAFFING.RATE_DECREASE_FORBIDDEN%',
                   'staffing.placement_rate_never_decreases: the trigger refuses a decrease on every path');
select throws_like(format('update staffing.placements set notice_days = 7 where id = %L', :'plc'), 'STAFFING.LOCKED_TERMS_IMMUTABLE%',
                   'staffing.placement_rate_never_decreases: notice days never fall');
select throws_like(format('update staffing.placements set rate_unit = ''brief'' where id = %L', :'plc'), 'STAFFING.LOCKED_TERMS_IMMUTABLE%',
                   'staffing.placement_rate_never_decreases: the unit never changes');
select throws_like(format('update staffing.placements set accepted_revision_id = gen_random_uuid() where id = %L', :'plc'),
                   'STAFFING.LOCKED_TERMS_IMMUTABLE%', 'staffing.placements: the accepted terms never change');
select throws_like(format('update staffing.placements set start_on = start_on + 1 where id = %L', :'plc'), 'STAFFING.LOCKED_TERMS_IMMUTABLE%',
                   'staffing.placements: start moves only before active');
select throws_like(format('update staffing.placements set planned_end_on = current_date + 30 where id = %L', :'plc'), 'STAFFING.END_DATE_EARLIER%',
                   'staffing.placements: an open-ended placement is ended by notice, not by a planned end');
select throws_like(format('update staffing.placements set status = ''onboarding'' where id = %L', :'plc'), 'STAFFING.INVALID_TRANSITION%',
                   'staffing.placements: no return to onboarding');
select throws_like(format($f$insert into staffing.placements (lab_org_id, offer_id, accepted_revision_id, practitioner_id, engagement_id, project_id,
                        field_id, locked_rate_minor, rate_unit, currency, rate_card_id, rate_method_version_id, expected_weekly_seconds,
                        max_weekly_seconds, notice_days, time_zone, start_on, locked_at, lock_decision_record_id)
                      select lab_org_id, offer_id, accepted_revision_id, practitioner_id, engagement_id, project_id, field_id, 9500, 'hour', 'USD',
                             rate_card_id, rate_method_version_id, 54000, 72000, 14, 'UTC', current_date, now(), gen_random_uuid()
                        from staffing.placements where id = %L$f$, :'plc'),
                   '%uq_placements__offer_id%', 'staffing.uniqueness_constraints: one placement per offer');

-- Hours reduction rows (partial ending, D-03) start from the placement's hours and link a notice.
select throws_like(format($f$insert into staffing.placement_rate_changes (lab_org_id, placement_id, change_kind, old_expected_weekly_seconds,
                        new_expected_weekly_seconds, effective_on, source, decision_record_id)
                      values (%L, %L, 'hours_reduction', 54000, 36000, current_date, 'scope_cut', gen_random_uuid())$f$, :'lab_a', :'plc'),
                   '%ck_placement_rate_changes__hours_reduction%', 'staffing.placement_rate_changes: an hours reduction links its notice');
select tests.assert_append_only('staffing.placement_rate_changes');

-- ---------------------------------------------------------------------------------------------------------
-- Onboarding steps (§3.11)
-- ---------------------------------------------------------------------------------------------------------
insert into staffing.placement_onboarding_steps (lab_org_id, placement_id, kind, step_group, position, status, locked_reason_key, is_paid)
values (:'lab_a', :'plc', 'standards_training', 'before_first_brief', 1, 'not_started', null, true),
       (:'lab_a', :'plc', 'calibration', 'before_first_brief', 2, 'locked', 'onboarding.unlocks_after_training', true),
       (:'lab_a', :'plc', 'pay_setup', 'before_first_payout', 3, 'not_started', null, false);
select throws_like(format($f$update staffing.placement_onboarding_steps set status = 'done' where placement_id = %L and kind = 'standards_training'$f$, :'plc'),
                   '%ck_placement_onboarding_steps__done%', 'staffing.placement_onboarding_steps: a done step records its completion');
update staffing.placement_onboarding_steps set status = 'done', completed_at = now() where placement_id = :'plc' and kind = 'standards_training';
select throws_like(format($f$update staffing.placement_onboarding_steps set status = 'in_progress' where placement_id = %L and kind = 'standards_training'$f$, :'plc'),
                   'STAFFING.INVALID_TRANSITION%', 'staffing.placement_onboarding_steps: done is final');
select throws_like(format($f$insert into staffing.placement_onboarding_steps (lab_org_id, placement_id, kind, step_group, position, status, is_paid)
                      values (%L, %L, 'pay_setup', 'before_first_payout', 9, 'not_started', false)$f$, :'lab_a', :'plc'),
                   '%uq_placement_onboarding_steps__placement_kind%', 'staffing.placement_onboarding_steps: one step per kind');
insert into staffing.placement_onboarding_steps (lab_org_id, placement_id, kind, step_group, position, status, is_paid)
values (:'lab_b', :'plc_b', 'documents', 'before_first_brief', 1, 'not_started', false);

-- ---------------------------------------------------------------------------------------------------------
-- app.is_engaged_on and RLS
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_practitioner(:'prc');
select ok(app.is_engaged_on(:'eng'), 'app.is_engaged_on: a live placement engages the practitioner');
select ok(not app.is_engaged_on(gen_random_uuid()), 'app.is_engaged_on: not on another engagement');
select is((select count(*)::int from staffing.placements), 1, 'staffing.rls.placements_owner_reads_own');
select is((select count(*)::int from staffing.placement_rate_changes), 1, 'staffing.rls.placement_rate_changes_owner_reads_own');
select is((select count(*)::int from staffing.placement_onboarding_steps), 3, 'staffing.rls.placement_onboarding_steps_owner_reads_own');
select tests.act_as_practitioner(:'prc2');
select ok(not app.is_engaged_on(:'eng'), 'app.is_engaged_on: another practitioner is not engaged');
select tests.act_as_staff(:'fin_a');
select is((select count(*)::int from staffing.placements), 1, 'staffing.rls.placements_staff_scoped_reads_client_only');
select ok(not app.is_engaged_on(:'eng'), 'app.is_engaged_on: never true for a staff session');
select tests.act_as_staff(:'ce');
select is((select count(*)::int from staffing.placements), 0, 'staffing.rls.placements_staff_without_grant_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from staffing.placements) + (select count(*)::int from staffing.placement_onboarding_steps), 0,
          'staffing.lab_read_models_pseudonymous: labs read no placement row (suppressed counts through queries only, X10)');
select tests.reset_actor();
update staffing.placements set status = 'ending' where id = :'plc';
update staffing.placements set status = 'ended', ended_on = current_date, end_kind = 'planned_end' where id = :'plc';
select tests.act_as_practitioner(:'prc');
select ok(not app.is_engaged_on(:'eng'), 'app.is_engaged_on: an ended placement no longer engages');
select tests.reset_actor();
select throws_like(format('update staffing.placements set planned_end_on = null where id = %L', :'plc'), 'STAFFING.PLACEMENT_ENDED%',
                   'staffing.placements: an ended placement never changes');
select * from tests.assert_cross_tenant_denied('staffing.placements', :'lab_a', :'lab_b');

select * from finish();
rollback;
