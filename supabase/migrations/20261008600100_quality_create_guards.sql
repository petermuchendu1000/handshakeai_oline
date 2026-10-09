-- module: quality
-- class: expand
-- forward-fix: a guard that refuses a legitimate write is replaced with `create or replace function` in a later quality migration; ledger rows are never edited to fit a guard.
--
-- Module 16 Quality, part 2 of 4: database guards (16 §3 state machines, §10.1 invariants):
--   * audit columns, append-only ledgers (00 §8.2, 35 R-115(d)) and the erasable text companion (00 §8.4);
--   * tenant consistency of children with their parents (00 §4);
--   * state machines of §3.1–§3.14 (QUALITY.INVALID_TRANSITION);
--   * C5  accepted is terminal; a challenge never moves an assessment away from acceptance (Q-INV-3);
--   * C10 decisive reviews only by an active field-qualified Referee (Q-INV-1); every decisive review opens a
--         challenge window (deferred); a challenge is assigned to and decided by a second Referee who is not the
--         challenger, not a Referee of any revision of the chain and not in the recorded conflict exclusions
--         (Q-INV-2); a decision addresses every point (deferred);
--   * C3  pinned Standard version carried from assessment to review, issue and challenge; gold comparisons only
--         within the gold set version bound to the same Standard version (Q-INV-4);
--   * rework cap escalates (Q-INV-15); sampling immutable and consistent with the recorded draw (Q-INV-17);
--   * gold: content frozen after publish, ≥ 2 independent adjudicators before publish, a calibration outcome is
--     never lowered (Q-INV-9); item verdicts versioned without gaps (Q-INV-18);
--   * C16 evidence standard AE-1 re-counted from linked signal rows (Q-INV-13); C9 signal details carry
--     statistics only (Q-INV-13 / 16 §4.10);
--   * C6 snapshots carry their run's method version and input hash.
--
-- Guard functions that read other rows are `security definer`, owned by quality_owner (apply_schema_ownership)
-- and read through `<table>__select__guard` policies (part 3), so they hold whatever role the command runs as.
-- Errors are `QUALITY.<REASON>` (00 §11) with SQLSTATE restrict_violation (P0001 for precondition-style errors).

-- ---------------------------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------------------------

-- Keys whose values differ between two row images.
create function quality.changed_columns(p_old jsonb, p_new jsonb) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(pg_catalog.array_agg(k order by k), '{}')
    from (select n.key as k from pg_catalog.jsonb_each(p_new) n
           where n.value is distinct from (p_old -> n.key)) d
$$;

-- Audit columns of versioned documents (00 §6: version_no + status, never lock_version).
create function quality.touch_versioned() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, pg_catalog.now());
    new.created_by := coalesce(new.created_by, app.uid());
    new.updated_at := new.created_at;
    new.updated_by := coalesce(new.updated_by, new.created_by);
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.updated_at := pg_catalog.now();
    new.updated_by := app.uid();
  end if;
  return new;
end
$$;

-- Child rows carry the tenant of their parent (00 §4). Arguments: parent table (in quality), FK column.
create function quality.assert_same_tenant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_parent_id uuid := (pg_catalog.to_jsonb(new) ->> tg_argv[1])::uuid;
  v_parent_lab uuid;
  v_found boolean;
begin
  if v_parent_id is null then
    return new;
  end if;
  execute pg_catalog.format('select lab_org_id, true from quality.%I where id = $1', tg_argv[0])
    into v_parent_lab, v_found using v_parent_id;
  if v_found and v_parent_lab is distinct from new.lab_org_id then
    raise exception 'QUALITY.TENANT_MISMATCH: %.% differs from its parent %', tg_table_name, tg_argv[1], tg_argv[0]
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;

-- State machines (16 §3). Arguments: initial states (comma list), then allowed 'from>to' pairs.
create function quality.guard_transition() returns trigger
language plpgsql set search_path = '' as $$
declare
  i int;
  v_ok boolean := false;
begin
  if tg_op = 'INSERT' then
    if not (new.status = any (pg_catalog.string_to_array(tg_argv[0], ','))) then
      raise exception 'QUALITY.INVALID_TRANSITION: % cannot start in %', tg_table_name, new.status
        using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if new.status is not distinct from old.status then
    return new;
  end if;
  for i in 1 .. tg_nargs - 1 loop
    if tg_argv[i] = old.status || '>' || new.status then
      v_ok := true;
    end if;
  end loop;
  if not v_ok then
    raise exception 'QUALITY.INVALID_TRANSITION: % % -> %', tg_table_name, old.status, new.status
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;

-- Decision ranks towards acceptance (C5): not_accepted < rework_requested < approved.
create function quality.decision_rank(p text) returns int
language sql immutable parallel safe set search_path = '' as $$
  select case p when 'not_accepted' then 0 when 'rework_requested' then 1 when 'approved' then 2 end
$$;

