-- comms.template_versions (22 §2.2, §3.1; COM-11, COM-12): immutable after draft, two-person publish, Legal for
-- rights templates, required facts, no images, in-app CTA routes, one published version per template.
begin;
select no_plan();

select tests.make_practitioner() as prc \gset
select tests.make_staff(array['legal_approver']) as legal \gset

create function pg_temp.draft(p_type_key text, p_vars jsonb default '{}') returns uuid language plpgsql as $$
declare v_tpl uuid; v_id uuid;
begin
  select t.id into v_tpl from comms.templates t join comms.notification_types n on n.id = t.notification_type_id
   where n.key = p_type_key and t.channel = 'email';
  if v_tpl is null then
    insert into comms.templates (notification_type_id, channel, shell_key, owner_staff_id)
    select id, 'email', 'email_paper', gen_random_uuid() from comms.notification_types where key = p_type_key returning id into v_tpl;
  end if;
  insert into comms.template_versions (template_id, version_no, subject, body_source, facts_query, declared_variables,
    lint_rule_version, lint_status, change_note, created_by)
  values (v_tpl, coalesce((select max(version_no) from comms.template_versions where template_id = v_tpl), 0) + 1, 'Subject',
          'Body.', 'pay.GetStatement', p_vars, 1, 'pass', 'draft', '00000000-0000-0000-0000-0000000000a1')
  returning id into v_id;
  return v_id;
end $$;
grant execute on all functions in schema pg_temp to public;

select pg_temp.draft('pay.statement_ready') as d1 \gset
select tests.act_as_writer('comms');
select lives_ok(format($$ update comms.template_versions set body_source = 'Edited body.' where id = %L $$, :'d1'),
                'comms.template_version_immutable: a draft is edited freely');
select lives_ok(format($$ update comms.template_versions set status = 'in_review', content_sha256 = repeat('c', 64), submitted_at = now() where id = %L $$, :'d1'),
                'comms.template_versions.submit: draft -> in_review');
select throws_like(format($$ update comms.template_versions set body_source = 'Changed in review.' where id = %L $$, :'d1'),
                   'APPEND_ONLY_VIOLATION%', 'comms.template_version_immutable: content is frozen from in_review (COM-11)');
select throws_like(format($$ delete from comms.template_versions where id = %L $$, :'d1'), '%permission denied%',
                   'comms.template_version_immutable: writer holds no DELETE');
select throws_ok(format($$ update comms.template_versions set status = 'published', published_at = now(),
                             published_by = '00000000-0000-0000-0000-0000000000a1', approver_role = 'comms_editor' where id = %L $$, :'d1'),
                 '23514', null, 'comms.publish_requires_second_person: the author cannot publish (COM-12)');
select lives_ok(format($$ update comms.template_versions set status = 'published', published_at = now(),
                            published_by = gen_random_uuid(), approver_role = 'comms_editor' where id = %L $$, :'d1'),
                'comms.publish_requires_second_person: a second person publishes');
select throws_like(format($$ update comms.template_versions set status = 'draft' where id = %L $$, :'d1'),
                   'COMMS.TEMPLATE_TRANSITION_INVALID%', 'comms.template_versions.transitions: published never returns to draft');
select throws_like(format($$ update comms.template_versions set approver_role = 'legal_approver' where id = %L $$, :'d1'),
                   'APPEND_ONLY_VIOLATION%', 'comms.template_version_immutable: publication facts are immutable');
select tests.reset_actor();

-- Rights templates need a legal_approver (COM-12).
select pg_temp.draft('staffing.ending_notice',
  '{"notice_days":"int","end_on":"date","wind_down_amount":"money","reason_category":"text","contact_name":"text"}') as d2 \gset
update comms.template_versions set status = 'in_review', content_sha256 = repeat('d', 64), submitted_at = now() where id = :'d2';
select throws_like(format($$ update comms.template_versions set status = 'published', published_at = now(), published_by = gen_random_uuid(),
                               approver_role = 'comms_editor' where id = %L $$, :'d2'),
                   'COMMS.APPROVER_INELIGIBLE%', 'comms.rights_publish_requires_legal: a comms_editor cannot publish a C2/C4 template');
select lives_ok(format($$ update comms.template_versions set status = 'published', published_at = now(), published_by = gen_random_uuid(),
                            approver_role = 'legal_approver' where id = %L $$, :'d2'),
                'comms.rights_publish_requires_legal: a legal_approver publishes it');

