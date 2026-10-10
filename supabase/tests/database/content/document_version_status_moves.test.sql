-- content.document_versions status transitions (23 §2.2, §3.2; CNT-6 needs withdrawn to be reachable).
-- Regression test for the forward fix in 20261010230200: the BEFORE-trigger comparison must ignore the generated
-- search_tsv column, or no version can ever be superseded or withdrawn.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(7);

select tests.act_as_writer('content');
insert into content.documents (id, type, route, slug, locale, audience, source_path, owner_staff_id, review_by_on, status, first_published_at)
values ('0192f2b0-2300-7000-8000-000000000001', 'story', '/stories/canary-sample', 'canary-sample', 'en', 'everyone',
        'content/story/canary-sample.mdx', '00000000-0000-0000-0000-0000000000aa', current_date + 180, 'published', now());
insert into content.document_versions (id, document_id, version_no, git_commit_sha, source_sha256, compiled_sha256,
  release, title, summary, frontmatter, frontmatter_schema_version, body_text, lint_result, lint_rule_version,
  approved_by_staff_id, published_at, status)
values ('0192f2b0-2300-7000-8000-0000000000a1', '0192f2b0-2300-7000-8000-000000000001', 1, repeat('a', 40),
        repeat('b', 64), repeat('c', 64), 'canary', 'Canary sample story', 'A synthetic story.', '{}'::jsonb, 1,
        'Canary body text.', '{}'::jsonb, 1, '00000000-0000-0000-0000-0000000000aa', now(), 'published'),
       ('0192f2b0-2300-7000-8000-0000000000a2', '0192f2b0-2300-7000-8000-000000000001', 2, repeat('d', 40),
        repeat('e', 64), repeat('f', 64), 'canary', 'Canary sample story v2', null, '{}'::jsonb, 1,
        'Canary body text two.', '{}'::jsonb, 1, '00000000-0000-0000-0000-0000000000aa', now(), 'published');

-- published -> superseded (what PublishDocument does to the previous version, 23 §3.2)
select lives_ok(
  $$ update content.document_versions set status = 'superseded' where id = '0192f2b0-2300-7000-8000-0000000000a1' $$,
  'content.document_version_status_moves: published -> superseded is allowed');

-- superseded -> withdrawn and published -> withdrawn (what RevokeConsent does, 23 §4.6, CNT-6)
select lives_ok(
  $$ update content.document_versions set status = 'withdrawn' where id = '0192f2b0-2300-7000-8000-0000000000a1' $$,
  'content.revocation_retires_content: superseded -> withdrawn is allowed');
select lives_ok(
  $$ update content.document_versions set status = 'withdrawn' where id = '0192f2b0-2300-7000-8000-0000000000a2' $$,
  'content.revocation_retires_content: published -> withdrawn is allowed');

-- Nothing but status moves, and a terminal status is terminal.
select throws_like(
  $$ update content.document_versions set title = 'Rewritten' where id = '0192f2b0-2300-7000-8000-0000000000a2' $$,
  '%CONTENT.VERSION_IMMUTABLE%',
  'content.legal_versions_immutable (version companion): the text of a published version never changes');
select throws_like(
  $$ update content.document_versions set status = 'published' where id = '0192f2b0-2300-7000-8000-0000000000a2' $$,
  '%CONTENT.VERSION_IMMUTABLE%',
  'content.document_version_status_moves: withdrawn is terminal');
-- No role is granted DELETE on the table, and the guard refuses one even if a grant appeared.
select ok(
  tests.raises($$ delete from content.document_versions where id = '0192f2b0-2300-7000-8000-0000000000a2' $$),
  'content.document_version_status_moves: versions are never deleted');

-- The generated search vector still holds the title and body after the status move.
select ok(
  (select search_tsv @@ to_tsquery('english', 'canary') from content.document_versions where id = '0192f2b0-2300-7000-8000-0000000000a2'),
  'content.document_version_search_tsv: the generated search vector survives a status change');

select tests.reset_actor();
select * from finish();
rollback;
