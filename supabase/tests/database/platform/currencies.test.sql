-- platform.currencies (00 §7.1): ISO 4217 with minor units; public read; migration-only writes.
begin;
select plan(6);

select is((select minor_units from platform.currencies where code = 'GBP'), 2::smallint, 'platform.currencies.gbp_two_minor_units');
select is((select minor_units from platform.currencies where code = 'JPY'), 0::smallint, 'platform.currencies.jpy_zero_minor_units');
select is((select minor_units from platform.currencies where code = 'BHD'), 3::smallint, 'platform.currencies.bhd_three_minor_units');
select tests.act_as_anon();
select ok((select count(*)::int from platform.currencies) > 100, 'platform.rls.currencies_public_reads');
select throws_ok($$ insert into platform.currencies (code, name, minor_units) values ('XXX', 'x', 2) $$, '42501', null, 'platform.rls.currencies_migration_only');
select tests.act_as_writer('platform');
select throws_ok($$ update platform.currencies set minor_units = 3 where code = 'GBP' $$, '42501', null, 'platform.rls.currencies_writer_cannot_change');

select * from finish();
rollback;