-- C9 (16 §4.10): signal details are statistics only — numbers, booleans and short codes — and never name a
-- forbidden source (keystrokes, screenshots, pointer, clipboard, tabs, audio, webcam, content).
create function quality.signal_details_allowed(p jsonb) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select pg_catalog.jsonb_typeof(p) = 'object'
     and not exists (
       select 1 from pg_catalog.jsonb_each(p) e
        where e.key ~* '(keystroke|key_?press|keylog|screenshot|screen|webcam|camera|pointer|mouse|cursor|clipboard|paste|tab|window|audio|microphone|content|text|answer|rationale|body)'
           or pg_catalog.jsonb_typeof(e.value) not in ('number','boolean','string','null')
           or (pg_catalog.jsonb_typeof(e.value) = 'string' and pg_catalog.char_length(e.value #>> '{}') > 64))
$$;

alter table quality.authenticity_signals
  add constraint ck_authenticity_signals__details_statistics_only check (quality.signal_details_allowed(details));

-- Referees who reviewed any revision of the submission chain of an assessment (16 §4.3 rule R-CH-1).
create function quality.chain_referee_ids(p_assessment_id uuid, p_exclude_challenge_id uuid default null)
returns uuid[]
language sql stable security definer set search_path = '' as $$
  with recursive back as (
    select a.id, a.previous_assessment_id from quality.submission_assessments a where a.id = p_assessment_id
    union all
    select a.id, a.previous_assessment_id from quality.submission_assessments a join back b on a.id = b.previous_assessment_id
  ), root as (
    select id from back where previous_assessment_id is null
  ), chain as (
    select a.id from quality.submission_assessments a join root r on a.id = r.id
    union all
    select a.id from quality.submission_assessments a join chain c on a.previous_assessment_id = c.id
  )
  select coalesce(pg_catalog.array_agg(distinct r.referee_practitioner_id), '{}')
    from quality.reviews r
   where r.assessment_id in (select id from chain union select p_assessment_id)
     and (p_exclude_challenge_id is null or r.challenge_id is distinct from p_exclude_challenge_id)
$$;

-- Why a practitioner may not decide a challenge, or null when they may (C10, X6, Q-INV-2).
create function quality.challenge_conflict_reason(p_challenge_id uuid, p_practitioner_id uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  c quality.challenges;
  v_assessment uuid;
begin
  select * into c from quality.challenges where id = p_challenge_id;
  if c.id is null then
    return 'challenge_not_found';
  end if;
  if p_practitioner_id is null then
    return 'no_second_referee';
  end if;
  if p_practitioner_id = c.practitioner_id then
    return 'is_challenger';
  end if;
  if exists (select 1 from pg_catalog.jsonb_array_elements(c.conflict_exclusions) e
              where (e ->> 'practitioner_id') = p_practitioner_id::text
                 or (e ? 'user_id' and app.practitioner_id_for_user((e ->> 'user_id')::uuid) = p_practitioner_id)) then
    return 'conflict_excluded';
  end if;
  if c.subject_type = 'review' then
    select r.assessment_id into v_assessment from quality.reviews r where r.id = c.review_id;
    if p_practitioner_id = any (quality.chain_referee_ids(v_assessment, c.id)) then
      return 'reviewed_the_chain';
    end if;
    if exists (select 1 from quality.reviews r where r.id = c.review_id and r.author_practitioner_id = p_practitioner_id) then
      return 'is_author';
    end if;
  elsif c.subject_type = 'calibration_reference' then
    if exists (select 1 from quality.adjudications a
                where a.gold_item_id = c.gold_item_id and a.adjudicator_practitioner_id = p_practitioner_id) then
      return 'adjudicated_the_reference';
    end if;
  end if;
  return null;
end
$$;

-- ---------------------------------------------------------------------------------------
-- Audit columns
-- ---------------------------------------------------------------------------------------
do $audit$
declare
  t text;
begin
  foreach t in array array['submission_assessments','referee_qualifications','reviews','review_issues','gold_sets',
    'gold_items','calibration_rounds','challenges','challenge_points','referee_assignments','ceiling_references',
    'agreement_runs','rating_observations','pilot_rounds','pilot_criterion_results','authenticity_investigations',
    'authenticity_signals','lab_issues','ablation_studies','model_error_findings'] loop
    execute pg_catalog.format('create trigger %I before insert or update on quality.%I for each row execute function platform.set_audit_columns()',
                              t || '__set_audit_columns', t);
  end loop;
  foreach t in array array['review_policies','gold_set_versions','agreement_methods'] loop
    execute pg_catalog.format('create trigger %I before insert or update on quality.%I for each row execute function quality.touch_versioned()',
                              t || '__touch', t);
  end loop;
  -- Append-only ledgers (00 §8.2): row trigger and TRUNCATE guard.
  foreach t in array array['issue_messages','challenge_decisions','referee_calibration_flags','adjudications',
    'calibration_results','reference_disagreement_actions','agreement_snapshots','item_verdicts','lab_issue_items',
    'lab_issue_messages','ablation_results'] loop
    execute pg_catalog.format('create trigger %I before update or delete on quality.%I for each row execute function platform.forbid_mutation()',
                              t || '__append_only', t);
    execute pg_catalog.format('create trigger %I before truncate on quality.%I for each statement execute function platform.forbid_mutation()',
                              t || '__no_truncate', t);
  end loop;
  -- Mutable aggregates are never deleted (00 §8.3) and never truncated.
  foreach t in array array['review_policies','submission_assessments','referee_qualifications','reviews','review_issues',
    'quality_texts','gold_sets','gold_set_versions','gold_items','calibration_rounds','challenges','referee_assignments',
    'agreement_methods','ceiling_references','agreement_runs','pilot_rounds',
    'authenticity_investigations','authenticity_signals','lab_issues','ablation_studies','model_error_findings'] loop
    execute pg_catalog.format('create trigger %I before truncate on quality.%I for each statement execute function platform.forbid_mutation()',
                              t || '__no_truncate', t);
  end loop;
end
$audit$;

-- Business records are never deleted by application code (00 §8.3). challenge_points and
-- pilot_criterion_results may lose rows only while their parent is open (guards below).
create function quality.forbid_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'QUALITY.NEVER_DELETED: % rows are never deleted (00 §8.3)', tg_table_name
    using errcode = 'restrict_violation',
          hint = case when tg_table_name = 'review_issues' then 'Issues seen by the author are withdrawn with a reason (W-05).'
                      else 'Close the record through its status; deletion happens only by retention.' end;
end
$$;
do $nodelete$
declare
  t text;
begin
  foreach t in array array['review_policies','submission_assessments','referee_qualifications','reviews','review_issues',
    'quality_texts','gold_sets','gold_set_versions','gold_items','calibration_rounds','challenges','referee_assignments',
    'agreement_methods','ceiling_references','agreement_runs','pilot_rounds','authenticity_investigations',
    'authenticity_signals','lab_issues','ablation_studies','model_error_findings'] loop
    execute pg_catalog.format('create trigger %I before delete on quality.%I for each row execute function quality.forbid_delete()',
                              t || '__no_delete', t);
  end loop;
end
$nodelete$;

-- ---------------------------------------------------------------------------------------
-- Erasable text companion: only app_retention redacts, by setting body '' and erased_at (00 §8.4).
-- ---------------------------------------------------------------------------------------
create function quality.quality_texts_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'app_retention'
     or old.erased_at is not null
     or new.erased_at is null or new.body <> ''
     or quality.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new)) <@ array['body','erased_at'] is not true then
    raise exception 'QUALITY.TEXT_IMMUTABLE: quality_texts change only by retention redaction'
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger quality_texts__guard before update on quality.quality_texts
  for each row execute function quality.quality_texts_guard();

-- ---------------------------------------------------------------------------------------
-- Tenant consistency (00 §4)
-- ---------------------------------------------------------------------------------------
create trigger submission_assessments__same_tenant_previous before insert or update of lab_org_id, previous_assessment_id on quality.submission_assessments
  for each row execute function quality.assert_same_tenant('submission_assessments', 'previous_assessment_id');
create trigger submission_assessments__same_tenant_policy before insert or update of lab_org_id, review_policy_id on quality.submission_assessments
  for each row execute function quality.assert_same_tenant('review_policies', 'review_policy_id');
create trigger reviews__same_tenant before insert or update of lab_org_id, assessment_id on quality.reviews
  for each row execute function quality.assert_same_tenant('submission_assessments', 'assessment_id');
create trigger review_issues__same_tenant before insert or update of lab_org_id, review_id on quality.review_issues
  for each row execute function quality.assert_same_tenant('reviews', 'review_id');
create trigger issue_messages__same_tenant before insert on quality.issue_messages
  for each row execute function quality.assert_same_tenant('review_issues', 'issue_id');
create trigger challenges__same_tenant_review before insert or update of lab_org_id, review_id on quality.challenges
  for each row execute function quality.assert_same_tenant('reviews', 'review_id');
create trigger challenges__same_tenant_calibration before insert or update of lab_org_id, calibration_result_id on quality.challenges
  for each row execute function quality.assert_same_tenant('calibration_results', 'calibration_result_id');
create trigger challenge_points__same_tenant before insert or update of lab_org_id, challenge_id on quality.challenge_points
  for each row execute function quality.assert_same_tenant('challenges', 'challenge_id');
create trigger challenge_decisions__same_tenant before insert on quality.challenge_decisions
  for each row execute function quality.assert_same_tenant('challenges', 'challenge_id');
create trigger gold_set_versions__same_tenant before insert or update of lab_org_id, gold_set_id on quality.gold_set_versions
  for each row execute function quality.assert_same_tenant('gold_sets', 'gold_set_id');
create trigger gold_items__same_tenant before insert or update of lab_org_id, gold_set_version_id on quality.gold_items
  for each row execute function quality.assert_same_tenant('gold_set_versions', 'gold_set_version_id');
create trigger adjudications__same_tenant before insert on quality.adjudications
  for each row execute function quality.assert_same_tenant('gold_items', 'gold_item_id');
create trigger calibration_rounds__same_tenant before insert or update of lab_org_id, gold_set_version_id on quality.calibration_rounds
  for each row execute function quality.assert_same_tenant('gold_set_versions', 'gold_set_version_id');
create trigger calibration_results__same_tenant before insert on quality.calibration_results
  for each row execute function quality.assert_same_tenant('calibration_rounds', 'calibration_round_id');
create trigger agreement_snapshots__same_tenant before insert on quality.agreement_snapshots
  for each row execute function quality.assert_same_tenant('agreement_runs', 'run_id');

-- ---------------------------------------------------------------------------------------
-- State machines (16 §3.1–§3.14)
-- ---------------------------------------------------------------------------------------
create trigger review_policies__transition before insert or update of status on quality.review_policies
  for each row execute function quality.guard_transition('draft', 'draft>active', 'active>superseded');
create trigger submission_assessments__transition before insert or update of status on quality.submission_assessments
  for each row execute function quality.guard_transition('awaiting_review,accepted,escalated',
    'awaiting_review>in_review', 'in_review>awaiting_review', 'in_review>accepted', 'in_review>rework_requested',
    'in_review>escalated', 'escalated>accepted', 'escalated>not_accepted', 'escalated>rework_requested',
    'rework_requested>superseded', 'rework_requested>accepted', 'not_accepted>accepted',
    'awaiting_review>excluded', 'in_review>excluded', 'rework_requested>excluded');
create trigger reviews__transition before insert or update of status on quality.reviews
  for each row execute function quality.guard_transition('in_progress', 'in_progress>decided', 'in_progress>released', 'in_progress>voided');
create trigger review_issues__transition before insert or update of status on quality.review_issues
  for each row execute function quality.guard_transition('draft',
    'draft>open', 'open>replied', 'replied>replied', 'open>addressed', 'replied>addressed', 'addressed>resolved',
    'addressed>open', 'open>accepted', 'replied>accepted', 'open>challenged', 'replied>challenged',
    'challenged>resolved', 'challenged>withdrawn', 'challenged>open', 'challenged>replied',
    'open>withdrawn', 'replied>withdrawn');
create trigger challenges__transition before insert or update of status on quality.challenges
  for each row execute function quality.guard_transition('draft,submitted',
    'draft>submitted', 'draft>expired', 'submitted>assigned', 'assigned>submitted', 'submitted>withdrawn',
    'assigned>withdrawn', 'assigned>decided');
create trigger referee_qualifications__transition before insert or update of status on quality.referee_qualifications
  for each row execute function quality.guard_transition('proposed',
    'proposed>active', 'proposed>withdrawn', 'active>calibration_required', 'calibration_required>active',
    'active>suspended', 'calibration_required>suspended', 'suspended>active', 'active>lapsed',
    'calibration_required>lapsed', 'suspended>lapsed', 'active>withdrawn');
create trigger referee_assignments__transition before insert or update of status on quality.referee_assignments
  for each row execute function quality.guard_transition('active', 'active>ended');
create trigger gold_set_versions__transition before insert or update of status on quality.gold_set_versions
  for each row execute function quality.guard_transition('draft', 'draft>published', 'published>superseded');
create trigger gold_items__transition before insert or update of status on quality.gold_items
  for each row execute function quality.guard_transition('candidate',
    'candidate>active', 'active>disputed', 'disputed>active', 'disputed>retired', 'active>retired', 'candidate>retired');
create trigger calibration_rounds__transition before insert or update of status on quality.calibration_rounds
  for each row execute function quality.guard_transition('issued',
    'issued>in_progress', 'in_progress>scoring', 'scoring>completed', 'issued>cancelled', 'in_progress>cancelled');
create trigger pilot_rounds__transition before insert or update of status on quality.pilot_rounds
  for each row execute function quality.guard_transition('planned',
    'planned>in_progress', 'in_progress>results_ready', 'results_ready>decided', 'planned>cancelled', 'in_progress>cancelled');
create trigger authenticity_signals__transition before insert or update of status on quality.authenticity_signals
  for each row execute function quality.guard_transition('recorded,suppressed', 'recorded>linked', 'recorded>closed', 'linked>closed');
create trigger authenticity_investigations__transition before insert or update of status on quality.authenticity_investigations
  for each row execute function quality.guard_transition('open',
    'open>needs_corroboration', 'needs_corroboration>open', 'open>awaiting_account', 'awaiting_account>analysis',
    'open>analysis', 'analysis>decided', 'open>decided', 'needs_corroboration>decided');
create trigger agreement_runs__transition before insert or update of status on quality.agreement_runs
  for each row execute function quality.guard_transition('queued', 'queued>running', 'running>completed', 'running>failed', 'failed>queued');
create trigger agreement_methods__transition before insert or update of status on quality.agreement_methods
  for each row execute function quality.guard_transition('draft', 'draft>active', 'active>superseded');
create trigger lab_issues__transition before insert or update of status on quality.lab_issues
  for each row execute function quality.guard_transition('open',
    'open>in_progress', 'in_progress>awaiting_lab', 'awaiting_lab>in_progress', 'open>resolved', 'in_progress>resolved',
    'resolved>in_progress');
create trigger ablation_studies__transition before insert or update of status on quality.ablation_studies
  for each row execute function quality.guard_transition('requested',
    'requested>pre_registered', 'pre_registered>training', 'training>evaluating', 'evaluating>reported');
create trigger model_error_findings__transition before insert or update of status on quality.model_error_findings
  for each row execute function quality.guard_transition('draft', 'draft>published', 'published>withdrawn', 'draft>withdrawn');

-- Versioned documents freeze from their first non-draft status (00 §8.1): afterwards only the status moves.
create function quality.freeze_versioned() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'draft'
     and quality.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new)) <@ array['status','updated_at','updated_by'] is not true then
    raise exception 'QUALITY.VERSION_FROZEN: % is % and immutable', tg_table_name, old.status
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger review_policies__immutable_after_active before update on quality.review_policies
  for each row execute function quality.freeze_versioned();
