-- Copy gates (23 §2.2, §4.2, §10.1 CNT-2; 00 §13; 35 R-116) and the 90 §4.2 gate test
-- content.gate_fails_closed_to_prelive: only a gate whose commitment 25 reports `claimed` renders live.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(16);

select tests.act_as_writer('content');
insert into content.copy_gates (key, commitment_id, source, live_message_key, prelive_message_key, cached_claimability, status) values
  ('M-07.hero.promise',          'C4', 'catalogue', 'M-07.hero.promise.live',  'M-07.hero.promise.prelive',  'unknown',       'active'),
  ('M-10.cap.line',              'C1', 'catalogue', 'M-10.cap.line.live',      'M-10.cap.line.prelive',      'not_claimable', 'active'),
  ('mdx:good-standing#sla',      'C4', 'mdx',       'mdx:good-standing#sla:l', 'mdx:good-standing#sla:p',    'claimable',     'active'),
  ('E-41.pay.held',              'C5', 'catalogue', 'E-41.pay.held.live',      'E-41.pay.held.prelive',      'revoked',       'active'),
  ('S-27.paid.on.time',          'C5', 'template',  'S-27.paid.on.time.live',  'S-27.paid.on.time.prelive',  'claimed',       'active'),
  ('M-05.retired.claim',         'C2', 'catalogue', 'M-05.retired.claim.live', 'M-05.retired.claim.prelive', 'claimed',       'retired');
select tests.reset_actor();

select results_eq($$ select key, active_variant from content.copy_gates order by key collate "C" $$,
                  $$ values ('E-41.pay.held','prelive'), ('M-05.retired.claim','live'), ('M-07.hero.promise','prelive'),
                            ('M-10.cap.line','prelive'), ('S-27.paid.on.time','live'), ('mdx:good-standing#sla','prelive') $$,
                  'content.gate_fails_closed_to_prelive: the active variant is live only for claimed');
select is((select variant from content.get_copy_gate('M-07.hero.promise')), 'prelive',
          'content.gate_fails_closed_to_prelive: unknown claimability renders pre-live');
select is((select variant from content.get_copy_gate('M-10.cap.line')), 'prelive',
          'content.gate_fails_closed_to_prelive: not_claimable renders pre-live');
select is((select variant from content.get_copy_gate('mdx:good-standing#sla')), 'prelive',
          'content.gate_fails_closed_to_prelive: claimable (ready to announce) renders pre-live (35 R-116)');
select is((select variant from content.get_copy_gate('E-41.pay.held')), 'prelive',
          'content.gate_fails_closed_to_prelive: revoked renders pre-live');
select results_eq($$ select variant, message_key from content.get_copy_gate('S-27.paid.on.time') $$,
                  $$ values ('live'::text, 'S-27.paid.on.time.live'::text) $$,
                  'content.gate_fails_closed_to_prelive: claimed renders the live message');
select is((select variant from content.get_copy_gate('M-05.retired.claim')), 'prelive',
          'content.gate_fails_closed_to_prelive: a retired gate renders pre-live');
select throws_like($$ select * from content.get_copy_gate('no.such.gate') $$, 'CONTENT.GATE_UNKNOWN%',
                   'content.gate_fails_closed_to_prelive: an unknown gate is an error, never a live claim');

-- The variant is computed, never written.
select tests.act_as_writer('content');
select throws_like($$ update content.copy_gates set active_variant = 'live' where key = 'M-07.hero.promise' $$, '%can only be updated to DEFAULT%',
                   'content.gate_fails_closed_to_prelive: active_variant cannot be set directly');
update content.copy_gates set cached_claimability = 'claimed', claimability_as_of = now() where key = 'M-07.hero.promise';
select is((select variant from content.get_copy_gate('M-07.hero.promise')), 'live',
          'content.gate_fails_closed_to_prelive: a claimability change switches the variant without a republish');
update content.copy_gates set cached_claimability = 'revoked' where key = 'M-07.hero.promise';
select is((select variant from content.get_copy_gate('M-07.hero.promise')), 'prelive',
          'content.gate_fails_closed_to_prelive: revocation flips back to pre-live');
select throws_like($$ update content.copy_gates set cached_claimability = 'live' where key = 'M-07.hero.promise' $$,
                   '%ck_copy_gates__cached_claimability%', 'content.gate_fails_closed_to_prelive: only 25''s claimability values are cached');
select throws_like($$ insert into content.copy_gates (key, commitment_id, source, live_message_key, prelive_message_key)
                      values ('x.y.z', 'C23', 'catalogue', 'a', 'b') $$, '%ck_copy_gates__commitment_id%',
                   'content.gated_copy_requires_gate: a gate names one of C1–C22');
select tests.reset_actor();

-- Public reads (anon) see active gates and the resolved variant; usages are staff-only.
select tests.act_as_anon();
select is(tests.visible_count('content.copy_gates'), 5, 'content.rls.copy_gates_public_reads_active');
select is((select variant from content.get_copy_gate('S-27.paid.on.time')), 'live', 'content.rls.get_copy_gate_public');
select throws_like($$ select count(*) from content.copy_gate_usages $$, '%permission denied%', 'content.rls.copy_gate_usages_anon_denied');
select tests.reset_actor();

select * from finish();
rollback;
