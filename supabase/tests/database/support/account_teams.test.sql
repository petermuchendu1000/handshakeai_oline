-- support.account_teams (24 §2.2, §3.5; L-25): one per tenant, opt-in shared channel with acknowledgement.
begin;
select no_plan();

select tests.support_lab_permissions();
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_staff(array['delivery_lead']) as lead \gset

insert into support.account_teams (lab_org_id) values (:'lab_a') returning id as team_a \gset
select throws_ok(format($$ insert into support.account_teams (lab_org_id) values (%L) $$, :'lab_a'), '23505', null,
                 'support.account_teams.one_per_tenant (SUPPORT.ACCOUNT_TEAM_EXISTS)');
select throws_ok(format($$ update support.account_teams set shared_channel_kind = 'slack' where id = %L $$, :'team_a'), '23514', null,
                 'support.account_teams.shared_channel_needs_admin_acknowledgement (L-25 G2)');
select lives_ok(format($$ update support.account_teams set shared_channel_kind = 'slack', shared_channel_label = '#lab-a',
                          shared_channel_acknowledged_by = %L, shared_channel_acknowledged_at = now() where id = %L $$,
                       tests.lab_admin(:'lab_a'), :'team_a'),
                'support.account_teams.shared_channel_opt_in');
update support.account_teams set status = 'archived' where id = :'team_a';
select throws_like(format($$ update support.account_teams set status = 'active' where id = %L $$, :'team_a'),
                   'SUPPORT.INVALID_STATE%', 'support.account_teams.archived_is_terminal');

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is(tests.visible_count('support.account_teams'), 1, 'support.rls.account_teams_tenant_reads');
select throws_ok(format($$ update support.account_teams set shared_channel_kind = 'none' where id = %L $$, :'team_a'), '42501', null,
                 'support.rls.account_teams_lab_changes_through_commands_only');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('support.account_teams'), 0, 'support.rls.account_teams_practitioner_denied');
select tests.act_as_staff(:'lead');
select is(tests.visible_count('support.account_teams'), 1, 'support.rls.account_teams_staff_reads');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('support.account_teams', :'lab_a', :'lab_b');

select * from finish();
rollback;
