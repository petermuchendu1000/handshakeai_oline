-- module: standing
-- class: reference
-- forward-fix: completes and publishes version 1 of the reason-code taxonomy. Later taxonomy changes are a new
--              version through `standing.DraftReasonCodeVersion` / `PublishReasonCodeVersion`, never an edit here
--              (`reason_codes__freeze`: codes change only while their version is a draft).
--
-- Forward fix for the worst integration defect of the slice: all 182 reason codes shipped as `draft`, and
-- `standing.record_decision` refuses a code whose version is not published (`STANDING.REASON_CODE_NOT_CURRENT`), so
-- on a fresh database EVERY consequential command in the system failed. Nothing published version 1.
--
-- Two things are fixed here, in this order, because `reason_codes__freeze` allows code edits only while the version
-- is still a draft:
--
--  1. The six RESTRICT codes seeded by `20261008200200_standing_seed_reason_codes_and_actions.sql` carry no
--     `allowed_scopes` and no `in_flight_policy`, which the publish lint in
--     `modules/standing/src/commands/reason-code-versions.ts` correctly refuses (18 §3.1 `draft → published`:
--     "every `RESTRICT/*` code has `allowed_scopes`"), so the seeded taxonomy could not be published at all.
--
--  2. Version 1 becomes `published` with `effective_from = now()`.
--
-- Why a migration and not a command: `PublishReasonCodeVersion` is a *consequential* command, so it records a
-- Decision Record — and `record_decision` needs a published taxonomy to validate its own reason code
-- (`REASON-CODES/taxonomy_version`). On a fresh database that is a deadlock: nothing consequential can run until a
-- taxonomy is published, and the publishing command is itself consequential. The migration breaks the cycle by
-- seeding the *reference* state (18 §2.2 class `versioned_document`) the same way every other reference row in this
-- schema is seeded. `published_dr_id` is left null, exactly as `PublishReasonCodeVersion` leaves it (a published
-- version is frozen, so the DR cannot be written back). Every *later* taxonomy version goes through the real
-- two-person command path (18 §3.7), which now works because v1 is published.
--
-- ---------------------------------------------------------------------------------------
-- 1. Restriction templates for the six RESTRICT codes (18 §2.2 `reason_codes`).
-- ---------------------------------------------------------------------------------------
-- `allowed_scopes` = "restriction scopes this code may justify" (18 §2.2). 18 gives one catalogue of scopes for
-- every RESTRICT code — `engagement`, `new_briefs`, `referee`, `account` (18 §2.2 `restrictions.scope`) — and
-- narrows per *decision*, not per code: `kind = interim` → scope ∈ `C4.permitted_interim_scopes`
-- (`{engagement, new_briefs, referee}`), `account` only as `final` or `protective`, and an `account` scope needs a
-- least-restrictive note (18 §3.2, §4.3, 35 R-108). No document narrows the catalogue per reason code, so each of
-- the six carries the full catalogue and the impose-time guards stay the only narrowing. [decided in build:
-- per-code narrowing of `allowed_scopes` is not specified anywhere; D-04 owns it]
--
-- `in_flight_policy` = the restriction template's answer to "what happens to briefs already in flight", in
-- (`finish_and_pay`, `return_and_pay`); time is always paid either way (35 R-110). `finish_and_pay` is the value
-- this build already treats as the default: `standing.impose_restriction` writes
-- `coalesce(v_rc.in_flight_policy, 'finish_and_pay')`, and 15 §4.15 calls `finish_and_pay` "the default". It is
-- also the least restrictive of the two, which D-04/C4 require. [decided in build: no document gives a per-code
-- `in_flight_policy`; 15 §4.15 ties the harsher `return_and_pay` to the *scope* of a restriction (`engagement` or
-- `account`) while 18 §2.2 holds the value per *code*, and nothing resolves that. D-04 owns it; reported.]
update standing.reason_codes r
   set allowed_scopes = array['engagement','new_briefs','referee','account']::text[],
       in_flight_policy = 'finish_and_pay'
  from standing.reason_code_versions v
 where v.id = r.reason_code_version_id
   and v.status = 'draft'
   and r.family = 'RESTRICT'
   and cardinality(r.allowed_scopes) = 0
   and r.in_flight_policy is null;

-- ---------------------------------------------------------------------------------------
-- 2. Publish version 1, but only if it would pass the publish lint (fail closed, AP11).
-- ---------------------------------------------------------------------------------------
do $$
declare
  v_version standing.reason_code_versions;
  v_findings text[];
begin
  if exists (select 1 from standing.reason_code_versions where status = 'published') then
    return;  -- already published (a re-run, or a later version took over)
  end if;
  select * into v_version from standing.reason_code_versions where status = 'draft' order by version_no limit 1;
  if v_version.id is null then
    raise exception 'STANDING.NO_DRAFT_TAXONOMY: no draft reason-code version to publish';
  end if;

  -- The same two lint rules as `standing.PublishReasonCodeVersion` (18 §3.1, §3.7): every active RESTRICT code
  -- names its allowed scopes and in-flight policy, and the banned stand-alone pretext labels are marked.
  select coalesce(array_agg(f), '{}') into v_findings from (
    select 'RESTRICT/' || code || ': allowed scopes and in-flight policy required' as f
      from standing.reason_codes
     where reason_code_version_id = v_version.id and is_active and family = 'RESTRICT'
       and (cardinality(allowed_scopes) = 0 or in_flight_policy is null)
    union all
    select family || '/' || code || ': must be marked stand-alone banned'
      from standing.reason_codes
     where reason_code_version_id = v_version.id and is_active and not standalone_banned
       and code in ('quality','fit','calibration_drift','irregular_activity','performance')
  ) lint;
  if cardinality(v_findings) > 0 then
    raise exception 'STANDING.LINT_FAILED: %', pg_catalog.array_to_string(v_findings, '; ');
  end if;

  update standing.reason_code_versions
     set status = 'published',
         effective_from = pg_catalog.now(),
         change_summary = pg_catalog.left(change_summary
           || ' Published as the build''s initial taxonomy by migration 20261010590000: the six RESTRICT codes were'
           || ' completed with the full scope catalogue and in_flight_policy finish_and_pay. Per-code allowed_scopes'
           || ' and in_flight_policy values are not specified by any document and are owned by D-04; Legal and T&S'
           || ' review the practitioner wording and replace them with a new version through'
           || ' PublishReasonCodeVersion.', 2000)
   where id = v_version.id;
