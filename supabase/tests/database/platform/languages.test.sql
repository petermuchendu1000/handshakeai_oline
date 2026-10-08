-- platform.languages (00 §13, 35 R-006): en is the only UI locale at v1; public read.
begin;
select plan(3);

select is((select array_agg(code) from platform.languages where is_ui_locale), array['en'], 'platform.languages.en_only_ui_locale');
select tests.act_as_anon();
select ok((select count(*)::int from platform.languages) >= 1, 'platform.rls.languages_public_reads');
select throws_ok($$ insert into platform.languages (code, name, native_name) values ('fr', 'French', 'Français') $$, '42501', null, 'platform.rls.languages_migration_only');

select * from finish();
rollback;