-- Required facts (LINT-REQUIRED-FACTS backstop) and lint errors block submission.
select pg_temp.draft('staffing.ending_notice', '{"notice_days":"int","end_on":"date"}') as d3 \gset
select throws_like(format($$ update comms.template_versions set status = 'in_review', content_sha256 = repeat('e', 64), submitted_at = now() where id = %L $$, :'d3'),
                   'COMMS.LINT_ERRORS%', 'comms.lint_requires_ending_notice_facts: a version without wind-down amount, reason and contact cannot be submitted');
select pg_temp.draft('pay.pay_delayed', '{"new_pay_on":"date"}') as d4 \gset
select throws_like(format($$ update comms.template_versions set status = 'in_review', content_sha256 = repeat('e', 64), submitted_at = now() where id = %L $$, :'d4'),
                   'COMMS.LINT_ERRORS%', 'comms.lint_requires_delay_facts: cause and compensation are required');
select pg_temp.draft('standing.account_review_opened', '{"reason_category":"text"}') as d5 \gset
select throws_like(format($$ update comms.template_versions set status = 'in_review', content_sha256 = repeat('e', 64), submitted_at = now() where id = %L $$, :'d5'),
                   'COMMS.LINT_ERRORS%', 'comms.lint_requires_restriction_facts: restriction, pay effect, review date and DR are required');
select pg_temp.draft('labs.standards_change_notice', '{}') as d6 \gset
select throws_like(format($$ update comms.template_versions set status = 'in_review', content_sha256 = repeat('e', 64), submitted_at = now() where id = %L $$, :'d6'),
                   'COMMS.LINT_ERRORS%', 'comms.lint_requires_standards_change_facts: effective date, grace and reason are required');
select pg_temp.draft('pay.paid') as d7 \gset
update comms.template_versions set lint_status = 'errors' where id = :'d7';
select throws_ok(format($$ update comms.template_versions set status = 'in_review', content_sha256 = repeat('e', 64), submitted_at = now() where id = %L $$, :'d7'),
                 '23514', null, 'comms.template_versions.lint_errors_block_submit (COM-12)');
update comms.template_versions set lint_status = 'warnings' where id = :'d7';
update comms.template_versions set status = 'in_review', content_sha256 = repeat('e', 64), submitted_at = now() where id = :'d7';
select throws_ok(format($$ update comms.template_versions set status = 'published', published_at = now(), published_by = gen_random_uuid(),
                             approver_role = 'comms_editor' where id = %L $$, :'d7'),
                 '23514', null, 'comms.template_versions.warnings_note_required (COMMS.WARNINGS_NOTE_REQUIRED)');

-- C9/C15 and S-24: no images in a version body; the one CTA is an in-app route on our hosts.
select throws_ok(format($$ update comms.template_versions set body_source = 'Hi ![](https://tracker.example.test/p.gif)' where id = %L $$,
                        pg_temp.draft('pay.paid')),
                 '23514', null, 'comms.no_tracking_pixels: no remote image in a template body (LINT-REMOTE-IMAGE backstop)');
select throws_ok(format($$ update comms.template_versions set body_source = 'Hi <img src="https://x.example.test/p.gif">' where id = %L $$,
                        pg_temp.draft('pay.paid')),
                 '23514', null, 'comms.no_tracking_pixels: no HTML image tag either');
select throws_ok(format($$ update comms.template_versions set cta_route = 'https://evil.example.test/login' where id = %L $$,
                        pg_temp.draft('pay.paid')),
                 '23514', null, 'comms.single_cta_allowed_hosts: the CTA is an in-app route, never an outside link');
select throws_ok(format($$ update comms.template_versions set cta_route = '//evil.example.test' where id = %L $$,
                        pg_temp.draft('pay.paid')),
                 '23514', null, 'comms.single_cta_allowed_hosts: no protocol-relative links');

-- One published version per template and locale.
select tests.comms_published_version('pay.statement_ready') as p1 \gset
select is((select count(*)::int from comms.template_versions v join comms.templates t on t.id = v.template_id
            join comms.notification_types n on n.id = t.notification_type_id
            where n.key = 'pay.statement_ready' and v.status = 'published'), 1,
          'comms.template_versions.one_published: the previous version was superseded');
select throws_ok(format($$ insert into comms.template_versions (template_id, version_no, body_source, facts_query, lint_rule_version,
                             lint_status, change_note, created_by, status)
                           select template_id, 99, 'x', 'pay.GetStatement', 1, 'pass', 'x', gen_random_uuid(), 'published'
                             from comms.template_versions where id = %L $$, :'p1'),
                 '23514', null, 'comms.template_versions.starts_as_draft');

select tests.act_as_staff(:'legal');
select ok(tests.visible_count('comms.template_versions') >= 5, 'comms.rls.template_versions_staff_with_templates_read');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('comms.template_versions'), 0, 'comms.rls.template_versions_practitioner_denied');
select tests.reset_actor();

select * from finish();
rollback;
