-- labs.standard_versions (13 §2.2, §3.9, §6.2): C3 Rule Lock
--   labs.c3_scheduled_version_is_immutable_for_every_role (L1), labs.standard_single_live_version (L3),
--   the §3.9 transition table, retention's one-time content_deleted_at, recipe reads (standards:read, staff
--   content:read, engaged practitioners only), cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(26);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select tests.labs_world(:'lab_b') as wb \gset
select (:'w'::jsonb ->> 'standard') as stn, (:'w'::jsonb ->> 'version') as v1 \gset
select tests.make_staff(array['qa_lead']) as qa \gset
select tests.make_staff(array['finance_preparer']) as fin \gset
select tests.make_practitioner() as prc \gset

-- Draft is editable; submit sets the hash; returning to draft clears it.
select lives_ok(format($$ update labs.standard_versions set change_summary = 'Draft edit' where id = %L $$, :'v1'), 'labs.standard_versions_draft_editable');
select throws_like(format($$ update labs.standard_versions set status = 'in_review' where id = %L $$, :'v1'),
                   '%ck_standard_versions__content_sha256%', 'labs.standard_versions_submit_requires_hash');
select tests.labs_submit_version(:'v1') as hash \gset
select throws_like(format($$ update labs.standard_versions set scoring_scheme = '{"scale": [1]}' where id = %L $$, :'v1'),
                   '%LABS.STANDARD_VERSION_IMMUTABLE%', 'labs.standard_versions_in_review_content_frozen');
select lives_ok(format($$ update labs.standard_versions set status = 'draft', content_sha256 = null, submitted_at = null, submitted_by = null where id = %L $$, :'v1'),
                'labs.standard_versions_changes_requested_returns_to_draft');
select tests.labs_submit_version(:'v1') as hash \gset
select tests.labs_schedule_version(:'lab_a', :'v1') as rel \gset

-- L1: a scheduled version is immutable for every role (update of content, of the hash, delete).
-- A statement "mutates" when it runs without error and touches at least one row (an RLS no-op is not a change).
create function pg_temp.mutates(p_sql text) returns boolean language plpgsql as $$
declare v_rows int;
begin
  execute p_sql;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
exception when others then
  return false;
end $$;
grant execute on function pg_temp.mutates(text) to public;
create function pg_temp.rule_lock(p_version uuid) returns text[] language plpgsql as $$
declare
  v_roles text[] := array['postgres','service_role','authenticated','anon','app_system','app_retention','writer_labs','writer_vetting','writer_platform'];
  v_role text;
  v_bad text[] := '{}';
begin
  foreach v_role in array v_roles loop
    perform set_config('role', v_role, true);
    if pg_temp.mutates(format($q$ update labs.standard_versions set scoring_scheme = '{"scale": [9]}' where id = %L $q$, p_version)) then
      v_bad := v_bad || ('content update as ' || v_role);
    end if;
    if pg_temp.mutates(format($q$ update labs.standard_versions set content_sha256 = repeat('0', 64) where id = %L $q$, p_version)) then
      v_bad := v_bad || ('hash update as ' || v_role);
    end if;
    if pg_temp.mutates(format($q$ update labs.standard_clauses set body = '{"text": "changed"}' where standard_version_id = %L $q$, p_version)) then
      v_bad := v_bad || ('clause update as ' || v_role);
    end if;
    if pg_temp.mutates(format($q$ delete from labs.standard_clauses where standard_version_id = %L $q$, p_version)) then
      v_bad := v_bad || ('clause delete as ' || v_role);
    end if;
    if pg_temp.mutates(format($q$ insert into labs.standard_clauses (lab_org_id, standard_version_id, clause_key, number, kind, title, body, sort_order, body_sha256)
                                   select lab_org_id, id, 'new-clause', '9', 'definition', 'New', '{}', 9, repeat('b', 64) from labs.standard_versions where id = %L $q$, p_version)) then
      v_bad := v_bad || ('clause insert as ' || v_role);
    end if;
    if pg_temp.mutates(format($q$ delete from labs.standard_versions where id = %L $q$, p_version)) then
      v_bad := v_bad || ('version delete as ' || v_role);
    end if;
    perform set_config('role', 'none', true);
  end loop;
  return v_bad;