end;
$$;

select platform.apply_schema_ownership('standing');

-- ---------------------------------------------------------------------------------------
-- 3. How a later migration adds a reason code, now that version 1 is published.
-- ---------------------------------------------------------------------------------------
-- Every reference migration so far added its module's codes to the *draft* version 1 with
--   insert into standing.reason_codes … where v.version_no = 1 and v.status = 'draft'
-- which from here on inserts nothing (the `where` no longer matches) — or, if a migration leaves the status clause
-- out, raises `STANDING.REASON_CODE_VERSION_FROZEN` and fails the whole `supabase db reset` for everyone. Codes
-- cannot be added to a published version, by design: a published taxonomy is frozen so a Decision Record always
-- names a code as it read at the time (18 §2.2, `reason_codes__freeze`).
--
-- This helper is the one-call, invariant-respecting way to add codes from a migration: it copies the published
-- version into the next version, adds the codes, publishes that and supersedes the old one — the same sequence
-- `DraftReasonCodeVersion` + `PublishReasonCodeVersion` perform at run time, minus the two-person Decision Record,
-- which a migration cannot record (and must not fake). Codes already present keep their existing definition.
create function standing.seed_reason_codes(p_change_summary text, p_codes jsonb)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_published standing.reason_code_versions;
  v_next int;
  v_new uuid;
  v_added int;
begin
  if pg_catalog.jsonb_typeof(p_codes) <> 'array' then
    raise exception 'STANDING.CODES_INVALID: p_codes must be a JSON array of objects';
  end if;
  select * into v_published from standing.reason_code_versions where status = 'published';
  if v_published.id is null then
    raise exception 'STANDING.NO_PUBLISHED_TAXONOMY: publish a version before adding codes to one';
  end if;
  -- Nothing to do when every code is already in the published version: the common case on a re-run.
  select count(*)::int into v_added
    from pg_catalog.jsonb_to_recordset(p_codes) as c(family text, code text)
   where not exists (select 1 from standing.reason_codes r
                      where r.reason_code_version_id = v_published.id and r.family = c.family and r.code = c.code);
  if v_added = 0 then
    return 0;
  end if;

  select max(version_no) + 1 into v_next from standing.reason_code_versions;
  insert into standing.reason_code_versions (version_no, status, change_summary)
  values (v_next, 'draft', pg_catalog.left(p_change_summary, 2000))
  returning id into v_new;

  insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description,
    required_evidence_types, min_evidence_count, excluded_sole_evidence_sources, standalone_banned, allowed_scopes,
    default_commitments, is_active, in_flight_policy)
  select v_new, r.family, r.code, r.practitioner_label_key, r.description, r.required_evidence_types,
         r.min_evidence_count, r.excluded_sole_evidence_sources, r.standalone_banned, r.allowed_scopes,
         r.default_commitments, r.is_active, r.in_flight_policy
    from standing.reason_codes r where r.reason_code_version_id = v_published.id;

  insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description,
    required_evidence_types, min_evidence_count, excluded_sole_evidence_sources, standalone_banned, allowed_scopes,
    default_commitments, is_active, in_flight_policy)
  select v_new, c.family, c.code, c.practitioner_label_key, c.description,
         coalesce(c.required_evidence_types, '{}'::text[]), coalesce(c.min_evidence_count, 0),
         coalesce(c.excluded_sole_evidence_sources, '{}'::text[]), coalesce(c.standalone_banned, false),
         coalesce(c.allowed_scopes, '{}'::text[]), coalesce(c.default_commitments, '{}'::text[]),
         coalesce(c.is_active, true), c.in_flight_policy
    from pg_catalog.jsonb_to_recordset(p_codes) as c(family text, code text, practitioner_label_key text,
           description text, required_evidence_types text[], min_evidence_count int,
           excluded_sole_evidence_sources text[], standalone_banned boolean, allowed_scopes text[],
           default_commitments text[], is_active boolean, in_flight_policy text)
   on conflict (reason_code_version_id, family, code) do nothing;

  update standing.reason_code_versions set status = 'superseded' where id = v_published.id;
  update standing.reason_code_versions set status = 'published', effective_from = pg_catalog.now() where id = v_new;
  return v_added;
end;
$$;
comment on function standing.seed_reason_codes(text, jsonb) is 'Adds reason codes from a reference migration by publishing the next taxonomy version (18 §2.2: a published version is frozen). Migration-time only; at run time use standing.DraftReasonCodeVersion + PublishReasonCodeVersion, which record the two-person DR.';
revoke all on function standing.seed_reason_codes(text, jsonb) from public;

select platform.apply_schema_ownership('standing');