create trigger gold_set_versions__immutable_after_publish before update on quality.gold_set_versions
  for each row execute function quality.freeze_versioned();
create trigger agreement_methods__immutable_after_publish before update on quality.agreement_methods
  for each row execute function quality.freeze_versioned();

-- ---------------------------------------------------------------------------------------
-- Submission assessments: C5 terminal acceptance, immutable sampling, rework cap (§3.1, Q-INV-3, -15, -17)
-- ---------------------------------------------------------------------------------------
create function quality.submission_assessments_accepted_terminal() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- `accepted` is terminal (C5): no transition leaves it and its facts never change; only the late facts that
  -- arrive after acceptance (session length rate, challenge window of the approving review) may be filled in.
  if old.status = 'accepted'
     and quality.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new))
         <@ array['length_rate_ln','challenge_window_closes_at','updated_at','updated_by','lock_version'] is not true then
    raise exception 'QUALITY.ACCEPTED_IS_TERMINAL: assessment % is accepted (C5)', old.id
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger submission_assessments__accepted_terminal before update on quality.submission_assessments
  for each row execute function quality.submission_assessments_accepted_terminal();

create function quality.submission_assessments_sampling_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if quality.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new)) &&
     array['lab_org_id','submission_id','brief_id','item_id','engagement_id','author_practitioner_id','field_id',
           'brief_type','purpose','standard_version_id','revision_no','previous_assessment_id','rework_round',
           'review_policy_id','sampling_reason','inclusion_probability_bps','sampling_draw_hex','is_sampled'] then
    raise exception 'QUALITY.SAMPLING_IMMUTABLE: sampling facts of assessment % never change (Q-INV-17)', old.id
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger submission_assessments__sampling_immutable before update on quality.submission_assessments
  for each row execute function quality.submission_assessments_sampling_immutable();

