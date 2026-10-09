-- comms.templates (22 §2.2): one per type and channel, rights flag copied from the type, staff-only; deploy check
-- comms.catalogue_complete (mechanism).
begin;
select no_plan();

select tests.make_practitioner() as prc \gset
select tests.make_staff(array['comms_editor']) as editor \gset
select tests.make_staff(array['finance_preparer']) as other_staff \gset

select tests.comms_published_version('staffing.ending_notice', 'email') as v_rights \gset
select tests.comms_published_version('pay.statement_ready', 'email') as v_plain \gset

select ok((select is_rights_template from comms.templates where notification_type_id = (select id from comms.notification_types where key = 'staffing.ending_notice')),
          'comms.templates.rights_flag_from_type: C2/C4 type -> rights template');
select ok(not (select is_rights_template from comms.templates where notification_type_id = (select id from comms.notification_types where key = 'pay.statement_ready')),
          'comms.templates.rights_flag_from_type: non-rights type');
update comms.templates set is_rights_template = false where notification_type_id = (select id from comms.notification_types where key = 'staffing.ending_notice');
select ok((select is_rights_template from comms.templates where notification_type_id = (select id from comms.notification_types where key = 'staffing.ending_notice')),
          'comms.templates.rights_flag_from_type: cannot be switched off');
select throws_ok($$ insert into comms.templates (notification_type_id, channel, shell_key, owner_staff_id)
                    select id, 'email', 'email_paper', gen_random_uuid() from comms.notification_types where key = 'pay.statement_ready' $$,
                 '23505', null, 'comms.templates.one_per_type_and_channel');
select throws_ok($$ insert into comms.templates (notification_type_id, channel, shell_key, owner_staff_id)
                    select id, 'push', 'email_paper', gen_random_uuid() from comms.notification_types where key = 'pay.statement_ready' $$,
                 '23514', null, 'comms.templates.shell_matches_channel');

-- Deploy check comms.catalogue_complete (22 §2.2, §7): gaps listed per active type and default channel.
select ok(not exists (select 1 from comms.catalogue_gaps() where type_key = 'pay.statement_ready' and channel = 'email'),
          'comms.catalogue_complete: a published email template closes the email gap');
select ok(exists (select 1 from comms.catalogue_gaps() where type_key = 'pay.statement_ready' and channel = 'in_app' and gap = 'no_template'),
          'comms.catalogue_complete: the missing in-app template is reported');
select ok(not exists (select 1 from comms.catalogue_gaps() where type_key = 'ledger.first_edition'),
          'comms.catalogue_complete: deferred (v1) types are not checked');

select tests.act_as_staff(:'editor');
select is(tests.visible_count('comms.templates'), 2, 'comms.rls.templates_staff_with_templates_read');
select tests.act_as_staff(:'other_staff');
select is(tests.visible_count('comms.templates'), 0, 'comms.rls.templates_staff_without_grant_denied');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('comms.templates'), 0, 'comms.rls.templates_practitioner_denied');
select tests.act_as_anon();
select throws_ok($$ select * from comms.templates $$, '42501', null, 'comms.rls.templates_anon_denied');
select tests.act_as_system();
select is(tests.visible_count('comms.templates'), 2, 'comms.rls.templates_system_reads');
select tests.reset_actor();

select * from finish();
rollback;
