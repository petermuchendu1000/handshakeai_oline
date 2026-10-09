-- labs.engagement_listings (13 §2.2, §3.14): public when live or closed, live only for an open engagement, slug
-- immutable after the first live, status machine, cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(12);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select (:'w'::jsonb ->> 'engagement') as eng \gset
select id as lst from labs.engagement_listings where engagement_id = :'eng' \gset

select tests.act_as_anon();
select is((select count(*)::int from labs.engagement_listings), 0, 'labs.rls.engagement_listings_unpublished_not_public');
select tests.reset_actor();
select throws_like(format($$ update labs.engagement_listings set status = 'live', published_at = now() where id = %L $$, :'lst'),
                   '%LABS.ENGAGEMENT_NOT_OPENABLE%', 'labs.c13_listing_requires_sector (listing live only for an open engagement)');
select lives_ok(format($$ update labs.engagement_listings set slug = 'renamed-before-live' where id = %L $$, :'lst'), 'labs.engagement_listings_slug_editable_before_live');
select tests.labs_open(:'eng');
select throws_like(format($$ update labs.engagement_listings set slug = 'renamed-after-live' where id = %L $$, :'lst'),
                   '%LABS.LISTING_IMMUTABLE%', 'labs.engagement_listings_slug_immutable_after_live');
select throws_like(format($$ update labs.engagement_listings set status = 'archived', archived_at = now() where id = %L $$, :'lst'),
                   '%LABS.LISTING_TRANSITION_INVALID%', 'labs.engagement_listings_status_machine');
select tests.act_as_anon();
select is((select count(*)::int from labs.engagement_listings), 1, 'labs.rls.engagement_listings_public_reads_live');
select throws_like($$ select lab_org_id from labs.engagement_listings $$, '%permission denied%', 'labs.rls.engagement_listings_anon_never_reads_tenant_id');
select tests.reset_actor();
update labs.engagement_listings set status = 'closed', closed_at = now() where id = :'lst';
update labs.engagement_listings set status = 'archived', archived_at = now() where id = :'lst';
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select is(tests.visible_count('labs.engagement_listings'), 1, 'labs.rls.engagement_listings_tenant_reads_archived');
select tests.reset_actor();
select tests.assert_cross_tenant_denied('labs.engagement_listings', :'lab_a', :'lab_b');

select * from finish();
rollback;
