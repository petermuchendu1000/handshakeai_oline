-- iam.eligible_staff_rows / iam.reporting_line_rows / iam.declared_conflict_rows (10 §5.2 ListEligibleStaff,
-- GetReportingLine, ListDeclaredConflicts; 35 R-085, R-087). The helpers answer a staff caller whose own
-- grants do not include staff_access:read, because an empty answer would read as "no conflict" (C16).
begin;
select plan(11);

select tests.make_tenant('Sample Lab Alpha') as lab_1 \gset
select tests.make_tenant('Sample Lab Beta') as lab_2 \gset
select tests.make_staff(array['appeals_reviewer']) as usr_a \gset
select tests.make_staff(array['appeals_reviewer']) as usr_b \gset
select tests.make_staff(array['appeals_reviewer'], array[:'lab_2']::uuid[]) as usr_c \gset
select tests.make_staff(array['security_admin']) as usr_mgr \gset
select tests.staff_member_id(:'usr_a') as stf_a \gset
select tests.staff_member_id(:'usr_b') as stf_b \gset
select tests.staff_member_id(:'usr_mgr') as stf_mgr \gset
select tests.make_practitioner() as prc_1 \gset

select tests.act_as_writer('iam');
-- Every staff fixture can reach aal2 (I-10-05): without a factor the grant could never be exercised.
update iam.users set mfa_enrolled_at = now() where id in (:'usr_a', :'usr_b', :'usr_c', :'usr_mgr');
update iam.staff_members set manager_staff_member_id = :'stf_mgr' where id = :'stf_a';

select is((select count(*)::int from iam.eligible_staff_rows('appeals_reviewer')), 3,
          'iam.eligible_staff.role_with_active_grants');
select is((select count(*)::int from iam.eligible_staff_rows('appeals_reviewer', null, :'lab_1')), 2,
          'iam.eligible_staff.client_scope_narrows_to_the_tenant');
select is((select count(*)::int from iam.eligible_staff_rows('appeals_reviewer', null, null, null, :'usr_a')), 2,
          'iam.eligible_staff.subject_is_never_eligible_about_themselves');
select is((select count(*)::int from iam.eligible_staff_rows('appeals_reviewer', null, null, null, null, null, array[:'usr_b']::uuid[])), 2,
          'iam.eligible_staff.caller_exclusions_are_applied');

-- No enrolled factor: staff permissions never apply below aal2, so the person is not eligible.
select tests.act_as_writer('iam');
update iam.users set mfa_enrolled_at = null where id = :'usr_b';
select is((select count(*)::int from iam.eligible_staff_rows('appeals_reviewer')), 2,
          'iam.staff_rls_requires_aal2 (eligibility needs an enrolled factor)');
update iam.users set mfa_enrolled_at = now() where id = :'usr_b';

-- Break-glass access never makes someone an eligible approver (35 R-087).
insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at,
                               is_break_glass, break_glass_reason_code, incident_ref, decision_record_id, recorded_by)
select tests.staff_member_id(:'usr_mgr'), r.id, 'all', 'all', now() - interval '1 minute', now() + interval '2 hours',
       true, 'ACCESS/break_glass', 'INC-SAMPLE-1', gen_random_uuid(), :'usr_mgr'
  from iam.roles r where r.code = 'appeals_lead';
select is((select count(*)::int from iam.eligible_staff_rows('appeals_lead')), 0,
          'iam.eligible_staff.break_glass_is_never_an_approver');

-- A declared conflict about the subject excludes the declarer (Ops §0.5).
insert into iam.conflict_declarations (id, user_id, subject_type, subject_id, kind, recorded_by)
values ('0192f2b0-0000-7000-8000-00000000d001', :'usr_a', 'practitioner', :'prc_1', 'personal', :'usr_a');
select is((select count(*)::int from iam.eligible_staff_rows('appeals_reviewer', null, null, null, null, :'prc_1')), 2,
          'iam.eligible_staff.declared_conflict_about_the_subject_excludes_the_declarer');

-- Ending a declaration is a new row; the ended one no longer counts.
insert into iam.conflict_declarations (user_id, subject_type, subject_id, kind, ends_declaration_id, recorded_by)
values (:'usr_a', 'practitioner', :'prc_1', 'personal', '0192f2b0-0000-7000-8000-00000000d001', :'usr_a');
select is((select count(*)::int from iam.eligible_staff_rows('appeals_reviewer', null, null, null, null, :'prc_1')), 3,
          'iam.declared_conflicts.ended_declaration_stops_excluding');
select is((select count(*)::int from iam.declared_conflict_rows(:'usr_a')), 1,
          'iam.declared_conflicts.only_declarations_still_in_force');

-- The manager chain, nearest first.
select is((select manager_staff_member_ids from iam.reporting_line_rows(:'usr_a')), array[:'stf_mgr']::uuid[],
          'iam.reporting_line.manager_chain_nearest_first');

-- A staff caller with no staff_access:read still gets the answer (the helpers are security definer).
select tests.act_as_staff(:'usr_a');
select is((select count(*)::int from iam.eligible_staff_rows('appeals_reviewer')), 3,
          'iam.eligible_staff.answers_a_staff_caller_without_staff_access_read');

select * from finish();
rollback;
