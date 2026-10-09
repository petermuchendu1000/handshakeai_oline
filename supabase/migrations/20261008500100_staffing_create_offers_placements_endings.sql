-- module: staffing
-- class: expand
-- forward-fix: ledgers are never edited by a migration; a faulty guard is replaced by a later expand migration with a new trigger function, and a wrong row is corrected by a new revision, amendment or rate-change row written by a command.
--
-- Module 14, part 2 of 4: offers, terms revisions, document signatures (and their erasable texts, R-126),
-- placements with Rate Lock, rate changes, onboarding steps, ending-notice batches, ending notices and
-- amendments, referral codes and referrals (v1). Final shape per 14 §2.2, §3.9–§3.15, §6.2 with `35` R-060,
-- R-094, R-098, R-102, R-103, R-105, R-126, R-129, R-161 and integration round 2 (prefixes `dsg`, `rfr`).
--
-- SQL-level guarantees (14 §1.3, §10.1):
--   X1 / I-1 / C3  placements.locked_rate_minor never decreases: trigger placements__rate_never_decreases,
--                  no UPDATE grant on the column for any request or writer role, and the only path up is the
--                  security definer staffing.raise_placement_rate(), which writes the rate-change row in the
--                  same call. Currency, unit and notice days never worsen (placements__terms_immutable).
--   I-8 / C3       offer revisions never lower the rate, notice days or wind-down example, never change
--                  currency or unit, never drop a document or its plain summary (offer_revisions__never_worse);
--                  terms_sha256 is the RFC 8785 hash of the terms (standing.jcs), so signatures bind real text.
--   I-10 / C3      a revision paying less than the compared placement carries pays_less and its comparison.
--   I-9 / C13, C9  every revision's terms carry a sector label and a monitoring policy; proctoring needs a
--                  disclosure reference.
--   I-17 / C19     a practitioner signature binds the document hash listed in the accepted revision and that
--                  revision's terms hash (document_signatures__binds_document); STAFFING.DOCUMENT_CHANGED else.
--   I-2 / X8 / C2  shortfall > 0 needs wind-down > 0 and the calculation hash; issued notices need a DR.
--   I-11           amendments only extend the end date and never lower the amount; the notice follows them.
--   I-16 / C4      ENG-END/quality notices carry evidence and, once issued, an account review.
--   I-12           one live notice per placement, one placement per offer, one open offer per practitioner
--                  per engagement (partial unique indexes).
--   C7             a referral link into a panel needs an open intake.

-- ---------------------------------------------------------------------------------------------------------
-- staffing.offers
-- ---------------------------------------------------------------------------------------------------------
create table staffing.offers (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  lab_org_id uuid not null,
  engagement_id uuid not null,
  project_id uuid not null,
  practitioner_id uuid not null,
  match_candidate_id uuid,
  manual_reason_code text,
  status text not null default 'draft',
  current_revision_no int not null default 1,
  accepted_revision_no int,
  expires_at timestamptz,
  sent_at timestamptz,
  sent_by uuid,
  accepted_at timestamptz,
  declined_at timestamptz,
  decline_reason_codes text[] not null default '{}',
  withdrawn_reason_code text,
  below_private_minimum boolean not null default false,
  below_minimum_override_reason_sha256 char(64),
  place_reserved boolean not null default false,
  question_ticket_id uuid,
  monitoring_policy_ack_version_ref text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_offers primary key (id),
  constraint uq_offers__ref unique (ref),
  constraint uq_offers__tenant_id unique (lab_org_id, id),
  constraint fk_offers__match_candidate_id foreign key (lab_org_id, match_candidate_id) references staffing.match_candidates (lab_org_id, id),
  constraint ck_offers__ref check (ref ~ '^OF-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_offers__manual_reason_code check (manual_reason_code in ('MATCH-SKIP/practitioner_asked_to_pause',
    'MATCH-SKIP/start_date_conflict_confirmed','MATCH-SKIP/composition_target','MATCH-SKIP/language_variant_needed',
    'MATCH-SKIP/other_with_note')),
  constraint ck_offers__manual check (match_candidate_id is not null or manual_reason_code is not null),
  constraint ck_offers__status check (status in ('draft','sent','accepted','declined','expired','withdrawn')),
  constraint ck_offers__current_revision_no check (current_revision_no >= 1),
  constraint ck_offers__accepted_revision_no check (accepted_revision_no is null or accepted_revision_no = current_revision_no),
  constraint ck_offers__sent check (status = 'draft' or (sent_at is not null and sent_by is not null)),
  constraint ck_offers__expires check (status not in ('sent','accepted') or expires_at is not null),
  constraint ck_offers__accepted check (status <> 'accepted'
    or (accepted_at is not null and accepted_revision_no is not null and monitoring_policy_ack_version_ref is not null)),
  constraint ck_offers__declined check (status <> 'declined' or declined_at is not null),
  constraint ck_offers__decline_reason_codes check (decline_reason_codes <@ array['rate','hours','timing','content','other']::text[]),
  constraint ck_offers__withdrawn_reason_code check (withdrawn_reason_code in ('engagement_closed','places_filled_by_error',
                                                                            'terms_correction','practitioner_ineligible')),
  constraint ck_offers__withdrawn check ((status = 'withdrawn') = (withdrawn_reason_code is not null)),
  constraint ck_offers__below_minimum check (not below_private_minimum or below_minimum_override_reason_sha256 is not null),
  constraint ck_offers__override_sha256 check (below_minimum_override_reason_sha256 is null or below_minimum_override_reason_sha256 ~ '^[0-9a-f]{64}$'),
  -- I-7 support: a place is reserved only while the offer is sent or accepted without a placement.
  constraint ck_offers__place_reserved check (not place_reserved or status in ('sent','accepted')),
  constraint ck_offers__monitoring_ack check (monitoring_policy_ack_version_ref is null or char_length(monitoring_policy_ack_version_ref) between 1 and 100)
);
create unique index uq_offers__open_per_practitioner_engagement on staffing.offers (practitioner_id, engagement_id)
  where status in ('draft','sent','accepted');
create index ix_offers__practitioner_status on staffing.offers (practitioner_id, status);
create index ix_offers__expires on staffing.offers (expires_at) where status in ('sent','accepted');
create index ix_offers__engagement_status on staffing.offers (engagement_id, status);
comment on table staffing.offers is 'A proposal to one practitioner to join one engagement (14 §2.2); terms live in offer_revisions. class:mutable; scope:owner + staff (no lab policy, C20); retention:placement_record';
create trigger offers__set_audit_columns before insert or update on staffing.offers
  for each row execute function platform.set_audit_columns();

alter table staffing.match_candidates
  add constraint fk_match_candidates__offer_id foreign key (lab_org_id, offer_id) references staffing.offers (lab_org_id, id);

-- §3.9 transitions; identity columns never change; the revision number only moves forward and freezes at
-- acceptance (acceptance binds the current revision, I-8).
create function staffing.offers_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.ref, new.lab_org_id, new.engagement_id, new.project_id, new.practitioner_id)
     is distinct from (old.ref, old.lab_org_id, old.engagement_id, old.project_id, old.practitioner_id) then
    raise exception 'STAFFING.OFFER_IMMUTABLE: offer identity never changes' using errcode = 'restrict_violation';
  end if;
  if new.current_revision_no < old.current_revision_no then
    raise exception 'STAFFING.REVISION_WORSENS_TERMS: the revision number never goes back' using errcode = 'restrict_violation';
  end if;
  if old.status <> 'draft' and old.status <> 'sent' and new.current_revision_no <> old.current_revision_no then
    raise exception 'STAFFING.OFFER_CLOSED: a % offer is not revised', old.status using errcode = 'P0001';
  end if;
  if old.accepted_revision_no is not null and new.accepted_revision_no is distinct from old.accepted_revision_no then
    raise exception 'STAFFING.OFFER_IMMUTABLE: the accepted revision never changes' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in
     (('draft','sent'), ('draft','withdrawn'), ('sent','accepted'), ('sent','declined'), ('sent','expired'),
      ('sent','withdrawn'), ('accepted','expired'), ('accepted','withdrawn')) then
    raise exception 'STAFFING.INVALID_TRANSITION: offer % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status = 'accepted' and new.status = 'withdrawn' and new.withdrawn_reason_code <> 'engagement_closed' then
    raise exception 'STAFFING.OFFER_CLOSED: an accepted offer is withdrawn only when the engagement closed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger offers__guard before update on staffing.offers
  for each row execute function staffing.offers_guard();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.offer_revisions (append-only)
