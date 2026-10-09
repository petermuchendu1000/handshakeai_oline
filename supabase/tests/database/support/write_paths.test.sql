-- Support never decides (24 §1.3, I-5; C4, C5, D-53): writer_support and support_owner hold no write on Standing or
-- Pay tables, and execute only the Standing kernel commands every writer may call (a privacy outcome is a DR).
begin;
select no_plan();

select is_empty($$ select c.oid::regclass::text || ' ' || priv
                    from pg_class c join pg_namespace n on n.oid = c.relnamespace
                    cross join unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) priv
                    cross join unnest(array['writer_support','support_owner']) r
                   where n.nspname = 'standing' and c.relkind in ('r','p')
                     and has_table_privilege(r, c.oid, priv) $$,
                'support.no_standing_write_path: no table privilege on any Standing table');
-- 00 §2 grants the five Standing kernel commands to every writer; besides them writer_support can run only
-- read-only (immutable or stable) Standing functions. That support never calls OpenAccountReview, ImposeRestriction
-- or LiftRestriction is the domain and module-boundary control (24 I-5); the database admits RecordDecision for
-- privacy outcomes (24 §3.2).
select is_empty($$ select p.oid::regprocedure::text
                    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'standing' and has_function_privilege('writer_support', p.oid, 'EXECUTE')
                     and p.provolatile = 'v'
                     and p.proname not in ('record_decision','attach_evidence','open_account_review','impose_restriction','lift_restriction') $$,
                'support.no_standing_write_path: no Standing function that writes, beyond the 00 §2 kernel commands');
select is_empty($$ select c.oid::regclass::text || ' ' || priv
                    from pg_class c join pg_namespace n on n.oid = c.relnamespace
                    cross join unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) priv
                    cross join unnest(array['writer_support','support_owner']) r
                   where n.nspname = 'pay' and c.relkind in ('r','p')
                     and has_table_privilege(r, c.oid, priv) $$,
                'support.no_pay_write_path: no table privilege on any Pay table (holds, lines, disputes)');
select is_empty($$ select p.oid::regprocedure::text
                    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'pay' and has_function_privilege('writer_support', p.oid, 'EXECUTE') $$,
                'support.no_pay_write_path: no Pay function is executable by writer_support');
select is_empty($$ select c.oid::regclass::text
                    from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname in ('quality','ops','labs','iam') and c.relkind in ('r','p')
                     and (has_table_privilege('writer_support', c.oid, 'INSERT') or has_table_privilege('writer_support', c.oid, 'UPDATE')) $$,
                'support.no_standing_write_path: escalations are hand-offs, never writes into Quality, Ops, Labs or IAM');
-- C9: no support table captures screens, replays, consoles or device fingerprints.
select is_empty($$ select table_name || '.' || column_name from information_schema.columns
                   where table_schema = 'support'
                     and column_name ~ '(screenshot|replay|console|fingerprint|keystroke|webcam|recording)' $$,
                'support.no_automatic_capture: no capture columns in any support table (DB part)');

select * from finish();
rollback;
