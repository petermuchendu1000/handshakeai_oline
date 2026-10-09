-- support.ticket_links (24 §2.2; I-8, I-14; C20): pointers only, lab kinds restricted, staff-only T&S links.
begin;
select no_plan();

select tests.support_lab_permissions();
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_staff(array['support_agent']) as agent \gset
select tests.support_ticket('pay', tests.practitioner_user(:'prc_1'), :'prc_1') as t1 \gset
select tests.support_ticket('lab_quality', tests.lab_admin(:'lab_a'), null, :'lab_a', 'p3') as t_lab \gset

insert into support.ticket_links (ticket_id, link_kind, target_id, target_ref, added_by_kind) values (:'t1', 'statement', gen_random_uuid(), 'ST-7K2QMA', 'requester');
insert into support.ticket_links (ticket_id, link_kind, target_id, added_by_kind, is_requester_visible) values (:'t1', 'ts_signal', gen_random_uuid(), 'staff', false);
insert into support.ticket_links (ticket_id, link_kind, target_id, added_by_kind) values (:'t_lab', 'delivery_batch', gen_random_uuid(), 'requester') returning id as l_lab \gset
select is((select lab_org_id from support.ticket_links where id = :'l_lab'), :'lab_a'::uuid, 'support.ticket_links.tenant_from_ticket');

select throws_like(format($$ insert into support.ticket_links (ticket_id, link_kind, target_id, added_by_kind) values (%L, 'brief', gen_random_uuid(), 'requester') $$, :'t_lab'),
                   'SUPPORT.LINK_KIND_FORBIDDEN_FOR_LAB%', 'support.lab_ticket_never_exposes_identity: a lab ticket cannot link a brief (C20)');
select throws_like(format($$ insert into support.ticket_links (ticket_id, link_kind, target_id, added_by_kind) values (%L, 'account_review', gen_random_uuid(), 'staff') $$, :'t_lab'),
                   'SUPPORT.LINK_KIND_FORBIDDEN_FOR_LAB%', 'support.lab_ticket_never_exposes_identity: nor any practitioner-scoped object');
select throws_ok(format($$ insert into support.ticket_links (ticket_id, link_kind, target_id, added_by_kind) values (%L, 'ts_signal', gen_random_uuid(), 'staff') $$, :'t1'),
                 '23514', null, 'support.ticket_links.ts_signal_staff_only');
select throws_ok(format($$ insert into support.ticket_links (ticket_id, link_kind, target_id, target_ref, added_by_kind) values (%L, 'statement', (select target_id from support.ticket_links where link_kind = 'statement'), 'ST-7K2QMA', 'staff') $$, :'t1'),
                 '23505', null, 'support.ticket_links.one_live_link_per_target');
select throws_ok(format($$ insert into support.ticket_links (ticket_id, link_kind, added_by_kind) values (%L, 'error_ref', 'requester') $$, :'t1'),
                 '23514', null, 'support.links_resolve_under_viewer: a link is a pointer (id or ref), never content');
select tests.act_as_writer('support');
select throws_like(format($$ update support.ticket_links set target_ref = 'ST-XXXXXX' where id = %L $$, :'l_lab'),
                   'APPEND_ONLY_VIOLATION%', 'support.ticket_links.only_soft_removal');
select lives_ok(format($$ update support.ticket_links set removed_at = now() where id = %L $$, :'l_lab'), 'support.ticket_links.staff_soft_removal');
select tests.reset_actor();

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('support.ticket_links'), 1, 'support.rls.ticket_links_requester_sees_visible_links_only (T&S link hidden)');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('support.ticket_links'), 0, 'support.rls.ticket_links_other_practitioner_denied');
select tests.act_as_staff(:'agent');
select is(tests.visible_count('support.ticket_links'), 3, 'support.rls.ticket_links_staff_reads_all');
select tests.reset_actor();
insert into support.ticket_links (ticket_id, link_kind, target_id, added_by_kind) values (:'t_lab', 'project', gen_random_uuid(), 'requester');
select * from tests.assert_cross_tenant_denied('support.ticket_links', :'lab_a', :'lab_b');

select * from finish();
rollback;
