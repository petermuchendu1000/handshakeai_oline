-- Ending-notice batches, notices and amendments; referral codes and referrals (14 §2.2, §3.12–§3.15, §4.10, §4.12, §6.2,
-- §10.1). Test IDs: staffing.ending_notice_fails_closed_without_wind_down (database part, X8, C2),
-- staffing.ending_amendment_never_worsens_terms (I-11), staffing.quality_ending_opens_account_review (database part, C4),
-- staffing.uniqueness_constraints (one live notice per placement), staffing.referral_only_into_panels_with_work (C7).
begin;
create extension if not exists pgtap with schema extensions;
select plan(39);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.make_staff(array['delivery_lead'], array[:'lab_a']::uuid[]) as dl_a \gset
select tests.make_staff(array['supply_ops']) as sops \gset
select tests.stf_placement(:'lab_a', :'prc', 9500) as plc \gset
select tests.stf_placement(:'lab_a', :'prc2', 9500) as plc2 \gset
select tests.stf_placement(:'lab_b', :'prc2', 7000) as plc_b \gset
select tests.stf_batch(:'lab_a') as bat \gset
select tests.stf_batch(:'lab_b') as bat_b \gset

-- ---------------------------------------------------------------------------------------------------------
-- X8 / C2: a short notice always carries a computed wind-down; issued notices carry their DR
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format('select tests.stf_notice(%L, %L, %L, 4, 0, false)', :'lab_a', :'bat', :'plc'),
                   '%ck_ending_notices__wind_down%', 'staffing.ending_notice_fails_closed_without_wind_down: shortfall needs an amount');
select throws_like(format($f$insert into staffing.ending_notices (ref, lab_org_id, batch_id, placement_id, practitioner_id, kind, reason_code, end_on,
                        notice_days_required, shortfall_days, expected_hours_basis, expected_weekly_seconds_offer, wind_down_minor, currency,
                        wind_down_rule_version, contact_staff_id)
                      values (app.new_ref('EN'), %L, %L, %L, %L, 'early_end', 'ENG-END/budget_cut', current_date + 10, 14, 4, 'higher_of', 54000,
                              120000, 'USD', 'wd_v1', gen_random_uuid())$f$, :'lab_a', :'bat', :'plc', :'prc'),
                   '%ck_ending_notices__wind_down_calc%', 'staffing.ending_notice_fails_closed_without_wind_down: the amount carries its calculation hash');
select tests.stf_notice(:'lab_a', :'bat', :'plc', 4, 120000, false) as enn \gset
select throws_like(format($f$update staffing.ending_notices set status = 'issued', issued_at = now(), issued_on = current_date where id = %L$f$, :'enn'),
                   '%ck_ending_notices__dr%', 'staffing.ending_notice_fails_closed_without_wind_down: an issued notice cites its Decision Record');
select throws_like(format($f$update staffing.ending_notices set status = 'blocked' where id = %L$f$, :'enn'),
                   '%ck_ending_notices__blocked%', 'staffing.ending_notice_fails_closed_without_wind_down: a blocked notice names its error');
update staffing.ending_notices set status = 'blocked', blocked_error_code = 'STAFFING.WIND_DOWN_UNAVAILABLE' where id = :'enn';
update staffing.ending_notices set status = 'pending', blocked_error_code = null where id = :'enn';
update staffing.ending_notices set status = 'issued', issued_at = now(), issued_on = current_date, decision_record_id = gen_random_uuid() where id = :'enn';
select is((select notice_days_given || '/' || shortfall_days from staffing.ending_notices where id = :'enn'), '10/4',
          'staffing.ending_notices: notice days given are derived from the dates');
select throws_like(format('select tests.stf_notice(%L, %L, %L, 0, 0, false)', :'lab_a', :'bat', :'plc'),
                   '%uq_ending_notices__one_live_per_placement%', 'staffing.uniqueness_constraints: one live notice per placement');

-- ---------------------------------------------------------------------------------------------------------
-- I-11: amendments only extend the date and never lower the amount; the notice follows them
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($f$insert into staffing.ending_notice_amendments (lab_org_id, ending_notice_id, amendment_no, old_end_on, new_end_on,
                        old_wind_down_minor, new_wind_down_minor, reason_sha256, decision_record_id)
                      select lab_org_id, id, 1, end_on, end_on - 1, wind_down_minor, wind_down_minor, repeat('a', 64), gen_random_uuid()
                        from staffing.ending_notices where id = %L$f$, :'enn'),
                   'STAFFING.AMENDMENT_WORSENS_TERMS%', 'staffing.ending_amendment_never_worsens_terms: an earlier end date is refused');
