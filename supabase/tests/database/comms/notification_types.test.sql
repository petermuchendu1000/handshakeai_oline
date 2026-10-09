-- comms.notification_types (22 §2.2 catalogue, 35 R-034, R-045, integration round 2): seeded catalogue, rights lock,
-- required facts, lock-screen privacy, catalogue resolution, RLS.
begin;
select no_plan();

select tests.make_practitioner() as prc \gset

select ok((select count(*) from comms.notification_types) >= 150, 'comms.catalogue.seeded (22 §2.2 and §5.4 types)');
select is((select count(*)::int from comms.notification_types
            where key in ('support.ticket_acknowledged','staff.lab_p1_page','staff.lab_p1_security_page','staff.welfare_request_opened',
                          'staffing.waitlist_opening','work.problem_report_update','support.privacy_request_received',
                          'support.privacy_request_decided','security.mfa_changed','staff.chain_verification_failed')
              and status = 'active'), 10, 'comms.catalogue.round2_mvp_types_active (Q-COM-13 MVP rows)');
select is((select count(*)::int from comms.notification_types
            where key in ('ledger.first_edition','record.letter_signer_task','staff.ticket_assigned','profile.background_check_update')
              and status = 'deferred'), 4, 'comms.catalogue.v1_types_deferred (22 §2.2 Tier)');
select is_empty($$ select key from comms.notification_types where audience = 'staff' and key not like 'staff.%' $$,
                'comms.catalogue.staff_types_prefixed (35 R-034)');

-- COM-2: every rights type (C2, C3, C4, C5) locks in-app and email.
select ok((select count(*) from comms.notification_types where comms.is_rights_commitment(commitments)) >= 15,
          'comms.rights_types_locked_on: rights types catalogued');
select is_empty($$ select key from comms.notification_types
                    where comms.is_rights_commitment(commitments) and not locked_channels @> '{in_app,email}' $$,
                'comms.rights_types_locked_on: every C2-C5 type locks in_app and email');
select results_eq($$ select key from comms.notification_types
                     where key in ('staffing.ending_notice','labs.standards_change_notice','standing.account_review_opened',
                                   'standing.restriction_imposed','pay.pay_delayed','pay.hold_forfeited')
                       and locked_channels @> '{in_app,email}' and priority_class = 'p1_rights' order by key $$,
                  $$ values ('labs.standards_change_notice'), ('pay.hold_forfeited'), ('pay.pay_delayed'),
                            ('staffing.ending_notice'), ('standing.account_review_opened'), ('standing.restriction_imposed') $$,
                  'comms.rights_types_locked_on: C2 notice, C3 standards, C4 review and restriction, C5 delay and forfeiture');
select throws_ok($$ insert into comms.notification_types (key, audience, category, in_app_group, priority_class, default_channels,
                      allowed_channels, locked_channels, trigger_events, recipient_rule, facts_query, linked_page_id, commitments,
                      catalogue_version, status, synced_at, respects_quiet_hours)
                    values ('pay.fixture_unlocked', 'practitioner', 'pay', 'pay', 'p1_rights', '{in_app,email}', '{in_app,email}',
                      '{in_app}', '{pay.statement.published}', 'subject_practitioner', 'pay.GetStatement', 'E-30', '{C5}', 1, 'active',
                      now(), false) $$,
                 '23514', null, 'comms.rights_types_locked_on: a C5 type without the email lock is rejected');
select throws_ok($$ update comms.notification_types set locked_channels = '{email,push}' where key = 'pay.pay_delayed' $$,
                 '23514', null, 'comms.rights_types_locked_on: locked channels stay within the defaults');

-- Required facts per rights type (lint LINT-REQUIRED-FACTS reads them; the template-version trigger enforces them).
select is((select required_variables from comms.notification_types where key = 'staffing.ending_notice'),
          '{notice_days,end_on,wind_down_amount,reason_category,contact_name}'::text[],
          'comms.lint_requires_ending_notice_facts: notice days, end date, wind-down amount, reason category, contact (22 §1.3)');
select ok((select cardinality(required_variables) >= 3 from comms.notification_types where key = 'labs.standards_change_notice'),
          'comms.lint_requires_standards_change_facts: effective date, grace period and reason are required');
select ok((select bool_and(required_variables @> '{reason_category,restriction_scope,pay_effect,review_due_on,dr_ref}')
             from comms.notification_types where key in ('standing.account_review_opened','standing.restriction_imposed')),
          'comms.lint_requires_restriction_facts: reason category, what is restricted, pay effect, review date, DR reference');
select ok((select required_variables @> '{reason_text,new_pay_on,compensation_amount}' from comms.notification_types where key = 'pay.pay_delayed'),
          'comms.lint_requires_delay_facts: cause, new date and compensation');

-- C4: Standing notices say only "You have a notice" on a lock screen.
select is_empty($$ select key from comms.notification_types
                    where key like 'standing.%' and audience = 'practitioner' and not is_lock_screen_private $$,
                'comms.push_standing_lock_screen_private: every Standing type is lock-screen private');
select ok((select is_lock_screen_private from comms.notification_types where key = 'staffing.ending_notice'),
          'comms.push_standing_lock_screen_private: the ending notice too (S-29)');

-- Quiet hours: p0 and p1 never wait (22 §2.2).
select is_empty($$ select key from comms.notification_types where priority_class in ('p0_auth_security','p1_rights') and respects_quiet_hours $$,
                'comms.catalogue.p0_p1_ignore_quiet_hours');

-- Catalogue resolution (22 §4.1, 35 R-034).
select results_eq($$ select type_key, match_kind from comms.types_for_event('support.ticket.opened') $$,
                  $$ values ('staff.lab_p1_page', 'trigger'), ('staff.lab_p1_security_page', 'trigger'), ('support.ticket_acknowledged', 'trigger') $$,
                  'comms.notify_from_catalogue: one event fans out to every active type that names it');
select results_eq($$ select type_key from comms.types_for_event('pay.payout_method.ready') where match_kind = 'resolve' $$,
                  $$ values ('pay.payout_failed'), ('pay.payout_method_needs_attention'), ('pay.payout_setup_needed') $$,
                  'comms.notify_from_catalogue: resolving events unpin action items');
select ok('support.ticket.opened' in (select comms.subscribed_event_types()), 'comms.notify_from_catalogue: union of active types');
select ok('ledger.quarter.published' not in (select comms.subscribed_event_types()),
          'comms.notify_from_catalogue: deferred (v1) types are not subscribed');

-- RLS (22 §6.2): the catalogue is not sensitive; only the sync writes it.
select tests.act_as_practitioner(:'prc');
select ok(tests.visible_count('comms.notification_types') >= 150, 'comms.rls.notification_types_authenticated_reads');
select throws_ok($$ update comms.notification_types set status = 'retired' $$, '42501', null,
                 'comms.rls.notification_types_written_by_sync_only');
select tests.act_as_anon();
select throws_ok($$ select * from comms.notification_types $$, '42501', null, 'comms.rls.notification_types_anon_denied');
select tests.act_as_system();
select ok(tests.visible_count('comms.notification_types') >= 150, 'comms.rls.notification_types_system_reads');
select tests.reset_actor();

select * from finish();
rollback;
