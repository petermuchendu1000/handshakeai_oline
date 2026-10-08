-- platform.incident_updates (26 §2.2): append-only incident timeline; public read.
begin;
select plan(7);

select tests.act_as_writer('platform');
insert into platform.incidents (ref, title, status, impact, affected_components, what_it_means, started_at)
values (app.new_ref('INC'), 'Workspace slow', 'investigating', 'minor', '{workspace}', 'Work log time lost will be credited.', now()) returning id as inc \gset
insert into platform.incident_updates (incident_id, status, body) values (:'inc', 'investigating', 'We are looking into slow page loads.');
select throws_ok(format($$ insert into platform.incident_updates (incident_id, status, body) values (%L, 'investigating', repeat('x', 2001)) $$, :'inc'),
                 '23514', null, 'platform.incident_updates.body_limit');
select tests.act_as_anon();
select is((select count(*)::int from platform.incident_updates), 1, 'platform.rls.incident_updates_public_reads');
select throws_ok(format($$ insert into platform.incident_updates (incident_id, status, body) values (%L, 'resolved', 'x') $$, :'inc'),
                 '42501', null, 'platform.rls.incident_updates_public_cannot_write');
select tests.reset_actor();
select * from tests.assert_append_only('platform.incident_updates');
select tests.act_as_system();
select is((select count(*)::int from platform.incident_updates), 1, 'platform.rls.incident_updates_system_reads');

select * from finish();
rollback;