select throws_like(format($f$insert into staffing.ending_notice_amendments (lab_org_id, ending_notice_id, amendment_no, old_end_on, new_end_on,
                        old_wind_down_minor, new_wind_down_minor, reason_sha256, decision_record_id)
                      select lab_org_id, id, 1, end_on, end_on + 3, wind_down_minor, wind_down_minor - 1, repeat('a', 64), gen_random_uuid()
                        from staffing.ending_notices where id = %L$f$, :'enn'),
                   'STAFFING.AMENDMENT_WORSENS_TERMS%', 'staffing.ending_amendment_never_worsens_terms: a lower amount is refused');
select throws_like(format($f$insert into staffing.ending_notice_amendments (lab_org_id, ending_notice_id, amendment_no, old_end_on, new_end_on,
                        old_wind_down_minor, new_wind_down_minor, reason_sha256, decision_record_id)
                      select lab_org_id, id, 1, end_on - 5, end_on + 3, wind_down_minor, wind_down_minor, repeat('a', 64), gen_random_uuid()
                        from staffing.ending_notices where id = %L$f$, :'enn'),
                   'STAFFING.AMENDMENT_STALE%', 'staffing.ending_amendment_never_worsens_terms: an amendment starts from the current terms');
select lives_ok(format($f$insert into staffing.ending_notice_amendments (lab_org_id, ending_notice_id, amendment_no, old_end_on, new_end_on,
                        old_wind_down_minor, new_wind_down_minor, reason_sha256, decision_record_id)
                      select lab_org_id, id, 1, end_on, end_on + 3, wind_down_minor, wind_down_minor, repeat('a', 64), gen_random_uuid()
                        from staffing.ending_notices where id = %L$f$, :'enn'),
                'staffing.ending_amendment_never_worsens_terms: a later date with the amount kept is accepted');
select is((select (end_on - current_date) || '/' || shortfall_days || '/' || wind_down_minor from staffing.ending_notices where id = :'enn'),
          '13/1/120000', 'staffing.ending_amendment_never_worsens_terms: shortfall falls, the promised amount stays (35 R-102)');
select throws_like(format('update staffing.ending_notices set wind_down_minor = 1 where id = %L', :'enn'), 'STAFFING.AMENDMENT_WORSENS_TERMS%',
                   'staffing.ending_amendment_never_worsens_terms: the notice amount never falls');
select throws_like(format('update staffing.ending_notices set reason_code = ''ENG-END/other'' where id = %L', :'enn'), 'STAFFING.NOTICE_IMMUTABLE%',
                   'staffing.ending_notices: an issued notice changes only by amendment');
select throws_like(format('update staffing.ending_notices set status = ''pending'' where id = %L', :'enn'), 'STAFFING.INVALID_TRANSITION%',
                   'staffing.ending_notices: an issued notice is withdrawn (with agreement) or becomes effective, never pending again');
select tests.assert_append_only('staffing.ending_notice_amendments');

-- ---------------------------------------------------------------------------------------------------------
-- C4: quality endings are individual, two-person, evidenced and open an account review
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($f$insert into staffing.ending_notice_batches (lab_org_id, project_id, scope, reason_code, reasoning_sha256, proposed_end_on,
                        requires_second_approver, currency, contact_staff_id, prepared_by, template_version_id)
                      values (%L, gen_random_uuid(), 'project', 'ENG-END/quality', repeat('a', 64), current_date + 14, true, 'USD', gen_random_uuid(),
                              gen_random_uuid(), gen_random_uuid())$f$, :'lab_a'),
                   '%ck_ending_notice_batches__quality%', 'staffing.quality_ending_opens_account_review: quality endings are individual only');
select tests.stf_batch(:'lab_a', 'ENG-END/quality') as qbat \gset
select throws_like(format($f$insert into staffing.ending_notices (ref, lab_org_id, batch_id, placement_id, practitioner_id, kind, reason_code, end_on,
                        notice_days_required, shortfall_days, expected_hours_basis, expected_weekly_seconds_offer, wind_down_minor, currency,
                        wind_down_rule_version, contact_staff_id)
                      values (app.new_ref('EN'), %L, %L, %L, %L, 'early_end', 'ENG-END/quality', current_date + 14, 14, 0, 'higher_of', 54000, 0, 'USD',
                              'wd_v1', gen_random_uuid())$f$, :'lab_a', :'qbat', :'plc2', :'prc2'),
                   '%ck_ending_notices__quality%', 'staffing.quality_ending_opens_account_review: evidence is cited');
select tests.stf_notice(:'lab_a', :'qbat', :'plc2', 0, 0, false, 'ENG-END/quality') as qenn \gset
select throws_like(format($f$update staffing.ending_notices set status = 'issued', issued_at = now(), issued_on = current_date,
                             decision_record_id = gen_random_uuid() where id = %L$f$, :'qenn'),
                   '%ck_ending_notices__quality%', 'staffing.quality_ending_opens_account_review: issue needs the account review');
select throws_like(format($f$update staffing.ending_notice_batches set status = 'approved', approval_dr_id = gen_random_uuid() where id = %L$f$, :'qbat'),
                   '%ck_ending_notice_batches__approved%', 'staffing.quality_ending_opens_account_review: a second approver approves');
