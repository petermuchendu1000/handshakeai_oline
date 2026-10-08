-- platform.countries (26 §2.2, 35 R-004): ISO 3166-1 codes with a Ledger region group; public read. No rows are
-- seeded until the region-group mapping is published with a Ledger method version.
begin;
select plan(4);

insert into platform.countries (code, name, region_group, default_currency) values ('GB', 'United Kingdom', 'test_group', 'GBP');
select throws_ok($$ insert into platform.countries (code, name, region_group, default_currency) values ('gb', 'x', 'test_group', 'GBP') $$, '23514', null, 'platform.countries.iso_alpha2_upper');
select throws_ok($$ insert into platform.countries (code, name, region_group, default_currency) values ('ZZ', 'x', 'test_group', 'ZZZ') $$, '23503', null, 'platform.countries.currency_must_exist');
select tests.act_as_anon();
select is((select count(*)::int from platform.countries), 1, 'platform.rls.countries_public_reads');
select throws_ok($$ insert into platform.countries (code, name, region_group, default_currency) values ('FR', 'France', 'x', 'EUR') $$, '42501', null, 'platform.rls.countries_migration_only');

select * from finish();
rollback;
