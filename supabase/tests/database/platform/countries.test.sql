-- platform.countries (26 §2.2, 35 R-004): ISO 3166-1 codes with a Ledger region group; public read.
--
-- The table is no longer empty — a migration now seeds real countries, GB among them — so this test uses the
-- ISO 3166-1 user-assigned range (QM–QZ, XA–XZ), which is reserved for private use and can never collide with a
-- seeded country. It also asserts that its own row is readable rather than counting the whole table, so adding
-- another country to the seed cannot fail a test about RLS.
begin;
select plan(4);

insert into platform.countries (code, name, region_group, default_currency) values ('QX', 'Sample Country', 'test_group', 'GBP');
select throws_ok($$ insert into platform.countries (code, name, region_group, default_currency) values ('qx', 'x', 'test_group', 'GBP') $$, '23514', null, 'platform.countries.iso_alpha2_upper');
select throws_ok($$ insert into platform.countries (code, name, region_group, default_currency) values ('QY', 'x', 'test_group', 'ZZZ') $$, '23503', null, 'platform.countries.currency_must_exist');
select tests.act_as_anon();
select is((select count(*)::int from platform.countries where code = 'QX'), 1, 'platform.rls.countries_public_reads');
select throws_ok($$ insert into platform.countries (code, name, region_group, default_currency) values ('QZ', 'Sample Other', 'x', 'EUR') $$, '42501', null, 'platform.rls.countries_migration_only');

select * from finish();
rollback;
