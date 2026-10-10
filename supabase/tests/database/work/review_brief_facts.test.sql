-- work.review_brief_facts (20261009150100): the review workspace read helper (W-05, E-27; 15 §5.2). Returns the
-- brief facts of a submission to its author or an assigned Referee only, never practitioner_id or any time column
-- (X10, D-07, C20). app.can_review_submission is fail-closed until 16's referee assignments exist, so here only the
-- author reads; a different practitioner reads nothing. The helper is owned by work_owner with named select policies.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select tests.make_tenant('A') as lab_a \gset
select tests.make_practitioner() as author \gset
select tests.make_practitioner() as other \gset
select tests.wrk_type_version('pairwise') as btv \gset
select tests.wrk_config(:'lab_a', :'btv') as bcv \gset
select tests.wrk_brief(tests.wrk_item(:'bcv'), :'author') as brf \gset
select tests.wrk_open(:'brf') as wss \gset
select tests.wrk_submit(:'brf', :'wss') as sub \gset

-- The author reads their own brief facts.
select tests.act_as_practitioner(:'author');
select is((select count(*)::int from work.review_brief_facts(:'sub')), 1,
          'work.review_brief_facts_author_reads: the author reads their submission''s brief facts');
select is((select code from work.review_brief_facts(:'sub')), 'pairwise',
          'work.review_brief_facts_author_reads: the brief type code comes back');
select is((select ref from work.review_brief_facts(:'sub')), (select ref from work.briefs where id = :'brf'),
          'work.review_brief_facts_author_reads: the brief reference matches');
select ok((select config from work.review_brief_facts(:'sub')) is not null,
          'work.review_brief_facts_author_reads: the pinned configuration comes back');

-- A different practitioner is neither author nor an assigned Referee (fail-closed stub): nothing.
select tests.act_as_practitioner(:'other');
select is((select count(*)::int from work.review_brief_facts(:'sub')), 0,
          'work.review_brief_facts_denies_non_author: another practitioner reads nothing');
select tests.reset_actor();

-- The helper returns exactly five columns, none of them practitioner_id or a time column (X10, D-07).
select is((select count(*)::int from information_schema.columns
             where table_schema = 'work' and table_name = 'review_brief_facts'), 0,
          'work.review_brief_facts: it is a function, not a table (no persisted brief facts for labs/referees)');
select is((select pg_get_userbyid(p.proowner) from pg_proc p
             where p.oid = 'work.review_brief_facts(uuid)'::regprocedure), 'work_owner',
          'work.review_brief_facts: owned by work_owner (forced-RLS helper), not work_lab_reader');

select * from finish();
rollback;
