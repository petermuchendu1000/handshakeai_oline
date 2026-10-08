-- module: standing
-- class: expand
-- forward-fix: kernel functions are replaced with `create or replace` in a later standing migration; a new canonical form is a new hash_version, never an edit of v1.
--
-- M2 trust kernel, part 2 of 3 for module 18: the Standing kernel commands every module calls inside its
-- own transaction (00 §2, 03 §2.6, 18 §5.1): `RecordDecision` and `AttachEvidence`; and the chain
-- functions `SealChainDay` and the in-database chain verifier (18 §3.6, §4.7; 31 §6.4, §6.5; 35 R-115(b)).
-- All are `security definer`, owned by standing_owner (no RLS bypass: the `__kernel` policies of the
-- ledger migration apply), `search_path = ''`, and validate their arguments first.

-- ---------------------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------------------

-- Raises a precondition failure with the module error code as the message prefix (00 §11).
create function standing.fail(p_code text, p_detail text default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception '%', p_code || coalesce(': ' || p_detail, '') using errcode = 'P0001';
end;
$$;

-- Stores one companion text with a fresh 16-byte salt and returns its salted hash (00 §8.4, 31 §6.3).
create function standing.put_text(p_kind text, p_body text, p_locale text, p_subject_practitioner_id uuid, p_recorded_by uuid)
returns char(64)
language plpgsql
set search_path = ''
as $$
declare
  v_salt bytea := extensions.gen_random_bytes(16);
  v_hash char(64);
begin
  v_hash := pg_catalog.encode(pg_catalog.sha256(v_salt || pg_catalog.convert_to(p_body, 'UTF8')), 'hex');
  insert into standing.decision_record_texts (text_sha256, salt, kind, body, locale, subject_practitioner_id, recorded_by)
  values (v_hash, v_salt, p_kind, p_body, coalesce(p_locale, 'en'), p_subject_practitioner_id, p_recorded_by);
  return v_hash;
end;
$$;

-- Evidence digest bound into a DR's facts (31 §6.3): sha256 of the citations sorted by
-- evidence_item_id, each `evidence_item_id:content_sha256:visible`, joined by '\n'.
create function standing.evidence_digest(p_cited_by_type text, p_cited_by_id uuid)
returns char(64)
language sql
stable
set search_path = ''
as $$
  select case when count(*) = 0 then null else standing.sha256_hex(
           string_agg(c.evidence_item_id::text || ':' || e.content_sha256 || ':' || c.is_practitioner_visible::text,
                      e'\n' order by c.evidence_item_id::text collate "C")) end
    from standing.evidence_citations c
    join standing.evidence_items e on e.id = c.evidence_item_id
   where c.cited_by_type = p_cited_by_type and c.cited_by_id = p_cited_by_id
$$;

-- ---------------------------------------------------------------------------------------
-- standing.RecordDecision (kernel). Input: the command's fields as one jsonb object (camelCase, the
-- shape of 18 §5.1), validated in the order of 18 §4.1 step 2. Returns the DR id and ref. A retried
-- command with the same commandExecutionId gets the existing DR back (18 §4.1 step 4).
--
--   { action, producerModule, commandName, commandExecutionId, correlationId, causationEventId,
--     actor: { kind, userId, role, fieldId, systemJob, apiKeyId },
--     reasonCode: 'FAMILY/code' | reasonCodeId, reasoning, locale,
--     evidence: [{ evidenceItemId, visible, redactionReasonCode, redactionNote }],
--     subject: { type, id }, subjectPractitionerId, labOrgId, case: { type, id },
--     secondApproverUserId, secondApproverRole, commitments: [..],
--     snapshot: { templateVersionId, channel, text, sha256 }, reviewRoute: { type, slaCode },
--     reversesDrId, reversalKind, authorisedByDrId, proposedByRule: { id, version },
--     actorFieldId, facts: {..}, factsSchemaVersion }
--
-- Guards enforced in the domain layer, not here: the banned-word lint of the reasoning (the list lives in
-- the lexicon package, 23 §4.1), the per-family `standing.reasoning_min_chars.<family>` parameter (read
-- with getParameter; the database enforces the action's floor), conflict exclusions (standing.conflict_
-- exclusions lands with account reviews, M8) and the field qualification itself (only its presence is
-- checked here).
-- ---------------------------------------------------------------------------------------
create function standing.record_decision(p_input jsonb)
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
  v_facts jsonb := coalesce(p_input -> 'facts', '{}'::jsonb);
  v_dr_id uuid := app.uuid_v7();
  v_reasoning_hash char(64);
  v_digest char(64);
  v_note_hash char(64);
  v_pos int := 0;
  v_ref text;
