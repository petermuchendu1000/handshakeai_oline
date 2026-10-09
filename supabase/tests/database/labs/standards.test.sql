-- labs.standards and labs.standard_clauses (13 §2.2, §6.2): slug immutable after first live, clauses change only
-- in a draft version (standard_clauses__parent_mutable), app.can_read_standard for lab members, cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(17);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select tests.labs_world(:'lab_b') as wb \gset
select (:'w'::jsonb ->> 'standard') as stn, (:'w'::jsonb ->> 'version') as v1 \gset
select tests.make_practitioner() as prc \gset

select lives_ok(format($$ update labs.standard_clauses set title = 'Accuracy (draft edit)', draft_revision = draft_revision + 1
                         where standard_version_id = %L $$, :'v1'), 'labs.standard_clauses_draft_editable');
select lives_ok(format($$ update labs.standards set slug = 'renamed-before-live' where id = %L $$, :'stn'), 'labs.standards_slug_editable_before_live');
select tests.labs_submit_version(:'v1');
select throws_like(format($$ update labs.standard_clauses set title = 'x' where standard_version_id = %L $$, :'v1'),
                   '%LABS.STANDARD_VERSION_IMMUTABLE%', 'labs.standard_clauses_parent_mutable (in review)');
select tests.labs_schedule_version(:'lab_a', :'v1');
update labs.standard_versions set status = 'live' where id = :'v1';
update labs.standards set live_version_id = :'v1' where id = :'stn';
select throws_like(format($$ update labs.standards set slug = 'renamed-after-live' where id = %L $$, :'stn'),
                   '%LABS.STANDARD_IMMUTABLE%', 'labs.standards_slug_immutable_after_live');
select throws_like(format($$ delete from labs.standards where id = %L $$, :'stn'), '%LABS.STANDARD_IN_USE%', 'labs.standards_never_deleted');
select throws_like(format($$ insert into labs.standard_clauses (lab_org_id, standard_version_id, clause_key, number, kind, title, body, sort_order, body_sha256)
                             values (%L, %L, 'x', '2', 'example', 'x', '{}', 2, repeat('c', 64)) $$, :'lab_a', (:'wb'::jsonb ->> 'version')),
                   '%fk_standard_clauses__standard_version%', 'labs.c16_cross_tenant_denial_standard_clauses (composite key)');

-- app.can_read_standard: lab standards:read on the tenant; never another tenant, a non-member or a practitioner who is not engaged.
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select ok(app.can_read_standard(:'stn'), 'app.can_read_standard_lab_with_standards_read');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select ok(not app.can_read_standard(:'stn'), 'app.can_read_standard_lab_without_standards_read_denied');
select is(tests.visible_count('labs.standards'), 1, 'labs.rls.standards_tenant_metadata_reads');
select tests.act_as_lab(tests.lab_admin(:'lab_b'), :'lab_b');
select ok(not app.can_read_standard(:'stn'), 'app.can_read_standard_other_tenant_denied');
select tests.act_as_practitioner(:'prc');
select ok(not app.can_read_standard(:'stn'), 'app.can_read_standard_practitioner_not_engaged_denied');
select is(tests.visible_count('labs.standards'), 0, 'labs.rls.standards_practitioner_not_engaged_denied');
select tests.act_as_anon();
select ok(not app.can_read_standard(:'stn'), 'app.can_read_standard_anon_denied');
select tests.reset_actor();
select tests.assert_cross_tenant_denied('labs.standards', :'lab_a', :'lab_b');

select * from finish();
rollback;
