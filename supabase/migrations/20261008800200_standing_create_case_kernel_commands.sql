-- module: standing
-- class: expand
-- forward-fix: kernel functions are replaced with `create or replace` in a later standing migration; rows they wrote are corrected only by new DRs and new rows.
--
-- Module 18 kernel case commands (00 §2, 03 §2.6, 18 §5.1), callable by every writer role inside its own transaction:
-- `OpenAccountReview`, `ImposeRestriction`, `LiftRestriction`; the synchronous read `GetActiveRestrictions`
-- (35 R-096); 18's own `ComputeConflictExclusions` (35 R-085: an 18 command, not kernel) and
-- `RecomputeStandingStatus` (18 §3.8). All are security definer, owned by standing_owner, search_path = ''.
--
-- What stays in the TypeScript command layer (inputs arrive resolved): rendering the practitioner snapshot (22),
-- computing `respond_by_at` and `decision_promised_on` from C4 parameters and business calendars, the banned-word
-- lint, and the facts for conflict rules owned by other modules (reporting lines, declared conflicts, Referee and
-- Panel Lead relations, advocate assignment), which ComputeConflictExclusions receives as `facts`.

-- ---------------------------------------------------------------------------------------
-- RecomputeStandingStatus (18 §3.8): computed, never set; precedence restricted > review > notice > good_standing.
-- ---------------------------------------------------------------------------------------
create function standing.recompute_standing_status(p_practitioner_id uuid, p_source_event_id uuid default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old standing.standing_statuses;
  v_scopes text[];
  v_kinds text[];
  v_reviews int;
  v_appeals int;
  v_notices int;
  v_status text;
  v_mode text;
  v_urgent_type text;
  v_urgent_id uuid;
begin
  if p_practitioner_id is null then
    return null;
  end if;
  select * into v_old from standing.standing_statuses s where s.practitioner_id = p_practitioner_id for update;
  select coalesce(array_agg(distinct r.scope order by r.scope), '{}'), coalesce(array_agg(distinct r.kind), '{}')
    into v_scopes, v_kinds
    from standing.restrictions r where r.practitioner_id = p_practitioner_id and r.status = 'active';
  select count(*)::int into v_reviews from standing.account_reviews r
   where r.practitioner_id = p_practitioner_id and r.status in ('open','responded','in_review');
  select count(*)::int into v_appeals from standing.appeals a
   where a.practitioner_id = p_practitioner_id and a.status in ('submitted','assigned','escalated');
  v_notices := coalesce(v_old.active_notice_count, 0);
  v_status := case when cardinality(v_scopes) > 0 then 'restricted'
                   when v_reviews + v_appeals > 0 then 'review'
                   when v_notices > 0 then 'notice'
                   else 'good_standing' end;
  -- D-04, STD-9: an account or protective restriction yields the limited-access shell, never `none`.
  v_mode := case when 'account' = any (v_scopes) or 'protective' = any (v_kinds) then 'limited_shell' else 'full' end;
  select 'account_review', r.id into v_urgent_type, v_urgent_id from standing.account_reviews r
   where r.practitioner_id = p_practitioner_id and r.status in ('open','responded','in_review')
   order by r.respond_by_at limit 1;
  if v_urgent_id is null then
    select 'appeal', a.id into v_urgent_type, v_urgent_id from standing.appeals a
     where a.practitioner_id = p_practitioner_id and a.status in ('submitted','assigned','escalated')
     order by a.decision_due_at limit 1;
  end if;
  insert into standing.standing_statuses (practitioner_id, status, access_mode, active_scopes, open_account_review_count,
    open_appeal_count, active_notice_count, next_notice_end_on, most_urgent_type, most_urgent_id, computed_at, source_event_id)
  values (p_practitioner_id, v_status, v_mode, v_scopes, v_reviews, v_appeals, v_notices, v_old.next_notice_end_on,
    v_urgent_type, v_urgent_id, pg_catalog.now(), p_source_event_id)
  on conflict (practitioner_id) do update set
    status = excluded.status, access_mode = excluded.access_mode, active_scopes = excluded.active_scopes,
    open_account_review_count = excluded.open_account_review_count, open_appeal_count = excluded.open_appeal_count,
    most_urgent_type = excluded.most_urgent_type, most_urgent_id = excluded.most_urgent_id,
    computed_at = excluded.computed_at, source_event_id = coalesce(excluded.source_event_id, standing_statuses.source_event_id);
  if v_old.id is null or v_old.status is distinct from v_status or v_old.access_mode is distinct from v_mode then
    perform standing.emit('standing.status.changed', 'standing_status', app.uuid_v5('standing.standing_status', p_practitioner_id::text),
      pg_catalog.jsonb_build_object('kind', 'system', 'systemJob', 'standing.recompute_standing_status'), app.uuid_v7(),
      pg_catalog.jsonb_build_object('practitioner_id', app.typed_id('prc', p_practitioner_id),
        'from', coalesce(v_old.status, 'good_standing'), 'to', v_status, 'access_mode', v_mode),
      null, p_practitioner_id);
  end if;
  return v_status;
end;
$$;
comment on function standing.recompute_standing_status(uuid, uuid) is 'standing.RecomputeStandingStatus (18 §3.8): recompute the projection and emit standing.status.changed when status or access mode changes.';

-- Appends one Standing history row (18 §4.8; idempotent by source_event_id).
create function standing.append_standing_event(p_practitioner_id uuid, p_event_type text, p_subject_type text, p_subject_id uuid,
                                               p_dr_id uuid, p_link_route text, p_facts jsonb default '{}'::jsonb,
                                               p_outcome_code text default null, p_engagement_id uuid default null,
                                               p_source_event_id uuid default null)
returns uuid
language sql
security definer
set search_path = ''
as $$
  insert into standing.standing_events (practitioner_id, event_type, occurred_at, engagement_id, subject_type, subject_id,
                                        dr_id, outcome_code, facts, link_route, source_event_id, recorded_by)
  values (p_practitioner_id, p_event_type, pg_catalog.now(), p_engagement_id, p_subject_type, p_subject_id, p_dr_id,
          p_outcome_code, coalesce(p_facts, '{}'::jsonb), p_link_route, coalesce(p_source_event_id, app.uuid_v7()), app.uid())
  on conflict (source_event_id) do nothing
  returning id
$$;

-- ---------------------------------------------------------------------------------------
-- ComputeConflictExclusions (18 §4.4; 35 R-085). Rules derivable from this schema are computed here; facts owned
-- by other modules arrive in p_facts as [{userId, rule, sourceRefType, sourceRefId}] read by the command through
-- their owners' queries (fail closed when unavailable). Exclusions only grow. Returns the rows added.
-- ---------------------------------------------------------------------------------------
create function standing.compute_conflict_exclusions(p_case_type text, p_case_id uuid, p_facts jsonb default '[]'::jsonb,
                                                     p_job text default 'standing.compute_conflict_exclusions')
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_review_id uuid;
  v_appeal standing.appeals;
  v_before int;
  v_after int;
begin
  if p_case_type is null or p_case_id is null or pg_catalog.jsonb_typeof(coalesce(p_facts, '[]'::jsonb)) <> 'array' then
    perform standing.fail('STANDING.EXCLUSION_INPUT_INVALID');
  end if;
  select count(*)::int into v_before from standing.conflict_exclusions x where x.case_type = p_case_type and x.case_id = p_case_id;

  insert into standing.conflict_exclusions (case_type, case_id, excluded_user_id, rule, source_ref_type, source_ref_id, computed_by_job, recorded_by)
  select p_case_type, p_case_id, (f ->> 'userId')::uuid, f ->> 'rule', nullif(f ->> 'sourceRefType', ''),
         nullif(f ->> 'sourceRefId', '')::uuid, p_job, app.uid()
    from pg_catalog.jsonb_array_elements(coalesce(p_facts, '[]'::jsonb)) f
   where nullif(f ->> 'userId', '') is not null
  on conflict (case_type, case_id, excluded_user_id, rule) do nothing;

  if p_case_type = 'account_review' then
    v_review_id := p_case_id;
  elsif p_case_type = 'appeal' then
    select * into v_appeal from standing.appeals a where a.id = p_case_id;
    v_review_id := v_appeal.account_review_id;
    -- The original decision's actor and second approver.
    insert into standing.conflict_exclusions (case_type, case_id, excluded_user_id, rule, source_ref_type, source_ref_id, computed_by_job, recorded_by)
    select p_case_type, p_case_id, u.user_id, 'made_or_approved_original_dr', 'decision_record', r.id, p_job, app.uid()
      from standing.decision_records r
      cross join lateral (values (r.actor_user_id), (r.second_approver_user_id)) as u(user_id)
     where r.id = v_appeal.original_dr_id and u.user_id is not null
    on conflict (case_type, case_id, excluded_user_id, rule) do nothing;
    -- Level 2: whoever decided or reviewed level 1.
    if v_appeal.review_level = 2 then
      insert into standing.conflict_exclusions (case_type, case_id, excluded_user_id, rule, source_ref_type, source_ref_id, computed_by_job, recorded_by)
      select p_case_type, p_case_id, u.user_id, 'decided_earlier_level', 'appeal', p.id, p_job, app.uid()
        from standing.appeals p
        left join standing.appeal_decisions d on d.appeal_id = p.id
        cross join lateral (values (p.assigned_reviewer_user_id), (d.decided_by_user_id)) as u(user_id)
       where p.id = v_appeal.parent_appeal_id and u.user_id is not null
      on conflict (case_type, case_id, excluded_user_id, rule) do nothing;
    end if;
  end if;

  if v_review_id is not null then
    -- Every DR on the account review (its opening, restrictions, withdrawals) excludes its actor and second approver.
    insert into standing.conflict_exclusions (case_type, case_id, excluded_user_id, rule, source_ref_type, source_ref_id, computed_by_job, recorded_by)
    select p_case_type, p_case_id, u.user_id,
           case when r.id = ar.opened_dr_id and p_case_type = 'account_review' then 'made_or_approved_original_dr'
                else 'made_or_approved_related_dr' end,
           'decision_record', r.id, p_job, app.uid()
      from standing.account_reviews ar
      join standing.decision_records r on r.id = ar.opened_dr_id
                                       or (r.case_type = 'account_review' and r.case_id = ar.id)
                                       or (r.subject_type = 'account_review' and r.subject_id = ar.id)
      cross join lateral (values (r.actor_user_id), (r.second_approver_user_id)) as u(user_id)
     where ar.id = v_review_id and u.user_id is not null
    on conflict (case_type, case_id, excluded_user_id, rule) do nothing;
  end if;

  select count(*)::int into v_after from standing.conflict_exclusions x where x.case_type = p_case_type and x.case_id = p_case_id;
  return v_after - v_before;
end;
$$;
comment on function standing.compute_conflict_exclusions(text, uuid, jsonb, text) is 'standing.ComputeConflictExclusions (18 §4.4, 35 R-085): exclusions only grow; facts of other modules arrive as input.';

-- Effective exclusion set of a case (18 §5.2 GetConflictExclusions; 35 R-085).
create function standing.get_conflict_exclusions(p_case_type text, p_case_id uuid)
returns table (excluded_user_id uuid, rule text, source_ref_type text, source_ref_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select x.excluded_user_id, x.rule, x.source_ref_type, x.source_ref_id
    from standing.conflict_exclusions x
   where x.case_type = p_case_type and x.case_id = p_case_id
   order by x.recorded_at, x.rule
$$;

-- ---------------------------------------------------------------------------------------
-- OpenAccountReview (kernel, 18 §3.1, §5.1; 35 R-095, R-109).
--   { practitionerId, subjectUserId, kind, category, origin: { module, refType, refId }, openedByRole,
--     respondByAt, decisionPromisedOn, reasoning, locale, linkedHoldIds: [], pausesNewRecordSharing,
--     reasons: [{ reasonCode, sentence, clauseRef, policyDocumentVersionId, method, resolutionHint, affectsRecord,
--                 evidence: [{ evidenceItemId, visible, redactionReasonCode, redactionNote }] }],
--     snapshot: { templateVersionId, channel, text }, actor: {...}, secondApproverUserId, secondApproverRole,
--     commitments, commandExecutionId, correlationId }
-- ---------------------------------------------------------------------------------------
create function standing.open_account_review(p_input jsonb)
returns table (account_review_id uuid, account_review_ref text, decision_record_id uuid, is_existing boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exec uuid := nullif(p_input ->> 'commandExecutionId', '')::uuid;
  v_existing standing.account_reviews;
  v_prc uuid := nullif(p_input ->> 'practitionerId', '')::uuid;
  v_kind text := coalesce(p_input ->> 'kind', 'review');
  v_reasons jsonb := coalesce(p_input -> 'reasons', '[]'::jsonb);
  v_reason jsonb;
  v_ev jsonb;
  v_rc standing.reason_codes;
  v_ev_count int;
  v_review_id uuid := app.uuid_v7();
  v_reason_id uuid;
  v_ref text;
  v_dr record;
  v_evidence jsonb;
  v_actor jsonb := coalesce(p_input -> 'actor', '{}'::jsonb);
  v_actor_user uuid := nullif(p_input #>> '{actor,userId}', '')::uuid;
  v_locale text := coalesce(p_input ->> 'locale', 'en');
  v_pos int := 0;
  v_epos int;
  v_opened_at timestamptz := pg_catalog.now();
  v_holds uuid[];
  v_subject_user uuid := nullif(p_input ->> 'subjectUserId', '')::uuid;
begin
  if v_exec is null then
    perform standing.fail('STANDING.COMMAND_EXECUTION_ID_REQUIRED');
  end if;
  select ar.* into v_existing from standing.account_reviews ar
    join standing.decision_records r on r.id = ar.opened_dr_id
   where r.command_execution_id = v_exec;
  if found then
    return query select v_existing.id, v_existing.ref, v_existing.opened_dr_id, true;
    return;
  end if;
  if v_prc is null then
    perform standing.fail('STANDING.PRACTITIONER_REQUIRED');
  end if;
  if v_kind not in ('review', 'information_request') then
    perform standing.fail('STANDING.REVIEW_KIND_INVALID', v_kind);
  end if;
  if pg_catalog.jsonb_typeof(v_reasons) <> 'array' or pg_catalog.jsonb_array_length(v_reasons) = 0 then
    perform standing.fail('STANDING.REASON_REQUIRED');
  end if;
  if nullif(p_input ->> 'respondByAt', '') is null or nullif(p_input ->> 'decisionPromisedOn', '') is null then
    perform standing.fail('STANDING.REVIEW_DATES_REQUIRED');
  end if;
  select coalesce(array_agg(distinct h::uuid), '{}') into v_holds
    from pg_catalog.jsonb_array_elements_text(coalesce(p_input -> 'linkedHoldIds', '[]'::jsonb)) h;
  if v_kind = 'information_request' and cardinality(v_holds) > 0 then
    perform standing.fail('STANDING.HOLD_NOT_LINKED', 'an information request carries no restriction and no pay effect');
  end if;

  -- Each reason: a current code, a specific sentence, clause and resolution hint, and at least the code's minimum
  -- number of citations, each visible or carrying a redaction reason (18 §3.1).
  for v_reason in select * from pg_catalog.jsonb_array_elements(v_reasons) loop
    select c.* into v_rc
      from standing.reason_codes c
      join standing.reason_code_versions v on v.id = c.reason_code_version_id
     where v.status = 'published' and v.effective_from <= pg_catalog.now() and c.is_active
       and c.family = pg_catalog.split_part(v_reason ->> 'reasonCode', '/', 1)
       and c.code = pg_catalog.split_part(v_reason ->> 'reasonCode', '/', 2);
    if v_rc.id is null then
      perform standing.fail('STANDING.REASON_CODE_NOT_CURRENT', v_reason ->> 'reasonCode');
    end if;
    if nullif(pg_catalog.btrim(v_reason ->> 'sentence'), '') is null or nullif(pg_catalog.btrim(v_reason ->> 'clauseRef'), '') is null
       or nullif(pg_catalog.btrim(v_reason ->> 'resolutionHint'), '') is null then
      perform standing.fail('STANDING.REASON_REQUIRED', 'each reason needs a specific sentence, a clause and what would resolve it');
    end if;
    v_ev_count := coalesce(pg_catalog.jsonb_array_length(v_reason -> 'evidence'), 0);
    if v_ev_count < v_rc.min_evidence_count or (v_kind = 'review' and v_ev_count = 0) then
      perform standing.fail('STANDING.EVIDENCE_REQUIRED', v_reason ->> 'reasonCode');
    end if;
  end loop;

  -- The DR cites the union of the reasons' evidence (an item hidden in every reason stays hidden).
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('evidenceItemId', e.id, 'visible', e.visible,
           'redactionReasonCode', e.rrc)), '[]'::jsonb)
    into v_evidence
    from (select x ->> 'evidenceItemId' as id, bool_or(coalesce((x ->> 'visible')::boolean, true)) as visible,
                 min(nullif(x ->> 'redactionReasonCode', '')) as rrc
            from pg_catalog.jsonb_array_elements(v_reasons) r
            cross join lateral pg_catalog.jsonb_array_elements(coalesce(r -> 'evidence', '[]'::jsonb)) x
           group by 1) e;

  select * into v_dr from standing._record_decision(pg_catalog.jsonb_build_object(
      'action', case v_kind when 'review' then 'REVIEW/open' else 'REVIEW/request_information' end,
      'producerModule', 'standing', 'commandName', 'standing.OpenAccountReview',
      'commandExecutionId', v_exec, 'correlationId', p_input ->> 'correlationId',
      'actor', v_actor, 'reasonCode', v_reasons -> 0 ->> 'reasonCode', 'reasoning', p_input ->> 'reasoning', 'locale', v_locale,
      'evidence', v_evidence, 'subject', pg_catalog.jsonb_build_object('type', 'account_review', 'id', v_review_id),
      'subjectPractitionerId', v_prc, 'case', pg_catalog.jsonb_build_object('type', 'account_review', 'id', v_review_id),
      'secondApproverUserId', p_input ->> 'secondApproverUserId', 'secondApproverRole', p_input ->> 'secondApproverRole',
      'snapshot', p_input -> 'snapshot',
      'reviewRoute', case when v_kind = 'review' then pg_catalog.jsonb_build_object('type', 'appeal', 'slaCode', 'SLA-APPEAL') end,
      'facts', pg_catalog.jsonb_build_object('origin_module', p_input #>> '{origin,module}', 'linked_hold_ids', pg_catalog.to_jsonb(v_holds)))
    || case when p_input ? 'commitments' then pg_catalog.jsonb_build_object('commitments', p_input -> 'commitments') else '{}'::jsonb end,
    true);

  v_ref := app.new_ref('AR');
  insert into standing.account_reviews (id, ref, practitioner_id, kind, category, origin_module, origin_ref_type, origin_ref_id,
    status, opened_dr_id, opened_at, opened_by_role, respond_by_at, decision_promised_on, linked_hold_ids,
    pauses_new_record_sharing)
  values (v_review_id, v_ref, v_prc, v_kind, coalesce(p_input ->> 'category', case v_kind when 'information_request' then 'information_request' end),
    p_input #>> '{origin,module}', p_input #>> '{origin,refType}', (p_input #>> '{origin,refId}')::uuid,
    'open', v_dr.decision_record_id, v_opened_at, coalesce(p_input ->> 'openedByRole', v_actor ->> 'role', 'system'),
    (p_input ->> 'respondByAt')::timestamptz, (p_input ->> 'decisionPromisedOn')::date, v_holds,
    coalesce((p_input ->> 'pausesNewRecordSharing')::boolean, false));

  for v_reason in select * from pg_catalog.jsonb_array_elements(v_reasons) loop
    v_pos := v_pos + 1;
    select c.* into v_rc
      from standing.reason_codes c
      join standing.reason_code_versions v on v.id = c.reason_code_version_id
     where v.status = 'published' and c.family = pg_catalog.split_part(v_reason ->> 'reasonCode', '/', 1)
       and c.code = pg_catalog.split_part(v_reason ->> 'reasonCode', '/', 2);
    insert into standing.account_review_reasons (account_review_id, position, reason_code_id, sentence_sha256, clause_ref,
      policy_document_version_id, method_sha256, resolution_hint_sha256, affects_record, recorded_by)
    values (v_review_id, v_pos, v_rc.id,
      standing.put_text('reason_sentence', v_reason ->> 'sentence', v_locale, v_prc, v_actor_user),
      v_reason ->> 'clauseRef', nullif(v_reason ->> 'policyDocumentVersionId', '')::uuid,
      case when nullif(pg_catalog.btrim(v_reason ->> 'method'), '') is not null
           then standing.put_text('reason_method', v_reason ->> 'method', v_locale, v_prc, v_actor_user) end,
      standing.put_text('resolution_hint', v_reason ->> 'resolutionHint', v_locale, v_prc, v_actor_user),
      coalesce((v_reason ->> 'affectsRecord')::boolean, false), v_actor_user)
    returning id into v_reason_id;
    v_epos := 0;
    for v_ev in select * from pg_catalog.jsonb_array_elements(coalesce(v_reason -> 'evidence', '[]'::jsonb)) loop
      v_epos := v_epos + 1;
      if coalesce((v_ev ->> 'visible')::boolean, true) = false and nullif(v_ev ->> 'redactionReasonCode', '') is null then
        perform standing.fail('STANDING.REDACTION_REASON_REQUIRED', v_ev ->> 'evidenceItemId');
      end if;
      insert into standing.evidence_citations (cited_by_type, cited_by_id, evidence_item_id, position, is_practitioner_visible,
        redaction_reason_code, redaction_note_sha256, recorded_by)
      values ('account_review_reason', v_reason_id, (v_ev ->> 'evidenceItemId')::uuid, v_epos,
        coalesce((v_ev ->> 'visible')::boolean, true), nullif(v_ev ->> 'redactionReasonCode', ''),
        case when nullif(v_ev ->> 'redactionNote', '') is not null
             then standing.put_text('redaction_note', v_ev ->> 'redactionNote', v_locale, v_prc, v_actor_user) end,
        v_actor_user);
    end loop;
  end loop;

  perform standing.compute_conflict_exclusions('account_review', v_review_id,
    case when v_subject_user is not null
         then pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('userId', v_subject_user, 'rule', 'is_subject'))
         else '[]'::jsonb end,
    'standing.open_account_review');
  perform standing.append_standing_event(v_prc, case v_kind when 'review' then 'account_review_opened' else 'information_requested' end,
    'account_review', v_review_id, v_dr.decision_record_id, '/standing/reviews/' || app.typed_id('arv', v_review_id),
    pg_catalog.jsonb_build_object('respond_by_at', p_input ->> 'respondByAt', 'decision_promised_on', p_input ->> 'decisionPromisedOn'));
  perform standing.recompute_standing_status(v_prc);
  perform standing.emit('standing.account_review.opened', 'account_review', v_review_id, v_actor,
    coalesce(nullif(p_input ->> 'correlationId', '')::uuid, v_exec),
    pg_catalog.jsonb_build_object('account_review_id', app.typed_id('arv', v_review_id), 'ref', v_ref, 'kind', v_kind,
      'category', p_input ->> 'category', 'origin', p_input -> 'origin', 'respond_by_at', p_input ->> 'respondByAt',
      'decision_promised_on', p_input ->> 'decisionPromisedOn', 'linked_hold_ids', pg_catalog.to_jsonb(v_holds),
      'restriction_ids', '[]'::jsonb, 'pauses_new_record_sharing', coalesce((p_input ->> 'pausesNewRecordSharing')::boolean, false)),
    null, v_prc, v_dr.decision_record_id);
  return query select v_review_id, v_ref, v_dr.decision_record_id, false;
end;
$$;
comment on function standing.open_account_review(jsonb) is 'Kernel command standing.OpenAccountReview (18 §5.1): review, reasons, citations, exclusions, DR REVIEW/open (or REVIEW/request_information), Standing event and status in the caller''s transaction.';

-- ---------------------------------------------------------------------------------------
-- ImposeRestriction (kernel, 18 §3.2, §5.1; X5; 35 R-108, R-110).
--   { accountReviewId, scope, engagementId, fieldId, kind, effectiveFrom, reviewOn, reasonCode, reasoning, locale,
--     leastRestrictiveNote, evidence: [...], actor, secondApproverUserId, secondApproverRole, supersedesId, snapshot,
--     authorisedByDrId, commitments, commandExecutionId, correlationId }
-- ---------------------------------------------------------------------------------------
create function standing.impose_restriction(p_input jsonb)
returns table (restriction_id uuid, decision_record_id uuid, is_existing boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exec uuid := nullif(p_input ->> 'commandExecutionId', '')::uuid;
  v_existing standing.restrictions;
  v_review standing.account_reviews;
  v_old standing.restrictions;
  v_scope text := p_input ->> 'scope';
  v_kind text := coalesce(p_input ->> 'kind', 'interim');
  v_rc standing.reason_codes;
  v_evidence jsonb := coalesce(p_input -> 'evidence', '[]'::jsonb);
  v_actor jsonb := coalesce(p_input -> 'actor', '{}'::jsonb);
  v_actor_user uuid := nullif(p_input #>> '{actor,userId}', '')::uuid;
  v_permitted jsonb;
  v_id uuid := app.uuid_v7();
  v_dr record;
  v_note_hash char(64);
  v_review_on date := nullif(p_input ->> 'reviewOn', '')::date;
  v_supersedes uuid := nullif(p_input ->> 'supersedesId', '')::uuid;
  v_locale text := coalesce(p_input ->> 'locale', 'en');
begin
  if v_exec is null then
    perform standing.fail('STANDING.COMMAND_EXECUTION_ID_REQUIRED');
  end if;
  select x.* into v_existing from standing.restrictions x
    join standing.decision_records r on r.id = x.imposed_dr_id
   where r.command_execution_id = v_exec;
  if found then
    return query select v_existing.id, v_existing.imposed_dr_id, true;
    return;
  end if;

  -- X5: the review route is an account review that is still open.
  select * into v_review from standing.account_reviews ar where ar.id = nullif(p_input ->> 'accountReviewId', '')::uuid;
  if v_review.id is null or v_review.status not in ('open', 'in_review') or v_review.kind <> 'review' then
    perform standing.fail('STANDING.REVIEW_ROUTE_REQUIRED', 'a restriction needs an open account review');
  end if;
  if not exists (select 1 from standing.restriction_scopes s where s.scope = v_scope) then
    perform standing.fail('STANDING.SCOPE_NOT_ALLOWED_FOR_REASON', coalesce(v_scope, 'null'));
  end if;
  if v_kind not in ('interim', 'final', 'protective') then
    perform standing.fail('STANDING.RESTRICTION_KIND_INVALID', v_kind);
  end if;
  -- AP4, X6: no automated restriction. Only a protective restriction may come from a system actor executing a
  -- human DR, and only through 25's ApplyProtectiveLock.
  if v_kind = 'protective' and app.calling_role() <> 'writer_ops' then
    perform standing.fail('STANDING.PROTECTIVE_ONLY_FROM_LOCK');
  end if;
  if coalesce(v_actor ->> 'kind', '') <> 'staff' and v_kind <> 'protective' then
    perform standing.fail('STANDING.AUTOMATED_ACTOR_NOT_ALLOWED');
  end if;
  if pg_catalog.jsonb_typeof(v_evidence) <> 'array' or pg_catalog.jsonb_array_length(v_evidence) = 0
     or exists (select 1 from pg_catalog.jsonb_array_elements(v_evidence) x
                 where coalesce((x ->> 'visible')::boolean, true) = false and nullif(x ->> 'redactionReasonCode', '') is null) then
    perform standing.fail('STANDING.RESTRICTION_REQUIRES_EVIDENCE');
  end if;
  select c.* into v_rc
    from standing.reason_codes c
    join standing.reason_code_versions v on v.id = c.reason_code_version_id
   where v.status = 'published' and v.effective_from <= pg_catalog.now() and c.is_active and c.family = 'RESTRICT'
     and c.code = pg_catalog.split_part(p_input ->> 'reasonCode', '/', 2)
     and pg_catalog.split_part(p_input ->> 'reasonCode', '/', 1) = 'RESTRICT';
  if v_rc.id is null then
    perform standing.fail('STANDING.REASON_CODE_NOT_CURRENT', p_input ->> 'reasonCode');
  end if;
  if not (v_scope = any (v_rc.allowed_scopes)) then
    perform standing.fail('STANDING.SCOPE_NOT_ALLOWED_FOR_REASON', v_scope || ' for ' || v_rc.code);
  end if;
  if v_kind = 'interim' then
    select p.value into v_permitted from ops.get_commitment_parameter('C4.permitted_interim_scopes', pg_catalog.now()) p;
    if not (v_permitted @> pg_catalog.jsonb_build_array(v_scope)) then
      perform standing.fail('STANDING.INTERIM_SCOPE_NOT_PERMITTED', v_scope);
    end if;
    if v_review_on is null or v_review_on > v_review.decision_promised_on then
      perform standing.fail('STANDING.REVIEW_ON_AFTER_DECISION_DATE');
    end if;
  end if;
  if v_review_on is null then
    perform standing.fail('STANDING.REVIEW_ON_REQUIRED');
  end if;
  if v_scope = 'account' and nullif(pg_catalog.btrim(p_input ->> 'leastRestrictiveNote'), '') is null then
    perform standing.fail('STANDING.LEAST_RESTRICTIVE_NOTE_REQUIRED');
  end if;
  if v_kind <> 'protective' and nullif(p_input ->> 'secondApproverUserId', '') is null then
    perform standing.fail('STANDING.SECOND_APPROVER_REQUIRED');
  end if;
  if v_supersedes is not null then
    select * into v_old from standing.restrictions x where x.id = v_supersedes for update;
    if v_old.id is null or v_old.status <> 'active' or v_old.practitioner_id <> v_review.practitioner_id
       or standing.scope_rank(v_scope) > standing.scope_rank(v_old.scope) then
      perform standing.fail('STANDING.SUPERSEDE_MUST_NARROW');
    end if;
  end if;

  select * into v_dr from standing._record_decision(pg_catalog.jsonb_build_object(
      'action', 'RESTRICT/impose', 'producerModule', 'standing', 'commandName', 'standing.ImposeRestriction',
      'commandExecutionId', v_exec, 'correlationId', p_input ->> 'correlationId', 'actor', v_actor,
      'reasonCode', p_input ->> 'reasonCode', 'reasoning', p_input ->> 'reasoning', 'locale', v_locale, 'evidence', v_evidence,
      'subject', pg_catalog.jsonb_build_object('type', 'restriction', 'id', v_id), 'subjectPractitionerId', v_review.practitioner_id,
      'case', pg_catalog.jsonb_build_object('type', 'account_review', 'id', v_review.id),
      'secondApproverUserId', p_input ->> 'secondApproverUserId', 'secondApproverRole', p_input ->> 'secondApproverRole',
      'snapshot', p_input -> 'snapshot', 'authorisedByDrId', p_input ->> 'authorisedByDrId',
      'reviewRoute', pg_catalog.jsonb_build_object('type', 'appeal', 'slaCode', 'SLA-APPEAL'),
      'facts', pg_catalog.jsonb_build_object('scope', v_scope, 'kind', v_kind, 'review_on', v_review_on, 'supersedes_id', v_supersedes))
    || case when p_input ? 'commitments' then pg_catalog.jsonb_build_object('commitments', p_input -> 'commitments') else '{}'::jsonb end,
    true);

  if nullif(pg_catalog.btrim(p_input ->> 'leastRestrictiveNote'), '') is not null then
    v_note_hash := standing.put_text('redaction_note', p_input ->> 'leastRestrictiveNote', v_locale, v_review.practitioner_id, v_actor_user);
  end if;
  insert into standing.restrictions (id, practitioner_id, account_review_id, scope, engagement_id, field_id, kind, status,
    reason_code_id, least_restrictive_note_sha256, in_flight_policy, effective_from, review_on, imposed_dr_id, supersedes_id)
  values (v_id, v_review.practitioner_id, v_review.id, v_scope, nullif(p_input ->> 'engagementId', '')::uuid,
    nullif(p_input ->> 'fieldId', '')::uuid, v_kind, 'active', v_rc.id, v_note_hash,
    coalesce(v_rc.in_flight_policy, 'finish_and_pay'),
    coalesce(nullif(p_input ->> 'effectiveFrom', '')::timestamptz, pg_catalog.now()), v_review_on, v_dr.decision_record_id, v_supersedes);
  if v_old.id is not null then
    update standing.restrictions x set status = 'superseded', superseded_by_id = v_id where x.id = v_old.id;
    perform standing.emit('standing.restriction.lifted', 'restriction', v_old.id, v_actor, coalesce(nullif(p_input ->> 'correlationId', '')::uuid, v_exec),
      pg_catalog.jsonb_build_object('restriction_id', app.typed_id('rst', v_old.id), 'reason', 'superseded',
        'superseded_by_id', app.typed_id('rst', v_id)), null, v_review.practitioner_id, v_dr.decision_record_id);
  end if;

  perform standing.append_standing_event(v_review.practitioner_id,
    case when v_old.id is not null then 'restriction_narrowed' else 'restriction_imposed' end,
    'restriction', v_id, v_dr.decision_record_id, '/standing/reviews/' || app.typed_id('arv', v_review.id),
    pg_catalog.jsonb_build_object('scope', v_scope, 'kind', v_kind, 'review_on', v_review_on), null,
    nullif(p_input ->> 'engagementId', '')::uuid);
  perform standing.recompute_standing_status(v_review.practitioner_id);
  perform standing.emit('standing.restriction.imposed', 'restriction', v_id, v_actor, coalesce(nullif(p_input ->> 'correlationId', '')::uuid, v_exec),
    pg_catalog.jsonb_build_object('restriction_id', app.typed_id('rst', v_id), 'account_review_id', app.typed_id('arv', v_review.id),
      'scope', v_scope, 'engagement_id', p_input ->> 'engagementId', 'field_id', p_input ->> 'fieldId', 'kind', v_kind,
      'effective_from', coalesce(nullif(p_input ->> 'effectiveFrom', ''), pg_catalog.now()::text), 'review_on', v_review_on,
      'supersedes_id', case when v_supersedes is not null then app.typed_id('rst', v_supersedes) end),
    null, v_review.practitioner_id, v_dr.decision_record_id);
  return query select v_id, v_dr.decision_record_id, false;
end;
$$;
comment on function standing.impose_restriction(jsonb) is 'Kernel command standing.ImposeRestriction (18 §5.1): X5 guards, R-108 interim scopes, R-110 scope catalogue, DR RESTRICT/impose (two-person), Standing event and status.';

-- ---------------------------------------------------------------------------------------
-- LiftRestriction (kernel, 18 §3.2, §5.1).
--   { restrictionId, liftReason: decision|withdrawn|moot|protective_cleared, reasonCode, reasoning, actor,
--     authorisedByDrId, snapshot, commandExecutionId, correlationId }
-- ---------------------------------------------------------------------------------------
create function standing.lift_restriction(p_input jsonb)
returns table (restriction_id uuid, decision_record_id uuid, is_existing boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exec uuid := nullif(p_input ->> 'commandExecutionId', '')::uuid;
  v_r standing.restrictions;
  v_reason text := coalesce(p_input ->> 'liftReason', 'decision');
  v_actor jsonb := coalesce(p_input -> 'actor', '{}'::jsonb);
  v_dr record;
begin
  if v_exec is null then
    perform standing.fail('STANDING.COMMAND_EXECUTION_ID_REQUIRED');
  end if;
  select x.* into v_r from standing.restrictions x join standing.decision_records r on r.id = x.lifted_dr_id
   where r.command_execution_id = v_exec;
  if found then
    return query select v_r.id, v_r.lifted_dr_id, true;
    return;
  end if;
  select * into v_r from standing.restrictions x where x.id = nullif(p_input ->> 'restrictionId', '')::uuid for update;
  if v_r.id is null or v_r.status <> 'active' then
    perform standing.fail('STANDING.RESTRICTION_NOT_ACTIVE');
  end if;
  if v_reason not in ('decision', 'withdrawn', 'moot', 'protective_cleared') then
    perform standing.fail('STANDING.LIFT_REASON_INVALID', v_reason);
  end if;
  select * into v_dr from standing._record_decision(pg_catalog.jsonb_build_object(
      'action', case when v_reason = 'moot' then 'RESTRICT/lift_moot' else 'RESTRICT/lift' end,
      'producerModule', 'standing', 'commandName', 'standing.LiftRestriction', 'commandExecutionId', v_exec,
      'correlationId', p_input ->> 'correlationId', 'actor', v_actor, 'reasonCode', p_input ->> 'reasonCode',
      'reasoning', p_input ->> 'reasoning', 'locale', p_input ->> 'locale',
      'subject', pg_catalog.jsonb_build_object('type', 'restriction', 'id', v_r.id), 'subjectPractitionerId', v_r.practitioner_id,
      'case', pg_catalog.jsonb_build_object('type', 'account_review', 'id', v_r.account_review_id),
      'authorisedByDrId', p_input ->> 'authorisedByDrId', 'snapshot', p_input -> 'snapshot',
      'facts', pg_catalog.jsonb_build_object('lift_reason', v_reason)), true);
  update standing.restrictions x set status = 'lifted', lifted_at = pg_catalog.now(), lifted_dr_id = v_dr.decision_record_id
   where x.id = v_r.id;
  perform standing.append_standing_event(v_r.practitioner_id, 'restriction_lifted', 'restriction', v_r.id, v_dr.decision_record_id,
    '/standing/reviews/' || app.typed_id('arv', v_r.account_review_id), pg_catalog.jsonb_build_object('reason', v_reason),
    v_reason, v_r.engagement_id);
  perform standing.recompute_standing_status(v_r.practitioner_id);
  perform standing.emit('standing.restriction.lifted', 'restriction', v_r.id, v_actor, coalesce(nullif(p_input ->> 'correlationId', '')::uuid, v_exec),
    pg_catalog.jsonb_build_object('restriction_id', app.typed_id('rst', v_r.id), 'reason', v_reason, 'superseded_by_id', null),
    null, v_r.practitioner_id, v_dr.decision_record_id);
  return query select v_r.id, v_dr.decision_record_id, false;
end;
$$;
comment on function standing.lift_restriction(jsonb) is 'Kernel command standing.LiftRestriction (18 §5.1): DR RESTRICT/lift or RESTRICT/lift_moot, Standing event and status.';

-- ---------------------------------------------------------------------------------------
-- GetActiveRestrictions (18 §5.2, 35 R-096): read in 15's reservation transaction, both directions.
-- ---------------------------------------------------------------------------------------
create function standing.get_active_restrictions(p_practitioner_id uuid)
returns table (restriction_id uuid, scope text, engagement_id uuid, field_id uuid, kind text, in_flight_policy text,
               effective_from timestamptz, review_on date)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.scope, r.engagement_id, r.field_id, r.kind, r.in_flight_policy, r.effective_from, r.review_on
    from standing.restrictions r
   where r.practitioner_id = p_practitioner_id and r.status = 'active' and r.effective_from <= pg_catalog.now()
   order by r.effective_from
$$;
comment on function standing.get_active_restrictions(uuid) is 'standing.GetActiveRestrictions (18 §5.2, 35 R-096): indexed, read-only, for app_system and the writer roles of 14, 15 and 16.';

-- Who made and approved a Decision Record (part of 18 §5.2 GetDecisionRecord), for other modules' separation-of-
-- duties checks such as 25's decision-sample reviewer rule.
create function standing.get_decision_record_participants(p_dr_id uuid)
returns table (decision_record_id uuid, actor_user_id uuid, second_approver_user_id uuid, producer_module text, action text)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.actor_user_id, r.second_approver_user_id, r.producer_module, r.action
    from standing.decision_records r where r.id = p_dr_id
$$;

-- ---------------------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------------------
-- The kernel reads C4.permitted_interim_scopes through 25's getParameter (00 §12.3); grants on 25's function live in
-- 25's migration.
select platform.apply_schema_ownership('standing');

revoke all on function standing.recompute_standing_status(uuid, uuid) from public;
revoke all on function standing.append_standing_event(uuid, text, text, uuid, uuid, text, jsonb, text, uuid, uuid) from public;
revoke all on function standing.compute_conflict_exclusions(text, uuid, jsonb, text) from public;
revoke all on function standing.get_conflict_exclusions(text, uuid) from public;
revoke all on function standing.open_account_review(jsonb) from public;
revoke all on function standing.impose_restriction(jsonb) from public;
revoke all on function standing.lift_restriction(jsonb) from public;
revoke all on function standing.get_active_restrictions(uuid) from public;
revoke all on function standing.get_decision_record_participants(uuid) from public;
grant execute on function standing.get_decision_record_participants(uuid) to app_system, writer_standing, writer_ops;
grant usage on schema standing to ops_owner;
grant execute on function standing.get_decision_record_participants(uuid) to ops_owner;

grant execute on function standing.recompute_standing_status(uuid, uuid) to writer_standing;
grant execute on function standing.append_standing_event(uuid, text, text, uuid, uuid, text, jsonb, text, uuid, uuid) to writer_standing;
grant execute on function standing.compute_conflict_exclusions(text, uuid, jsonb, text) to writer_standing, writer_ops;
grant execute on function standing.get_conflict_exclusions(text, uuid) to app_system, writer_standing, writer_ops, writer_pay,
  writer_quality, writer_support;
grant execute on function standing.get_active_restrictions(uuid) to app_system, writer_standing, writer_staffing, writer_work,
  writer_quality;

do $kernel_grants$
declare
  v_schema text;
begin
  foreach v_schema in array array['iam','profile','vetting','labs','staffing','work','quality','pay','standing',
                                  'record','ledger','delivery','comms','content','support','ops','platform'] loop
    execute format('grant execute on function standing.open_account_review(jsonb) to %I', 'writer_' || v_schema);
    execute format('grant execute on function standing.impose_restriction(jsonb) to %I', 'writer_' || v_schema);
    execute format('grant execute on function standing.lift_restriction(jsonb) to %I', 'writer_' || v_schema);
  end loop;
end
$kernel_grants$;