create function quality.submission_assessments_rework_cap() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_cap int;
begin
  if new.review_policy_id is not null then
    select p.rework_round_cap into v_cap from quality.review_policies p where p.id = new.review_policy_id;
    if new.rework_round > v_cap and new.status <> 'escalated' then
      raise exception 'QUALITY.REWORK_CAP_ESCALATES: round % is over the cap %; the assessment escalates (D-48)', new.rework_round, v_cap
        using errcode = 'restrict_violation';
    end if;
  end if;
  return new;
end
$$;
create trigger submission_assessments__rework_cap before insert on quality.submission_assessments
  for each row execute function quality.submission_assessments_rework_cap();

-- ---------------------------------------------------------------------------------------
-- Reviews: C10 field-qualified Referee, C3 pin, frozen decisions, rework cap, challenge window
-- ---------------------------------------------------------------------------------------
create function quality.reviews_insert_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  a quality.submission_assessments;
  q quality.referee_qualifications;
  c quality.challenges;
begin
  select * into a from quality.submission_assessments where id = new.assessment_id;
  if new.submission_id <> a.submission_id or new.item_id <> a.item_id or new.author_practitioner_id <> a.author_practitioner_id then
    raise exception 'QUALITY.REVIEW_SUBJECT_MISMATCH: review facts must equal assessment %', a.id
      using errcode = 'restrict_violation';
  end if;
  -- C3 (Q-INV-4): the review judges against the submission's pinned Standard version.
  if new.standard_version_id <> a.standard_version_id then
    raise exception 'QUALITY.PIN_MISMATCH: review must use the pinned Standard version of the submission (C3)'
      using errcode = 'restrict_violation';
  end if;
  -- C10 (Q-INV-1): an active Referee qualification of the reviewer, in the item's field unless the adjacent
  -- (parent-field) fallback is disclosed on the review.
  select * into q from quality.referee_qualifications where id = new.referee_qualification_id;
  if q.id is null or q.practitioner_id <> new.referee_practitioner_id or q.status <> 'active'
     or ((q.field_id <> new.field_id or new.field_id <> a.field_id) and not new.is_adjacent_field) then
    raise exception 'QUALITY.REFEREE_NOT_QUALIFIED: reviewer needs an active Referee qualification in the field (C10)'
      using errcode = 'restrict_violation';
  end if;
  if new.review_kind = 'challenge' then
    select * into c from quality.challenges where id = new.challenge_id;
    if c.status <> 'assigned' or c.second_referee_practitioner_id is distinct from new.referee_practitioner_id then
      raise exception 'QUALITY.CONFLICT_OF_INTEREST: a challenge review is done by the assigned second Referee only (C10)'
        using errcode = 'restrict_violation';
    end if;
  end if;
  return new;
end
$$;
create trigger reviews__insert_guard before insert on quality.reviews
  for each row execute function quality.reviews_insert_guard();

create function quality.reviews_update_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_changed text[] := quality.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new));
  v_round int;
  v_cap int;
begin
  -- Identity, pin and Referee of a review never change (C3, C10).
  if v_changed && array['lab_org_id','assessment_id','submission_id','item_id','author_practitioner_id','review_kind',
                        'is_decisive','referee_practitioner_id','referee_qualification_id','field_id','is_adjacent_field',
                        'standard_version_id','challenge_id','blind_first'] then
    raise exception 'QUALITY.REVIEW_IDENTITY_IMMUTABLE: review %', old.id using errcode = 'restrict_violation';
  end if;
  -- Decided, released and voided reviews are frozen; 15 may still attach the work session (C1, R-038).
  if old.status in ('decided','released','voided')
     and not (v_changed <@ array['work_session_id','updated_at','updated_by','lock_version'] and old.work_session_id is null) then
    raise exception 'QUALITY.REVIEW_DECIDED_IMMUTABLE: review % is %', old.id, old.status using errcode = 'restrict_violation';
  end if;
  -- Blind-first: the Referee's own verdict is recorded once, before the reveal.
  if old.own_verdict is not null and v_changed && array['own_verdict','own_verdict_recorded_at'] then
    raise exception 'QUALITY.ALREADY_REVEALED: own verdict of review % is recorded', old.id using errcode = 'restrict_violation';
  end if;
  -- Rework never exceeds the policy cap; at the cap the review escalates (D-48, Q-INV-15).
  if new.status = 'decided' and old.status <> 'decided' and new.decision = 'rework_requested' then
    select a.rework_round, p.rework_round_cap into v_round, v_cap
      from quality.submission_assessments a left join quality.review_policies p on p.id = a.review_policy_id
     where a.id = new.assessment_id;
    if v_cap is not null and v_round >= v_cap then
      raise exception 'QUALITY.REWORK_CAP_REACHED: round % is at the cap %; escalate with reason rework_cap_reached', v_round, v_cap
        using errcode = 'restrict_violation';
    end if;
  end if;
  return new;
end
$$;
create trigger reviews__update_guard before update on quality.reviews
  for each row execute function quality.reviews_update_guard();

-- C10: every decisive review is challengeable — the assessment carries an open challenge window of at least the
-- policy's challenge_window_days from the decision. Deferred, because the command updates both rows.
create function quality.reviews_challengeable() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_closes timestamptz;
  v_days int;
