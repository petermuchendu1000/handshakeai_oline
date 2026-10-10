-- module: standing
-- class: expand
-- forward-fix: helpers are replaced with `create or replace` in a later standing migration.
--
-- Module 18 build, part 2: the narrow write and read helpers 18's own commands and queries need over the kernel-owned
-- companion texts and citations (18 §2.2 decision_record_texts, evidence_citations; 37 §3 "add a narrow security
-- definer helper instead of widening a table").
--   * standing.store_text: writer_standing stores one erasable companion text (appeal statements and responses,
--     messages, decision reasoning working copies on publish, feedback comments) and gets its salted hash. Kinds that
--     only the kernel writes (dr_reasoning, practitioner_snapshot, reason_*) are refused.
--   * standing.cite_evidence: writer_standing binds an evidence item to an appeal attachment, appeal message or
--     decision finding (hidden citations carry a redaction reason, STD-13).
--   * standing.practitioner_texts: the texts a practitioner may read about themselves (E-41, E-42, E-43), never staff
--     notes, internal messages or DR reasoning other than the published decision's (STD-8, STD-12).

create function standing.store_text(p_kind text, p_body text, p_locale text, p_subject_practitioner_id uuid)
returns char(64)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.calling_role() <> 'writer_standing' then
    perform standing.fail('STANDING.FORBIDDEN', 'only Standing stores case texts');
  end if;
  if p_kind not in ('appeal_statement','appeal_response','late_reason','message_body','finding_reasoning','next_steps',
                    'redaction_note','feedback_comment','evidence_description') then
    perform standing.fail('STANDING.TEXT_KIND_NOT_ALLOWED', p_kind);
  end if;
  if p_body is null or pg_catalog.btrim(p_body) = '' then
    perform standing.fail('STANDING.TEXT_REQUIRED', p_kind);
  end if;
  return standing.put_text(p_kind, p_body, p_locale, p_subject_practitioner_id, app.uid());
end;
$$;
comment on function standing.store_text(text, text, text, uuid) is 'Stores one Standing case text (salted hash, erasable) for writer_standing; kernel-only kinds refused.';

create function standing.cite_evidence(p_cited_by_type text, p_cited_by_id uuid, p_evidence_item_id uuid, p_position int,
                                       p_visible boolean, p_redaction_reason_code text, p_redaction_note text, p_locale text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_note char(64);
  v_prc uuid;
begin
  if app.calling_role() <> 'writer_standing' then
    perform standing.fail('STANDING.FORBIDDEN', 'only Standing cites evidence on its own case objects');
  end if;
  if p_cited_by_type not in ('appeal_attachment','appeal_message','appeal_decision_finding') then
    perform standing.fail('STANDING.EVIDENCE_INVALID', p_cited_by_type);
  end if;
  select e.subject_practitioner_id into v_prc from standing.evidence_items e where e.id = p_evidence_item_id;
  if not found then
    perform standing.fail('STANDING.EVIDENCE_NOT_FOUND', p_evidence_item_id::text);
  end if;
  if not coalesce(p_visible, true) and nullif(p_redaction_reason_code, '') is null then
    perform standing.fail('STANDING.REDACTION_REASON_REQUIRED', p_evidence_item_id::text);
  end if;
  if nullif(pg_catalog.btrim(p_redaction_note), '') is not null then
    v_note := standing.put_text('redaction_note', p_redaction_note, p_locale, v_prc, app.uid());
  end if;
  insert into standing.evidence_citations (cited_by_type, cited_by_id, evidence_item_id, position, is_practitioner_visible,
                                           redaction_reason_code, redaction_note_sha256, recorded_by)
  values (p_cited_by_type, p_cited_by_id, p_evidence_item_id, greatest(coalesce(p_position, 1), 1), coalesce(p_visible, true),
          nullif(p_redaction_reason_code, ''), v_note, app.uid())
  on conflict (cited_by_type, cited_by_id, evidence_item_id) do nothing
  returning id into v_id;
  return v_id;
end;
$$;
comment on function standing.cite_evidence(text, uuid, uuid, int, boolean, text, text, text) is 'Cites an evidence item on a Standing case object (appeal attachment, message, finding) for writer_standing.';

create function standing.practitioner_texts(p_hashes text[])
returns table (text_sha256 text, kind text, body text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.text_sha256::text, t.kind, t.body
    from standing.decision_record_texts t
   where t.text_sha256 = any (p_hashes)
     and (select app.practitioner_id()) is not null
     and t.subject_practitioner_id = (select app.practitioner_id())
     and (
          t.kind in ('practitioner_snapshot','reason_sentence','reason_method','resolution_hint','appeal_statement',
                     'appeal_response','late_reason','finding_reasoning','next_steps','feedback_comment','evidence_description')
       or (t.kind = 'message_body' and exists (
             select 1 from standing.appeal_messages m
              where m.body_sha256 = t.text_sha256 and m.visibility = 'practitioner_visible'))
       or (t.kind = 'dr_reasoning' and exists (
             select 1 from standing.appeal_decisions d join standing.appeals a on a.id = d.appeal_id
              where d.reasoning_sha256 = t.text_sha256 and d.status = 'published'
                and a.practitioner_id = (select app.practitioner_id())))
     )
$$;
comment on function standing.practitioner_texts(text[]) is 'Texts a practitioner may read about themselves (E-41, E-42, E-43); never staff notes, internal messages or unpublished reasoning.';

select platform.apply_schema_ownership('standing');

revoke all on function standing.store_text(text, text, text, uuid) from public;
revoke all on function standing.cite_evidence(text, uuid, uuid, int, boolean, text, text, text) from public;
revoke all on function standing.practitioner_texts(text[]) from public;
grant execute on function standing.store_text(text, text, text, uuid) to writer_standing;
grant execute on function standing.cite_evidence(text, uuid, uuid, int, boolean, text, text, text) to writer_standing;
grant execute on function standing.practitioner_texts(text[]) to authenticated;

-- standing.verify_notice_snapshot (18 §4.2 step 5, §7): does the body 22 sent equal the practitioner snapshot the DR
-- recorded? The snapshot hash is salted, so the comparison happens here, next to the salt; the body is not returned.
create function standing.snapshot_matches(p_decision_record_id uuid, p_sent_body text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select t.text_sha256 = pg_catalog.encode(pg_catalog.sha256(t.salt || pg_catalog.convert_to(coalesce(p_sent_body, ''), 'UTF8')), 'hex')
    from standing.decision_records r
    join standing.decision_record_texts t on t.text_sha256 = r.snapshot_sha256
   where r.id = p_decision_record_id
$$;
comment on function standing.snapshot_matches(uuid, text) is 'True when a sent body equals the DR''s practitioner snapshot; null when the DR has no snapshot or its text was erased.';
select platform.apply_schema_ownership('standing');
revoke all on function standing.snapshot_matches(uuid, text) from public;
grant execute on function standing.snapshot_matches(uuid, text) to app_system;