select throws_like(format($f$update staffing.ending_notice_batches set status = 'approved', approval_dr_id = gen_random_uuid(),
                             approved_by = prepared_by where id = %L$f$, :'qbat'),
                   '%ck_ending_notice_batches__approver%', 'staffing.ending_notice_batches: the approver is never the preparer');
update staffing.ending_notice_batches set status = 'approved', approval_dr_id = gen_random_uuid(), approved_by = gen_random_uuid() where id = :'qbat';
select throws_like(format($f$update staffing.ending_notice_batches set total_wind_down_minor = 1 where id = %L$f$, :'qbat'),
                   'STAFFING.BATCH_IMMUTABLE%', 'staffing.ending_notice_batches: an approved batch only moves status');

-- ---------------------------------------------------------------------------------------------------------
-- RLS on endings
-- ---------------------------------------------------------------------------------------------------------
select tests.stf_notice(:'lab_b', :'bat_b', :'plc_b', 0, 0, true) as enn_b \gset
insert into staffing.ending_notice_amendments (lab_org_id, ending_notice_id, amendment_no, old_end_on, new_end_on, old_wind_down_minor,
                                               new_wind_down_minor, reason_sha256, decision_record_id)
select lab_org_id, id, 1, end_on, end_on + 1, wind_down_minor, wind_down_minor, repeat('a', 64), gen_random_uuid()
  from staffing.ending_notices where id = :'enn_b';
select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from staffing.ending_notices), 1, 'staffing.rls.ending_notices_owner_reads_own');
select is((select count(*)::int from staffing.ending_notice_amendments), 1, 'staffing.rls.ending_notice_amendments_owner_reads_own');
select is((select count(*)::int from staffing.ending_notice_batches), 0, 'staffing.rls.ending_notice_batches_practitioner_denied');
select tests.act_as_staff(:'dl_a');
select is((select count(*)::int from staffing.ending_notice_batches), 2, 'staffing.rls.ending_notice_batches_staff_scoped_reads_client_only');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from staffing.ending_notices), 0, 'staffing.lab_read_models_pseudonymous: labs read no notice row');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('staffing.ending_notices', :'lab_a', :'lab_b');

-- ---------------------------------------------------------------------------------------------------------
-- C7: referral links only into panels with work; invitee email never granted to sessions
-- ---------------------------------------------------------------------------------------------------------
select tests.stf_panel(false) as pnl_closed \gset
select tests.stf_panel(true, 3) as pnl_open \gset
select throws_like(format($f$insert into staffing.referral_codes (referrer_practitioner_id, panel_id, code, referrer_display, monthly_use_cap,
                        bonus_terms_version_ref) values (%L, %L, '7K2QMA9XD1', 'name', 10, 'S-20@1')$f$, :'prc', :'pnl_closed'),
                   'STAFFING.REFERRAL_TARGET_HAS_NO_WORK%', 'staffing.referral_only_into_panels_with_work: a waitlist-only panel takes no link');
insert into staffing.referral_codes (id, referrer_practitioner_id, panel_id, code, referrer_display, monthly_use_cap, bonus_terms_version_ref)
values ('0192f2a0-0000-7000-8000-0000000a8001', :'prc', :'pnl_open', '7K2QMA9XD2', 'name', 10, 'S-20@1');
update staffing.referral_codes set status = 'paused' where id = '0192f2a0-0000-7000-8000-0000000a8001';
update staffing.panels set intake_status = 'waitlist_only' where id = :'pnl_open';
select throws_like($$ update staffing.referral_codes set status = 'active' where id = '0192f2a0-0000-7000-8000-0000000a8001' $$,
                   'STAFFING.REFERRAL_TARGET_HAS_NO_WORK%', 'staffing.referral_only_into_panels_with_work: a paused link reactivates only with work');
insert into staffing.referrals (referral_code_id, invitee_email, invitee_email_hmac) values ('0192f2a0-0000-7000-8000-0000000a8001',
        'canary-invitee@example.test', repeat('e', 64));
select throws_like($$ update staffing.referrals set status = 'not_eligible', not_eligible_reason_code = 'REFERRAL/spam' $$,
                   'STAFFING.INVALID_TRANSITION%', 'staffing.referrals: disqualification applies to signed-up invitees');
select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from staffing.referrals), 1, 'staffing.rls.referrals_referrer_reads_own');
select throws_ok($$ select invitee_email from staffing.referrals $$, '42501', null, 'staffing.rls.referrals_invitee_email_never_granted');
select tests.act_as_practitioner(:'prc2');
select is((select count(*)::int from staffing.referral_codes), 0, 'staffing.rls.referral_codes_other_practitioner_denied');
select tests.act_as_staff(:'sops');
select is((select count(*)::int from staffing.referral_codes), 1, 'staffing.rls.referral_codes_staff_with_grant_reads');
select tests.reset_actor();

select * from finish();
rollback;