begin
  select a.challenge_window_closes_at, p.challenge_window_days into v_closes, v_days
    from quality.submission_assessments a left join quality.review_policies p on p.id = a.review_policy_id
   where a.id = new.assessment_id;
  if v_closes is null or v_closes <= new.decided_at
     or (v_days is not null and v_closes < new.decided_at + pg_catalog.make_interval(days => v_days)) then
    raise exception 'QUALITY.REVIEW_NOT_CHALLENGEABLE: decisive review % must open a challenge window (C10)', new.id
      using errcode = 'restrict_violation';
  end if;
  return null;
end
$$;
create constraint trigger reviews__challengeable after insert or update of status on quality.reviews
  deferrable initially deferred for each row
  when (new.status = 'decided' and new.is_decisive and new.review_kind in ('standard','escalation')
        and new.decision in ('approved','rework_requested','not_accepted'))
  execute function quality.reviews_challengeable();

-- ---------------------------------------------------------------------------------------
-- Review issues: pin, category, frozen once seen, created only in an open review (§3.3, Q-INV-4, -14)
-- ---------------------------------------------------------------------------------------
create function quality.review_issues_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r quality.reviews;
  v_categories jsonb;
  v_changed text[];
begin
  select * into r from quality.reviews where id = new.review_id;
  if tg_op = 'INSERT' then
    if r.status <> 'in_progress' then
      raise exception 'QUALITY.REVIEW_NOT_OPEN: issues are raised only in an open review' using errcode = 'restrict_violation';
    end if;
  else
    v_changed := quality.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new));
    if v_changed && array['lab_org_id','review_id','issue_no','standard_version_id','carried_from_issue_id'] then
      raise exception 'QUALITY.ISSUE_IDENTITY_IMMUTABLE: issue %', old.id using errcode = 'restrict_violation';
    end if;
    -- Seen by the author (any status after draft): content is never edited; edits are thread messages (W-05).
    if old.status <> 'draft' and v_changed && array['anchor_kind','anchor','anchor_schema_version','category_key',
         'clause_id','severity','comment','suggested_correction','deleted_at'] then
      raise exception 'QUALITY.ISSUE_FROZEN: issue % was seen by the author; withdraw it with a reason', old.id
        using errcode = 'restrict_violation';
    end if;
    if old.status = 'draft' and r.status <> 'in_progress' and v_changed && array['anchor_kind','anchor','category_key',
         'clause_id','severity','comment','suggested_correction'] then
      raise exception 'QUALITY.REVIEW_NOT_OPEN: drafts are edited only while the review is open' using errcode = 'restrict_violation';
    end if;
  end if;
  -- C3: an issue cites the review's pinned Standard version (clause membership is checked by the command via 13).
  if new.standard_version_id <> r.standard_version_id then
    raise exception 'QUALITY.PIN_MISMATCH: issue must cite the pinned Standard version (C3)' using errcode = 'restrict_violation';
  end if;
  select p.issue_categories into v_categories
    from quality.submission_assessments a join quality.review_policies p on p.id = a.review_policy_id
   where a.id = r.assessment_id;
  if v_categories is not null and not exists (
       select 1 from pg_catalog.jsonb_array_elements(v_categories) e where e ->> 'key' = new.category_key) then
    raise exception 'QUALITY.UNKNOWN_CATEGORY: % is not in the policy''s issue categories', new.category_key
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger review_issues__guard before insert or update on quality.review_issues
  for each row execute function quality.review_issues_guard();

-- ---------------------------------------------------------------------------------------
-- Challenges (C10, C3, §3.4, §4.3)
-- ---------------------------------------------------------------------------------------
create function quality.challenges_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r quality.reviews;
  a quality.submission_assessments;
  res quality.calibration_results;
  v_round_practitioner uuid;
  v_reason text;
  v_changed text[];
begin
  if tg_op = 'UPDATE' then
    v_changed := quality.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new));
    if v_changed && array['ref','lab_org_id','subject_type','review_id','qualification_result_id','calibration_result_id',
                          'gold_item_id','practitioner_id','field_id','standard_version_id','window_closes_at'] then
      raise exception 'QUALITY.CHALLENGE_SUBJECT_IMMUTABLE: challenge %', old.ref using errcode = 'restrict_violation';
    end if;
    if old.status <> 'draft' and v_changed && array['statement','attachment_file_ids'] then
      raise exception 'QUALITY.STATEMENT_FROZEN: challenge % was submitted', old.ref using errcode = 'restrict_violation';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if new.subject_type = 'review' then
      select * into r from quality.reviews where id = new.review_id;
      select * into a from quality.submission_assessments where id = r.assessment_id;
      if not (r.is_decisive and r.status = 'decided' and r.decision in ('approved','rework_requested','not_accepted')
              and r.review_kind in ('standard','escalation')) then
        raise exception 'QUALITY.NOT_CHALLENGEABLE: only a decisive review decision is challengeable' using errcode = 'restrict_violation';
      end if;
      if new.practitioner_id <> r.author_practitioner_id then
        raise exception 'QUALITY.NOT_SUBJECT_AUTHOR: only the author challenges a review' using errcode = 'restrict_violation';
      end if;
      -- C3: judged against the version that applied.
      if new.standard_version_id <> r.standard_version_id then
        raise exception 'QUALITY.PIN_MISMATCH: challenge must cite the review''s pinned Standard version (C3)' using errcode = 'restrict_violation';
      end if;
      if a.challenge_window_closes_at is null or new.window_closes_at > a.challenge_window_closes_at then
        raise exception 'QUALITY.CHALLENGE_WINDOW_CLOSED: window must not outlast the review''s window' using errcode = 'restrict_violation';
      end if;
    elsif new.subject_type = 'calibration_reference' then
      select * into res from quality.calibration_results where id = new.calibration_result_id;
      select c.practitioner_id into v_round_practitioner from quality.calibration_rounds c where c.id = res.calibration_round_id;
      if res.gold_item_id <> new.gold_item_id or v_round_practitioner <> new.practitioner_id then
        raise exception 'QUALITY.NOT_SUBJECT_AUTHOR: a calibration reference is challenged by the practitioner it scored' using errcode = 'restrict_violation';
      end if;
    end if;
  end if;

  -- Assignment (C10, Q-INV-2): a second Referee who differs from the challenger, reviewed no revision of the
  -- chain, is not conflict-excluded, and is qualified as the assignment rule discloses.
  if new.second_referee_practitioner_id is not null and new.status in ('assigned','decided')
     and (tg_op = 'INSERT' or new.second_referee_practitioner_id is distinct from old.second_referee_practitioner_id
          or new.status is distinct from old.status) then
    v_reason := quality.challenge_conflict_reason_for(new);
    if v_reason is not null then
      raise exception 'QUALITY.CONFLICT_OF_INTEREST: second Referee is not eligible (%)', v_reason using errcode = 'restrict_violation';
    end if;
    if not exists (select 1 from quality.referee_qualifications q
                    where q.practitioner_id = new.second_referee_practitioner_id and q.status = 'active'
                      and (new.assignment_rule <> 'same_field' or q.field_id = new.field_id)
                      and (new.assignment_rule <> 'standards_author' or q.level_source in ('standards_author','panel_lead'))) then
      raise exception 'QUALITY.REFEREE_NOT_QUALIFIED: second Referee lacks an active qualification for rule %', new.assignment_rule
        using errcode = 'restrict_violation';
    end if;
  end if;
  return new;
