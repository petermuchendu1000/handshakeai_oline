-- Standing RecordDecision: C4 evidence-and-route requirements bind ADVERSE actions only (18 §1.3, §4.1).
--
-- A favourable action (RESTRICT/lift, RESTRICT/lift_moot, REVIEW/withdraw — all is_adverse=false) restores a
-- practitioner and carries no fresh evidence and no review route (18 §5.1 LiftRestriction: restrictionId,
-- reasonCode, reasoning, authorisedByDrId). The reason code on a lift is the superseded restriction's own
-- RESTRICT/* code, which has min_evidence_count = 1; before this change the evidence gate made every lift (and so
-- every appeal that overturned, and every withdrawal in favour) impossible with STANDING.EVIDENCE_REQUIRED.
--
-- Replace the body `standing._record_decision` (the wrapper `standing.record_decision(jsonb)` calls it by name, so
-- it is unchanged). Only four gates change — each now also requires `v_action.is_adverse`:
--   * the standalone-reason-with-no-evidence ban,
--   * the min-evidence / C4 evidence-count requirement,
--   * the required-evidence-types requirement,
--   * the C4 review-route requirement (favourable actions need no onward route).
-- Untouched: the automated-actor is_adverse gate, the two-person-approval gate, the C10 route gate and the
-- detector-only-evidence check. Adverse actions (RESTRICT/impose, REVIEW/open) still require evidence and a route.

create or replace function standing._record_decision(p_input jsonb, p_via_kernel boolean)
returns table (decision_record_id uuid, decision_record_ref text, is_existing boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exec uuid;
  v_existing standing.decision_records;
  v_action standing.decision_action_types;
  v_producer text := p_input ->> 'producerModule';
  v_calling_role text := app.calling_role();
  v_claims jsonb;
  v_actor jsonb := coalesce(p_input -> 'actor', '{}'::jsonb);
  v_actor_kind text := v_actor ->> 'kind';
  v_actor_user uuid := nullif(v_actor ->> 'userId', '')::uuid;
  v_rc standing.reason_codes;
  v_rc_version_no int;
  v_rc_family text;
  v_rc_code text;
  v_reasoning text := p_input ->> 'reasoning';
  v_locale text := coalesce(p_input ->> 'locale', 'en');
  v_evidence jsonb := coalesce(p_input -> 'evidence', '[]'::jsonb);
  v_ev jsonb;
  v_ev_count int;
  v_sources text[];
  v_second uuid := nullif(p_input ->> 'secondApproverUserId', '')::uuid;
  v_route_type text := p_input #>> '{reviewRoute,type}';
  v_route_sla text := p_input #>> '{reviewRoute,slaCode}';
  v_snapshot jsonb := p_input -> 'snapshot';
  v_snapshot_hash char(64);
  v_commitments text[];
  v_required text[];
  v_reverses uuid := nullif(p_input ->> 'reversesDrId', '')::uuid;
  v_target standing.decision_records;
  v_authorised uuid := nullif(p_input ->> 'authorisedByDrId', '')::uuid;
  v_auth_kind text;
  v_subject_type text := p_input #>> '{subject,type}';
  v_subject_id uuid := nullif(p_input #>> '{subject,id}', '')::uuid;
  v_subject_prc uuid := nullif(p_input ->> 'subjectPractitionerId', '')::uuid;
  v_case_type text := nullif(p_input #>> '{case,type}', '');
  v_case_id uuid := nullif(p_input #>> '{case,id}', '')::uuid;
  v_facts jsonb := coalesce(p_input -> 'facts', '{}'::jsonb);
  v_dr_id uuid := app.uuid_v7();
  v_reasoning_hash char(64);
  v_digest char(64);
  v_note_hash char(64);
  v_pos int := 0;
  v_ref text;
begin
  v_exec := nullif(p_input ->> 'commandExecutionId', '')::uuid;
  if v_exec is null then
    perform standing.fail('STANDING.COMMAND_EXECUTION_ID_REQUIRED');
  end if;
  select * into v_existing from standing.decision_records r where r.command_execution_id = v_exec;
  if found then
    return query select v_existing.id, v_existing.ref, true;
    return;
  end if;

  select * into v_action from standing.decision_action_types t where t.action = p_input ->> 'action';
  if not found or v_producer is null or v_action.owning_module <> v_producer then
    perform standing.fail('STANDING.UNKNOWN_ACTION', p_input ->> 'action');
  end if;
  if not p_via_kernel and v_calling_role like 'writer\_%' and v_calling_role <> 'writer_' || v_producer then
    perform standing.fail('STANDING.UNKNOWN_ACTION', 'producer module does not match the calling writer role');
  end if;
  if v_actor_kind is null or not (v_actor_kind = any (v_action.allowed_actor_kinds)) then
    perform standing.fail('STANDING.ACTOR_KIND_NOT_ALLOWED', coalesce(v_actor_kind, 'null'));
  end if;
  v_claims := app.claims();
  if v_claims ? 'actor_kind' and v_claims ->> 'actor_kind' in ('practitioner', 'lab_member', 'staff') then
    if v_actor_kind <> v_claims ->> 'actor_kind' or v_actor_user is distinct from app.uid() then
      perform standing.fail('STANDING.ACTOR_MISMATCH');
    end if;
  end if;

  if p_input ? 'reasonCodeId' then
    select c.* into v_rc from standing.reason_codes c where c.id = (p_input ->> 'reasonCodeId')::uuid;
  else
    v_rc_family := pg_catalog.split_part(p_input ->> 'reasonCode', '/', 1);
    v_rc_code := pg_catalog.split_part(p_input ->> 'reasonCode', '/', 2);
    select c.* into v_rc
      from standing.reason_codes c
      join standing.reason_code_versions v on v.id = c.reason_code_version_id
     where v.status = 'published' and c.family = v_rc_family and c.code = v_rc_code;
  end if;
  select v.version_no into v_rc_version_no
    from standing.reason_code_versions v
   where v.id = v_rc.reason_code_version_id
     and v.status = 'published'
     and v.effective_from <= pg_catalog.now();
  if v_rc.id is null or v_rc_version_no is null or not v_rc.is_active then
    perform standing.fail('STANDING.REASON_CODE_NOT_CURRENT', p_input ->> 'reasonCode');
  end if;
  if not (v_rc.family = any (v_action.allowed_families)) then
    perform standing.fail('STANDING.REASON_CODE_FAMILY_MISMATCH', v_rc.family || ' not allowed for ' || v_action.action);
  end if;

  if v_reasoning is null or pg_catalog.char_length(pg_catalog.btrim(v_reasoning)) < v_action.min_reasoning_chars then
    perform standing.fail('STANDING.REASONING_TOO_SHORT', 'minimum ' || v_action.min_reasoning_chars || ' characters');
  end if;

  if pg_catalog.jsonb_typeof(v_evidence) <> 'array' then
    perform standing.fail('STANDING.EVIDENCE_INVALID');
  end if;
  v_ev_count := pg_catalog.jsonb_array_length(v_evidence);
  if (select count(distinct x ->> 'evidenceItemId') from pg_catalog.jsonb_array_elements(v_evidence) x) <> v_ev_count then
    perform standing.fail('STANDING.EVIDENCE_INVALID', 'an evidence item is cited twice');
  end if;
  for v_ev in select * from pg_catalog.jsonb_array_elements(v_evidence) loop
    if not exists (select 1 from standing.evidence_items e where e.id = nullif(v_ev ->> 'evidenceItemId', '')::uuid) then
      perform standing.fail('STANDING.EVIDENCE_NOT_FOUND', v_ev ->> 'evidenceItemId');
    end if;
    if coalesce((v_ev ->> 'visible')::boolean, true) = false and nullif(v_ev ->> 'redactionReasonCode', '') is null then
      perform standing.fail('STANDING.REDACTION_REASON_REQUIRED', v_ev ->> 'evidenceItemId');
    end if;
  end loop;
  select coalesce(array_agg(distinct e.source), '{}') into v_sources
    from pg_catalog.jsonb_array_elements(v_evidence) x
    join standing.evidence_items e on e.id = (x ->> 'evidenceItemId')::uuid;

  -- C4 evidence-and-route requirements bind adverse actions only; a favourable action restores standing and
  -- carries no fresh evidence or onward route (18 §1.3, §5.1).
  if v_action.is_adverse and v_rc.standalone_banned and v_ev_count = 0 then
    perform standing.fail('STANDING.STANDALONE_REASON_BANNED', v_rc.family || '/' || v_rc.code);
  end if;
  if v_action.is_adverse and (v_action.is_c4 or v_rc.min_evidence_count > 0) and v_ev_count < greatest(v_rc.min_evidence_count, case when v_action.is_c4 then 1 else 0 end) then
    perform standing.fail('STANDING.EVIDENCE_REQUIRED');
  end if;
  if v_action.is_adverse and cardinality(v_rc.required_evidence_types) > 0 and not (v_rc.required_evidence_types <@ v_sources) then
    perform standing.fail('STANDING.EVIDENCE_REQUIRED', 'required evidence types: ' || array_to_string(v_rc.required_evidence_types, ','));
  end if;
  if cardinality(v_rc.excluded_sole_evidence_sources) > 0 and v_ev_count > 0
     and v_sources <@ v_rc.excluded_sole_evidence_sources then
    perform standing.fail('STANDING.DETECTOR_ONLY_EVIDENCE', v_rc.family || '/' || v_rc.code);
  end if;
  if v_action.is_adverse and v_action.is_c4 and v_route_type is null then
    perform standing.fail('STANDING.REVIEW_ROUTE_REQUIRED');
  end if;
  if v_action.is_c10 and (v_route_type is null or v_route_type not in ('challenge', 'appeal')) then
    perform standing.fail('STANDING.REVIEW_ROUTE_REQUIRED', 'C10 actions need a challenge or appeal route');
  end if;

  if v_action.requires_second_approver and v_second is null then
    perform standing.fail('STANDING.SECOND_APPROVER_REQUIRED');
  end if;
  if v_second is not null and v_second = v_actor_user then
    perform standing.fail('STANDING.SECOND_APPROVER_SAME_AS_ACTOR');
  end if;
  -- Conflict exclusions (18 §4.1 step 2, Ops §0.5): neither the actor nor the second approver may be excluded from
  -- the case, or from the subject when the subject is itself a case.
  if standing.decider_excluded(v_case_type, v_case_id, v_actor_user)
     or standing.decider_excluded(v_case_type, v_case_id, v_second)
     or (v_subject_type in ('account_review', 'appeal', 'ts_case')
         and (standing.decider_excluded(v_subject_type, v_subject_id, v_actor_user)
              or standing.decider_excluded(v_subject_type, v_subject_id, v_second))) then
    perform standing.fail('STANDING.ACTOR_EXCLUDED_BY_CONFLICT');
  end if;

  if v_authorised is not null then
    select r.actor_kind into v_auth_kind from standing.decision_records r where r.id = v_authorised;
    if v_auth_kind is null then
      perform standing.fail('STANDING.AUTHORISING_DR_NOT_FOUND', v_authorised::text);
    end if;
  end if;
  if v_action.is_adverse and (v_actor_kind = 'api_key'
       or (v_actor_kind = 'system' and (v_auth_kind is null or v_auth_kind not in ('practitioner', 'lab_member', 'staff')))) then
    perform standing.fail('STANDING.AUTOMATED_ACTOR_NOT_ALLOWED');
  end if;

  if v_action.requires_field_qualification and nullif(p_input ->> 'actorFieldId', '') is null
     and nullif(v_actor ->> 'fieldId', '') is null then
    perform standing.fail('STANDING.FIELD_QUALIFICATION_REQUIRED');
  end if;

  if v_snapshot is not null and pg_catalog.jsonb_typeof(v_snapshot) = 'null' then
    v_snapshot := null;
  end if;
  if v_action.requires_snapshot and v_snapshot is null then
    perform standing.fail('STANDING.SNAPSHOT_REQUIRED');
  end if;
  if v_snapshot is not null then
    if nullif(v_snapshot ->> 'text', '') is null or nullif(v_snapshot ->> 'templateVersionId', '') is null then
      perform standing.fail('STANDING.SNAPSHOT_REQUIRED', 'snapshot text and template version are required');
    end if;
    if v_snapshot ? 'sha256' and v_snapshot ->> 'sha256' <> standing.sha256_hex(v_snapshot ->> 'text') then
      perform standing.fail('STANDING.SNAPSHOT_HASH_MISMATCH');
    end if;
  end if;

  v_required := array(select distinct c from unnest(v_action.default_commitments || v_rc.default_commitments) c);
  if p_input ? 'commitments' and pg_catalog.jsonb_typeof(p_input -> 'commitments') = 'array' then
    v_commitments := array(select distinct c from pg_catalog.jsonb_array_elements_text(p_input -> 'commitments') c);
    if not standing.commitments_valid(v_commitments) then
      perform standing.fail('STANDING.COMMITMENTS_INVALID');
    end if;
    if not (v_required <@ v_commitments) then
      perform standing.fail('STANDING.COMMITMENTS_REMOVED');
    end if;
  else
    v_commitments := v_required;
  end if;
  v_commitments := array(select c from unnest(v_commitments) c order by substr(c, 2)::int);

  if v_reverses is not null then
    select * into v_target from standing.decision_records r where r.id = v_reverses;
    if not found or v_target.subject_type <> v_subject_type or v_target.subject_id <> v_subject_id
       or nullif(p_input ->> 'reversalKind', '') is null then
      perform standing.fail('STANDING.REVERSAL_TARGET_INVALID');
    end if;
  elsif nullif(p_input ->> 'reversalKind', '') is not null then
    perform standing.fail('STANDING.REVERSAL_TARGET_INVALID', 'reversalKind without reversesDrId');
  end if;

  v_reasoning_hash := standing.put_text('dr_reasoning', v_reasoning, v_locale, v_subject_prc, v_actor_user);
  if v_snapshot is not null then
    v_snapshot_hash := standing.put_text('practitioner_snapshot', v_snapshot ->> 'text', v_locale, v_subject_prc, v_actor_user);
  end if;
  for v_ev in select * from pg_catalog.jsonb_array_elements(v_evidence) loop
    v_pos := v_pos + 1;
    v_note_hash := null;
    if nullif(v_ev ->> 'redactionNote', '') is not null then
      v_note_hash := standing.put_text('redaction_note', v_ev ->> 'redactionNote', v_locale, v_subject_prc, v_actor_user);
    end if;
    insert into standing.evidence_citations (cited_by_type, cited_by_id, evidence_item_id, position,
                                             is_practitioner_visible, redaction_reason_code, redaction_note_sha256, recorded_by)
    values ('decision_record', v_dr_id, (v_ev ->> 'evidenceItemId')::uuid, v_pos,
            coalesce((v_ev ->> 'visible')::boolean, true), nullif(v_ev ->> 'redactionReasonCode', ''), v_note_hash, v_actor_user);
  end loop;
  v_digest := standing.evidence_digest('decision_record', v_dr_id);
  if v_digest is not null then
    if v_facts ? 'evidence_digest' and v_facts ->> 'evidence_digest' <> v_digest then
      perform standing.fail('STANDING.EVIDENCE_DIGEST_MISMATCH');
    end if;
    v_facts := v_facts || pg_catalog.jsonb_build_object('evidence_digest', v_digest);
  end if;

  insert into standing.decision_records (
    id, ref, chain_day, chain_seq, prev_sha256, row_sha256,
    action, producer_module, reason_code_id, reason_code, reason_code_version_no,
    actor_kind, actor_user_id, actor_role, actor_field_id, system_job, api_key_id,
    proposed_by_rule_id, proposed_by_rule_version, authorised_by_dr_id,
    second_approver_user_id, second_approver_role,
    subject_type, subject_id, subject_practitioner_id, lab_org_id, case_type, case_id,
    reasoning_sha256, snapshot_sha256, snapshot_template_version_id, snapshot_channel,
    commitments, review_route_type, review_sla_code, reverses_dr_id, reversal_kind,
    facts, facts_schema_version, command_name, command_execution_id, correlation_id, causation_event_id,
    recorded_by)
  values (
    v_dr_id, 'DR-0000-00-00-000000', '1970-01-01', 1, pg_catalog.repeat('0', 64), pg_catalog.repeat('0', 64),
    v_action.action, v_producer, v_rc.id, v_rc.family || '/' || v_rc.code, v_rc_version_no,
    v_actor_kind, v_actor_user, nullif(v_actor ->> 'role', ''),
    coalesce(nullif(p_input ->> 'actorFieldId', ''), nullif(v_actor ->> 'fieldId', ''))::uuid,
    nullif(v_actor ->> 'systemJob', ''), nullif(v_actor ->> 'apiKeyId', '')::uuid,
    nullif(p_input #>> '{proposedByRule,id}', ''), nullif(p_input #>> '{proposedByRule,version}', ''), v_authorised,
    v_second, nullif(p_input ->> 'secondApproverRole', ''),
    v_subject_type, v_subject_id, v_subject_prc, nullif(p_input ->> 'labOrgId', '')::uuid,
    v_case_type, v_case_id,
    v_reasoning_hash, v_snapshot_hash, nullif(v_snapshot ->> 'templateVersionId', '')::uuid,
    case when v_snapshot is null then null else coalesce(nullif(v_snapshot ->> 'channel', ''), 'page') end,
    v_commitments, v_route_type, v_route_sla, v_reverses, nullif(p_input ->> 'reversalKind', ''),
    v_facts, coalesce((p_input ->> 'factsSchemaVersion')::int, 1), p_input ->> 'commandName', v_exec,
    coalesce(nullif(p_input ->> 'correlationId', '')::uuid, v_exec), nullif(p_input ->> 'causationEventId', '')::uuid,
    v_actor_user)
  returning ref into v_ref;

  perform standing.emit('standing.decision.recorded', 'decision_record', v_dr_id, v_actor,
    coalesce(nullif(p_input ->> 'correlationId', '')::uuid, v_exec),
    pg_catalog.jsonb_build_object(
      'dr_id', app.typed_id('dcr', v_dr_id), 'ref', v_ref, 'action', v_action.action,
      'reason_code', v_rc.family || '/' || v_rc.code, 'producer_module', v_producer,
      'subject', pg_catalog.jsonb_build_object('type', v_subject_type, 'id', v_subject_id),
      'case', pg_catalog.jsonb_build_object('type', v_case_type, 'id', v_case_id),
      'commitments', pg_catalog.to_jsonb(v_commitments), 'review_route_type', v_route_type),
    nullif(p_input ->> 'labOrgId', '')::uuid, v_subject_prc, v_dr_id,
    nullif(p_input ->> 'causationEventId', '')::uuid, nullif(p_input ->> 'producerRelease', ''));

  return query select v_dr_id, v_ref, false;
end;
$$;
comment on function standing._record_decision(jsonb, boolean) is 'Body of standing.RecordDecision (18 §4.1); p_via_kernel = true only from the kernel case commands. C4 evidence-and-route requirements bind adverse actions only (18 §1.3): favourable actions (lift, withdraw) need no fresh evidence or onward route.';
