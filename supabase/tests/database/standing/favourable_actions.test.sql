-- standing.record_decision: C4 evidence-and-route requirements bind ADVERSE actions only (18 §1.3, §4.1, §5.1).
-- A favourable lift restores standing and carries no fresh evidence and no onward review route; an adverse impose
-- still must cite evidence. The restriction a lift names need not exist here: record_decision checks the subject's
-- existence only for a reversal, so a synthetic subject id is enough to exercise the gates.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(5);

select tests.make_practitioner() as prc \gset
select tests.make_staff(array['ts_lead']) as ts_lead \gset
-- Taxonomy v1 is published by migration 20261010590000; this stays for older databases and is a no-op once it is
-- (a published version is frozen, so the update must not touch it).
update standing.reason_code_versions set status = 'published', effective_from = now() - interval '1 minute' where version_no = 1 and status = 'draft';

-- Runs record_decision as writer_standing with a fresh command id each call.
create function pg_temp.rd(p_input jsonb) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('role', 'writer_standing', true);
  select decision_record_ref into r from standing.record_decision(p_input || jsonb_build_object('commandExecutionId', gen_random_uuid()));
  perform set_config('role', 'none', true);
  return r;
end $$;
grant execute on function pg_temp.rd(jsonb) to public;

-- A favourable lift: is_adverse = false, so zero evidence and no review route are accepted (the snapshot the
-- action requires is still carried, and a RESTRICT reason code's min_evidence_count of 1 does not apply).
create temp table lift on commit drop as
select jsonb_build_object(
  'action', 'RESTRICT/lift', 'producerModule', 'standing', 'commandName', 'standing.LiftRestriction',
  'actor', jsonb_build_object('kind', 'staff', 'userId', :'ts_lead', 'role', 'ts_lead'),
  'reasonCode', 'RESTRICT/undisclosed_ai_use',
  'reasoning', 'The appeal found the overlap was a cited public standard, so the restriction is lifted.',
  'subject', jsonb_build_object('type', 'restriction', 'id', gen_random_uuid()), 'subjectPractitionerId', :'prc',
  'authorisedByDrId', null,
  'snapshot', jsonb_build_object('templateVersionId', gen_random_uuid(), 'channel', 'page', 'text', 'Your account restriction has been lifted.')) as j;
grant select on lift to public;

select lives_ok($$ select pg_temp.rd((select j from lift)) $$,
  'standing.favourable_action_needs_no_evidence: a RESTRICT/lift with zero evidence and no review route records');
select is((select action from standing.decision_records order by chain_seq desc limit 1), 'RESTRICT/lift',
  'standing.favourable_action_needs_no_evidence: the favourable DR is appended');
select is((select count(*)::int from standing.evidence_citations ec
             join standing.decision_records r on r.id = ec.cited_by_id and ec.cited_by_type = 'decision_record'
            where r.action = 'RESTRICT/lift'), 0,
  'standing.favourable_action_needs_no_evidence: the lift DR cites no evidence');

-- A favourable moot lift (system actor, no snapshot) is likewise accepted without evidence or an authorising DR.
select lives_ok(format($$ select pg_temp.rd(jsonb_build_object(
  'action', 'RESTRICT/lift_moot', 'producerModule', 'standing', 'commandName', 'standing.LiftRestriction',
  'actor', jsonb_build_object('kind', 'system', 'systemJob', 'staffing.on_placement_ended'),
  'reasonCode', 'RESTRICT/undisclosed_ai_use',
  'reasoning', 'The restricted engagement has ended, so the engagement-scope restriction is moot.',
  'subject', jsonb_build_object('type', 'restriction', 'id', gen_random_uuid()), 'subjectPractitionerId', %L)) $$, :'prc'),
  'standing.favourable_action_needs_no_evidence: a system RESTRICT/lift_moot needs no evidence and no human authorising DR');

-- The adverse path is unchanged: RESTRICT/impose with zero evidence is still refused (EVIDENCE_REQUIRED fires
-- before the route and two-person gates).
select throws_like(format($$ select pg_temp.rd(jsonb_build_object(
  'action', 'RESTRICT/impose', 'producerModule', 'standing', 'commandName', 'ops.ApproveRestriction',
  'actor', jsonb_build_object('kind', 'staff', 'userId', %L, 'role', 'ts_lead'),
  'reasonCode', 'RESTRICT/undisclosed_ai_use',
  'reasoning', 'Two sample submissions repeat passages from an external source without disclosure.',
  'subject', jsonb_build_object('type', 'restriction', 'id', gen_random_uuid()), 'subjectPractitionerId', %L,
  'reviewRoute', jsonb_build_object('type', 'appeal', 'slaCode', 'SLA-APPEAL'),
  'snapshot', jsonb_build_object('templateVersionId', gen_random_uuid(), 'channel', 'page', 'text', 'Your account is restricted while we review it.'))) $$, :'ts_lead', :'prc'),
  'STANDING.EVIDENCE_REQUIRED%',
  'standing.adverse_action_still_requires_evidence: RESTRICT/impose with zero evidence is refused');

select * from finish();
rollback;