end
$$;

-- The conflict check on a row image (the row may not be stored yet).
create function quality.challenge_conflict_reason_for(c quality.challenges)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_assessment uuid;
  p uuid := c.second_referee_practitioner_id;
begin
  if p = c.practitioner_id then
    return 'is_challenger';
  end if;
  if exists (select 1 from pg_catalog.jsonb_array_elements(c.conflict_exclusions) e
              where (e ->> 'practitioner_id') = p::text
                 or (e ? 'user_id' and app.practitioner_id_for_user((e ->> 'user_id')::uuid) = p)) then
    return 'conflict_excluded';
  end if;
  if c.subject_type = 'review' then
    select r.assessment_id into v_assessment from quality.reviews r where r.id = c.review_id;
    if p = any (quality.chain_referee_ids(v_assessment, c.id)) then
      return 'reviewed_the_chain';
    end if;
  elsif c.subject_type = 'calibration_reference' then
    if exists (select 1 from quality.adjudications a where a.gold_item_id = c.gold_item_id and a.adjudicator_practitioner_id = p) then
      return 'adjudicated_the_reference';
    end if;
  end if;
  return null;
end
$$;
create trigger challenges__guard before insert or update on quality.challenges
  for each row execute function quality.challenges_guard();

-- Points: set while drafting; outcomes only while assigned; frozen once decided (§2.2 challenge_points).
create function quality.challenge_points_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c quality.challenges;
  v_row quality.challenge_points := case when tg_op = 'DELETE' then old else new end;
begin
  select * into c from quality.challenges where id = v_row.challenge_id;
  if c.status in ('decided','withdrawn','expired') then
    raise exception 'QUALITY.CHALLENGE_POINTS_FROZEN: challenge % is %', c.ref, c.status using errcode = 'restrict_violation';
  end if;
  if tg_op in ('INSERT','DELETE') and c.status <> 'draft' then
    raise exception 'QUALITY.CHALLENGE_POINTS_FROZEN: points change only while drafting' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' then
    if quality.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new))
         && array['lab_org_id','challenge_id','point_kind','issue_id','criterion_key'] then
      raise exception 'QUALITY.CHALLENGE_POINTS_FROZEN: a point''s subject never changes' using errcode = 'restrict_violation';
    end if;
    if (new.outcome is distinct from old.outcome or new.outcome_reasoning is distinct from old.outcome_reasoning)
       and c.status <> 'assigned' then
      raise exception 'QUALITY.CHALLENGE_POINTS_FROZEN: outcomes are set by the assigned second Referee' using errcode = 'restrict_violation';
    end if;
  end if;
  if tg_op <> 'DELETE' and new.issue_id is not null
     and not exists (select 1 from quality.review_issues i where i.id = new.issue_id and i.review_id = c.review_id) then
    raise exception 'QUALITY.ISSUE_NOT_IN_REVIEW: a challenged issue belongs to the challenged review' using errcode = 'restrict_violation';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;
create trigger challenge_points__guard before insert or update or delete on quality.challenge_points
  for each row execute function quality.challenge_points_guard();

-- Decisions: by the assigned, unconflicted second Referee; only towards acceptance (C10, C5).
create function quality.challenge_decisions_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c quality.challenges;
  r quality.reviews;
  v_assessment_status text;
  v_reason text;
begin
  select * into c from quality.challenges where id = new.challenge_id;
  if c.status <> 'assigned' then
    raise exception 'QUALITY.CHALLENGE_NOT_ASSIGNED: challenge % is %', c.ref, c.status using errcode = 'restrict_violation';
  end if;
  if new.decided_by_practitioner_id is distinct from c.second_referee_practitioner_id then
    raise exception 'QUALITY.CONFLICT_OF_INTEREST: only the assigned second Referee decides (C10)' using errcode = 'restrict_violation';
  end if;
  v_reason := quality.challenge_conflict_reason(c.id, new.decided_by_practitioner_id);
  if v_reason is not null then
    raise exception 'QUALITY.CONFLICT_OF_INTEREST: decider is not eligible (%)', v_reason using errcode = 'restrict_violation';
  end if;
  if c.subject_type = 'review' then
    select * into r from quality.reviews where id = c.review_id;
    select a.status into v_assessment_status from quality.submission_assessments a where a.id = r.assessment_id;
    -- C5 (Q-INV-3): accepted work stays accepted; a challenge only changes band and Review record.
    if v_assessment_status = 'accepted' and (new.new_decision is distinct from 'approved' and new.new_decision is not null
                                              or new.effect_on_assessment <> 'none') then
      raise exception 'QUALITY.CHALLENGE_MOVES_AWAY_FROM_ACCEPTANCE: the assessment is accepted (C5)' using errcode = 'restrict_violation';
    end if;
    if new.new_decision is not null and quality.decision_rank(new.new_decision) < quality.decision_rank(r.decision) then
      raise exception 'QUALITY.CHALLENGE_MOVES_AWAY_FROM_ACCEPTANCE: % -> % moves away from acceptance (C5)', r.decision, new.new_decision
        using errcode = 'restrict_violation';
    end if;
  elsif new.effect_on_assessment in ('accepted','rework_withdrawn','rework_reduced') then
    raise exception 'QUALITY.INVALID_EFFECT: % applies to review challenges only', new.effect_on_assessment using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger challenge_decisions__guard before insert on quality.challenge_decisions
  for each row execute function quality.challenge_decisions_guard();

-- A submitted challenge has at least one point; a decided challenge has its decision row, an outcome and
-- reasoning for every point, and an overall outcome derived from the points (§2.2 challenge_decisions;
-- QUALITY.DECISION_MUST_ADDRESS_EVERY_POINT). Deferred: the command writes points, decision and status together.
create function quality.challenges_completeness() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_points int;
  v_missing int;
  v_overall_overturned boolean;
  v_any_changed boolean;
  v_outcome text;
begin
  select count(*), count(*) filter (where p.outcome is null or pg_catalog.btrim(coalesce(p.outcome_reasoning, '')) = ''),
         bool_or(p.point_kind = 'overall_outcome' and p.outcome = 'overturned'),
         bool_or(p.outcome in ('revised','overturned'))
    into v_points, v_missing, v_overall_overturned, v_any_changed
    from quality.challenge_points p where p.challenge_id = new.id;
  if v_points = 0 then
    raise exception 'QUALITY.CHALLENGE_NEEDS_A_POINT: challenge % has no point', new.ref using errcode = 'restrict_violation';
  end if;
  if new.status = 'decided' then
    select d.outcome into v_outcome from quality.challenge_decisions d where d.challenge_id = new.id;
    if v_outcome is null or v_missing > 0 then
      raise exception 'QUALITY.DECISION_MUST_ADDRESS_EVERY_POINT: challenge % (% point(s) without outcome and reasoning)', new.ref, v_missing
        using errcode = 'restrict_violation';
    end if;
    if v_outcome <> (case when v_overall_overturned then 'overturned' when v_any_changed then 'revised' else 'upheld' end) then
      raise exception 'QUALITY.DECISION_OUTCOME_INCONSISTENT: overall % does not follow from the points', v_outcome
        using errcode = 'restrict_violation';
    end if;
  end if;
  return null;
