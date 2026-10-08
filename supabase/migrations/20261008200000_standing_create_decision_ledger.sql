-- module: standing
-- class: expand
-- forward-fix: tables here are append-only ledgers; a mistake is fixed by a later expand migration (new column, new index, new function version), never by editing rows.
--
-- M2 trust kernel, part 1 of 3 for module 18 (Standing & Appeals, kernel part):
-- reason-code taxonomy, decision action catalogue, the hash-chained Decision Record ledger,
-- its erasable companion texts, evidence items and citations, and the chain day, anchor and
-- verification tables. Sources: 18 §2.2, §3.6, §3.7, §6.2; 31 §6; 00 §8, §12.1; 35 R-112,
-- R-115, R-122, R-126.

-- The M2 owner and writer roles generate ids (app.uuid_v7, security invoker) and salts with pgcrypto,
-- which lives in schema `extensions`; cross-schema grants of the trust kernel live here (33 §6.2).
grant usage on schema extensions to standing_owner, writer_standing, pay_owner, writer_pay,
  ops_owner, writer_ops, content_owner, writer_content;
-- 17's journal hash uses the shared JCS canonicaliser of this schema (pure function, no table access).
grant usage on schema standing to pay_owner;

-- ---------------------------------------------------------------------------------------
-- Pure helpers used by the canonical serialisation (31 §6.3). Immutable, no table access.
-- ---------------------------------------------------------------------------------------