begin
  -- 0. Idempotent re-entry.
  v_exec := nullif(p_input ->> 'commandExecutionId', '')::uuid;
  if v_exec is null then
    perform standing.fail('STANDING.COMMAND_EXECUTION_ID_REQUIRED');
  end if;
  select * into v_existing from standing.decision_records r where r.command_execution_id = v_exec;
  if found then
    return query select v_existing.id, v_existing.ref, true;
    return;
  end if;

  -- 1. Action registered for the producing module. Under a writer role the producer is that role's
  --    module, so a module cannot record another module's actions.
  select * into v_action from standing.decision_action_types t where t.action = p_input ->> 'action';
  if not found or v_producer is null or v_action.owning_module <> v_producer then
    perform standing.fail('STANDING.UNKNOWN_ACTION', p_input ->> 'action');
  end if;
  if v_calling_role like 'writer\_%' and v_calling_role <> 'writer_' || v_producer then
    perform standing.fail('STANDING.UNKNOWN_ACTION', 'producer module does not match the calling writer role');
  end if;
  if v_actor_kind is null or not (v_actor_kind = any (v_action.allowed_actor_kinds)) then
    perform standing.fail('STANDING.ACTOR_KIND_NOT_ALLOWED', coalesce(v_actor_kind, 'null'));
  end if;
  -- The actor recorded is the request's actor: when db.withActor set claims, they must agree.
  v_claims := app.claims();
  if v_claims ? 'actor_kind' and v_claims ->> 'actor_kind' in ('practitioner', 'lab_member', 'staff') then
    if v_actor_kind <> v_claims ->> 'actor_kind' or v_actor_user is distinct from app.uid() then
      perform standing.fail('STANDING.ACTOR_MISMATCH');
    end if;
  end if;

  -- 2. Reason code in the published version, family allowed for the action.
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

  -- 3. Reasoning: at least one sentence of the action's minimum length.
  if v_reasoning is null or pg_catalog.char_length(pg_catalog.btrim(v_reasoning)) < v_action.min_reasoning_chars then
    perform standing.fail('STANDING.REASONING_TOO_SHORT', 'minimum ' || v_action.min_reasoning_chars || ' characters');
  end if;

  -- 4. Evidence: every cited item exists; hidden citations carry a redaction reason.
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

  if v_rc.standalone_banned and v_ev_count = 0 then
    perform standing.fail('STANDING.STANDALONE_REASON_BANNED', v_rc.family || '/' || v_rc.code);
  end if;
  if (v_action.is_c4 or v_rc.min_evidence_count > 0) and v_ev_count < greatest(v_rc.min_evidence_count, case when v_action.is_c4 then 1 else 0 end) then
    perform standing.fail('STANDING.EVIDENCE_REQUIRED');
  end if;
  if cardinality(v_rc.required_evidence_types) > 0 and not (v_rc.required_evidence_types <@ v_sources) then
    perform standing.fail('STANDING.EVIDENCE_REQUIRED', 'required evidence types: ' || array_to_string(v_rc.required_evidence_types, ','));
  end if;
  if cardinality(v_rc.excluded_sole_evidence_sources) > 0 and v_ev_count > 0
     and v_sources <@ v_rc.excluded_sole_evidence_sources then
    perform standing.fail('STANDING.DETECTOR_ONLY_EVIDENCE', v_rc.family || '/' || v_rc.code);
  end if;
  if v_action.is_c4 and v_route_type is null then
    perform standing.fail('STANDING.REVIEW_ROUTE_REQUIRED');
  end if;
  if v_action.is_c10 and (v_route_type is null or v_route_type not in ('challenge', 'appeal')) then
    perform standing.fail('STANDING.REVIEW_ROUTE_REQUIRED', 'C10 actions need a challenge or appeal route');
  end if;

  -- 5. Two-person actions.
  if v_action.requires_second_approver and v_second is null then
    perform standing.fail('STANDING.SECOND_APPROVER_REQUIRED');
  end if;
  if v_second is not null and v_second = v_actor_user then
    perform standing.fail('STANDING.SECOND_APPROVER_SAME_AS_ACTOR');
  end if;

  -- 6. Adverse actions: a human actor, or a system actor executing a human DR (X6).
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

  -- 7. Field-gated actions carry the field qualification used.
  if v_action.requires_field_qualification and nullif(p_input ->> 'actorFieldId', '') is null
     and nullif(v_actor ->> 'fieldId', '') is null then
    perform standing.fail('STANDING.FIELD_QUALIFICATION_REQUIRED');
  end if;

  -- 8. Notifying actions carry the exact practitioner-visible snapshot.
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

  -- 9. Commitments: the action's and reason code's defaults may only be added to.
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

  -- 10. A reversal targets an existing DR of the same subject.
  if v_reverses is not null then
    select * into v_target from standing.decision_records r where r.id = v_reverses;
    if not found or v_target.subject_type <> v_subject_type or v_target.subject_id <> v_subject_id
       or nullif(p_input ->> 'reversalKind', '') is null then
      perform standing.fail('STANDING.REVERSAL_TARGET_INVALID');
    end if;
  elsif nullif(p_input ->> 'reversalKind', '') is not null then
    perform standing.fail('STANDING.REVERSAL_TARGET_INVALID', 'reversalKind without reversesDrId');
  end if;

  -- Writes: texts, citations, then the DR (the chain trigger serialises, numbers and hashes it).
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
    nullif(p_input #>> '{case,type}', ''), nullif(p_input #>> '{case,id}', '')::uuid,
    v_reasoning_hash, v_snapshot_hash, nullif(v_snapshot ->> 'templateVersionId', '')::uuid,
    case when v_snapshot is null then null else coalesce(nullif(v_snapshot ->> 'channel', ''), 'page') end,
    v_commitments, v_route_type, v_route_sla, v_reverses, nullif(p_input ->> 'reversalKind', ''),
    v_facts, coalesce((p_input ->> 'factsSchemaVersion')::int, 1), p_input ->> 'commandName', v_exec,
    coalesce(nullif(p_input ->> 'correlationId', '')::uuid, v_exec), nullif(p_input ->> 'causationEventId', '')::uuid,
    v_actor_user)
  returning ref into v_ref;

  -- standing.decision.recorded in the same transaction (18 §4.1, §5.3).
  perform standing.emit('standing.decision.recorded', 'decision_record', v_dr_id, v_actor,
    coalesce(nullif(p_input ->> 'correlationId', '')::uuid, v_exec),
    pg_catalog.jsonb_build_object(
      'dr_id', app.typed_id('dcr', v_dr_id), 'ref', v_ref, 'action', v_action.action,
      'reason_code', v_rc.family || '/' || v_rc.code, 'producer_module', v_producer,
      'subject', pg_catalog.jsonb_build_object('type', v_subject_type, 'id', v_subject_id),
      'case', pg_catalog.jsonb_build_object('type', nullif(p_input #>> '{case,type}', ''), 'id', nullif(p_input #>> '{case,id}', '')),
      'commitments', pg_catalog.to_jsonb(v_commitments), 'review_route_type', v_route_type),
    nullif(p_input ->> 'labOrgId', '')::uuid, v_subject_prc, v_dr_id,
    nullif(p_input ->> 'causationEventId', '')::uuid, nullif(p_input ->> 'producerRelease', ''));

  return query select v_dr_id, v_ref, false;
end;
$$;
comment on function standing.record_decision(jsonb) is 'Kernel command standing.RecordDecision (18 §4.1, §5.1): validates and appends one hash-chained Decision Record with its texts and evidence citations in the caller''s transaction.';

-- ---------------------------------------------------------------------------------------
-- Cross-schema grants of the Standing kernel (33 §6.2: kernel cross-schema grants live in platform, standing
-- or iam migrations). The kernel functions run as standing_owner; they need to emit `standing.*` events in
-- the caller's transaction, record audit rows, and read the evidence bucket's file metadata.
--   * `platform._insert_outbox`: the producer check of `platform.append_outbox` reads the calling writer role
--     (the deciding module's), but `standing.decision.recorded` is produced by 18's kernel inside that module's
--     transaction (18 §4.1). standing_owner is reachable only through standing's definer functions, which emit
--     only `standing.*` events.
-- ---------------------------------------------------------------------------------------
grant usage on schema platform to standing_owner;
grant execute on function platform._insert_outbox(text, int, text, text, text, uuid, text, uuid, text, text, uuid, uuid, uuid,
  uuid, uuid, text, jsonb, boolean, timestamptz, uuid) to standing_owner;
grant execute on function platform.record_audit(text, text, uuid, text, uuid, text, text, text, uuid, uuid, text, uuid, text,
  uuid, uuid, uuid, uuid, uuid, text, text, text, uuid, jsonb, int, text) to standing_owner;
grant select on platform.files to standing_owner;
create policy files__select__standing_kernel on platform.files
  for select to standing_owner using (bucket = 'evidence');

-- The facts AttachEvidence needs about a registered file (26 §2.2 platform.files).
create function standing.evidence_file_facts(p_file_id uuid)
returns table (file_id uuid, bucket text, scan_status text, sha256 char(64), status text)
language sql
stable
set search_path = ''
as $$
  select f.id, f.bucket, f.scan_status, f.sha256, f.status
    from platform.files f
   where f.id = p_file_id and f.bucket = 'evidence' and f.deleted_at is null
$$;

-- Emits a `standing.*` event in the caller's transaction (00 §9, ADR-0020).
create function standing.emit(p_type text, p_aggregate_type text, p_aggregate_id uuid, p_actor jsonb, p_correlation_id uuid,
                              p_payload jsonb, p_tenant_id uuid default null, p_subject_practitioner_id uuid default null,
                              p_decision_record_id uuid default null, p_causation_id uuid default null,
                              p_release text default null)
returns uuid
language sql
set search_path = ''
as $$
  select platform._insert_outbox(
    p_type, 1, 'standing',
    coalesce(p_release, nullif(pg_catalog.current_setting('app.release', true), ''), 'unknown'),
    p_aggregate_type, p_aggregate_id,
    coalesce(p_actor ->> 'kind', 'system'), nullif(p_actor ->> 'userId', '')::uuid, nullif(p_actor ->> 'role', ''),
    case when p_actor ->> 'kind' = 'system' then coalesce(nullif(p_actor ->> 'systemJob', ''), 'standing.kernel') end,
    p_tenant_id, p_subject_practitioner_id, p_decision_record_id, p_correlation_id, p_causation_id,
    'pseudonymous', p_payload, false, pg_catalog.now(), null)
$$;

-- ---------------------------------------------------------------------------------------
-- standing.AttachEvidence (kernel, 18 §5.1). The file must be registered, scanned clean and hashed by
-- 26 (`platform.files`); the evidence row copies its SHA-256. Idempotent on file_id.
--   { fileId, contentSha256, source, sourceRef: { type, id }, capturedAt, mediaKind, description, locale,
--     capturedBy: { kind, userId }, actor: { kind, systemJob }, subjectPractitionerId, labOrgId, correlationId }
-- The file check is delegated to `standing.evidence_file_facts(file_id)`, which reads platform.files.
-- ---------------------------------------------------------------------------------------
create function standing.attach_evidence(p_input jsonb)
returns table (evidence_item_id uuid, is_existing boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_file_id uuid := nullif(p_input ->> 'fileId', '')::uuid;
  v_existing uuid;
  v_media text := p_input ->> 'mediaKind';
  v_by_kind text := p_input #>> '{capturedBy,kind}';
  v_by_user uuid := nullif(p_input #>> '{capturedBy,userId}', '')::uuid;
  v_subject uuid := nullif(p_input ->> 'subjectPractitionerId', '')::uuid;
  v_file record;
  v_desc_hash char(64);
  v_id uuid;
begin
  if v_file_id is null then
    perform standing.fail('STANDING.FILE_NOT_FOUND');
  end if;
  select e.id into v_existing from standing.evidence_items e where e.file_id = v_file_id;
  if found then
    return query select v_existing, true;
    return;
  end if;
  select * into v_file from standing.evidence_file_facts(v_file_id);
  if v_file.file_id is null then
    perform standing.fail('STANDING.FILE_NOT_FOUND', v_file_id::text);
  end if;
  if v_file.scan_status is distinct from 'clean' then
    perform standing.fail('STANDING.FILE_NOT_CLEAN', coalesce(v_file.scan_status, 'unscanned'));
  end if;
  if v_file.sha256 is null
     or (p_input ? 'contentSha256' and p_input ->> 'contentSha256' <> v_file.sha256) then
    perform standing.fail('STANDING.HASH_MISMATCH');
  end if;
  if v_media in ('image', 'audio', 'video') and nullif(pg_catalog.btrim(p_input ->> 'description'), '') is null then
    perform standing.fail('STANDING.DESCRIPTION_REQUIRED');
  end if;
  if nullif(pg_catalog.btrim(p_input ->> 'description'), '') is not null then
    v_desc_hash := standing.put_text('evidence_description', p_input ->> 'description', p_input ->> 'locale', v_subject, v_by_user);
  end if;
  insert into standing.evidence_items (file_id, content_sha256, media_kind, source, source_ref_type, source_ref_id,
                                       captured_by_kind, captured_by_user_id, captured_at, description_sha256,
                                       subject_practitioner_id, lab_org_id, recorded_by)
  values (v_file_id, v_file.sha256, v_media, p_input ->> 'source', nullif(p_input #>> '{sourceRef,type}', ''),
          nullif(p_input #>> '{sourceRef,id}', '')::uuid, v_by_kind, v_by_user,
          coalesce(nullif(p_input ->> 'capturedAt', '')::timestamptz, pg_catalog.now()), v_desc_hash,
          v_subject, nullif(p_input ->> 'labOrgId', '')::uuid, v_by_user)
  returning id into v_id;
  -- Audit row, no domain event (18 §5.1).
  perform platform.record_audit(
    p_action => 'create', p_object_type => 'evidence_item', p_correlation_id => coalesce(nullif(p_input ->> 'correlationId', '')::uuid, v_id),
    p_actor_kind => coalesce(nullif(p_input #>> '{actor,kind}', ''), case v_by_kind when 'system' then 'system' else v_by_kind end),
    p_object_id => v_id, p_actor_user_id => v_by_user,
    p_actor_job => case when v_by_kind = 'system' then coalesce(nullif(p_input #>> '{actor,systemJob}', ''), 'standing.kernel') end,
    p_lab_org_id => nullif(p_input ->> 'labOrgId', '')::uuid, p_subject_practitioner_id => v_subject,
    p_details => pg_catalog.jsonb_build_object('file_id', v_file_id, 'source', p_input ->> 'source', 'media_kind', v_media));
  return query select v_id, false;
end;
$$;
comment on function standing.attach_evidence(jsonb) is 'Kernel command standing.AttachEvidence (18 §5.1): immutable, hashed evidence item for a clean, hashed platform file.';

-- ---------------------------------------------------------------------------------------
-- Chain sealing and verification (18 §3.6, §4.7; 31 §6.4, §6.5; 35 R-115(b))
-- ---------------------------------------------------------------------------------------

-- What sealing a day would write, computed from the stored rows (read-only).
create function standing.compute_chain_day_seal(p_chain_day date)
returns table (dr_count int, first_dr_id uuid, last_dr_id uuid, last_row_sha256 char(64),
               prev_day_root_sha256 char(64), day_root_sha256 char(64))
language plpgsql
stable
set search_path = ''
as $$
declare
  v_count int;
  v_first uuid;
  v_last uuid;
  v_last_hash char(64);
  v_prev_root char(64);
begin
  select count(*)::int into v_count from standing.decision_records r where r.chain_day = p_chain_day;
  select r.id into v_first from standing.decision_records r where r.chain_day = p_chain_day order by r.chain_seq asc limit 1;
  select r.id, r.row_sha256 into v_last, v_last_hash
    from standing.decision_records r where r.chain_day = p_chain_day order by r.chain_seq desc limit 1;
  select d.day_root_sha256 into v_prev_root from standing.decision_chain_days d where d.chain_day = p_chain_day - 1;
  if v_prev_root is null then
    v_prev_root := pg_catalog.repeat('0', 64);
  end if;
  v_last_hash := coalesce(v_last_hash, standing.day_genesis_sha256(p_chain_day));
  return query select v_count, v_first, v_last, v_last_hash, v_prev_root,
                      standing.day_root_sha256(v_prev_root, p_chain_day, v_count, v_last_hash);
end;
$$;

-- standing.SealChainDay (system job `standing.seal_chain_day`). Guard: the day ended at least
-- p_grace_minutes ago (the job passes `standing.chain_seal_grace_minutes` read with getParameter) and the
-- previous day is sealed (the first sealed day starts from 64 zeros and must have no earlier DRs).
-- Takes the DR insert's day lock before reading the last row (35 R-115(b)). Idempotent per day.
create function standing.seal_chain_day(p_chain_day date, p_grace_minutes int)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing uuid;
  v_seal record;
  v_any_sealed boolean;
  v_id uuid;
begin
  if p_chain_day is null or p_grace_minutes is null or p_grace_minutes < 0 then
    perform standing.fail('STANDING.SEAL_ARGUMENTS_INVALID');
  end if;
  if pg_catalog.now() < (p_chain_day + 1)::timestamp at time zone 'UTC' + pg_catalog.make_interval(mins => p_grace_minutes) then
    perform standing.fail('STANDING.CHAIN_DAY_NOT_ENDED', p_chain_day::text);
  end if;
  perform pg_catalog.pg_advisory_xact_lock(standing.chain_day_lock_key(p_chain_day));
  select d.id into v_existing from standing.decision_chain_days d where d.chain_day = p_chain_day;
  if found then
    return v_existing;
  end if;
  select exists (select 1 from standing.decision_chain_days) into v_any_sealed;
  if v_any_sealed then
    if not exists (select 1 from standing.decision_chain_days d where d.chain_day = p_chain_day - 1) then
      perform standing.fail('STANDING.PREVIOUS_DAY_NOT_SEALED', (p_chain_day - 1)::text);
    end if;
  elsif exists (select 1 from standing.decision_records r where r.chain_day < p_chain_day) then
    perform standing.fail('STANDING.PREVIOUS_DAY_NOT_SEALED', 'an earlier day holds decision records');
  end if;
  select * into v_seal from standing.compute_chain_day_seal(p_chain_day);
  insert into standing.decision_chain_days (chain_day, dr_count, first_dr_id, last_dr_id, last_row_sha256,
                                            prev_day_root_sha256, day_root_sha256, status, hash_version, sealed_at)
  values (p_chain_day, v_seal.dr_count, v_seal.first_dr_id, v_seal.last_dr_id, v_seal.last_row_sha256,
          v_seal.prev_day_root_sha256, v_seal.day_root_sha256, 'sealed', 1, pg_catalog.now())
  returning id into v_id;
  return v_id;
end;
$$;
comment on function standing.seal_chain_day(date, int) is 'Kernel job standing.SealChainDay (18 §3.6): seals one UTC day under the DR insert lock (35 R-115(b)).';

-- In-database verifier for one sealed day, hash version 1 (31 §6.5 algorithm without the receipt checks,
-- which need the RFC 3161 and OpenTimestamps libraries and run in the TypeScript verifier). Read-only.
create function standing.verify_chain_day(p_chain_day date)
returns table (result text, first_bad_dr_id uuid, checked_rows int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_day standing.decision_chain_days;
  r standing.decision_records;
  v_prev char(64) := standing.day_genesis_sha256(p_chain_day);
  v_i int := 0;
  v_prev_root char(64);
  v_digest char(64);
begin
  if not (app.is_system() or app.calling_role() in ('writer_standing', 'standing_owner')
          or (select app.staff_can('chain:read'))) then
    perform standing.fail('STANDING.FORBIDDEN', 'chain verification needs chain:read');
  end if;
  select * into v_day from standing.decision_chain_days d where d.chain_day = p_chain_day;
  if not found then
    perform standing.fail('STANDING.CHAIN_DAY_NOT_SEALED', p_chain_day::text);
  end if;
  for r in select * from standing.decision_records x where x.chain_day = p_chain_day order by x.chain_seq loop
    v_i := v_i + 1;
    if r.chain_seq <> v_i then
      return query select 'gap'::text, r.id, v_i; return;
    end if;
    if r.prev_sha256 <> v_prev or r.hash_version <> 1 or standing.dr_row_sha256(r) <> r.row_sha256 then
      return query select 'row_mismatch'::text, r.id, v_i; return;
    end if;
    if r.facts ? 'evidence_digest' then
      v_digest := standing.evidence_digest('decision_record', r.id);
      if v_digest is distinct from r.facts ->> 'evidence_digest' then
        return query select 'row_mismatch'::text, r.id, v_i; return;
      end if;
    end if;
    v_prev := r.row_sha256;
  end loop;
  if v_i <> v_day.dr_count or v_prev <> v_day.last_row_sha256 then
    return query select 'gap'::text, v_day.last_dr_id, v_i; return;
  end if;
  select d.day_root_sha256 into v_prev_root from standing.decision_chain_days d where d.chain_day = p_chain_day - 1;
  if v_prev_root is null then
    if exists (select 1 from standing.decision_chain_days d where d.chain_day < p_chain_day) then
      return query select 'gap'::text, null::uuid, v_i; return;
    end if;
    v_prev_root := pg_catalog.repeat('0', 64);
  end if;
  if v_day.prev_day_root_sha256 <> v_prev_root
     or standing.day_root_sha256(v_prev_root, p_chain_day, v_day.dr_count, v_day.last_row_sha256) <> v_day.day_root_sha256 then
    return query select 'day_root_mismatch'::text, null::uuid, v_i; return;
  end if;
  return query select 'ok'::text, null::uuid, v_i;
end;
$$;
comment on function standing.verify_chain_day(date) is 'In-database chain verifier for one sealed day (31 §6.5, hash version 1, receipts excluded). Callers: system, chain:read staff (35 R-115(c)).';

-- ---------------------------------------------------------------------------------------
-- Privileges: every writer role may call the two kernel commands (00 §2, §5.2); the chain functions
-- belong to standing's jobs and auditors.
-- ---------------------------------------------------------------------------------------
select platform.apply_schema_ownership('standing');

revoke all on function standing.fail(text, text) from public;
revoke all on function standing.put_text(text, text, text, uuid, uuid) from public;
revoke all on function standing.evidence_digest(text, uuid) from public;
revoke all on function standing.evidence_file_facts(uuid) from public;
revoke all on function standing.emit(text, text, uuid, jsonb, uuid, jsonb, uuid, uuid, uuid, uuid, text) from public;
revoke all on function standing.record_decision(jsonb) from public;
revoke all on function standing.attach_evidence(jsonb) from public;
revoke all on function standing.compute_chain_day_seal(date) from public;
revoke all on function standing.seal_chain_day(date, int) from public;
revoke all on function standing.verify_chain_day(date) from public;
revoke all on function standing.decision_records_chain() from public;
revoke all on function standing.decision_chain_days_guard() from public;
revoke all on function standing.reason_code_versions_freeze() from public;
revoke all on function standing.reason_code_versions_touch() from public;
revoke all on function standing.reason_codes_freeze() from public;

do $kernel_grants$
declare
  v_schema text;
begin
  foreach v_schema in array array['iam','profile','vetting','labs','staffing','work','quality','pay','standing',
                                  'record','ledger','delivery','comms','content','support','ops','platform'] loop
    execute format('grant execute on function standing.record_decision(jsonb) to %I', 'writer_' || v_schema);
    execute format('grant execute on function standing.attach_evidence(jsonb) to %I', 'writer_' || v_schema);
  end loop;
end
$kernel_grants$;
grant execute on function standing.seal_chain_day(date, int) to writer_standing;
grant execute on function standing.verify_chain_day(date) to writer_standing, app_system, authenticated;
grant execute on function standing.compute_chain_day_seal(date) to writer_standing, app_system;