end
$$;
create constraint trigger challenges__completeness after insert or update of status on quality.challenges
  deferrable initially deferred for each row
  when (new.status in ('submitted','assigned','decided'))
  execute function quality.challenges_completeness();

-- ---------------------------------------------------------------------------------------
-- Referee assignments: field-locked unless adjacent with reason and DR (A-12)
-- ---------------------------------------------------------------------------------------
create function quality.referee_assignments_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  q quality.referee_qualifications;
begin
  select * into q from quality.referee_qualifications where id = new.referee_qualification_id;
  if q.practitioner_id <> new.practitioner_id or (q.field_id <> new.field_id and not new.is_adjacent_field) then
    raise exception 'QUALITY.FIELD_MISMATCH: assignment must match the qualification''s practitioner and field' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' and q.status <> 'active' then
    raise exception 'QUALITY.REFEREE_NOT_QUALIFIED: qualification is %', q.status using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger referee_assignments__guard before insert or update on quality.referee_assignments
  for each row execute function quality.referee_assignments_guard();

-- ---------------------------------------------------------------------------------------
-- Gold sets: content frozen after publish; ≥ 2 independent expert adjudications per item at publish
-- ---------------------------------------------------------------------------------------
create function quality.gold_items_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_version_status text;
begin
  select v.status into v_version_status from quality.gold_set_versions v where v.id = new.gold_set_version_id;
  if tg_op = 'INSERT' then
    if v_version_status <> 'draft' then
      raise exception 'QUALITY.VERSION_FROZEN: items join only a draft gold set version' using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if v_version_status <> 'draft'
     and quality.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new))
         <@ array['status','disputed_at','retired_at','retire_reason','retire_decision_record_id','exposure_count',
                  'adjudicator_count','adjudication_agreement_bps','updated_at','updated_by','lock_version'] is not true then
    raise exception 'QUALITY.GOLD_CONTENT_FROZEN: gold item % belongs to a published version', old.id using errcode = 'restrict_violation';
  end if;
  if old.status <> 'candidate' and (new.reference_values is distinct from old.reference_values or new.rationale is distinct from old.rationale) then
    raise exception 'QUALITY.GOLD_CONTENT_FROZEN: a reference is corrected in the next version, never edited' using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger gold_items__guard before insert or update on quality.gold_items
  for each row execute function quality.gold_items_guard();

create function quality.gold_set_versions_publish_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_open int;
  v_thin int;
  v_active int;
begin
  select count(*) filter (where i.status in ('candidate','disputed')),
         count(*) filter (where i.status = 'active'
                            and (select count(distinct a.adjudicator_user_id) from quality.adjudications a
                                  where a.gold_item_id = i.id and a.adjudicator_role in ('referee','standards_author')) < 2),
         count(*) filter (where i.status = 'active')
    into v_open, v_thin, v_active
    from quality.gold_items i where i.gold_set_version_id = new.id;
  if v_open > 0 then
    raise exception 'QUALITY.GOLD_ITEMS_UNRESOLVED: % item(s) are candidate or disputed', v_open using errcode = 'restrict_violation';
  end if;
  if v_thin > 0 then
    raise exception 'QUALITY.ADJUDICATORS_INSUFFICIENT: % item(s) have fewer than 2 independent expert adjudications', v_thin
      using errcode = 'restrict_violation';
  end if;
  if v_active <> new.item_count then
    raise exception 'QUALITY.GOLD_ITEM_COUNT_MISMATCH: item_count % but % active items', new.item_count, v_active
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger gold_set_versions__publish_guard before update of status on quality.gold_set_versions
  for each row when (old.status = 'draft' and new.status = 'published')
  execute function quality.gold_set_versions_publish_guard();

-- ---------------------------------------------------------------------------------------
-- Calibration: same gold set version (C3), scorable items only, outcomes never lowered (Q-INV-9)
-- ---------------------------------------------------------------------------------------
create function quality.calibration_results_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_round_version uuid;
  v_item_version uuid;
  v_item_status text;
  v_prev quality.calibration_results;
begin
  select c.gold_set_version_id into v_round_version from quality.calibration_rounds c where c.id = new.calibration_round_id;
  select i.gold_set_version_id, i.status into v_item_version, v_item_status from quality.gold_items i where i.id = new.gold_item_id;
  -- C3: compared only with a reference of the round's gold set version, bound to the same Standard version.
  if v_item_version is distinct from v_round_version then
    raise exception 'QUALITY.GOLD_VERSION_MISMATCH: gold item is not in the round''s gold set version (C3)' using errcode = 'restrict_violation';
  end if;
  if new.status = 'scored' and v_item_status <> 'active' then
    raise exception 'QUALITY.GOLD_ITEM_NOT_SCORABLE: a % reference is never scored', v_item_status using errcode = 'restrict_violation';
  end if;
  select * into v_prev from quality.calibration_results r
   where r.calibration_round_id = new.calibration_round_id and r.gold_item_id = new.gold_item_id
   order by r.result_version desc limit 1;
  if (v_prev.id is null and new.result_version <> 1)
     or (v_prev.id is not null and (new.result_version <> v_prev.result_version + 1 or new.supersedes_id is distinct from v_prev.id)) then
    raise exception 'QUALITY.RESULT_VERSION_GAP: a recalculation supersedes the latest version' using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger calibration_results__guard before insert on quality.calibration_results
  for each row execute function quality.calibration_results_guard();

create function quality.calibration_rounds_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.first_completed_outcome is not null and new.first_completed_outcome is distinct from old.first_completed_outcome then
    raise exception 'QUALITY.FIRST_OUTCOME_IMMUTABLE: round %', old.id using errcode = 'restrict_violation';
  end if;
  if new.status = 'completed' and old.status <> 'completed' and new.first_completed_outcome is distinct from new.outcome then
    raise exception 'QUALITY.FIRST_OUTCOME_IMMUTABLE: first completion records its outcome' using errcode = 'restrict_violation';
  end if;
  -- Retroactively remove, never retroactively penalise (A-13, Q-INV-9).
  if old.status = 'completed' and old.outcome = 'calibrated' and new.outcome is distinct from 'calibrated' then
    raise exception 'QUALITY.OUTCOME_NEVER_LOWERED: a calibrated round stays calibrated (Q-INV-9)' using errcode = 'restrict_violation';
  end if;
  if quality.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new))
       && array['lab_org_id','engagement_id','purpose','practitioner_id','field_id','gold_set_version_id','round_no','item_count','threshold_count'] then
    raise exception 'QUALITY.ROUND_IDENTITY_IMMUTABLE: round %', old.id using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger calibration_rounds__guard before update on quality.calibration_rounds
  for each row execute function quality.calibration_rounds_guard();

