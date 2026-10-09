-- support.account_team_members (24 §2.2, §3.5; I-15, AP5): named contacts, pseudonymous practitioner liaisons, deputies.
begin;
select no_plan();

select tests.support_lab_permissions();
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_staff(array['delivery_lead']) as lead \gset
insert into support.account_teams (lab_org_id) values (:'lab_a') returning id as team_a \gset
insert into support.account_teams (lab_org_id) values (:'lab_b') returning id as team_b \gset

insert into support.account_team_members (account_team_id, lab_org_id, slot, member_kind, staff_member_id, time_zone, booking_url)
values (:'team_a', :'lab_a', 'delivery_lead', 'staff', tests.staff_member_id(:'lead'), 'Europe/London', 'https://cal.com/fixture/30min')
returning id as m_lead \gset
select throws_ok(format($$ insert into support.account_team_members (account_team_id, lab_org_id, slot, member_kind, practitioner_id, time_zone)
                           values (%L, %L, 'research_liaison', 'practitioner', %L, 'Europe/London') $$, :'team_a', :'lab_a', :'prc'),
                 '23514', null, 'support.liaison_pseudonymous_by_default: a practitioner is not shown by name without consent');
select lives_ok(format($$ insert into support.account_team_members (account_team_id, lab_org_id, slot, member_kind, practitioner_id, time_zone, lab_display_mode)
                          values (%L, %L, 'research_liaison', 'practitioner', %L, 'Europe/London', 'role_and_pseudonym') $$, :'team_a', :'lab_a', :'prc'),
                'support.liaison_pseudonymous_by_default: role and pseudonym');
select lives_ok(format($$ insert into support.account_team_members (account_team_id, lab_org_id, slot, project_id, member_kind, staff_member_id, time_zone)
                          values (%L, %L, 'delivery_lead', gen_random_uuid(), 'staff', gen_random_uuid(), 'Europe/London') $$, :'team_a', :'lab_a'),
                'support.account_team_members.per_project_delivery_lead');
select throws_ok(format($$ insert into support.account_team_members (account_team_id, lab_org_id, slot, member_kind, practitioner_id, time_zone, lab_display_mode)
                           values (%L, %L, 'security_contact', 'practitioner', %L, 'Europe/London', 'role_and_pseudonym') $$, :'team_a', :'lab_a', :'prc'),
                 '23514', null, 'support.account_team_members.practitioners_only_as_research_liaison');
select throws_ok(format($$ insert into support.account_team_members (account_team_id, lab_org_id, slot, member_kind, staff_member_id, time_zone)
                           values (%L, %L, 'delivery_lead', 'staff', gen_random_uuid(), 'Europe/London') $$, :'team_a', :'lab_a'),
                 '23505', null, 'support.account_team_members.one_active_holder_per_slot');
select lives_ok(format($$ insert into support.account_team_members (account_team_id, lab_org_id, slot, member_kind, staff_member_id, time_zone, is_deputy, deputy_for_member_id)
                          values (%L, %L, 'delivery_lead', 'staff', gen_random_uuid(), 'Europe/London', true, %L) $$, :'team_a', :'lab_a', :'m_lead'),
                'support.account_team_members.deputy_alongside_the_holder');
select throws_ok(format($$ insert into support.account_team_members (account_team_id, lab_org_id, slot, member_kind, staff_member_id, time_zone)
                           values (%L, %L, 'account_executive', 'staff', gen_random_uuid(), 'Europe/London') $$, :'team_a', :'lab_b'),
                 '23503', null, 'support.account_team_members.no_cross_tenant_team');
select throws_ok(format($$ update support.account_team_members set booking_url = 'https://evil.example.test/book' where id = %L $$, :'m_lead'),
                 '23514', null, 'support.account_team_members.booking_links_on_cal_com');
update support.account_team_members set status = 'ended' where id = :'m_lead';
select throws_like(format($$ update support.account_team_members set status = 'active' where id = %L $$, :'m_lead'),
                   'SUPPORT.INVALID_STATE%', 'support.account_team_members.ended_is_terminal');

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is(tests.visible_count('support.account_team_members'), 4, 'support.rls.account_team_members_tenant_reads');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('support.account_team_members'), 0, 'support.rls.account_team_members_practitioner_denied');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('support.account_team_members', :'lab_a', :'lab_b');

select * from finish();
rollback;
