-- platform.countries (26 §2.2, 35 R-004): ISO 3166-1 codes with a Ledger region group; public read.
--
-- No migration seeds this table, but it is not reliably empty either: the staffing Vitest integration fixtures
-- (modules/staffing/test/integration/fixtures.ts seedCountry) commit a GB row into the same local database, so
-- whether a real country is present depends on what ran before pgTAP. This test therefore uses the ISO 3166-1
-- user-assigned range (QM–QZ, XA–XZ), reserved for private use and never a real country, and asserts that its
-- own row is readable instead of counting the whole table — a test about RLS must not depend on cardinality.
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