end $$;
select is(pg_temp.rule_lock(:'v1'), '{}'::text[], 'labs.c3_scheduled_version_is_immutable_for_every_role');
select ok(exists (select 1 from pg_trigger where tgrelid = 'labs.standard_versions'::regclass and tgname = 'standard_versions__no_truncate')
          and exists (select 1 from pg_trigger where tgrelid = 'labs.standard_clauses'::regclass and tgname = 'standard_clauses__no_truncate'),
          'labs.c3_scheduled_version_is_immutable_for_every_role (truncate guard)');
select throws_like(format($$ update labs.standard_versions set status = 'draft' where id = %L $$, :'v1'),
                   '%LABS.STANDARD_VERSION_TRANSITION_INVALID%', 'labs.standard_versions_scheduled_never_returns_to_draft');

-- Practitioner visibility: drafts never; scheduled only when engaged (is_engaged_on is fail-closed until 14 lands).
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('labs.standard_versions'), 0, 'labs.rls.standard_versions_practitioner_not_engaged_denied');
select is(tests.visible_count('labs.standard_clauses'), 0, 'labs.rls.standard_clauses_practitioner_not_engaged_denied');
-- Recipe reads: standards:read members, content:read staff; not lab_finance (projects:read only).
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is(tests.visible_count('labs.standard_versions'), 1, 'labs.rls.standard_versions_tenant_content_reads');
select is(tests.visible_count('labs.standard_clauses'), 1, 'labs.rls.standard_clauses_tenant_content_reads');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is(tests.visible_count('labs.standard_versions'), 0, 'labs.rls.standard_versions_tenant_without_standards_read_denied');
select is(tests.visible_count('labs.standards'), 1, 'labs.rls.standards_tenant_metadata_reads');
select tests.act_as_staff(:'qa');
select is(tests.visible_count('labs.standard_clauses'), 2, 'labs.rls.standard_clauses_staff_content_reads');
select tests.act_as_staff(:'fin');
select is(tests.visible_count('labs.standard_clauses'), 0, 'labs.rls.standard_clauses_staff_without_content_read_denied');
select tests.reset_actor();

-- §3.9: scheduled -> live, previous live -> superseded; L3 one live, one scheduled, one open per Standard.
update labs.standard_versions set status = 'live' where id = :'v1';
select tests.labs_standard_version(:'lab_a', :'stn', 2) as v2 \gset
select throws_like(format($$ select tests.labs_standard_version(%L, %L, 3) $$, :'lab_a', :'stn'),
                   '%uq_standard_versions__one_open%', 'labs.standard_single_live_version (one open version)');
select tests.labs_submit_version(:'v2');
select tests.labs_schedule_version(:'lab_a', :'v2');
select throws_like(format($$ update labs.standard_versions set status = 'live' where id = %L $$, :'v2'),
                   '%uq_standard_versions__one_live%', 'labs.standard_single_live_version (one live version)');
update labs.standard_versions set status = 'superseded', superseded_at = now(), superseded_by_version_id = :'v2' where id = :'v1';
select lives_ok(format($$ update labs.standard_versions set status = 'live' where id = %L $$, :'v2'), 'labs.standard_versions_release_effective');
select throws_like(format($$ update labs.standard_versions set status = 'live' where id = %L $$, :'v1'),
                   '%LABS.STANDARD_VERSION_TRANSITION_INVALID%', 'labs.standard_versions_superseded_is_terminal');

-- Retention sets content_deleted_at once, nobody else does.
select throws_like(format($$ update labs.standard_versions set content_deleted_at = now() where id = %L $$, :'v1'),
                   '%LABS.STANDARD_VERSION_IMMUTABLE%', 'labs.standard_versions_content_deleted_at_retention_only');
select tests.act_as_retention();
select lives_ok(format($$ update labs.standard_versions set content_deleted_at = now() where id = %L $$, :'v1'),
                'labs.standard_versions_retention_marks_content_deleted');
select lives_ok(format($$ update labs.standard_clauses set body = '{"redacted": true}', title = 'Redacted' where standard_version_id = %L $$, :'v1'),
                'labs.standard_clauses_retention_redacts_after_deletion');
select tests.reset_actor();
select tests.assert_cross_tenant_denied('labs.standard_versions', :'lab_a', :'lab_b');

select * from finish();
rollback;