-- ---------------------------------------------------------------------------------------------------------
create table staffing.offer_revisions (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  offer_id uuid not null,
  revision_no int not null,
  terms jsonb not null,
  terms_schema_version int not null default 1,
  terms_sha256 char(64) not null,
  changed_fields text[] not null default '{}',
  change_reason_sha256 char(64),
  pays_less boolean not null,
  pays_less_compared_placement_id uuid,
  pays_less_compared_rate_minor bigint,
  wind_down_example_minor bigint not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_offer_revisions primary key (id),
  constraint uq_offer_revisions__tenant_id unique (lab_org_id, id),
  constraint fk_offer_revisions__offer_id foreign key (lab_org_id, offer_id) references staffing.offers (lab_org_id, id),
  constraint uq_offer_revisions__offer_revision unique (offer_id, revision_no),
  constraint ck_offer_revisions__revision_no check (revision_no >= 1),
  constraint ck_offer_revisions__terms_schema_version check (terms_schema_version >= 1),
  constraint ck_offer_revisions__terms_sha256 check (terms_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_offer_revisions__change_reason check ((revision_no = 1) = (change_reason_sha256 is null)),
  constraint ck_offer_revisions__change_reason_sha256 check (change_reason_sha256 is null or change_reason_sha256 ~ '^[0-9a-f]{64}$'),
  -- OfferTerms v1 (14 §4.7): the facts the database relies on.
  constraint ck_offer_revisions__terms_object check (jsonb_typeof(terms) = 'object'),
  constraint ck_offer_revisions__sector_label check (char_length(coalesce(terms #>> '{engagement,sectorLabel}', '')) >= 1),
  constraint ck_offer_revisions__rate check ((terms #>> '{rate,amountMinor}') ~ '^[0-9]{1,18}$'
    and (terms #>> '{rate,currency}') ~ '^[A-Z]{3}$'
    and (terms #>> '{rate,unit}') in ('hour','brief','item','review','module')
    and (terms #> '{rate,rateLock}') = 'true'::jsonb),
  constraint ck_offer_revisions__notice_days check (jsonb_typeof(terms #> '{ending,noticeDays}') = 'number'
                                                    and (terms #>> '{ending,noticeDays}')::numeric >= 0),
  constraint ck_offer_revisions__monitoring check ((terms #>> '{monitoring,policy}') in ('output_only_work_log','client_proctoring')
    and ((terms #>> '{monitoring,policy}') <> 'client_proctoring'
         or char_length(coalesce(terms #>> '{monitoring,proctoringDisclosureRef}', '')) >= 1)),
  constraint ck_offer_revisions__documents check (jsonb_typeof(terms -> 'documents') = 'array' and jsonb_array_length(terms -> 'documents') >= 1),
  constraint ck_offer_revisions__wind_down_example check (wind_down_example_minor >= 0),
  constraint ck_offer_revisions__pays_less check (not pays_less
    or (pays_less_compared_placement_id is not null and pays_less_compared_rate_minor is not null)),
  constraint ck_offer_revisions__compared_rate check (pays_less_compared_rate_minor is null or pays_less_compared_rate_minor >= 0)
);
create index ix_offer_revisions__offer on staffing.offer_revisions (offer_id, revision_no desc);
comment on table staffing.offer_revisions is 'Immutable terms snapshots of an offer (14 §2.2). class:append_only; scope:as offers; retention:placement_record';
create trigger offer_revisions__append_only before update or delete on staffing.offer_revisions
  for each row execute function platform.forbid_mutation();
create trigger offer_revisions__no_truncate before truncate on staffing.offer_revisions
  for each statement execute function platform.forbid_mutation();

-- I-8, I-10 (C3) and the canonical terms hash. Revision 1 is the draft composed with the offer; later
-- revisions only while the offer is sent, each exactly one above the last, never worse on any term.
create function staffing.offer_revisions_never_worse()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_offer staffing.offers;
  v_prev staffing.offer_revisions;
  v_rate bigint := (new.terms #>> '{rate,amountMinor}')::bigint;
  v_prev_rate bigint;
  v_missing text;
begin
  if new.terms_sha256 <> standing.sha256_hex(standing.jcs(new.terms)) then
    raise exception 'STAFFING.TERMS_HASH_MISMATCH: terms_sha256 is not the RFC 8785 hash of the terms' using errcode = 'P0001';
  end if;
  -- I-10: an offer below the compared placement's rate always says so.
  if new.pays_less_compared_rate_minor is not null and v_rate < new.pays_less_compared_rate_minor and not new.pays_less then
    raise exception 'STAFFING.PAYS_LESS_LABEL_REQUIRED: % is below the compared rate %', v_rate, new.pays_less_compared_rate_minor
      using errcode = 'P0001';
  end if;
  select * into v_offer from staffing.offers o where o.id = new.offer_id for update;
  if new.revision_no = 1 then
    if v_offer.status <> 'draft' then
      raise exception 'STAFFING.OFFER_CLOSED: revision 1 is composed with the draft offer' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if v_offer.status <> 'sent' then
    raise exception 'STAFFING.OFFER_CLOSED: a % offer is not revised', v_offer.status using errcode = 'P0001';
  end if;
  select * into v_prev from staffing.offer_revisions r where r.offer_id = new.offer_id order by r.revision_no desc limit 1;
  if v_prev.id is null or new.revision_no <> v_prev.revision_no + 1 then
    raise exception 'STAFFING.REVISION_OUT_OF_ORDER: revision % does not follow %', new.revision_no, v_prev.revision_no using errcode = 'P0001';
  end if;
  v_prev_rate := (v_prev.terms #>> '{rate,amountMinor}')::bigint;
  if v_rate < v_prev_rate
     or (new.terms #>> '{rate,currency}') <> (v_prev.terms #>> '{rate,currency}')
     or (new.terms #>> '{rate,unit}') <> (v_prev.terms #>> '{rate,unit}') then
    raise exception 'STAFFING.REVISION_WORSENS_TERMS: rate % %/% after % %/%', v_rate, new.terms #>> '{rate,currency}',
      new.terms #>> '{rate,unit}', v_prev_rate, v_prev.terms #>> '{rate,currency}', v_prev.terms #>> '{rate,unit}' using errcode = 'P0001';
  end if;
  if (new.terms #>> '{ending,noticeDays}')::numeric < (v_prev.terms #>> '{ending,noticeDays}')::numeric then
    raise exception 'STAFFING.REVISION_WORSENS_TERMS: notice days lowered' using errcode = 'P0001';
  end if;
  if new.wind_down_example_minor < v_prev.wind_down_example_minor then
    raise exception 'STAFFING.REVISION_WORSENS_TERMS: wind-down example lowered' using errcode = 'P0001';
  end if;
  select string_agg(d ->> 'kind', ',') into v_missing
    from jsonb_array_elements(v_prev.terms -> 'documents') d
   where not exists (select 1 from jsonb_array_elements(new.terms -> 'documents') n
                      where n ->> 'kind' = d ->> 'kind'
                        and (d ->> 'summaryVersionRef' is null or n ->> 'summaryVersionRef' is not null));
  if v_missing is not null then
    raise exception 'STAFFING.REVISION_WORSENS_TERMS: document or plain summary removed: %', v_missing using errcode = 'P0001';
  end if;
  -- A "pays less" label may be dropped only when the new rate is no longer below the earlier comparison.
  if v_prev.pays_less and not new.pays_less and v_rate < v_prev.pays_less_compared_rate_minor then
    raise exception 'STAFFING.PAYS_LESS_LABEL_REQUIRED: the pays-less label cannot be cleared' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger offer_revisions__never_worse before insert on staffing.offer_revisions
  for each row execute function staffing.offer_revisions_never_worse();

-- The offer's current revision follows its newest revision (acceptance binds it).
create function staffing.offer_revisions_advance_offer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update staffing.offers o set current_revision_no = new.revision_no
   where o.id = new.offer_id and o.current_revision_no <> new.revision_no;
  return null;
end;
$$;
create trigger offer_revisions__advance_offer after insert on staffing.offer_revisions
  for each row execute function staffing.offer_revisions_advance_offer();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.document_signature_texts (erasable companion, R-126) and staffing.document_signatures
-- ---------------------------------------------------------------------------------------------------------
create table staffing.document_signature_texts (
  id uuid not null default app.uuid_v7(),
  sha256 char(64) not null,
  salt bytea not null,
  lab_org_id uuid not null,
  kind text not null,
  body text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_document_signature_texts primary key (id),
  constraint uq_document_signature_texts__sha256 unique (sha256),
  constraint ck_document_signature_texts__sha256 check (sha256 ~ '^[0-9a-f]{64}$'),
  -- Salted like standing.decision_record_texts, so an erased name cannot be recovered from the kept hash.
  constraint ck_document_signature_texts__salt check (octet_length(salt) = 16),
  constraint ck_document_signature_texts__hash check (sha256 = encode(sha256(salt || convert_to(body, 'UTF8')), 'hex')),
  constraint ck_document_signature_texts__kind check (kind in ('typed_name','profile_confirmation')),
  constraint ck_document_signature_texts__body check (char_length(body) between 1 and 2000)
);
comment on table staffing.document_signature_texts is 'Signer-entered text keyed by salted hash (14 §2.2, 35 R-126, 00 §8.4). class:append_only_erasable (update forbidden; whole-row delete by app_retention with a receipt); scope:owner + staff; retention:placement_record';
create trigger document_signature_texts__append_only before update or delete on staffing.document_signature_texts
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger document_signature_texts__no_truncate before truncate on staffing.document_signature_texts
  for each statement execute function platform.forbid_mutation();

create table staffing.document_signatures (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  offer_id uuid not null,
  placement_id uuid,
  document_kind text not null,
  document_version_ref text not null,
  document_sha256 char(64) not null,
  summary_version_ref text,
  offer_terms_sha256 char(64) not null,
  signer_kind text not null,
  signer_user_id uuid not null,
  typed_name_sha256 char(64) not null,
  profile_confirmation_sha256 char(64),
  signed_at timestamptz not null,
  ip_region text,
  decision_record_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_document_signatures primary key (id),
  constraint uq_document_signatures__tenant_id unique (lab_org_id, id),
  constraint fk_document_signatures__offer_id foreign key (lab_org_id, offer_id) references staffing.offers (lab_org_id, id),
  constraint uq_document_signatures__offer_doc_signer unique (offer_id, document_kind, signer_kind, document_sha256),
  constraint ck_document_signatures__document_kind check (document_kind in ('engagement_terms','confidentiality','client_terms','ip_assignment')),
  constraint ck_document_signatures__document_version_ref check (char_length(document_version_ref) between 1 and 200),
  constraint ck_document_signatures__hashes check (document_sha256 ~ '^[0-9a-f]{64}$' and offer_terms_sha256 ~ '^[0-9a-f]{64}$'
    and typed_name_sha256 ~ '^[0-9a-f]{64}$' and (profile_confirmation_sha256 is null or profile_confirmation_sha256 ~ '^[0-9a-f]{64}$')),
  constraint ck_document_signatures__signer_kind check (signer_kind in ('practitioner','company')),
  -- Region only, never the IP (14 §2.2).
  constraint ck_document_signatures__ip_region check (ip_region is null or ip_region ~ '^[A-Za-z]{2}(-[A-Za-z0-9]{1,8})?$')
);
create index ix_document_signatures__offer on staffing.document_signatures (offer_id);
comment on table staffing.document_signatures is 'Typed signatures over the exact document hash (14 §2.2, E-18, C19). class:append_only; scope:owner + staff, tenant only as a signed flag through queries; retention:placement_record';
create trigger document_signatures__append_only before update or delete on staffing.document_signatures
  for each row execute function platform.forbid_mutation();
create trigger document_signatures__no_truncate before truncate on staffing.document_signatures
  for each statement execute function platform.forbid_mutation();

-- I-17 (C19): a signature names a document version listed, with that exact hash, in a revision of this
-- offer whose terms hash it carries; a first signature binds the accepted revision of an accepted offer;
-- a countersignature needs the practitioner's signature over the same hash; texts exist when signed.
create function staffing.document_signatures_binds_document()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_offer staffing.offers;
  v_rev staffing.offer_revisions;
begin
  select * into v_offer from staffing.offers o where o.id = new.offer_id;
  select * into v_rev from staffing.offer_revisions r
   where r.offer_id = new.offer_id and r.terms_sha256 = new.offer_terms_sha256
   order by r.revision_no desc limit 1;
  if v_rev.id is null then
    raise exception 'STAFFING.DOCUMENT_CHANGED: the terms hash is not a revision of this offer' using errcode = 'P0001';
  end if;
  if new.signer_kind = 'practitioner' and new.placement_id is null then
    if v_offer.status <> 'accepted' or v_rev.revision_no <> v_offer.accepted_revision_no then
      raise exception 'STAFFING.OFFER_CLOSED: documents are signed for the accepted revision of an accepted offer' using errcode = 'P0001';
    end if;
  end if;
  if not exists (select 1 from jsonb_array_elements(v_rev.terms -> 'documents') d
                  where d ->> 'kind' = new.document_kind
                    and d ->> 'sha256' = new.document_sha256
                    and d ->> 'versionRef' = new.document_version_ref
                    and (d ->> 'summaryVersionRef') is not distinct from new.summary_version_ref) then
    raise exception 'STAFFING.DOCUMENT_CHANGED: % hash differs from the accepted terms', new.document_kind using errcode = 'P0001';
  end if;
  if new.signer_kind = 'company' and not exists (
       select 1 from staffing.document_signatures s
        where s.offer_id = new.offer_id and s.document_kind = new.document_kind
          and s.document_sha256 = new.document_sha256 and s.signer_kind = 'practitioner') then
    raise exception 'STAFFING.COUNTERSIGN_BEFORE_SIGNATURE: the practitioner has not signed this document' using errcode = 'P0001';
  end if;
  if not exists (select 1 from staffing.document_signature_texts t
                  where t.sha256 = new.typed_name_sha256 and t.kind = 'typed_name' and t.lab_org_id = new.lab_org_id)
     or (new.profile_confirmation_sha256 is not null and not exists (
           select 1 from staffing.document_signature_texts t
            where t.sha256 = new.profile_confirmation_sha256 and t.kind = 'profile_confirmation')) then
    raise exception 'STAFFING.SIGNATURE_TEXT_MISSING: the signed text is stored before the signature' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger document_signatures__binds_document before insert on staffing.document_signatures
  for each row execute function staffing.document_signatures_binds_document();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.placements (Rate Lock)
-- ---------------------------------------------------------------------------------------------------------
create table staffing.placements (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  offer_id uuid not null,
  accepted_revision_id uuid not null,
  practitioner_id uuid not null,
  engagement_id uuid not null,
  project_id uuid not null,
  field_id uuid not null,
  status text not null default 'onboarding',
  locked_rate_minor bigint not null,
  rate_unit text not null,
  currency char(3) not null,
  rate_card_id uuid not null,
  rate_method_version_id uuid not null,
  expected_weekly_seconds int not null,
  max_weekly_seconds int not null,
  notice_days int not null,
  time_zone text not null,
  start_on date not null,
  planned_end_on date,
  ready_at timestamptz,
  ended_on date,
  end_kind text,
  active_ending_notice_id uuid,
  protected boolean not null default false,
  locked_at timestamptz not null,
  lock_decision_record_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_placements primary key (id),
  constraint uq_placements__tenant_id unique (lab_org_id, id),
  constraint uq_placements__offer_id unique (offer_id),
  constraint fk_placements__offer_id foreign key (lab_org_id, offer_id) references staffing.offers (lab_org_id, id),
  constraint fk_placements__accepted_revision_id foreign key (lab_org_id, accepted_revision_id) references staffing.offer_revisions (lab_org_id, id),
  constraint ck_placements__status check (status in ('onboarding','active','ending','ended')),
  constraint ck_placements__locked_rate_minor check (locked_rate_minor > 0),
  constraint ck_placements__rate_unit check (rate_unit in ('hour','brief','item','review','module')),
  constraint ck_placements__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_placements__hours check (expected_weekly_seconds > 0 and max_weekly_seconds >= expected_weekly_seconds),
  constraint ck_placements__notice_days check (notice_days >= 0),
  constraint ck_placements__time_zone check (char_length(time_zone) between 1 and 64),
  constraint ck_placements__planned_end check (planned_end_on is null or planned_end_on >= start_on),
  constraint ck_placements__end_kind check (end_kind in ('planned_end','early_end','immediate_stop','practitioner_request','cancel_before_start')),
  constraint ck_placements__ended check ((status = 'ended') = (ended_on is not null and end_kind is not null)),
  constraint ck_placements__active check (status <> 'active' or ready_at is not null)
);
create index ix_placements__practitioner_status on staffing.placements (practitioner_id, status);
create index ix_placements__engagement_status on staffing.placements (engagement_id, status);
create index ix_placements__end on staffing.placements (planned_end_on) where status in ('onboarding','active');
comment on table staffing.placements is 'Accepted participation on locked terms, Rate Lock (14 §2.2, C3). class:mutable with append-only rate history; scope:owner + staff (labs read suppressed counts only, X10); retention:placement_record';
create trigger placements__set_audit_columns before insert or update on staffing.placements
  for each row execute function platform.set_audit_columns();

-- X1 (C3), 14 §6.2 sketch: the locked rate only goes up; currency and unit never change; notice days never fall.
create function staffing.placements_rate_never_decreases()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.locked_rate_minor < old.locked_rate_minor then
    raise exception 'STAFFING.RATE_DECREASE_FORBIDDEN: % < %', new.locked_rate_minor, old.locked_rate_minor using errcode = 'P0001';
  end if;
  if new.currency <> old.currency or new.rate_unit <> old.rate_unit or new.notice_days < old.notice_days then
    raise exception 'STAFFING.LOCKED_TERMS_IMMUTABLE: currency, unit and notice days never worsen' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger placements__rate_never_decreases before update on staffing.placements
  for each row execute function staffing.placements_rate_never_decreases();

-- Locked terms and identity never change; start_on moves only later and only before `active`; a planned end
-- moves only later (an earlier end is an ending notice); §3.10 transitions.
create function staffing.placements_terms_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.lab_org_id, new.offer_id, new.accepted_revision_id, new.practitioner_id, new.engagement_id, new.project_id,
      new.field_id, new.rate_card_id, new.rate_method_version_id, new.time_zone, new.protected, new.locked_at,
      new.lock_decision_record_id)
     is distinct from
     (old.lab_org_id, old.offer_id, old.accepted_revision_id, old.practitioner_id, old.engagement_id, old.project_id,
      old.field_id, old.rate_card_id, old.rate_method_version_id, old.time_zone, old.protected, old.locked_at,
      old.lock_decision_record_id) then
    raise exception 'STAFFING.LOCKED_TERMS_IMMUTABLE: placement identity and locked terms never change' using errcode = 'restrict_violation';
  end if;
  if new.start_on <> old.start_on and (old.status <> 'onboarding' or new.start_on < old.start_on) then
    raise exception 'STAFFING.LOCKED_TERMS_IMMUTABLE: start moves only later and only before active' using errcode = 'P0001';
  end if;
  if new.planned_end_on is distinct from old.planned_end_on
     and (old.planned_end_on is null or (new.planned_end_on is not null and new.planned_end_on < old.planned_end_on)) then
    raise exception 'STAFFING.END_DATE_EARLIER: a planned end moves only later' using errcode = 'P0001';
  end if;
  if new.status <> old.status and (old.status, new.status) not in
     (('onboarding','active'), ('onboarding','ending'), ('active','ending'), ('ending','active'), ('ending','ended')) then
    raise exception 'STAFFING.INVALID_TRANSITION: placement % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status = 'ended' then
    raise exception 'STAFFING.PLACEMENT_ENDED: an ended placement never changes' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger placements__terms_immutable before update on staffing.placements
  for each row execute function staffing.placements_terms_immutable();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.placement_rate_changes (append-only)
-- ---------------------------------------------------------------------------------------------------------
create table staffing.placement_rate_changes (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  placement_id uuid not null,
  change_kind text not null,
  old_rate_minor bigint,
  new_rate_minor bigint,
  old_expected_weekly_seconds int,
  new_expected_weekly_seconds int,
  effective_on date not null,
  source text not null,
  ending_notice_id uuid,
  decision_record_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_placement_rate_changes primary key (id),
  constraint uq_placement_rate_changes__tenant_id unique (lab_org_id, id),
  constraint fk_placement_rate_changes__placement_id foreign key (lab_org_id, placement_id) references staffing.placements (lab_org_id, id),
  constraint ck_placement_rate_changes__change_kind check (change_kind in ('rate_raise','hours_reduction')),
  constraint ck_placement_rate_changes__rate_raise check (change_kind <> 'rate_raise'
    or (old_rate_minor is not null and new_rate_minor > old_rate_minor
        and old_expected_weekly_seconds is null and new_expected_weekly_seconds is null and source in ('engagement_rate_raised','individual_raise'))),
  constraint ck_placement_rate_changes__hours_reduction check (change_kind <> 'hours_reduction'
    or (old_expected_weekly_seconds is not null and new_expected_weekly_seconds >= 0
        and new_expected_weekly_seconds < old_expected_weekly_seconds and ending_notice_id is not null
        and old_rate_minor is null and new_rate_minor is null and source = 'scope_cut')),
  constraint ck_placement_rate_changes__source check (source in ('engagement_rate_raised','individual_raise','scope_cut'))
);
create index ix_placement_rate_changes__placement on staffing.placement_rate_changes (placement_id, recorded_at);
comment on table staffing.placement_rate_changes is 'Every change to a placement''s locked rate (upward only) and hours (14 §2.2, LG-RATE-CHG). class:append_only; scope:owner + staff, tenant aggregated; retention:placement_record';
create trigger placement_rate_changes__append_only before update or delete on staffing.placement_rate_changes
  for each row execute function platform.forbid_mutation();
create trigger placement_rate_changes__no_truncate before truncate on staffing.placement_rate_changes
  for each statement execute function platform.forbid_mutation();

-- Rate rows are written only by raise_placement_rate (as the schema owner), with the rate they replace.
create function staffing.placement_rate_changes_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_rate bigint;
  v_hours int;
begin
  select p.locked_rate_minor, p.expected_weekly_seconds into v_rate, v_hours
    from staffing.placements p where p.id = new.placement_id;
  if new.change_kind = 'rate_raise' then
    if current_user <> 'staffing_owner' then
      raise exception 'STAFFING.RATE_CHANGE_PATH: rate raises are written only by staffing.raise_placement_rate' using errcode = 'insufficient_privilege';
    end if;
    if new.old_rate_minor <> v_rate then
      raise exception 'STAFFING.RATE_CHANGE_PATH: old rate % is not the locked rate %', new.old_rate_minor, v_rate using errcode = 'P0001';
    end if;
  elsif new.old_expected_weekly_seconds <> v_hours then
    raise exception 'STAFFING.HOURS_CHANGE_PATH: old hours % are not the placement''s %', new.old_expected_weekly_seconds, v_hours using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger placement_rate_changes__guard before insert on staffing.placement_rate_changes
  for each row execute function staffing.placement_rate_changes_guard();

-- RaisePlacementRate (14 §4.9, §6.2): the one path up for a locked rate. Writes the rate-change row and the
-- new rate in one call; equal or lower rates fail with STAFFING.RATE_DECREASE_FORBIDDEN.
create function staffing.raise_placement_rate(p_placement_id uuid, p_new_rate_minor bigint, p_effective_on date,
                                              p_decision_record_id uuid, p_source text default 'individual_raise')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_placement staffing.placements;
  v_id uuid;
begin
  if p_new_rate_minor is null or p_effective_on is null or p_decision_record_id is null then
    raise exception 'STAFFING.VALIDATION: rate, effective date and decision record are required' using errcode = 'P0001';
  end if;
  if p_source not in ('engagement_rate_raised','individual_raise') then
    raise exception 'STAFFING.VALIDATION: unknown rate raise source %', p_source using errcode = 'P0001';
  end if;
  select * into v_placement from staffing.placements p where p.id = p_placement_id for update;
  if v_placement.id is null then
    raise exception 'STAFFING.NOT_FOUND: placement %', p_placement_id using errcode = 'P0002';
  end if;
  if v_placement.status = 'ended' then
    raise exception 'STAFFING.PLACEMENT_ENDED: an ended placement keeps its rate' using errcode = 'P0001';
  end if;
  if p_new_rate_minor <= v_placement.locked_rate_minor then
    raise exception 'STAFFING.RATE_DECREASE_FORBIDDEN: % is not above the locked rate %', p_new_rate_minor, v_placement.locked_rate_minor
      using errcode = 'P0001';
  end if;
  insert into staffing.placement_rate_changes (lab_org_id, placement_id, change_kind, old_rate_minor, new_rate_minor,
                                               effective_on, source, decision_record_id)
  values (v_placement.lab_org_id, v_placement.id, 'rate_raise', v_placement.locked_rate_minor, p_new_rate_minor,
          p_effective_on, p_source, p_decision_record_id)
  returning id into v_id;
  update staffing.placements p set locked_rate_minor = p_new_rate_minor where p.id = v_placement.id;
  return v_id;
end;
$$;
comment on function staffing.raise_placement_rate(uuid, bigint, date, uuid, text) is 'RaisePlacementRate (14 §4.9, §6.2, C3): the only write path for placements.locked_rate_minor; upward only, with its rate-change row.';

-- ---------------------------------------------------------------------------------------------------------
-- staffing.placement_onboarding_steps
-- ---------------------------------------------------------------------------------------------------------
create table staffing.placement_onboarding_steps (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  placement_id uuid not null,
  kind text not null,
  step_group text not null,
  position smallint not null,
  status text not null,
  locked_reason_key text,
  is_paid boolean not null default false,
  estimate_min_seconds int,
  estimate_max_seconds int,
  subject_ref text,
  reused_from_on date,
  due_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_placement_onboarding_steps primary key (id),
  constraint uq_placement_onboarding_steps__tenant_id unique (lab_org_id, id),
  constraint fk_placement_onboarding_steps__placement_id foreign key (lab_org_id, placement_id) references staffing.placements (lab_org_id, id),
  constraint uq_placement_onboarding_steps__placement_position unique (placement_id, position),
  constraint uq_placement_onboarding_steps__placement_kind unique (placement_id, kind),
  constraint ck_placement_onboarding_steps__kind check (kind in ('documents','verification','client_checks','mfa','standards_training','calibration','pay_setup')),
  constraint ck_placement_onboarding_steps__step_group check (step_group in ('before_first_brief','before_first_payout')),
  constraint ck_placement_onboarding_steps__position check (position >= 1),
  constraint ck_placement_onboarding_steps__status check (status in ('locked','not_started','in_progress','done','reused','not_required')),
  constraint ck_placement_onboarding_steps__estimate check ((estimate_min_seconds is null and estimate_max_seconds is null)
    or (estimate_min_seconds > 0 and estimate_max_seconds >= estimate_min_seconds)),
  constraint ck_placement_onboarding_steps__done check (status <> 'done' or completed_at is not null),
  constraint ck_placement_onboarding_steps__reused check (status <> 'reused' or reused_from_on is not null),
  constraint ck_placement_onboarding_steps__locked check (status <> 'locked' or locked_reason_key is not null)
);
comment on table staffing.placement_onboarding_steps is 'The E-20 checklist of one placement (14 §2.2). class:mutable; scope:owner + staff, tenant stage counts only; retention:placement_record';
create trigger placement_onboarding_steps__set_audit_columns before insert or update on staffing.placement_onboarding_steps
  for each row execute function platform.set_audit_columns();

create function staffing.placement_onboarding_steps_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.placement_id, new.kind, new.lab_org_id) is distinct from (old.placement_id, old.kind, old.lab_org_id) then
    raise exception 'STAFFING.STEP_IMMUTABLE: a step never moves' using errcode = 'restrict_violation';
  end if;
  -- §3.11; `not_required -> not_started` is the client_checks step a later background check requires (14 §5.4).
  if new.status <> old.status and (old.status, new.status) not in
     (('locked','not_started'), ('locked','done'), ('not_started','in_progress'), ('not_started','done'),
      ('in_progress','done'), ('not_required','not_started')) then
    raise exception 'STAFFING.INVALID_TRANSITION: onboarding step % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger placement_onboarding_steps__guard before update on staffing.placement_onboarding_steps
  for each row execute function staffing.placement_onboarding_steps_guard();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.ending_notice_batches
-- ---------------------------------------------------------------------------------------------------------
create table staffing.ending_notice_batches (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  engagement_id uuid,
  scope text not null,
  cohort_criterion jsonb,
  reason_code text not null,
  reasoning_sha256 char(64) not null,
  proposed_end_on date not null,
  status text not null default 'draft',
  requires_second_approver boolean not null default false,
  total_wind_down_minor bigint not null default 0,
  currency char(3) not null,
  contact_staff_id uuid not null,
  prepared_by uuid not null,
  approved_by uuid,
  approval_dr_id uuid,
  template_version_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_ending_notice_batches primary key (id),
  constraint uq_ending_notice_batches__tenant_id unique (lab_org_id, id),
  constraint ck_ending_notice_batches__scope check (scope in ('project','cohort','named')),
  constraint ck_ending_notice_batches__cohort check ((scope = 'cohort') = (cohort_criterion is not null)
                                                      and (cohort_criterion is null or jsonb_typeof(cohort_criterion) = 'object')),
  constraint ck_ending_notice_batches__reason_code check (reason_code ~ '^ENG-END/[a-z_]+$'),
  constraint ck_ending_notice_batches__reasoning_sha256 check (reasoning_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_ending_notice_batches__status check (status in ('draft','pending_approval','approved','issuing','issued','partially_blocked','cancelled')),
  constraint ck_ending_notice_batches__total check (total_wind_down_minor >= 0),
  constraint ck_ending_notice_batches__currency check (currency ~ '^[A-Z]{3}$'),
  -- Two-person rule (Ops §0.5): the approver is never the preparer.
  constraint ck_ending_notice_batches__approver check (approved_by is distinct from prepared_by),
  -- Quality endings are individual only (14 §4.10 item 4) and always need a second approver.
  constraint ck_ending_notice_batches__quality check (reason_code <> 'ENG-END/quality' or (scope = 'named' and requires_second_approver)),
  constraint ck_ending_notice_batches__approved check (status not in ('approved','issuing','issued','partially_blocked')
    or (approval_dr_id is not null and (not requires_second_approver or approved_by is not null)))
);
comment on table staffing.ending_notice_batches is 'One A-10 operation: scope, reason, calculator snapshot, approvals (14 §2.2). class:mutable until approved, then status only; scope:staff, tenant counts; retention:placement_record';
create trigger ending_notice_batches__set_audit_columns before insert or update on staffing.ending_notice_batches
  for each row execute function platform.set_audit_columns();

create function staffing.ending_notice_batches_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status_only text[] := array['status','updated_at','updated_by','lock_version'];
begin
  if new.status <> old.status and (old.status, new.status) not in
     (('draft','pending_approval'), ('draft','approved'), ('draft','cancelled'), ('pending_approval','approved'),
      ('pending_approval','draft'), ('pending_approval','cancelled'), ('approved','issuing'), ('issuing','issued'),
      ('issuing','partially_blocked'), ('partially_blocked','issuing'), ('partially_blocked','issued')) then
    raise exception 'STAFFING.INVALID_TRANSITION: ending batch % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status in ('approved','issuing','issued','partially_blocked','cancelled')
     and (pg_catalog.to_jsonb(new) - v_status_only) is distinct from (pg_catalog.to_jsonb(old) - v_status_only) then
    raise exception 'STAFFING.BATCH_IMMUTABLE: an approved batch only moves status' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger ending_notice_batches__guard before update on staffing.ending_notice_batches
  for each row execute function staffing.ending_notice_batches_guard();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.ending_notices
-- ---------------------------------------------------------------------------------------------------------
create table staffing.ending_notices (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  lab_org_id uuid not null,
  batch_id uuid not null,
  placement_id uuid not null,
  practitioner_id uuid not null,
  kind text not null,
  reason_code text not null,
  status text not null default 'pending',
  blocked_error_code text,
  issued_at timestamptz,
  issued_on date,
  end_on date not null,
  notice_days_required int not null,
  notice_days_given int generated always as (end_on - issued_on) stored,
  shortfall_days int not null,
  lost_weekly_seconds int,
  expected_hours_basis text not null,
  expected_weekly_seconds_offer int not null,
  expected_weekly_seconds_trailing int,
  wind_down_minor bigint not null,
  currency char(3) not null,
  wind_down_calc_sha256 char(64),
  wind_down_rule_version text not null,
  evidence_ids uuid[] not null default '{}',
  account_review_id uuid,
  contact_staff_id uuid not null,
  practitioner_snapshot_sha256 char(64),
  acknowledged_at timestamptz,
  reminder_sent_at timestamptz,
  sla_clock_id uuid,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_ending_notices primary key (id),
  constraint uq_ending_notices__ref unique (ref),
  constraint uq_ending_notices__tenant_id unique (lab_org_id, id),
  constraint fk_ending_notices__batch_id foreign key (lab_org_id, batch_id) references staffing.ending_notice_batches (lab_org_id, id),
  constraint fk_ending_notices__placement_id foreign key (lab_org_id, placement_id) references staffing.placements (lab_org_id, id),
  constraint ck_ending_notices__ref check (ref ~ '^EN-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_ending_notices__kind check (kind in ('planned_end','early_end','immediate_stop','hours_reduction','practitioner_request','cancel_before_start')),
  constraint ck_ending_notices__reason_code check (reason_code ~ '^ENG-END/[a-z_]+$'),
  constraint ck_ending_notices__status check (status in ('pending','blocked','issued','effective','withdrawn')),
  constraint ck_ending_notices__blocked check ((status = 'blocked') = (blocked_error_code is not null)),
  constraint ck_ending_notices__issued check (status in ('pending','blocked') or (issued_at is not null and issued_on is not null)),
  constraint ck_ending_notices__end_after_issue check (issued_on is null or end_on >= issued_on),
  constraint ck_ending_notices__notice_days_required check (notice_days_required >= 0),
  constraint ck_ending_notices__shortfall_days check (shortfall_days >= 0),
  -- X8 / C2: a short notice always carries a computed wind-down amount and its calculation hash.
  constraint ck_ending_notices__wind_down check (wind_down_minor >= 0 and (shortfall_days = 0 or wind_down_minor > 0)),
  constraint ck_ending_notices__wind_down_calc check (shortfall_days = 0 or wind_down_calc_sha256 is not null),
  constraint ck_ending_notices__hashes check ((wind_down_calc_sha256 is null or wind_down_calc_sha256 ~ '^[0-9a-f]{64}$')
    and (practitioner_snapshot_sha256 is null or practitioner_snapshot_sha256 ~ '^[0-9a-f]{64}$')),
  constraint ck_ending_notices__lost_hours check (kind <> 'hours_reduction' or lost_weekly_seconds > 0),
  constraint ck_ending_notices__expected_hours_basis check (expected_hours_basis in ('offer_hours','trailing_4w_avg','higher_of')),
  constraint ck_ending_notices__expected_hours check (expected_weekly_seconds_offer > 0
    and (expected_weekly_seconds_trailing is null or expected_weekly_seconds_trailing >= 0)),
  constraint ck_ending_notices__currency check (currency ~ '^[A-Z]{3}$'),
  -- C4: quality endings cite evidence and, once issued, the account review opened in the same transaction.
  constraint ck_ending_notices__quality check (reason_code <> 'ENG-END/quality'
    or (cardinality(evidence_ids) > 0 and (status in ('pending','blocked') or account_review_id is not null))),
  constraint ck_ending_notices__dr check (status in ('pending','blocked') or decision_record_id is not null)
);
create unique index uq_ending_notices__one_live_per_placement on staffing.ending_notices (placement_id) where status in ('pending','issued');
create index ix_ending_notices__end on staffing.ending_notices (end_on) where status = 'issued';
create index ix_ending_notices__practitioner on staffing.ending_notices (practitioner_id);
comment on table staffing.ending_notices is 'The per-placement notice the practitioner reads on E-40 (14 §2.2, C2). class:mutable for status and acknowledgement, terms change only by amendment; scope:owner + staff, tenant counts; retention:placement_record';
create trigger ending_notices__set_audit_columns before insert or update on staffing.ending_notices
  for each row execute function platform.set_audit_columns();

alter table staffing.placements
  add constraint fk_placements__active_ending_notice_id foreign key (lab_org_id, active_ending_notice_id)
    references staffing.ending_notices (lab_org_id, id);

-- §3.13 transitions. From issue on, terms change only through amendments: the end date only later, the
-- amount never lower (I-11); identity and reason never change.
create function staffing.ending_notices_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.ref, new.lab_org_id, new.batch_id, new.placement_id, new.practitioner_id)
     is distinct from (old.ref, old.lab_org_id, old.batch_id, old.placement_id, old.practitioner_id) then
    raise exception 'STAFFING.NOTICE_IMMUTABLE: notice identity never changes' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in
     (('pending','blocked'), ('pending','issued'), ('pending','withdrawn'), ('blocked','pending'), ('blocked','withdrawn'),
      ('issued','effective'), ('issued','withdrawn')) then
    raise exception 'STAFFING.INVALID_TRANSITION: ending notice % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status in ('issued','effective','withdrawn') then
    if (new.kind, new.reason_code, new.issued_at, new.issued_on, new.notice_days_required, new.currency, new.evidence_ids,
        new.account_review_id, new.decision_record_id, new.expected_hours_basis)
       is distinct from
       (old.kind, old.reason_code, old.issued_at, old.issued_on, old.notice_days_required, old.currency, old.evidence_ids,
        old.account_review_id, old.decision_record_id, old.expected_hours_basis) then
      raise exception 'STAFFING.NOTICE_IMMUTABLE: an issued notice changes only by amendment' using errcode = 'restrict_violation';
    end if;
    if new.end_on < old.end_on or new.wind_down_minor < old.wind_down_minor then
      raise exception 'STAFFING.AMENDMENT_WORSENS_TERMS: end date only later, amount never lower' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger ending_notices__guard before update on staffing.ending_notices
  for each row execute function staffing.ending_notices_guard();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.ending_notice_amendments (append-only)
-- ---------------------------------------------------------------------------------------------------------
create table staffing.ending_notice_amendments (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  ending_notice_id uuid not null,
  amendment_no int not null,
  old_end_on date not null,
  new_end_on date not null,
  old_wind_down_minor bigint not null,
  new_wind_down_minor bigint not null,
  reason_sha256 char(64) not null,
  decision_record_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_ending_notice_amendments primary key (id),
  constraint uq_ending_notice_amendments__tenant_id unique (lab_org_id, id),
  constraint fk_ending_notice_amendments__ending_notice_id foreign key (lab_org_id, ending_notice_id) references staffing.ending_notices (lab_org_id, id),
  constraint uq_ending_notice_amendments__notice_no unique (ending_notice_id, amendment_no),
  constraint ck_ending_notice_amendments__amendment_no check (amendment_no >= 1),
  -- I-11 (C2, 35 R-060): later end dates and larger amounts only; a reduction needs the practitioner's
  -- agreement and goes through withdrawal.
  constraint ck_ending_notice_amendments__end_on check (new_end_on >= old_end_on),
  constraint ck_ending_notice_amendments__wind_down check (old_wind_down_minor >= 0 and new_wind_down_minor >= old_wind_down_minor),
  constraint ck_ending_notice_amendments__reason_sha256 check (reason_sha256 ~ '^[0-9a-f]{64}$')
);
comment on table staffing.ending_notice_amendments is 'Changes after issue: later end dates, larger amounts (14 §2.2, E-40). class:append_only; scope:as notices; retention:placement_record';
create trigger ending_notice_amendments__append_only before update or delete on staffing.ending_notice_amendments
  for each row execute function platform.forbid_mutation();
create trigger ending_notice_amendments__no_truncate before truncate on staffing.ending_notice_amendments
  for each statement execute function platform.forbid_mutation();

-- An amendment amends an issued notice, in order, from its current terms; the notice then carries the new terms.
create function staffing.ending_notice_amendments_apply()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_notice staffing.ending_notices;
  v_last int;
begin
  select * into v_notice from staffing.ending_notices n where n.id = new.ending_notice_id for update;
  if v_notice.status <> 'issued' then
    raise exception 'STAFFING.NOTICE_NOT_ISSUED: only an issued notice is amended' using errcode = 'P0001';
  end if;
  select coalesce(max(a.amendment_no), 0) into v_last from staffing.ending_notice_amendments a where a.ending_notice_id = new.ending_notice_id;
  if new.amendment_no <> v_last + 1 then
    raise exception 'STAFFING.AMENDMENT_OUT_OF_ORDER: amendment % after %', new.amendment_no, v_last using errcode = 'P0001';
  end if;
  if new.old_end_on <> v_notice.end_on or new.old_wind_down_minor <> v_notice.wind_down_minor then
    raise exception 'STAFFING.AMENDMENT_STALE: the amendment does not start from the notice''s current terms' using errcode = 'P0001';
  end if;
  update staffing.ending_notices n
     set end_on = new.new_end_on, wind_down_minor = new.new_wind_down_minor,
         shortfall_days = greatest(0, n.notice_days_required - (new.new_end_on - n.issued_on))
   where n.id = new.ending_notice_id;
  return new;
end;
$$;
create trigger ending_notice_amendments__apply before insert on staffing.ending_notice_amendments
  for each row execute function staffing.ending_notice_amendments_apply();

-- ---------------------------------------------------------------------------------------------------------
-- staffing.referral_codes and staffing.referrals (v1)
-- ---------------------------------------------------------------------------------------------------------
create table staffing.referral_codes (
  id uuid not null default app.uuid_v7(),
  referrer_practitioner_id uuid not null,
  panel_id uuid,
  engagement_id uuid,
  code text not null,
  status text not null default 'active',
  referrer_display text not null,
  note text,
  monthly_use_cap int not null,
  bonus_terms_version_ref text not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_referral_codes primary key (id),
  constraint fk_referral_codes__panel_id foreign key (panel_id) references staffing.panels (id),
  constraint uq_referral_codes__code unique (code),
  constraint ck_referral_codes__target check ((panel_id is null) <> (engagement_id is null)),
  constraint ck_referral_codes__code check (code ~ '^[0-9A-HJKMNP-TV-Z]{10}$'),
  constraint ck_referral_codes__status check (status in ('active','paused','revoked')),
  constraint ck_referral_codes__referrer_display check (referrer_display in ('name','colleague_in_field')),
  constraint ck_referral_codes__note check (note is null or char_length(note) <= 500),
  constraint ck_referral_codes__monthly_use_cap check (monthly_use_cap >= 1),
  constraint ck_referral_codes__bonus_terms_version_ref check (char_length(bonus_terms_version_ref) between 1 and 100)
);
create index ix_referral_codes__referrer on staffing.referral_codes (referrer_practitioner_id);
create index ix_referral_codes__panel on staffing.referral_codes (panel_id) where panel_id is not null;
comment on table staffing.referral_codes is 'Referral links (14 §2.2, E-44, v1). class:mutable; scope:owner + staff; retention:account_core';
create trigger referral_codes__set_audit_columns before insert or update on staffing.referral_codes
  for each row execute function platform.set_audit_columns();

-- C7 (I-18): a link into a panel exists or reactivates only while the panel's intake is open; engagement
-- targets are checked against 13 by CreateReferralLink. Revoked links stay revoked.
create function staffing.referral_codes_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if (new.referrer_practitioner_id, new.panel_id, new.engagement_id, new.code)
       is distinct from (old.referrer_practitioner_id, old.panel_id, old.engagement_id, old.code) then
      raise exception 'STAFFING.REFERRAL_IMMUTABLE: a link''s referrer, target and code never change' using errcode = 'restrict_violation';
    end if;
    if old.status = 'revoked' and new.status <> 'revoked' then
      raise exception 'STAFFING.INVALID_TRANSITION: a revoked link stays revoked' using errcode = 'P0001';
    end if;
  end if;
  if new.status = 'active' and new.panel_id is not null
     and (tg_op = 'INSERT' or old.status <> 'active')
     and not exists (select 1 from staffing.panels p where p.id = new.panel_id and p.intake_status = 'open') then
    raise exception 'STAFFING.REFERRAL_TARGET_HAS_NO_WORK: panel intake is not open (C7)' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger referral_codes__guard before insert or update on staffing.referral_codes
  for each row execute function staffing.referral_codes_guard();

create table staffing.referrals (
  id uuid not null default app.uuid_v7(),
  referral_code_id uuid not null,
  invitee_email text,
  invitee_email_hmac char(64),
  invitee_practitioner_id uuid,
  status text not null default 'invited',
  not_eligible_reason_code text,
  attributed_at timestamptz,
  qualified_at timestamptz,
  decision_record_id uuid,
  self_rating smallint,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_referrals primary key (id),
  constraint fk_referrals__referral_code_id foreign key (referral_code_id) references staffing.referral_codes (id),
  constraint ck_referrals__invitee_email check (invitee_email is null or char_length(invitee_email) between 3 and 320),
  constraint ck_referrals__invitee_email_hmac check (invitee_email_hmac is null or invitee_email_hmac ~ '^[0-9a-f]{64}$'),
  constraint ck_referrals__status check (status in ('invited','signed_up','applied','admitted','started','qualified','not_eligible','expired')),
  constraint ck_referrals__not_eligible check ((status = 'not_eligible') = (not_eligible_reason_code is not null)),
  constraint ck_referrals__not_eligible_reason_code check (not_eligible_reason_code in ('REFERRAL/self_referral','REFERRAL/spam','REFERRAL/outside_window')),
  constraint ck_referrals__signed_up check (status in ('invited','expired') or (invitee_practitioner_id is not null and attributed_at is not null)
                                           or status = 'not_eligible'),
  constraint ck_referrals__qualified check (status <> 'qualified' or qualified_at is not null),
  -- Money decisions carry a DR (14 §2.2).
  constraint ck_referrals__dr check (status not in ('qualified','not_eligible') or decision_record_id is not null),
  constraint ck_referrals__self_rating check (self_rating between 1 and 5)
);
create unique index uq_referrals__invitee_practitioner_id on staffing.referrals (invitee_practitioner_id) where invitee_practitioner_id is not null;
create index ix_referrals__referral_code on staffing.referrals (referral_code_id);
comment on table staffing.referrals is 'Referral attribution and bonus qualification (14 §2.2, v1). class:mutable; scope:referrer + staff; retention:placement_record (invitee email under subscriber_contact)';
create trigger referrals__set_audit_columns before insert or update on staffing.referrals
  for each row execute function platform.set_audit_columns();

create function staffing.referrals_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.referral_code_id <> old.referral_code_id
     or (old.invitee_practitioner_id is not null and new.invitee_practitioner_id is distinct from old.invitee_practitioner_id) then
    raise exception 'STAFFING.REFERRAL_IMMUTABLE: attribution is first touch and never moves' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in
     (('invited','signed_up'), ('invited','expired'), ('signed_up','applied'), ('applied','admitted'), ('admitted','started'),
      ('started','qualified'), ('signed_up','not_eligible'), ('applied','not_eligible'), ('admitted','not_eligible'),
      ('started','not_eligible')) then
    raise exception 'STAFFING.INVALID_TRANSITION: referral % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger referrals__guard before update on staffing.referrals
  for each row execute function staffing.referrals_guard();

-- =========================================================================================================
-- Row-level security (14 §6.2)
-- =========================================================================================================
do $rls$
declare
  v_table text;
begin
  foreach v_table in array array['offers','offer_revisions','document_signature_texts','document_signatures','placements',
    'placement_rate_changes','placement_onboarding_steps','ending_notice_batches','ending_notices','ending_notice_amendments',
    'referral_codes','referrals'] loop
    execute format('alter table staffing.%I enable row level security', v_table);
    execute format('alter table staffing.%I force row level security', v_table);
    execute format('revoke all on staffing.%I from public, anon, authenticated', v_table);
    execute format('grant select on staffing.%I to app_system', v_table);
    execute format('create policy %I on staffing.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('grant select, insert on staffing.%I to writer_staffing', v_table);
    execute format('create policy %I on staffing.%I for select to writer_staffing using (true)', v_table || '__select__writer', v_table);
    execute format('create policy %I on staffing.%I for insert to writer_staffing with check (true)', v_table || '__insert__writer', v_table);
  end loop;
  foreach v_table in array array['offers','placement_onboarding_steps','ending_notice_batches','ending_notices',
    'referral_codes','referrals'] loop
    execute format('grant update on staffing.%I to writer_staffing', v_table);
    execute format('create policy %I on staffing.%I for update to writer_staffing using (true) with check (true)', v_table || '__update__writer', v_table);
  end loop;
end
$rls$;

-- placements: writers update every column except the locked rate (and the never-changing locked terms);
-- the rate moves only through staffing.raise_placement_rate (X1).
grant update (status, start_on, planned_end_on, ready_at, ended_on, end_kind, active_ending_notice_id,
              expected_weekly_seconds, max_weekly_seconds, updated_at, updated_by, lock_version)
  on staffing.placements to writer_staffing;
create policy placements__update__writer on staffing.placements for update to writer_staffing using (true) with check (true);
-- The definer function runs as the table owner, which forced RLS also binds.
create policy placements__select__definer on staffing.placements for select to staffing_owner using (true);
create policy placements__update__definer on staffing.placements for update to staffing_owner using (true) with check (true);
create policy placement_rate_changes__select__definer on staffing.placement_rate_changes for select to staffing_owner using (true);
create policy placement_rate_changes__insert__definer on staffing.placement_rate_changes for insert to staffing_owner with check (true);

-- offers and revisions: own and staff in client scope (no lab policy, C20).
grant select on staffing.offers, staffing.offer_revisions to authenticated;
create policy offers__select__owner on staffing.offers for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy offers__select__staff on staffing.offers for select to authenticated
  using ((select app.staff_can('offers:read', lab_org_id)));
create policy offer_revisions__select__owner on staffing.offer_revisions for select to authenticated
  using (exists (select 1 from staffing.offers o where o.id = offer_id and o.practitioner_id = (select app.practitioner_id())));
create policy offer_revisions__select__staff on staffing.offer_revisions for select to authenticated
  using ((select app.staff_can('offers:read', lab_org_id)));

-- signatures and texts
grant select on staffing.document_signatures, staffing.document_signature_texts to authenticated;
create policy document_signatures__select__owner on staffing.document_signatures for select to authenticated
  using (signer_user_id = (select app.uid())
         or exists (select 1 from staffing.offers o where o.id = offer_id and o.practitioner_id = (select app.practitioner_id())));
create policy document_signatures__select__staff on staffing.document_signatures for select to authenticated
  using ((select app.staff_can('offers:read', lab_org_id)));
create policy document_signature_texts__select__owner on staffing.document_signature_texts for select to authenticated
  using (exists (select 1 from staffing.document_signatures s
                  where (s.typed_name_sha256 = document_signature_texts.sha256
                         or s.profile_confirmation_sha256 = document_signature_texts.sha256)
                    and s.signer_user_id = (select app.uid())));
-- Typed names are revealed to staff only through RevealPii (Ops §0.8): no staff select on the texts.
grant select, delete on staffing.document_signature_texts to app_retention;
create policy document_signature_texts__select__retention on staffing.document_signature_texts for select to app_retention using (true);
create policy document_signature_texts__delete__retention on staffing.document_signature_texts for delete to app_retention using (true);

-- placements, rate changes, onboarding steps: own and staff (labs read suppressed counts through queries only).
grant select on staffing.placements, staffing.placement_rate_changes, staffing.placement_onboarding_steps to authenticated;
create policy placements__select__owner on staffing.placements for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy placements__select__staff on staffing.placements for select to authenticated
  using ((select app.staff_can('placements:read', lab_org_id)));
create policy placement_rate_changes__select__owner on staffing.placement_rate_changes for select to authenticated
  using (exists (select 1 from staffing.placements p where p.id = placement_id and p.practitioner_id = (select app.practitioner_id())));
create policy placement_rate_changes__select__staff on staffing.placement_rate_changes for select to authenticated
  using ((select app.staff_can('placements:read', lab_org_id)));
create policy placement_onboarding_steps__select__owner on staffing.placement_onboarding_steps for select to authenticated
  using (exists (select 1 from staffing.placements p where p.id = placement_id and p.practitioner_id = (select app.practitioner_id())));
create policy placement_onboarding_steps__select__staff on staffing.placement_onboarding_steps for select to authenticated
  using ((select app.staff_can('placements:read', lab_org_id)));

-- endings
grant select on staffing.ending_notice_batches, staffing.ending_notices, staffing.ending_notice_amendments to authenticated;
create policy ending_notice_batches__select__staff on staffing.ending_notice_batches for select to authenticated
  using ((select app.staff_can('placements:read', lab_org_id)));
create policy ending_notices__select__owner on staffing.ending_notices for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy ending_notices__select__staff on staffing.ending_notices for select to authenticated
  using ((select app.staff_can('placements:read', lab_org_id)));
create policy ending_notice_amendments__select__owner on staffing.ending_notice_amendments for select to authenticated
  using (exists (select 1 from staffing.ending_notices n where n.id = ending_notice_id and n.practitioner_id = (select app.practitioner_id())));
create policy ending_notice_amendments__select__staff on staffing.ending_notice_amendments for select to authenticated
  using ((select app.staff_can('placements:read', lab_org_id)));

-- referrals (the invitee email is never granted to authenticated)
grant select on staffing.referral_codes to authenticated;
create policy referral_codes__select__owner on staffing.referral_codes for select to authenticated
  using (referrer_practitioner_id = (select app.practitioner_id()));
create policy referral_codes__select__staff on staffing.referral_codes for select to authenticated
  using ((select app.staff_can('referrals:decide')));
grant select (id, referral_code_id, invitee_practitioner_id, status, not_eligible_reason_code, attributed_at, qualified_at,
              decision_record_id, self_rating, created_at, created_by, updated_at, updated_by, lock_version)
  on staffing.referrals to authenticated;
create policy referrals__select__referrer on staffing.referrals for select to authenticated
  using (exists (select 1 from staffing.referral_codes c where c.id = referral_code_id
                  and c.referrer_practitioner_id = (select app.practitioner_id())));
create policy referrals__select__staff on staffing.referrals for select to authenticated
  using ((select app.staff_can('referrals:decide')));

-- =========================================================================================================
-- Classification (00 §14)
-- =========================================================================================================
select platform.tag_columns('staffing.offers', 'tenant:confidential',
  '{"practitioner_id":"pii:indirect","decline_reason_codes":"pii:indirect","below_private_minimum":"pii:sensitive","below_minimum_override_reason_sha256":"internal","sent_by":"internal","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('staffing.offer_revisions', 'tenant:confidential', '{"pays_less_compared_placement_id":"pii:indirect","pays_less_compared_rate_minor":"pii:indirect","recorded_by":"internal"}');
select platform.tag_columns('staffing.document_signature_texts', 'internal', '{"body":"pii:direct","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('staffing.document_signatures', 'internal',
  '{"signer_user_id":"pii:indirect","typed_name_sha256":"pii:indirect","profile_confirmation_sha256":"pii:indirect","ip_region":"pii:indirect","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('staffing.placements', 'tenant:confidential', '{"practitioner_id":"pii:indirect","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('staffing.placement_rate_changes', 'tenant:confidential', '{"recorded_by":"internal"}');
select platform.tag_columns('staffing.placement_onboarding_steps', 'pii:indirect', '{"id":"internal","lab_org_id":"tenant:confidential","placement_id":"internal"}');
select platform.tag_columns('staffing.ending_notice_batches', 'tenant:confidential', '{"contact_staff_id":"internal","prepared_by":"internal","approved_by":"internal"}');
select platform.tag_columns('staffing.ending_notices', 'pii:indirect', '{"id":"internal","ref":"internal","lab_org_id":"tenant:confidential","batch_id":"internal","contact_staff_id":"internal"}');
select platform.tag_columns('staffing.ending_notice_amendments', 'pii:indirect', '{"id":"internal","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('staffing.referral_codes', 'internal', '{"referrer_practitioner_id":"pii:indirect","note":"pii:indirect","code":"pii:indirect"}');
select platform.tag_columns('staffing.referrals', 'internal',
  '{"invitee_email":"pii:direct","invitee_email_hmac":"pii:indirect","invitee_practitioner_id":"pii:indirect","self_rating":"pii:indirect"}');

select platform.apply_schema_ownership('staffing');

revoke all on function staffing.offers_guard() from public;
revoke all on function staffing.offer_revisions_never_worse() from public;
revoke all on function staffing.offer_revisions_advance_offer() from public;
revoke all on function staffing.document_signatures_binds_document() from public;
revoke all on function staffing.placements_rate_never_decreases() from public;
revoke all on function staffing.placements_terms_immutable() from public;
revoke all on function staffing.placement_rate_changes_guard() from public;
revoke all on function staffing.placement_onboarding_steps_guard() from public;
revoke all on function staffing.ending_notice_batches_guard() from public;
revoke all on function staffing.ending_notices_guard() from public;
revoke all on function staffing.ending_notice_amendments_apply() from public;
revoke all on function staffing.referral_codes_guard() from public;
revoke all on function staffing.referrals_guard() from public;
revoke all on function staffing.raise_placement_rate(uuid, bigint, date, uuid, text) from public;
grant execute on function staffing.raise_placement_rate(uuid, bigint, date, uuid, text) to writer_staffing;