-- ---------------------------------------------------------------------------------------
-- Pilots: gold comparison on the same Standard version (C3); criteria frozen once decided
-- ---------------------------------------------------------------------------------------
create function quality.pilot_rounds_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.gold_set_version_id is not null and not exists (
       select 1 from quality.gold_set_versions v where v.id = new.gold_set_version_id and v.standard_version_id = new.standard_version_id) then
    raise exception 'QUALITY.GOLD_VERSION_MISMATCH: the pilot''s gold set version is bound to another Standard version (C3)'
      using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' and old.status in ('decided','cancelled') then
    raise exception 'QUALITY.PILOT_CLOSED: pilot round % is %', old.id, old.status using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger pilot_rounds__guard before insert or update on quality.pilot_rounds
  for each row execute function quality.pilot_rounds_guard();

create function quality.pilot_criterion_results_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  select p.status into v_status from quality.pilot_rounds p
   where p.id = case when tg_op = 'DELETE' then old.pilot_round_id else new.pilot_round_id end;
  if v_status in ('decided','cancelled') then
    raise exception 'QUALITY.PILOT_CLOSED: criteria are frozen once the pilot is %', v_status using errcode = 'restrict_violation';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;
create trigger pilot_criterion_results__guard before insert or update or delete on quality.pilot_criterion_results
  for each row execute function quality.pilot_criterion_results_guard();

-- ---------------------------------------------------------------------------------------
-- Measurement: snapshots carry their run's method and input (C6); item verdict versions without gaps (Q-INV-18)
-- ---------------------------------------------------------------------------------------
create function quality.agreement_snapshots_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r quality.agreement_runs;
begin
  select * into r from quality.agreement_runs where id = new.run_id;
  if r.status <> 'running' then
    raise exception 'QUALITY.RUN_NOT_RUNNING: snapshots are written by a running run' using errcode = 'restrict_violation';
  end if;
  if new.method_version_id <> r.method_version_id or new.input_sha256 <> r.input_sha256 then
    raise exception 'QUALITY.SNAPSHOT_RUN_MISMATCH: method version and input hash come from the run (C6)' using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger agreement_snapshots__guard before insert on quality.agreement_snapshots
  for each row execute function quality.agreement_snapshots_guard();

create function quality.agreement_runs_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- The frozen input of a run never changes once computed (C6).
  if old.input_sha256 is not null and quality.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new))
       && array['lab_org_id','project_id','trigger','method_version_id','as_of','input_sha256','observation_count','seed_hex'] then
    raise exception 'QUALITY.RUN_INPUT_FROZEN: run %', old.id using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger agreement_runs__guard before update on quality.agreement_runs
  for each row execute function quality.agreement_runs_guard();

create function quality.item_verdicts_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_prev quality.item_verdicts;
begin
  select * into v_prev from quality.item_verdicts v where v.item_id = new.item_id order by v.version_no desc limit 1;
  if (v_prev.id is null and new.version_no <> 1)
     or (v_prev.id is not null and (new.version_no <> v_prev.version_no + 1 or new.supersedes_id is distinct from v_prev.id)) then
    raise exception 'QUALITY.VERDICT_VERSION_GAP: a new verdict supersedes the current version of the item' using errcode = 'restrict_violation';
  end if;
  if new.deciding_review_id is not null
     and not exists (select 1 from quality.reviews r where r.id = new.deciding_review_id and r.item_id = new.item_id) then
    raise exception 'QUALITY.REVIEW_NOT_FOR_ITEM: deciding review belongs to another item' using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger item_verdicts__guard before insert on quality.item_verdicts
  for each row execute function quality.item_verdicts_guard();

-- ---------------------------------------------------------------------------------------
-- Authenticity: AE-1 re-counted from linked signals (C16, C4, Q-INV-13)
-- ---------------------------------------------------------------------------------------
create function quality.authenticity_investigations_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_types int;
  v_non_detector boolean;
begin
  if new.status = 'decided' and old.status = 'needs_corroboration' and new.outcome is distinct from 'cleared' then
    raise exception 'QUALITY.DETECTOR_ONLY: an investigation with only detector signals can only be cleared' using errcode = 'restrict_violation';
  end if;
  if new.outcome = 'restriction_proposed' then
    select count(distinct s.signal_type), coalesce(bool_or(s.signal_class <> 'detector'), false)
      into v_types, v_non_detector
      from quality.authenticity_signals s
     where s.investigation_id = new.id and s.status in ('linked','closed');
    if not v_non_detector then
      raise exception 'QUALITY.DETECTOR_ONLY: a restriction proposal needs a non-detector signal (AE-1)' using errcode = 'restrict_violation';
    end if;
    if v_types < 2 or new.independent_signal_count > v_types then
      raise exception 'QUALITY.EVIDENCE_STANDARD_NOT_MET: % independent signal type(s) linked; AE-1 needs 2', v_types
        using errcode = 'restrict_violation';
    end if;
  end if;
  if old.status = 'decided' then
    raise exception 'QUALITY.INVESTIGATION_DECIDED: investigation % is decided', old.id using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger authenticity_investigations__guard before update on quality.authenticity_investigations
  for each row execute function quality.authenticity_investigations_guard();

create function quality.authenticity_signals_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if quality.changed_columns(pg_catalog.to_jsonb(old), pg_catalog.to_jsonb(new))
       && array['lab_org_id','subject_practitioner_id','submission_id','brief_id','item_id','signal_type','signal_class',
                'strength','score','rule_id','rule_version','details','reported_by_user_id'] then
    raise exception 'QUALITY.SIGNAL_IMMUTABLE: signal % facts never change', old.id using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger authenticity_signals__guard before update on quality.authenticity_signals
  for each row execute function quality.authenticity_signals_guard();

-- ---------------------------------------------------------------------------------------
-- v2 ablation: the pre-registration is stored before any result and never changes
-- ---------------------------------------------------------------------------------------
create function quality.ablation_studies_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.pre_registration_sha256 is not null
     and (new.pre_registration_sha256 is distinct from old.pre_registration_sha256
          or new.pre_registered_at is distinct from old.pre_registered_at
          or new.conditions is distinct from old.conditions or new.eval_sets is distinct from old.eval_sets
          or new.base_model is distinct from old.base_model) then
    raise exception 'QUALITY.PRE_REGISTRATION_FROZEN: study %', old.id using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger ablation_studies__guard before update on quality.ablation_studies
  for each row execute function quality.ablation_studies_guard();

create function quality.ablation_results_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from quality.ablation_studies s
                  where s.id = new.ablation_study_id and s.pre_registered_at is not null
                    and s.pre_registered_at <= new.recorded_at and s.status in ('evaluating','reported')) then
    raise exception 'QUALITY.NOT_PRE_REGISTERED: results follow a stored pre-registration' using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;
create trigger ablation_results__guard before insert on quality.ablation_results
  for each row execute function quality.ablation_results_guard();

select platform.apply_schema_ownership('quality');