-- Text that may enter the canonical form: no unit separator, never the literal null marker.
create function standing.is_canonical_text(p text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p is null or (strpos(p, chr(31)) = 0 and p <> '\N')
$$;

-- Every element is a commitment ID C1..C22 and no element repeats.
create function standing.commitments_valid(p text[]) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p is not null
     and coalesce(bool_and(c ~ '^C([1-9]|1[0-9]|2[0-2])$'), true)
     and count(*) = count(distinct c)
  from unnest(p) as c
$$;

-- Commitments in canonical order: by numeric part, joined with ','; empty array -> ''.
create function standing.commitments_canonical(p text[]) returns text
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(string_agg(c, ',' order by substr(c, 2)::int), '') from unnest(p) as c
$$;

-- Sort key equal to UTF-16 code-unit order (RFC 8785 §3.2.3 property sorting).
create function standing.utf16_sort_key(p text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(string_agg(
           case when cp < 65536 then lpad(to_hex(cp), 4, '0')
                else lpad(to_hex(55296 + ((cp - 65536) >> 10)), 4, '0')
                  || lpad(to_hex(56320 + ((cp - 65536) & 1023)), 4, '0') end,
           '' order by i), '')
  from (select ascii(ch) as cp, i from regexp_split_to_table(p, '') with ordinality as s(ch, i)) as x
$$;

-- ECMAScript Number::toString for an IEEE-754 double (RFC 8785 §3.2.2.3).
create function standing.jcs_number(p numeric) returns text
language plpgsql immutable strict parallel safe
set search_path = '' set extra_float_digits = 1 as $$
declare
  f float8;
  s text;
  m text[];
  digits text;
  n int;          -- value = 0.digits x 10^n
  k int;
  neg boolean := false;
begin
  f := p::float8;                       -- raises on values outside the double range
  if f = 0 then return '0'; end if;
  if f < 0 then neg := true; f := -f; end if;
  s := f::text;                         -- shortest round-trip digits (extra_float_digits = 1)
  m := regexp_match(s, '^([0-9])(?:\.([0-9]+))?e([+-][0-9]+)$');
  if m is not null then
    digits := m[1] || coalesce(m[2], '');
    n := m[3]::int + 1;
  else
    m := regexp_match(s, '^([0-9]+)(?:\.([0-9]+))?$');
    if m is null then raise exception 'STANDING.JCS_NUMBER_UNSUPPORTED: %', s; end if;
    if m[1] <> '0' then
      digits := m[1] || coalesce(m[2], '');
      n := length(m[1]);
    else
      digits := ltrim(coalesce(m[2], ''), '0');
      n := -(length(coalesce(m[2], '')) - length(digits));
    end if;
  end if;
  digits := rtrim(digits, '0');
  if digits = '' then return '0'; end if;
  k := length(digits);
  if k <= n and n <= 21 then
    s := digits || repeat('0', n - k);
  elsif 0 < n and n <= 21 then
    s := substr(digits, 1, n) || '.' || substr(digits, n + 1);
  elsif -6 < n and n <= 0 then
    s := '0.' || repeat('0', -n) || digits;
  else
    s := case when k = 1 then digits else substr(digits, 1, 1) || '.' || substr(digits, 2) end
         || 'e' || case when n - 1 >= 0 then '+' else '-' end || abs(n - 1)::text;
  end if;
  return case when neg then '-' || s else s end;
end
$$;

-- RFC 8785 JSON Canonicalization Scheme over jsonb. TypeScript computes the same text; this
-- function is the in-database re-check named in 18 §2.2 (`standing.jcs(jsonb)`).
create function standing.jcs(p jsonb) returns text
language plpgsql immutable parallel safe set search_path = '' as $$
declare
  r text;
begin
  if p is null then return null; end if;
  case jsonb_typeof(p)
    when 'object' then
      select '{' || coalesce(string_agg(to_jsonb(e.k)::text || ':' || standing.jcs(e.v), ','
                                        order by standing.utf16_sort_key(e.k) collate "C"), '') || '}'
        into r from jsonb_each(p) as e(k, v);
      return r;
    when 'array' then
      select '[' || coalesce(string_agg(standing.jcs(a.v), ',' order by a.i), '') || ']'
        into r from jsonb_array_elements(p) with ordinality as a(v, i);
      return r;
    when 'string' then return p::text;  -- jsonb escapes exactly the JSON.stringify set, lowercase \u00xx
    when 'number' then return standing.jcs_number(p::text::numeric);
    when 'boolean' then return p::text;
    else return 'null';
  end case;
end
$$;

-- sha256 of the UTF-8 bytes of a text, as lowercase hex.
create function standing.sha256_hex(p text) returns char(64)
language sql immutable strict parallel safe set search_path = '' as $$
  select encode(sha256(convert_to(p, 'UTF8')), 'hex')::char(64)
$$;

-- Genesis hash of a chain day (31 §6.3).
create function standing.day_genesis_sha256(p_chain_day date) returns char(64)
language sql immutable strict parallel safe set search_path = '' as $$
  select standing.sha256_hex('pantheons-dr-genesis:' || to_char(p_chain_day, 'YYYY-MM-DD'))
$$;

-- Day root (31 §6.3).
create function standing.day_root_sha256(p_prev_day_root char(64), p_chain_day date, p_dr_count int, p_last_row char(64))
returns char(64)
language sql immutable strict parallel safe set search_path = '' as $$
  select standing.sha256_hex(p_prev_day_root || to_char(p_chain_day, 'YYYY-MM-DD') || p_dr_count::text || p_last_row)
$$;

-- The one advisory-lock key per chain day, taken by the DR insert trigger and by SealChainDay
-- (18 §2.2, 31 §6.2 item 3, 35 R-115(b)): hashtextextended('standing.dr_chain:' || chain_day, 0).
create function standing.chain_day_lock_key(p_chain_day date) returns bigint
language sql immutable strict parallel safe set search_path = '' as $$
  select pg_catalog.hashtextextended('standing.dr_chain:' || pg_catalog.to_char(p_chain_day, 'YYYY-MM-DD'), 0)
$$;

-- ---------------------------------------------------------------------------------------
-- Reason-code taxonomy and action catalogue (18 §2.2; 35 R-112)
-- ---------------------------------------------------------------------------------------

create table standing.reason_code_families (
  id uuid not null default app.uuid_v7(),
  code text not null,
  staff_label text not null,
  practitioner_label_key text,
  owner_module text not null,
  requires_evidence boolean not null default false,
  constraint pk_reason_code_families primary key (id),
  constraint uq_reason_code_families__code unique (code),
  constraint ck_reason_code_families__code check (code ~ '^[A-Z][A-Z0-9-]{1,31}$'),
  constraint ck_reason_code_families__staff_label check (char_length(staff_label) <= 120),
  constraint ck_reason_code_families__owner_module check (owner_module in
    ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform'))
);
comment on table standing.reason_code_families is 'class:reference; retention:standing_ledger; seeded by migration (35 R-112). 18 §2.2 names code as the key: it is the unique natural key beside the uuid id every table carries (00 §3.1, MIG-PK)';

create table standing.reason_code_versions (
  id uuid not null default app.uuid_v7(),
  version_no int not null,
  status text not null default 'draft',
  change_summary text not null,
  effective_from timestamptz,
  published_dr_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_reason_code_versions primary key (id),
  constraint uq_reason_code_versions__version_no unique (version_no),
  constraint ck_reason_code_versions__version_no check (version_no > 0),
  constraint ck_reason_code_versions__status check (status in ('draft','published','superseded')),
  constraint ck_reason_code_versions__change_summary check (char_length(change_summary) <= 2000),
  constraint ck_reason_code_versions__effective_from check (status = 'draft' or effective_from is not null)
);
create unique index uq_reason_code_versions__published on standing.reason_code_versions (status) where status = 'published';
comment on table standing.reason_code_versions is 'class:versioned_document; retention:standing_ledger';

create table standing.reason_codes (
  id uuid not null default app.uuid_v7(),
  reason_code_version_id uuid not null,
  family text not null,
  code text not null,
  practitioner_label_key text,
  description text not null,
  required_evidence_types text[] not null default '{}',
  min_evidence_count int not null default 0,
  excluded_sole_evidence_sources text[] not null default '{}',
  standalone_banned boolean not null default false,
  allowed_scopes text[] not null default '{}',
  default_commitments text[] not null default '{}',
  is_active boolean not null default true,
  in_flight_policy text,
  constraint pk_reason_codes primary key (id),
  constraint fk_reason_codes__reason_code_version_id foreign key (reason_code_version_id) references standing.reason_code_versions (id),
  constraint fk_reason_codes__family foreign key (family) references standing.reason_code_families (code),
  constraint uq_reason_codes__version_family_code unique (reason_code_version_id, family, code),
  constraint ck_reason_codes__code check (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  constraint ck_reason_codes__description check (char_length(description) <= 1000),
  constraint ck_reason_codes__min_evidence_count check (min_evidence_count >= 0),
  constraint ck_reason_codes__default_commitments check (standing.commitments_valid(default_commitments)),
  constraint ck_reason_codes__in_flight_policy check (in_flight_policy is null or in_flight_policy in ('finish_and_pay','return_and_pay')),
  constraint ck_reason_codes__in_flight_policy_required check (cardinality(allowed_scopes) = 0 or in_flight_policy is not null)
);
create index ix_reason_codes__version_family on standing.reason_codes (reason_code_version_id, family);
comment on table standing.reason_codes is 'class:versioned_document (frozen with its version); retention:standing_ledger';

create table standing.decision_action_types (
  id uuid not null default app.uuid_v7(),
  action text not null,
  owning_module text not null,
  allowed_families text[] not null,
  is_c4 boolean not null default false,
  is_c10 boolean not null default false,
  is_adverse boolean not null default false,
  requires_second_approver boolean not null default false,
  requires_field_qualification boolean not null default false,
  requires_snapshot boolean not null default false,
  min_reasoning_chars int not null default 40,
  default_commitments text[] not null default '{}',
  allowed_actor_kinds text[] not null,
  constraint pk_decision_action_types primary key (id),
  constraint uq_decision_action_types__action unique (action),
  constraint ck_decision_action_types__action check (action ~ '^[A-Z][A-Z0-9-]+/[a-z][a-z0-9_]+$'),
  constraint ck_decision_action_types__owning_module check (owning_module in
    ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  constraint ck_decision_action_types__allowed_families check (cardinality(allowed_families) > 0),
  constraint ck_decision_action_types__min_reasoning_chars check (min_reasoning_chars >= 1),
  constraint ck_decision_action_types__default_commitments check (standing.commitments_valid(default_commitments)),
  constraint ck_decision_action_types__allowed_actor_kinds check (cardinality(allowed_actor_kinds) > 0
    and allowed_actor_kinds <@ array['practitioner','lab_member','staff','system','api_key']::text[])
);
comment on table standing.decision_action_types is 'class:reference; mirrors the TypeScript action catalogue; seeded by migration, no runtime writes';

-- ---------------------------------------------------------------------------------------
-- Decision Records (append-only, hash-chained per UTC day)
-- ---------------------------------------------------------------------------------------

create table standing.decision_records (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  chain_day date not null,
  chain_seq int not null,
  hash_version smallint not null default 1,
  prev_sha256 char(64) not null,
  row_sha256 char(64) not null,
  action text not null,
  producer_module text not null,
  reason_code_id uuid not null,
  reason_code text not null,
  reason_code_version_no int not null,
  actor_kind text not null,
  actor_user_id uuid,
  actor_role text,
  actor_field_id uuid,
  system_job text,
  api_key_id uuid,
  proposed_by_rule_id text,
  proposed_by_rule_version text,
  authorised_by_dr_id uuid,
  second_approver_user_id uuid,
  second_approver_role text,
  subject_type text not null,
  subject_id uuid not null,
  subject_practitioner_id uuid,
  lab_org_id uuid,
  case_type text,
  case_id uuid,
  reasoning_sha256 char(64) not null,
  snapshot_sha256 char(64),
  snapshot_template_version_id uuid,
  snapshot_channel text,
  commitments text[] not null,
  review_route_type text,
  review_sla_code text,
  reverses_dr_id uuid,
  reversal_kind text,
  facts jsonb not null default '{}',
  facts_schema_version int not null default 1,
  command_name text not null,
  command_execution_id uuid not null,
  correlation_id uuid not null,
  causation_event_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_decision_records primary key (id),
  constraint uq_decision_records__ref unique (ref),
  constraint uq_decision_records__chain_day_chain_seq unique (chain_day, chain_seq),
  constraint uq_decision_records__row_sha256 unique (row_sha256),
  constraint uq_decision_records__command_execution_id unique (command_execution_id),
  constraint fk_decision_records__action foreign key (action) references standing.decision_action_types (action),
  constraint fk_decision_records__reason_code_id foreign key (reason_code_id) references standing.reason_codes (id),
  constraint fk_decision_records__authorised_by_dr_id foreign key (authorised_by_dr_id) references standing.decision_records (id),
  constraint fk_decision_records__reverses_dr_id foreign key (reverses_dr_id) references standing.decision_records (id),
  constraint ck_decision_records__ref check (ref ~ '^DR-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$'),
  constraint ck_decision_records__chain_seq check (chain_seq > 0),
  constraint ck_decision_records__hash_version check (hash_version = 1),
  constraint ck_decision_records__prev_sha256 check (prev_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_decision_records__row_sha256 check (row_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_decision_records__reasoning_sha256 check (reasoning_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_decision_records__snapshot_sha256 check (snapshot_sha256 is null or snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_decision_records__producer_module check (producer_module in
    ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  constraint ck_decision_records__actor_kind check (actor_kind in ('practitioner','lab_member','staff','system','api_key')),
  constraint ck_decision_records__actor_user_id check (actor_user_id is not null or actor_kind in ('system','api_key')),
  constraint ck_decision_records__system_job check ((system_job is not null) = (actor_kind = 'system')),
  constraint ck_decision_records__api_key_id check ((api_key_id is not null) = (actor_kind = 'api_key')),
  constraint ck_decision_records__proposed_by_rule check ((proposed_by_rule_id is null) = (proposed_by_rule_version is null)),
  constraint ck_decision_records__second_approver check (second_approver_user_id is null or second_approver_user_id is distinct from actor_user_id),
  constraint ck_decision_records__subject_type check (subject_type in ('practitioner','account_review','restriction','appeal','application',
    'qualification_result','placement','ending_notice','offer','review','challenge','hold','pay_dispute','pay_run','adjustment',
    'rate_method_version','standard_release','level_assignment','promotion_application','reference_letter','record_entry',
    'metric_definition_version','quarter_freeze','access_grant','ts_case','fraud_finding','sla_clock','reason_code_version','other')),
  constraint ck_decision_records__case_type check (case_type is null or case_type in
    ('account_review','appeal','ts_case','application','challenge','pay_dispute','promotion_application')),
  constraint ck_decision_records__case check ((case_type is null) = (case_id is null)),
  constraint ck_decision_records__snapshot check ((snapshot_template_version_id is null) = (snapshot_sha256 is null)),
  constraint ck_decision_records__snapshot_channel check (snapshot_channel is null or snapshot_channel in ('page','email','in_app','pdf')),
  constraint ck_decision_records__commitments check (standing.commitments_valid(commitments)),
  constraint ck_decision_records__review_route_type check (review_route_type is null or review_route_type in ('appeal','challenge','pay_dispute','further_review')),
  constraint ck_decision_records__review_sla_code check ((review_sla_code is not null) = (review_route_type is not null)),
  constraint ck_decision_records__reversal_kind check (reversal_kind is null or reversal_kind in ('reverse','supersede','correct')),
  constraint ck_decision_records__reversal check ((reversal_kind is null) = (reverses_dr_id is null)),
  constraint ck_decision_records__facts check (jsonb_typeof(facts) = 'object'),
  constraint ck_decision_records__facts_schema_version check (facts_schema_version > 0),
  constraint ck_decision_records__recorded_by check (recorded_by is not distinct from actor_user_id),
  -- 31 §6.3: every text column that enters the canonical form forbids U+001F and the literal \N.
  constraint ck_decision_records__canonical_text check (
    standing.is_canonical_text(action) and standing.is_canonical_text(producer_module) and standing.is_canonical_text(reason_code)
    and standing.is_canonical_text(actor_role) and standing.is_canonical_text(system_job)
    and standing.is_canonical_text(proposed_by_rule_id) and standing.is_canonical_text(proposed_by_rule_version)
    and standing.is_canonical_text(second_approver_role) and standing.is_canonical_text(review_sla_code)
    and standing.is_canonical_text(command_name))
);
create index ix_decision_records__subject_practitioner_id__recorded_at on standing.decision_records (subject_practitioner_id, recorded_at desc);
create index ix_decision_records__subject_type__subject_id on standing.decision_records (subject_type, subject_id);
create index ix_decision_records__case_type__case_id on standing.decision_records (case_type, case_id);
create index ix_decision_records__actor_user_id__recorded_at on standing.decision_records (actor_user_id, recorded_at desc);
create index ix_decision_records__lab_org_id__recorded_at on standing.decision_records (lab_org_id, recorded_at desc) where lab_org_id is not null;
create index ix_decision_records__reverses_dr_id on standing.decision_records (reverses_dr_id) where reverses_dr_id is not null;
create index ix_decision_records__action__recorded_at on standing.decision_records (action, recorded_at desc);
comment on table standing.decision_records is 'class:append_only; hash-chained per UTC day (31 §6); retention:standing_ledger';
comment on column standing.decision_records.actor_user_id is 'pii:indirect';
comment on column standing.decision_records.second_approver_user_id is 'pii:indirect';
comment on column standing.decision_records.subject_practitioner_id is 'pii:indirect';

-- Canonical serialisation, hash version 1 (18 §2.2, 31 §6.3). Normative; a change is a new hash_version.
create function standing.dr_canonical_v1(r standing.decision_records) returns text
language sql immutable parallel safe set search_path = '' as $$
  select array_to_string(array[
    r.hash_version::text,
    r.ref,
    to_char(r.chain_day, 'YYYY-MM-DD'),
    r.chain_seq::text,
    r.action,
    r.producer_module,
    r.reason_code,
    r.reason_code_version_no::text,
    r.actor_kind,
    r.actor_user_id::text,
    r.actor_role,
    r.actor_field_id::text,
    r.system_job,
    r.api_key_id::text,
    r.proposed_by_rule_id,
    r.proposed_by_rule_version,
    r.authorised_by_dr_id::text,
    r.second_approver_user_id::text,
    r.second_approver_role,
    r.subject_type,
    r.subject_id::text,
    r.subject_practitioner_id::text,
    r.lab_org_id::text,
    r.case_type,
    r.case_id::text,
    r.reasoning_sha256::text,
    r.snapshot_sha256::text,
    r.snapshot_template_version_id::text,
    r.snapshot_channel,
    standing.commitments_canonical(r.commitments),
    r.review_route_type,
    r.review_sla_code,
    r.reverses_dr_id::text,
    r.reversal_kind,
    standing.jcs(r.facts),
    r.facts_schema_version::text,
    r.command_name,
    r.command_execution_id::text,
    to_char(r.recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  ], chr(31), '\N')
$$;

-- Row hash of a stored DR, recomputed from its columns (used by the verifier and tests).
create function standing.dr_row_sha256(r standing.decision_records) returns char(64)
language sql immutable parallel safe set search_path = '' as $$
  select standing.sha256_hex(r.prev_sha256 || standing.dr_canonical_v1(r))
$$;

-- ---------------------------------------------------------------------------------------
-- Erasable companion texts (00 §8.4; 31 §6.7)
-- ---------------------------------------------------------------------------------------

create table standing.decision_record_texts (
  id uuid not null default app.uuid_v7(),
  text_sha256 char(64) not null,
  salt bytea not null,
  kind text not null,
  body text not null,
  locale text not null default 'en',
  subject_practitioner_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_decision_record_texts primary key (id),
  constraint uq_decision_record_texts__text_sha256 unique (text_sha256),
  constraint ck_decision_record_texts__text_sha256 check (text_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_decision_record_texts__salt check (octet_length(salt) = 16),
  constraint ck_decision_record_texts__hash check (text_sha256 = encode(sha256(salt || convert_to(body, 'UTF8')), 'hex')),
  constraint ck_decision_record_texts__kind check (kind in ('dr_reasoning','practitioner_snapshot','reason_sentence','reason_method',
    'resolution_hint','appeal_statement','appeal_response','late_reason','message_body','decision_reasoning','finding_reasoning',
    'next_steps','redaction_note','evidence_description','feedback_comment')),
  constraint ck_decision_record_texts__body check (char_length(body) <= 100000),
  constraint ck_decision_record_texts__locale check (locale ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$')
);
create index ix_decision_record_texts__subject_practitioner_id on standing.decision_record_texts (subject_practitioner_id);
comment on table standing.decision_record_texts is 'class:append_only_erasable (update forbidden; delete by app_retention only, with a deletion receipt); retention:standing_text';
comment on column standing.decision_record_texts.body is 'pii:direct';
comment on column standing.decision_record_texts.salt is 'internal';
comment on column standing.decision_record_texts.subject_practitioner_id is 'pii:indirect';

-- ---------------------------------------------------------------------------------------
-- Evidence (immutable, hashed) and citations
-- ---------------------------------------------------------------------------------------

create table standing.evidence_items (
  id uuid not null default app.uuid_v7(),
  file_id uuid not null,
  content_sha256 char(64) not null,
  media_kind text not null,
  source text not null,
  source_ref_type text,
  source_ref_id uuid,
  captured_by_kind text not null,
  captured_by_user_id uuid,
  captured_at timestamptz not null,
  description_sha256 char(64),
  subject_practitioner_id uuid,
  lab_org_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_evidence_items primary key (id),
  constraint uq_evidence_items__file_id unique (file_id),
  constraint ck_evidence_items__content_sha256 check (content_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_evidence_items__media_kind check (media_kind in ('document','image','json_snapshot','text_excerpt','archive','audio','video')),
  constraint ck_evidence_items__source check (source in ('ts_case','authenticity_investigation','authenticity_detector','credential_check',
    'registry_snapshot','work_log','submission','review','challenge','pay_line','practitioner_upload','external_report',
    'staff_note_export','system_snapshot')),
  constraint ck_evidence_items__captured_by_kind check (captured_by_kind in ('staff','practitioner','system')),
  constraint ck_evidence_items__captured_by_user_id check (captured_by_user_id is not null or captured_by_kind = 'system'),
  constraint ck_evidence_items__description_sha256 check (
    (description_sha256 is null or description_sha256 ~ '^[0-9a-f]{64}$')
    and (description_sha256 is not null or media_kind not in ('image','audio','video')))
);
create index ix_evidence_items__subject_practitioner_id on standing.evidence_items (subject_practitioner_id);
create index ix_evidence_items__source__source_ref_id on standing.evidence_items (source, source_ref_id);
comment on table standing.evidence_items is 'class:append_only; no is_legal_hold column (35 R-122: holds are object-scope rows in platform.legal_holds); retention:standing_evidence';
comment on column standing.evidence_items.captured_by_user_id is 'pii:indirect';
comment on column standing.evidence_items.subject_practitioner_id is 'pii:indirect';

create table standing.evidence_citations (
  id uuid not null default app.uuid_v7(),
  cited_by_type text not null,
  cited_by_id uuid not null,
  evidence_item_id uuid not null,
  position int not null default 1,
  is_practitioner_visible boolean not null default true,
  redaction_reason_code text,
  redaction_note_sha256 char(64),
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_evidence_citations primary key (id),
  constraint fk_evidence_citations__evidence_item_id foreign key (evidence_item_id) references standing.evidence_items (id),
  constraint uq_evidence_citations__cited_by__evidence_item_id unique (cited_by_type, cited_by_id, evidence_item_id),
  constraint ck_evidence_citations__cited_by_type check (cited_by_type in ('decision_record','account_review_reason','appeal_attachment',
    'appeal_message','appeal_decision_finding')),
  constraint ck_evidence_citations__position check (position >= 1),
  constraint ck_evidence_citations__redaction check ((redaction_reason_code is not null) = (not is_practitioner_visible)),
  constraint ck_evidence_citations__redaction_reason_code check (redaction_reason_code is null or redaction_reason_code in
    ('third_party_personal_data','reporter_protection','legal_restriction','law_enforcement_request','security_control_detail')),
  constraint ck_evidence_citations__redaction_note_sha256 check (redaction_note_sha256 is null or redaction_note_sha256 ~ '^[0-9a-f]{64}$')
);
create index ix_evidence_citations__evidence_item_id on standing.evidence_citations (evidence_item_id);
comment on table standing.evidence_citations is 'class:append_only; retention:standing_ledger';

-- ---------------------------------------------------------------------------------------
-- Chain days, anchors, verifications
-- ---------------------------------------------------------------------------------------

create table standing.decision_chain_days (
  id uuid not null default app.uuid_v7(),
  chain_day date not null,
  dr_count int not null,
  first_dr_id uuid,
  last_dr_id uuid,
  last_row_sha256 char(64) not null,
  prev_day_root_sha256 char(64) not null,
  day_root_sha256 char(64) not null,
  status text not null default 'sealed',
  hash_version int not null default 1,
  anchor_root_sha256 char(64),
  sealed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_decision_chain_days primary key (id),
  constraint uq_decision_chain_days__chain_day unique (chain_day),
  constraint uq_decision_chain_days__day_root_sha256 unique (day_root_sha256),
  constraint fk_decision_chain_days__first_dr_id foreign key (first_dr_id) references standing.decision_records (id),
  constraint fk_decision_chain_days__last_dr_id foreign key (last_dr_id) references standing.decision_records (id),
  constraint ck_decision_chain_days__dr_count check (dr_count >= 0),
  constraint ck_decision_chain_days__dr_ids check ((dr_count = 0) = (first_dr_id is null) and (first_dr_id is null) = (last_dr_id is null)),
  constraint ck_decision_chain_days__hashes check (last_row_sha256 ~ '^[0-9a-f]{64}$' and prev_day_root_sha256 ~ '^[0-9a-f]{64}$'
    and day_root_sha256 ~ '^[0-9a-f]{64}$' and (anchor_root_sha256 is null or anchor_root_sha256 ~ '^[0-9a-f]{64}$')),
  constraint ck_decision_chain_days__status check (status in ('sealed','anchor_pending','anchored','confirmed','anchor_failed')),
  constraint ck_decision_chain_days__hash_version check (hash_version in (1, 2)),
  constraint ck_decision_chain_days__anchor_root check (hash_version = 1 or anchor_root_sha256 is not null)
);
comment on table standing.decision_chain_days is 'class:status_guarded (hash columns append-only; only status moves along 18 §3.6, trigger decision_chain_days__guard; 31 §8.2 M6); retention:standing_ledger';

create table standing.decision_chain_anchors (
  id uuid not null default app.uuid_v7(),
  chain_day_id uuid not null,
  provider text not null,
  attempt_no int not null,
  status text not null,
  receipt_file_id uuid,
  receipt_sha256 char(64),
  provider_time timestamptz,
  failure_reason text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_decision_chain_anchors primary key (id),
  constraint fk_decision_chain_anchors__chain_day_id foreign key (chain_day_id) references standing.decision_chain_days (id),
  constraint ck_decision_chain_anchors__provider check (provider in ('freetsa_rfc3161','opentimestamps')),
  constraint ck_decision_chain_anchors__attempt_no check (attempt_no >= 1),
  constraint ck_decision_chain_anchors__status check (status in ('requested','granted','pending_confirmation','confirmed','failed')),
  constraint ck_decision_chain_anchors__receipt_sha256 check (receipt_sha256 is null or receipt_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_decision_chain_anchors__failure_reason check (failure_reason is null or char_length(failure_reason) <= 500)
);
create index ix_decision_chain_anchors__chain_day_id__provider on standing.decision_chain_anchors (chain_day_id, provider);
comment on table standing.decision_chain_anchors is 'class:append_only (a retry or OTS upgrade is a new row); retention:standing_ledger';

create table standing.decision_chain_verifications (
  id uuid not null default app.uuid_v7(),
  chain_day_id uuid not null,
  run_kind text not null,
  result text not null,
  first_bad_dr_id uuid,
  checked_rows int not null,
  verifier_version text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_decision_chain_verifications primary key (id),
  constraint fk_decision_chain_verifications__chain_day_id foreign key (chain_day_id) references standing.decision_chain_days (id),
  constraint ck_decision_chain_verifications__run_kind check (run_kind in ('daily','sample','full','auditor')),
  constraint ck_decision_chain_verifications__result check (result in ('ok','row_mismatch','day_root_mismatch','anchor_mismatch','gap')),
  constraint ck_decision_chain_verifications__checked_rows check (checked_rows >= 0),
  constraint ck_decision_chain_verifications__verifier_version check (char_length(verifier_version) between 1 and 80)
);
create index ix_decision_chain_verifications__chain_day_id on standing.decision_chain_verifications (chain_day_id, recorded_at desc);
comment on table standing.decision_chain_verifications is 'class:append_only; retention:standing_ledger';

-- ---------------------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------------------

-- Hash chain (18 §2.2 `decision_records__chain`, 31 §6.2): serialise per UTC day of clock_timestamp()
-- with a transaction-scoped advisory lock held until commit, refuse a sealed day, number gaplessly,
-- set ref, prev_sha256 and row_sha256. Every DR writer in the system serialises on this lock.
create function standing.decision_records_chain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (pg_catalog.clock_timestamp() at time zone 'UTC')::date;
  v_last_seq int;
  v_last_hash char(64);
begin
  perform pg_catalog.pg_advisory_xact_lock(standing.chain_day_lock_key(v_day));
  if exists (select 1 from standing.decision_chain_days d where d.chain_day = v_day) then
    raise exception 'STANDING.CHAIN_DAY_SEALED: chain day % is sealed; retry lands on the next day', v_day
      using errcode = 'P0001';
  end if;
  select r.chain_seq, r.row_sha256 into v_last_seq, v_last_hash
    from standing.decision_records r
   where r.chain_day = v_day
   order by r.chain_seq desc
   limit 1;
  new.chain_day := v_day;
  new.chain_seq := coalesce(v_last_seq, 0) + 1;
  new.hash_version := 1;
  new.prev_sha256 := coalesce(v_last_hash, standing.day_genesis_sha256(v_day));
  new.ref := 'DR-' || pg_catalog.to_char(v_day, 'YYYY-MM-DD') || '-' || pg_catalog.lpad(new.chain_seq::text, 6, '0');
  new.recorded_at := coalesce(new.recorded_at, pg_catalog.now());
  new.row_sha256 := standing.dr_row_sha256(new);
  return new;
end;
$$;

create trigger decision_records__chain
  before insert on standing.decision_records
  for each row execute function standing.decision_records_chain();
create trigger decision_records__append_only
  before update or delete on standing.decision_records
  for each row execute function platform.forbid_mutation();
create trigger decision_records__no_truncate
  before truncate on standing.decision_records
  for each statement execute function platform.forbid_mutation();

-- Companion texts: never updated; whole-row delete by app_retention only (00 §8.4; R-126).
create trigger decision_record_texts__append_only
  before update or delete on standing.decision_record_texts
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger decision_record_texts__no_truncate
  before truncate on standing.decision_record_texts
  for each statement execute function platform.forbid_mutation();

create trigger evidence_items__append_only
  before update or delete on standing.evidence_items
  for each row execute function platform.forbid_mutation();
create trigger evidence_items__no_truncate
  before truncate on standing.evidence_items
  for each statement execute function platform.forbid_mutation();

create trigger evidence_citations__append_only
  before update or delete on standing.evidence_citations
  for each row execute function platform.forbid_mutation();
create trigger evidence_citations__no_truncate
  before truncate on standing.evidence_citations
  for each statement execute function platform.forbid_mutation();

create trigger decision_chain_anchors__append_only
  before update or delete on standing.decision_chain_anchors
  for each row execute function platform.forbid_mutation();
create trigger decision_chain_anchors__no_truncate
  before truncate on standing.decision_chain_anchors
  for each statement execute function platform.forbid_mutation();

create trigger decision_chain_verifications__append_only
  before update or delete on standing.decision_chain_verifications
  for each row execute function platform.forbid_mutation();
create trigger decision_chain_verifications__no_truncate
  before truncate on standing.decision_chain_verifications
  for each statement execute function platform.forbid_mutation();

-- Chain day: only `status` moves, along 18 §3.6; every other change raises APPEND_ONLY_VIOLATION.
create function standing.decision_chain_days_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'APPEND_ONLY_VIOLATION: DELETE on standing.decision_chain_days is not allowed'
      using errcode = 'restrict_violation';
  end if;
  if (new.id, new.chain_day, new.dr_count, new.first_dr_id, new.last_dr_id, new.last_row_sha256,
      new.prev_day_root_sha256, new.day_root_sha256, new.hash_version, new.anchor_root_sha256,
      new.sealed_at, new.recorded_at, new.recorded_by)
     is distinct from
     (old.id, old.chain_day, old.dr_count, old.first_dr_id, old.last_dr_id, old.last_row_sha256,
      old.prev_day_root_sha256, old.day_root_sha256, old.hash_version, old.anchor_root_sha256,
      old.sealed_at, old.recorded_at, old.recorded_by) then
    raise exception 'APPEND_ONLY_VIOLATION: only status may change on standing.decision_chain_days'
      using errcode = 'restrict_violation';
  end if;
  if new.status is distinct from old.status and (old.status, new.status) not in (
       ('sealed', 'anchor_pending'), ('anchor_pending', 'anchored'), ('anchor_pending', 'anchor_failed'),
       ('anchor_failed', 'anchor_pending'), ('anchored', 'confirmed')) then
    raise exception 'STANDING.CHAIN_DAY_TRANSITION_INVALID: % -> %', old.status, new.status
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger decision_chain_days__guard
  before update or delete on standing.decision_chain_days
  for each row execute function standing.decision_chain_days_guard();
create trigger decision_chain_days__no_truncate
  before truncate on standing.decision_chain_days
  for each statement execute function platform.forbid_mutation();

-- Reason-code versions freeze once published (18 §2.2): only published -> superseded afterwards.
create function standing.reason_code_versions_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'STANDING.REASON_CODE_VERSION_FROZEN: version % is %', old.version_no, old.status
        using errcode = 'restrict_violation';
    end if;
    return old;
  end if;
  if old.status = 'draft' then
    return new;
  end if;
  if old.status = 'published' and new.status = 'superseded'
     and (new.id, new.version_no, new.change_summary, new.effective_from, new.published_dr_id, new.created_at, new.created_by)
         is not distinct from
         (old.id, old.version_no, old.change_summary, old.effective_from, old.published_dr_id, old.created_at, old.created_by) then
    return new;
  end if;
  raise exception 'STANDING.REASON_CODE_VERSION_FROZEN: version % is %', old.version_no, old.status
    using errcode = 'restrict_violation';
end;
$$;
create trigger reason_code_versions__freeze
  before update or delete on standing.reason_code_versions
  for each row execute function standing.reason_code_versions_freeze();
create function standing.reason_code_versions_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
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
end;
$$;
create trigger reason_code_versions__audit_columns
  before insert or update on standing.reason_code_versions
  for each row execute function standing.reason_code_versions_touch();

-- Reason codes freeze with their version: insert, update and delete only while the version is a draft.
create function standing.reason_codes_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  select v.status into v_status from standing.reason_code_versions v
   where v.id = case when tg_op = 'DELETE' then old.reason_code_version_id else new.reason_code_version_id end;
  if v_status is distinct from 'draft' then
    raise exception 'STANDING.REASON_CODE_VERSION_FROZEN: reason codes change only in a draft version'
      using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' and new.reason_code_version_id <> old.reason_code_version_id then
    raise exception 'STANDING.REASON_CODE_VERSION_FROZEN: a code cannot move between versions'
      using errcode = 'restrict_violation';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger reason_codes__freeze
  before insert or update or delete on standing.reason_codes
  for each row execute function standing.reason_codes_freeze();
create trigger reason_codes__no_truncate
  before truncate on standing.reason_codes
  for each statement execute function platform.forbid_mutation();
create trigger reason_code_versions__no_truncate
  before truncate on standing.reason_code_versions
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- Row-level security (18 §6.2). Kernel functions are security definer and owned by
-- standing_owner (platform.apply_schema_ownership), which has no RLS bypass: the
-- `__kernel` policies are the only way rows enter the ledger tables.
-- ---------------------------------------------------------------------------------------

alter table standing.reason_code_families enable row level security;
alter table standing.reason_code_families force row level security;
alter table standing.reason_code_versions enable row level security;
alter table standing.reason_code_versions force row level security;
alter table standing.reason_codes enable row level security;
alter table standing.reason_codes force row level security;
alter table standing.decision_action_types enable row level security;
alter table standing.decision_action_types force row level security;
alter table standing.decision_records enable row level security;
alter table standing.decision_records force row level security;
alter table standing.decision_record_texts enable row level security;
alter table standing.decision_record_texts force row level security;
alter table standing.evidence_items enable row level security;
alter table standing.evidence_items force row level security;
alter table standing.evidence_citations enable row level security;
alter table standing.evidence_citations force row level security;
alter table standing.decision_chain_days enable row level security;
alter table standing.decision_chain_days force row level security;
alter table standing.decision_chain_anchors enable row level security;
alter table standing.decision_chain_anchors force row level security;
alter table standing.decision_chain_verifications enable row level security;
alter table standing.decision_chain_verifications force row level security;

-- Reference data and the taxonomy: staff read, jobs read, standing's writer and kernel read.
create policy reason_code_families__select__staff on standing.reason_code_families
  for select to authenticated using ((select app.actor_kind()) = 'staff');
create policy reason_code_families__select__system on standing.reason_code_families
  for select to app_system using (true);
create policy reason_code_families__select__writer on standing.reason_code_families
  for select to writer_standing using (true);
create policy reason_code_families__select__kernel on standing.reason_code_families
  for select to standing_owner using (true);

create policy decision_action_types__select__staff on standing.decision_action_types
  for select to authenticated using ((select app.actor_kind()) = 'staff');
create policy decision_action_types__select__system on standing.decision_action_types
  for select to app_system using (true);
create policy decision_action_types__select__writer on standing.decision_action_types
  for select to writer_standing using (true);
create policy decision_action_types__select__kernel on standing.decision_action_types
  for select to standing_owner using (true);

create policy reason_code_versions__select__staff on standing.reason_code_versions
  for select to authenticated using ((select app.actor_kind()) = 'staff');
create policy reason_code_versions__select__system on standing.reason_code_versions
  for select to app_system using (true);
create policy reason_code_versions__select__writer on standing.reason_code_versions
  for select to writer_standing using (true);
create policy reason_code_versions__insert__writer on standing.reason_code_versions
  for insert to writer_standing with check (true);
create policy reason_code_versions__update__writer on standing.reason_code_versions
  for update to writer_standing using (true) with check (true);
create policy reason_code_versions__select__kernel on standing.reason_code_versions
  for select to standing_owner using (true);

create policy reason_codes__select__staff on standing.reason_codes
  for select to authenticated using ((select app.actor_kind()) = 'staff');
create policy reason_codes__select__system on standing.reason_codes
  for select to app_system using (true);
create policy reason_codes__select__writer on standing.reason_codes
  for select to writer_standing using (true);
create policy reason_codes__insert__writer on standing.reason_codes
  for insert to writer_standing with check (true);
create policy reason_codes__update__writer on standing.reason_codes
  for update to writer_standing using (true) with check (true);
create policy reason_codes__delete__writer on standing.reason_codes
  for delete to writer_standing using (true);
create policy reason_codes__select__kernel on standing.reason_codes
  for select to standing_owner using (true);

-- Decision Records. Staff with decision_records:read within client scope; lab members with audit:read
-- see tenant decisions that name no practitioner; jobs read all. The conflict-exclusion predicate of
-- 18 §6.2 joins this policy when standing.conflict_exclusions lands (M8). Rows enter only through
-- standing.record_decision (kernel): no writer role holds INSERT.
create policy decision_records__select__staff on standing.decision_records
  for select to authenticated
  using ((select app.actor_kind()) = 'staff' and (select app.staff_can('decision_records:read', lab_org_id)));
create policy decision_records__select__lab on standing.decision_records
  for select to authenticated
  using (lab_org_id is not null and subject_practitioner_id is null
         and (select app.has_lab_permission(lab_org_id, 'audit:read')));
create policy decision_records__select__system on standing.decision_records
  for select to app_system using (true);
create policy decision_records__select__writer on standing.decision_records
  for select to writer_standing using (true);
create policy decision_records__select__kernel on standing.decision_records
  for select to standing_owner using (true);
create policy decision_records__insert__kernel on standing.decision_records
  for insert to standing_owner with check (true);

create policy decision_record_texts__select__staff on standing.decision_record_texts
  for select to authenticated using ((select app.staff_can('decision_records:read')));
create policy decision_record_texts__select__kernel on standing.decision_record_texts
  for select to standing_owner using (true);
create policy decision_record_texts__insert__kernel on standing.decision_record_texts
  for insert to standing_owner with check (true);
create policy decision_record_texts__select__retention on standing.decision_record_texts
  for select to app_retention using (true);
create policy decision_record_texts__delete__retention on standing.decision_record_texts
  for delete to app_retention using (true);

create policy evidence_items__select__staff on standing.evidence_items
  for select to authenticated using ((select app.staff_can('evidence:read', lab_org_id)));
create policy evidence_items__select__owner_visible on standing.evidence_items
  for select to authenticated
  using (subject_practitioner_id = (select app.practitioner_id())
         and exists (select 1 from standing.evidence_citations c
                      where c.evidence_item_id = evidence_items.id and c.is_practitioner_visible));
create policy evidence_items__select__system on standing.evidence_items
  for select to app_system using (true);
create policy evidence_items__select__writer on standing.evidence_items
  for select to writer_standing using (true);
create policy evidence_items__select__kernel on standing.evidence_items
  for select to standing_owner using (true);
create policy evidence_items__insert__kernel on standing.evidence_items
  for insert to standing_owner with check (true);

-- RLS helper app.cited_object_owner (18 §6.2, 35 R-086: helpers live in `app`, owned by platform_owner,
-- migrated here because they read 18's tables). Resolves the practitioner a citation is about; cited objects
-- other than Decision Records (account-review reasons, appeal attachments, messages, findings) join with
-- their tables (M8). Unknown types resolve to null, so the policy fails closed.
create function app.cited_object_owner(p_cited_by_type text, p_cited_by_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case p_cited_by_type
           when 'decision_record' then (select r.subject_practitioner_id from standing.decision_records r where r.id = p_cited_by_id)
         end
$$;
comment on function app.cited_object_owner(text, uuid) is 'Practitioner a cited object concerns (18 §6.2); null when unknown (fails closed).';
alter function app.cited_object_owner(text, uuid) owner to platform_owner;
select platform.grant_helper_execute('app.cited_object_owner(text, uuid)'::regprocedure);
create policy decision_records__select__helper on standing.decision_records
  for select to platform_owner using (true);
grant select on standing.decision_records to platform_owner;

create policy evidence_citations__select__owner_visible on standing.evidence_citations
  for select to authenticated
  using (is_practitioner_visible and (select app.cited_object_owner(cited_by_type, cited_by_id)) = (select app.practitioner_id()));
create policy evidence_citations__select__staff on standing.evidence_citations
  for select to authenticated using ((select app.staff_can('evidence:read')));
create policy evidence_citations__select__system on standing.evidence_citations
  for select to app_system using (true);
create policy evidence_citations__select__writer on standing.evidence_citations
  for select to writer_standing using (true);
create policy evidence_citations__select__kernel on standing.evidence_citations
  for select to standing_owner using (true);
create policy evidence_citations__insert__kernel on standing.evidence_citations
  for insert to standing_owner with check (true);

create policy decision_chain_days__select__auditor on standing.decision_chain_days
  for select to authenticated using ((select app.staff_can('chain:read')));
create policy decision_chain_days__select__system on standing.decision_chain_days
  for select to app_system using (true);
create policy decision_chain_days__select__writer on standing.decision_chain_days
  for select to writer_standing using (true);
create policy decision_chain_days__update__writer on standing.decision_chain_days
  for update to writer_standing using (true) with check (true);
create policy decision_chain_days__select__kernel on standing.decision_chain_days
  for select to standing_owner using (true);
create policy decision_chain_days__insert__kernel on standing.decision_chain_days
  for insert to standing_owner with check (true);

create policy decision_chain_anchors__select__auditor on standing.decision_chain_anchors
  for select to authenticated using ((select app.staff_can('chain:read')));
create policy decision_chain_anchors__select__system on standing.decision_chain_anchors
  for select to app_system using (true);
create policy decision_chain_anchors__select__writer on standing.decision_chain_anchors
  for select to writer_standing using (true);
create policy decision_chain_anchors__insert__writer on standing.decision_chain_anchors
  for insert to writer_standing with check (true);
create policy decision_chain_anchors__select__kernel on standing.decision_chain_anchors
  for select to standing_owner using (true);

create policy decision_chain_verifications__select__auditor on standing.decision_chain_verifications
  for select to authenticated using ((select app.staff_can('chain:read')));
create policy decision_chain_verifications__select__system on standing.decision_chain_verifications
  for select to app_system using (true);
create policy decision_chain_verifications__select__writer on standing.decision_chain_verifications
  for select to writer_standing using (true);
create policy decision_chain_verifications__insert__writer on standing.decision_chain_verifications
  for insert to writer_standing with check (true);
create policy decision_chain_verifications__select__kernel on standing.decision_chain_verifications
  for select to standing_owner using (true);

-- ---------------------------------------------------------------------------------------
-- Privileges (00 §5.2, 31 §8.2 M1): no UPDATE, DELETE or TRUNCATE on any ledger for any
-- request or job role; the only UPDATE on a ledger is chain_days.status for writer_standing.
-- ---------------------------------------------------------------------------------------

revoke all on all tables in schema standing from public, anon, authenticated, app_system, app_retention;

grant select on standing.reason_code_families, standing.decision_action_types, standing.reason_code_versions,
  standing.reason_codes, standing.decision_records, standing.decision_record_texts, standing.evidence_items,
  standing.evidence_citations, standing.decision_chain_days, standing.decision_chain_anchors,
  standing.decision_chain_verifications
  to authenticated, app_system, writer_standing;
revoke select on standing.decision_record_texts from app_system, writer_standing;

grant insert, update on standing.reason_code_versions to writer_standing;
grant insert, update, delete on standing.reason_codes to writer_standing;
grant update (status) on standing.decision_chain_days to writer_standing;
grant insert on standing.decision_chain_anchors, standing.decision_chain_verifications to writer_standing;

grant select, delete on standing.decision_record_texts to app_retention;

-- Pure helpers are harmless to call; everything else is granted explicitly in the kernel migration.
select platform.apply_schema_ownership('standing');
