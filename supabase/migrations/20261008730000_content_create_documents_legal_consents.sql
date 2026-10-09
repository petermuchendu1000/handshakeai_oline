-- module: content
-- class: expand
-- forward-fix: legal versions, acceptances and benchmark results are never edited by a migration; a faulty guard is
-- replaced with `create or replace` in a later content migration.
--
-- 23 Content & Benchmarks: every table of 23 §2.2 except content.copy_gates and content.copy_gate_usages
-- (20261008203000, M2) and content.cookie_consents (dropped by 35 R-127: one consent store, platform.analytics_consents).
-- Includes the v1 tables and the v2 Open Floor tables (23 §2.2 "v2 tables"), the staff masked consents view and the
-- reporting view content.rv_press_requests (34 §6.3, required for LG-PRESS-FORWARDED). Overlays: R-030 (figure
-- definition_refs on versions and benchmark results), R-093 (buckets), R-116 (copy gates elsewhere), R-127, R-129
-- (`contract_records`), R-161 (help frontmatter `context_page_ids`, `is_candid`, lab help categories; consent kinds
-- `named_to_client` and `monitoring_policy_ack`); integration rounds 2-3 (`content.ListTopicSubscribers` reads
-- update_subscriptions; `TERMS-CHANGE/withdraw`; no schema change).
--
-- Decided in build (reported):
--   * Permission codes follow 00 §5.5 verbs (iam.permissions rejects others): `legal:publish` -> `legal:approve`,
--     `benchmarks:publish` -> `benchmarks:approve`, `diligence:manage` -> `diligence:configure` (staff),
--     `diligence:request` -> `diligence:write` and `consents:manage` -> `consents:write` (lab).
--   * Staff `content:read` (23 §6) is the existing code `content:read` that 10 maps to lab roles for tenant item
--     content; it is used here as written (as the M2 copy-gate policies do) but no staff role is mapped to it in this
--     migration, because mapping it would also open tenant item content in 15 and 16 (open question for 10/23).
--   * press_requests gains `acknowledged_at`, `forwarded_at` and `closed_at`, which content.rv_press_requests needs
--     (34 §6.3: "press request, received at, forwarded at"); floor posts keep their erasable body in
--     content.floor_post_texts (23 §2.2 v2: "body (erasable companion by hash)").

create function content.set_document_audit_columns()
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

create function content.touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, pg_catalog.now());
    new.updated_at := new.created_at;
    new.lock_version := coalesce(new.lock_version, 0);
  else
    new.created_at := old.created_at;
    new.updated_at := pg_catalog.now();
    if new.lock_version is not distinct from old.lock_version then
      new.lock_version := old.lock_version + 1;
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Documents and versions (MDX registry), redirects
-- ---------------------------------------------------------------------------------------------------------
create table content.documents (
  id uuid not null default app.uuid_v7(),
  type text not null,
  page_id text,
  route text not null,
  slug text,
  locale text not null default 'en',
  audience text not null,
  field_id uuid,
  help_category text,
  context_page_ids text[] not null default '{}',
  is_candid boolean not null default false,
  faq_section text,
  source_path text not null,
  owner_staff_id uuid not null,
  review_by_on date not null,
  is_indexable boolean not null default true,
  status text not null default 'scheduled',
  current_version_id uuid,
  publish_at timestamptz,
  first_published_at timestamptz,
  retired_at timestamptz,
  retire_mode text,
  successor_document_id uuid,
  retire_reason text,
  is_outcomes_study boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_documents primary key (id),
  constraint uq_documents__route unique (route),
  constraint uq_documents__source_path unique (source_path),
  constraint fk_documents__successor_document_id foreign key (successor_document_id) references content.documents (id),
  constraint ck_documents__type check (type in ('page','field_page','service_page','story','guide','research_article','case_study','press_release','help_article','faq_entry','ownership_disclosure')),
  constraint ck_documents__page_id check (page_id ~ '^[MSL]-[0-9]{2}$'),
  constraint ck_documents__route check (route ~ '^/' and char_length(route) <= 300),
  constraint ck_documents__slug check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 120),
  constraint ck_documents__locale check (locale ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  constraint ck_documents__audience check (audience in ('practitioner','lab','everyone')),
  constraint ck_documents__help_category check (
    help_category in ('getting_started','qualifications','briefs_workspace','reviews_challenges','pay_tax','good_standing','practice_record','account_security','protected_assignments')
    or (audience = 'lab' and help_category in ('lab_delivery','lab_quality','lab_security','lab_billing','lab_access'))),
  constraint ck_documents__help_required check (type not in ('help_article','faq_entry') or help_category is not null),
  constraint ck_documents__context_page_ids check (array_to_string(context_page_ids, ',') ~ '^([MESWLA]-[0-9]{2}(,|$))*$'),
  constraint ck_documents__source_path check (source_path ~ '^content/' and char_length(source_path) <= 300),
  constraint ck_documents__status check (status in ('scheduled','published','retired')),
  constraint ck_documents__published check (status = 'scheduled' or first_published_at is not null or status = 'retired'),
  constraint ck_documents__retire_mode check (retire_mode in ('redirect','gone')),
  constraint ck_documents__retired check ((status = 'retired') = (retired_at is not null and retire_mode is not null and retire_reason is not null)),
  constraint ck_documents__successor check (retire_mode is distinct from 'redirect' or successor_document_id is not null),
  constraint ck_documents__retire_reason check (retire_reason in ('replaced','consent_withdrawn','outdated','legal','client_request'))
);
create index ix_documents__type_status on content.documents (type, status);
create index ix_documents__help_category on content.documents (help_category) where help_category is not null;
create index ix_documents__review_by_on on content.documents (review_by_on) where status = 'published';
comment on table content.documents is 'Registry of every published content page (23 §2.2, §3.1). class:mutable (written by the content sync and retirement commands); scope:public when published; retention:permanent. owner_staff_id is iam.staff_members.id; field_id is profile.fields.id (no cross-module FK)';
create trigger documents__set_audit_columns before insert or update on content.documents
  for each row execute function platform.set_audit_columns();

-- CNT-5 (content.slug_change_requires_redirect) and CNT-12 (content.outcomes_study_not_hideable).
create function content.documents_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'CONTENT.DOCUMENT_IMMUTABLE: documents are retired, never deleted' using errcode = 'restrict_violation';
  end if;
  if old.first_published_at is not null and new.slug is distinct from old.slug then
    raise exception 'CONTENT.SLUG_IMMUTABLE: a published slug never changes; publish a new document and redirect' using errcode = 'restrict_violation';
  end if;
  if old.first_published_at is not null and new.route is distinct from old.route then
    raise exception 'CONTENT.SLUG_IMMUTABLE: a published route never changes; retire with a redirect' using errcode = 'restrict_violation';
  end if;
  if old.is_outcomes_study and (new.status = 'retired' or not new.is_outcomes_study or not new.is_indexable) then
    raise exception 'CONTENT.OUTCOMES_STUDY_NOT_RETIRABLE: the outcomes study can only be corrected, never retired or hidden (C22)' using errcode = 'P0001';
  end if;
  if old.status = 'retired' and new.status <> 'retired' then
    raise exception 'CONTENT.DOCUMENT_IMMUTABLE: a retired document stays retired' using errcode = 'P0001';
  end if;
  if old.status = 'published' and new.status = 'scheduled' then
    raise exception 'CONTENT.DOCUMENT_IMMUTABLE: published -> scheduled is not a transition' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger documents__slug_immutable before update or delete on content.documents
  for each row execute function content.documents_guard();

create table content.document_versions (
  id uuid not null default app.uuid_v7(),
  document_id uuid not null,
  version_no int not null,
  git_commit_sha char(40) not null,
  source_sha256 char(64) not null,
  compiled_sha256 char(64) not null,
  release text not null,
  title text not null,
  summary text,
  frontmatter jsonb not null,
  frontmatter_schema_version int not null,
  body_text text not null,
  search_tsv tsvector not null generated always as (
    setweight(to_tsvector('english'::regconfig, title), 'A')
    || setweight(to_tsvector('english'::regconfig, coalesce(summary, '')), 'B')
    || to_tsvector('english'::regconfig, body_text)) stored,
  ledger_metric_keys text[] not null default '{}',
  figure_definition_refs jsonb not null default '[]',
  benchmark_version_ids uuid[] not null default '{}',
  copy_gate_keys text[] not null default '{}',
  consent_ids uuid[] not null default '{}',
  media_asset_ids uuid[] not null default '{}',
  account_panels text[] not null default '{}',
  authors jsonb not null default '[]',
  reading_minutes int,
  lint_result jsonb not null,
  lint_rule_version int not null,
  approved_by_staff_id uuid not null,
  published_at timestamptz not null,
  status text not null default 'published',
  correction_note text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_document_versions primary key (id),
  constraint fk_document_versions__document_id foreign key (document_id) references content.documents (id),
  constraint uq_document_versions__document_id_version_no unique (document_id, version_no),
  constraint ck_document_versions__version_no check (version_no > 0),
  constraint ck_document_versions__git_commit_sha check (git_commit_sha ~ '^[0-9a-f]{40}$'),
  constraint ck_document_versions__hashes check (source_sha256 ~ '^[0-9a-f]{64}$' and compiled_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_document_versions__release check (char_length(release) between 1 and 64),
  constraint ck_document_versions__title check (char_length(title) between 1 and 200),
  constraint ck_document_versions__summary check (char_length(summary) <= 400),
  constraint ck_document_versions__frontmatter check (jsonb_typeof(frontmatter) = 'object'),
  constraint ck_document_versions__ledger_metric_keys check (array_to_string(ledger_metric_keys, ',') ~ '^(LG-[A-Z0-9]+(-[A-Z0-9]+)*(,|$))*$'),
  -- X11 as amended by 35 R-030: every published figure carries a definition_ref of a known kind.
  constraint ck_document_versions__figure_definition_refs check (
    jsonb_typeof(figure_definition_refs) = 'array'
    and not jsonb_path_exists(figure_definition_refs, '$[*] ? (!(@.kind == "ledger_metric_version" || @.kind == "benchmark_result" || @.kind == "datasheet_field") || !exists(@.ref))')),
  constraint ck_document_versions__authors check (jsonb_typeof(authors) = 'array'),
  constraint ck_document_versions__reading_minutes check (reading_minutes > 0),
  constraint ck_document_versions__lint_result check (jsonb_typeof(lint_result) = 'object'),
  constraint ck_document_versions__status check (status in ('published','superseded','withdrawn')),
  constraint ck_document_versions__correction_note check (char_length(correction_note) <= 500)
);
create index ix_document_versions__search_tsv on content.document_versions using gin (search_tsv);
create index ix_document_versions__title_trgm on content.document_versions using gin (title extensions.gin_trgm_ops);
create index ix_document_versions__ledger_metric_keys on content.document_versions using gin (ledger_metric_keys);
create index ix_document_versions__copy_gate_keys on content.document_versions using gin (copy_gate_keys);
comment on table content.document_versions is 'One published revision built from one commit (23 §2.2, §3.2). class:versioned_document (created immutable; only status moves: published -> superseded | withdrawn, superseded -> withdrawn); scope:public when published; retention:permanent';

create function content.document_versions_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'CONTENT.VERSION_IMMUTABLE: document versions are never deleted' using errcode = 'restrict_violation';
  end if;
  if (pg_catalog.to_jsonb(new) - 'status') is distinct from (pg_catalog.to_jsonb(old) - 'status')
     or not (new.status = old.status
             or (old.status = 'published' and new.status in ('superseded','withdrawn'))
             or (old.status = 'superseded' and new.status = 'withdrawn')) then
    raise exception 'CONTENT.VERSION_IMMUTABLE: only status moves (% -> %)', old.status, new.status using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger document_versions__immutable before update or delete on content.document_versions
  for each row execute function content.document_versions_immutable();
create trigger document_versions__no_truncate before truncate on content.document_versions
  for each statement execute function platform.forbid_mutation();

alter table content.documents
  add constraint fk_documents__current_version_id foreign key (current_version_id)
  references content.document_versions (id) deferrable initially deferred;

create table content.redirects (
  id uuid not null default app.uuid_v7(),
  from_path text not null,
  to_path text,
  status_code int not null,
  reason text not null,
  document_id uuid,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_redirects primary key (id),
  constraint uq_redirects__from_path unique (from_path),
  constraint fk_redirects__document_id foreign key (document_id) references content.documents (id),
  constraint ck_redirects__paths check (from_path ~ '^/' and char_length(from_path) <= 300 and (to_path is null or (to_path ~ '^(/|https://)' and char_length(to_path) <= 500))),
  constraint ck_redirects__status_code check (status_code in (301, 410)),
  constraint ck_redirects__to_path check ((status_code = 301) = (to_path is not null)),
  constraint ck_redirects__no_self_loop check (to_path is distinct from from_path),
  constraint ck_redirects__reason check (reason in ('slug_change','retired_successor','consent_withdrawn','template_retired','legacy'))
);
comment on table content.redirects is '301 and 410 rules for retired and moved routes (23 §2.2). class:mutable; scope:public (middleware); retention:permanent';
create trigger redirects__set_audit_columns before insert or update on content.redirects
  for each row execute function platform.set_audit_columns();

-- CNT-5: no redirect chains or loops (a new target that is itself a redirect source is refused; the sync rewrites it).
create function content.redirects_no_chain()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_active and new.to_path is not null and exists (
       select 1 from content.redirects r where r.from_path = new.to_path and r.is_active and r.id <> new.id) then
    raise exception 'CONTENT.REDIRECT_LOOP: % already redirects; point to the final target', new.to_path using errcode = '22023';
  end if;
  if new.is_active and exists (select 1 from content.redirects r where r.to_path = new.from_path and r.is_active and r.id <> new.id) then
    raise exception 'CONTENT.REDIRECT_LOOP: % is the target of another redirect; rewrite that redirect to the final target', new.from_path
      using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger redirects__no_chain before insert or update on content.redirects
  for each row execute function content.redirects_no_chain();

-- ---------------------------------------------------------------------------------------------------------
-- Legal hub: documents, immutable versions, acceptances (C19, C3)
-- ---------------------------------------------------------------------------------------------------------
create table content.legal_documents (
  id uuid not null default app.uuid_v7(),
  key text not null,
  page_id text not null,
  route text not null,
  audience text not null,
  hub_group text not null,
  owner_staff_id uuid not null,
  current_version_id uuid,
  pending_version_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_legal_documents primary key (id),
  constraint uq_legal_documents__key unique (key),
  constraint uq_legal_documents__route unique (route),
  constraint ck_legal_documents__key check (key in ('terms','privacy','privacy_practitioners','privacy_requests_form','practitioner_agreement','client_terms','dpa','cookies','subprocessors','accessibility','referral_terms','responsible_disclosure','work_log_policy')),
  constraint ck_legal_documents__page_id check (page_id ~ '^[MS]-[0-9]{2}$'),
  constraint ck_legal_documents__route check (route ~ '^/' and char_length(route) <= 200),
  constraint ck_legal_documents__audience check (audience in ('everyone','practitioners','labs')),
  constraint ck_legal_documents__hub_group check (hub_group in ('everyone','practitioners','labs','security')),
  constraint ck_legal_documents__pointers check (current_version_id is null or pending_version_id is null or current_version_id <> pending_version_id)
);
comment on table content.legal_documents is 'Legal hub documents (23 §2.2). class:mutable (pointers); scope:public; retention:permanent';
create trigger legal_documents__set_audit_columns before insert or update on content.legal_documents
  for each row execute function platform.set_audit_columns();

create table content.legal_document_versions (
  id uuid not null default app.uuid_v7(),
  legal_document_id uuid not null,
  version_no int not null,
  version_label text not null,
  effective_on date not null,
  published_at timestamptz not null,
  is_material boolean not null,
  non_material_reason text,
  plain_summary jsonb not null,
  change_summary text not null,
  source_sha256 char(64) not null,
  git_commit_sha char(40) not null,
  pdf_file_id uuid,
  docx_file_id uuid,
  approved_by_staff_id uuid not null,
  decision_record_id uuid,
  status text not null,
  superseded_at timestamptz,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_legal_document_versions primary key (id),
  constraint fk_legal_document_versions__legal_document_id foreign key (legal_document_id) references content.legal_documents (id),
  constraint uq_legal_document_versions__doc_version_no unique (legal_document_id, version_no),
  constraint uq_legal_document_versions__doc_label unique (legal_document_id, version_label),
  constraint ck_legal_document_versions__version_no check (version_no > 0),
  constraint ck_legal_document_versions__version_label check (version_label ~ '^v[0-9]+\.[0-9]+$'),
  constraint ck_legal_document_versions__non_material_reason check (char_length(non_material_reason) <= 500 and (is_material or version_no = 1 or non_material_reason is not null)),
  constraint ck_legal_document_versions__plain_summary check (jsonb_typeof(plain_summary) = 'array' and jsonb_array_length(plain_summary) between 1 and 8),
  constraint ck_legal_document_versions__change_summary check (char_length(change_summary) between 1 and 500),
  constraint ck_legal_document_versions__hashes check (source_sha256 ~ '^[0-9a-f]{64}$' and git_commit_sha ~ '^[0-9a-f]{40}$'),
  constraint ck_legal_document_versions__status check (status in ('scheduled','in_force','superseded','withdrawn')),
  constraint ck_legal_document_versions__superseded check ((status = 'superseded') = (superseded_at is not null))
);
create unique index uq_legal_document_versions__one_in_force on content.legal_document_versions (legal_document_id) where status = 'in_force';
create unique index uq_legal_document_versions__one_scheduled on content.legal_document_versions (legal_document_id) where status = 'scheduled';
comment on table content.legal_document_versions is 'Legal document versions (23 §2.2, §3.3; C19). class:versioned_document (immutable once created; only status advances and rendered PDF/DOCX ids are set once); scope:public, every version linkable; retention:permanent';

-- CNT-3 (content.legal_versions_immutable): text, dates and approvals never change; status moves
-- scheduled -> in_force | withdrawn and in_force -> superseded; rendered files are attached once. Practitioner-facing
-- material versions carry a Decision Record (TERMS-CHANGE/publish, 00 §12.1).
create function content.legal_document_versions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_key text;
begin
  if tg_op = 'DELETE' then
    raise exception 'CONTENT.LEGAL_VERSION_IMMUTABLE: legal versions are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    select d.key into v_key from content.legal_documents d where d.id = new.legal_document_id;
    if new.is_material and new.version_no > 1
       and v_key in ('practitioner_agreement','terms','privacy_practitioners','referral_terms','work_log_policy')
       and new.decision_record_id is null then
      raise exception 'CONTENT.DECISION_RECORD_REQUIRED: a material change to practitioner-facing terms needs a Decision Record' using errcode = 'P0001';
    end if;
    if new.status not in ('scheduled','in_force') then
      raise exception 'CONTENT.LEGAL_VERSION_IMMUTABLE: a version is created scheduled or in force' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (pg_catalog.to_jsonb(new) - array['status','superseded_at','pdf_file_id','docx_file_id'])
     is distinct from (pg_catalog.to_jsonb(old) - array['status','superseded_at','pdf_file_id','docx_file_id'])
     or (old.pdf_file_id is not null and new.pdf_file_id is distinct from old.pdf_file_id)
     or (old.docx_file_id is not null and new.docx_file_id is distinct from old.docx_file_id)
     or not (new.status = old.status
             or (old.status = 'scheduled' and new.status in ('in_force','withdrawn'))
             or (old.status = 'in_force' and new.status = 'superseded')) then
    raise exception 'CONTENT.LEGAL_VERSION_IMMUTABLE: legal document versions are immutable (% -> %)', old.status, new.status
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger legal_document_versions__immutable before insert or update or delete on content.legal_document_versions
  for each row execute function content.legal_document_versions_guard();
create trigger legal_document_versions__no_truncate before truncate on content.legal_document_versions
  for each statement execute function platform.forbid_mutation();

alter table content.legal_documents
  add constraint fk_legal_documents__current_version_id foreign key (current_version_id) references content.legal_document_versions (id) deferrable initially deferred,
  add constraint fk_legal_documents__pending_version_id foreign key (pending_version_id) references content.legal_document_versions (id) deferrable initially deferred;

create table content.legal_acceptances (
  id uuid not null default app.uuid_v7(),
  user_id uuid not null,
  legal_document_version_id uuid not null,
  context text not null,
  page_id text not null,
  text_sha256 char(64) not null,
  accepted_at timestamptz not null default now(),
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_legal_acceptances primary key (id),
  constraint fk_legal_acceptances__legal_document_version_id foreign key (legal_document_version_id) references content.legal_document_versions (id),
  constraint uq_legal_acceptances__user_version_context unique (user_id, legal_document_version_id, context),
  constraint ck_legal_acceptances__context check (context in ('sign_up','lab_sign_up','change_acknowledgement','form_submission')),
  constraint ck_legal_acceptances__page_id check (page_id ~ '^[MESWLA]-[0-9]{2}$'),
  constraint ck_legal_acceptances__text_sha256 check (text_sha256 ~ '^[0-9a-f]{64}$')
);
comment on table content.legal_acceptances is 'General-terms acknowledgements (23 §2.2). class:append_only; scope:owner+staff; retention:contract_records (35 R-129). user_id is iam.users.id';
create trigger legal_acceptances__append_only before update or delete on content.legal_acceptances
  for each row execute function platform.forbid_mutation();
create trigger legal_acceptances__no_truncate before truncate on content.legal_acceptances
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- Consents (C11, C13, C21; 35 R-161) and media assets
-- ---------------------------------------------------------------------------------------------------------
create table content.consents (
  id uuid not null default app.uuid_v7(),
  consent_type text not null,
  subject_kind text not null,
  practitioner_id uuid,
  lab_org_id uuid,
  external_person_name text,
  external_person_email text,
  scope jsonb not null default '{}',
  consent_text_sha256 char(64) not null,
  granted_via text not null,
  evidence_file_id uuid,
  granted_at timestamptz not null default now(),
  expires_on date,
  is_paid_contribution boolean not null default false,
  status text not null default 'active',
  revoked_at timestamptz,
  revoke_reason text,
  withdrawal_due_at timestamptz,
  withdrawal_completed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_consents primary key (id),
  constraint uq_consents__lab_org_id__id unique (lab_org_id, id),
  constraint ck_consents__consent_type check (consent_type in ('story_portrait','story_quote','story_video','named_credit_research','named_credit_case','open_door_press','case_study_naming','client_logo','client_quote','named_to_client','monitoring_policy_ack')),
  constraint ck_consents__subject_kind check (subject_kind in ('practitioner','lab_org','external_person')),
  constraint ck_consents__subject check (
    (subject_kind = 'practitioner' and practitioner_id is not null and lab_org_id is null)
    or (subject_kind = 'lab_org' and lab_org_id is not null and practitioner_id is null)
    or (subject_kind = 'external_person' and practitioner_id is null and lab_org_id is null)),
  -- Lab consents are about the lab's own name, logo or quote; practitioner consents about the practitioner.
  constraint ck_consents__type_subject check (
    (consent_type in ('case_study_naming','client_logo','client_quote') and subject_kind = 'lab_org')
    or (consent_type in ('named_to_client','monitoring_policy_ack','named_credit_research','named_credit_case','open_door_press') and subject_kind = 'practitioner')
    or (consent_type in ('story_portrait','story_quote','story_video') and subject_kind in ('practitioner','external_person'))),
  -- named_to_client is per client (35 R-161): the client's lab_org_id sits in scope.
  constraint ck_consents__named_to_client check (consent_type <> 'named_to_client' or scope ? 'lab_org_id'),
  constraint ck_consents__external_person check (subject_kind <> 'external_person' or evidence_file_id is not null),
  constraint ck_consents__external_columns check (subject_kind = 'external_person' or (external_person_name is null and external_person_email is null)),
  constraint ck_consents__scope check (jsonb_typeof(scope) = 'object'),
  constraint ck_consents__consent_text_sha256 check (consent_text_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_consents__granted_via check (granted_via in ('in_app','signed_form','email_confirmation','lab_admin_in_portal')),
  constraint ck_consents__status check (status in ('active','revoked','expired')),
  constraint ck_consents__revoked check ((status = 'revoked') = (revoked_at is not null) and (status = 'active' or withdrawal_due_at is not null)),
  constraint ck_consents__revoke_reason check (char_length(revoke_reason) <= 300)
);
create index ix_consents__practitioner_id on content.consents (practitioner_id) where practitioner_id is not null;
create index ix_consents__lab_org_id on content.consents (lab_org_id) where lab_org_id is not null;
create index ix_consents__status_withdrawal_due_at on content.consents (status, withdrawal_due_at) where status = 'revoked';
comment on table content.consents is 'Recorded, revocable permission to publish a person''s likeness, words or name, or a lab''s name (23 §2.2, §3.4). class:mutable (status only; grant facts immutable); scope:subject+staff; retention:consent_record';
create trigger consents__set_audit_columns before insert or update on content.consents
  for each row execute function platform.set_audit_columns();

create function content.consents_grant_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_mutable constant text[] := array['status','revoked_at','revoke_reason','withdrawal_due_at','withdrawal_completed_at',
                                     'external_person_name','external_person_email','updated_at','updated_by','lock_version'];
begin
  if tg_op = 'DELETE' then
    raise exception 'CONTENT.CONSENT_IMMUTABLE: consents are revoked, never deleted' using errcode = 'restrict_violation';
  end if;
  if (pg_catalog.to_jsonb(new) - v_mutable) is distinct from (pg_catalog.to_jsonb(old) - v_mutable) then
    raise exception 'CONTENT.CONSENT_IMMUTABLE: the grant facts of a consent never change' using errcode = 'restrict_violation';
  end if;
  if (new.external_person_name is not null and new.external_person_name is distinct from old.external_person_name)
     or (new.external_person_email is not null and new.external_person_email is distinct from old.external_person_email) then
    raise exception 'CONTENT.CONSENT_IMMUTABLE: external contact columns may only be erased' using errcode = 'restrict_violation';
  end if;
  if old.status <> 'active' and new.status <> old.status then
    raise exception 'CONTENT.CONSENT_TRANSITION_INVALID: % is terminal', old.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger consents__grant_immutable before update or delete on content.consents
  for each row execute function content.consents_grant_immutable();

create view content.consents_masked_v with (security_invoker = true, security_barrier = true) as
  select c.id, c.consent_type, c.subject_kind, c.practitioner_id, c.lab_org_id,
         case when (select app.staff_can('content:reveal_pii')) then c.external_person_name
              when c.external_person_name is null then null else pg_catalog.left(c.external_person_name, 1) || '…' end as external_person_name,
         case when (select app.staff_can('content:reveal_pii')) then c.external_person_email
              when c.external_person_email is null then null else '…@' || pg_catalog.split_part(c.external_person_email, '@', 2) end as external_person_email,
         c.scope, c.granted_via, c.granted_at, c.expires_on, c.is_paid_contribution, c.status, c.revoked_at, c.withdrawal_due_at,
         c.withdrawal_completed_at
    from content.consents c;
comment on view content.consents_masked_v is 'Access view (23 §6.2): external person columns masked unless content:reveal_pii.';

create table content.media_assets (
  id uuid not null default app.uuid_v7(),
  kind text not null,
  file_id uuid not null,
  alt_text text not null,
  caption text,
  transcript_file_id uuid,
  captions_file_id uuid,
  consent_id uuid,
  rights text not null,
  licence_expires_on date,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_media_assets primary key (id),
  constraint fk_media_assets__consent_id foreign key (consent_id) references content.consents (id),
  constraint ck_media_assets__kind check (kind in ('portrait','video','audio','image','logo','figure','document')),
  constraint ck_media_assets__alt_text check (char_length(alt_text) between 1 and 300),
  constraint ck_media_assets__caption check (char_length(caption) <= 500),
  constraint ck_media_assets__accessible check (kind not in ('video','audio') or (transcript_file_id is not null and captions_file_id is not null)),
  constraint ck_media_assets__rights check (rights in ('owned','licensed','consented')),
  -- CNT-6 (content.named_person_requires_consent): portraits, consented media and client logos rely on a consent.
  constraint ck_media_assets__consent check (
    (kind <> 'portrait' and rights <> 'consented' and not (kind = 'logo' and rights <> 'owned')) or consent_id is not null),
  constraint ck_media_assets__status check (status in ('active','withdrawn'))
);
comment on table content.media_assets is 'Portraits, videos, logos and figures used by content (23 §2.2). class:mutable; scope:public when used by published content, else staff; retention:consent_record. file_id is platform.files.id (R2 public-assets)';
create trigger media_assets__set_audit_columns before insert or update on content.media_assets
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- Feedback and subscriptions
-- ---------------------------------------------------------------------------------------------------------
create table content.article_feedback (
  id uuid not null default app.uuid_v7(),
  document_version_id uuid not null,
  surface text not null,
  is_helpful boolean not null,
  comment text,
  user_id uuid,
  session_hash char(64) not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_article_feedback primary key (id),
  constraint fk_article_feedback__document_version_id foreign key (document_version_id) references content.document_versions (id),
  constraint uq_article_feedback__version_session unique (document_version_id, session_hash),
  constraint ck_article_feedback__surface check (surface in ('public','in_app')),
  constraint ck_article_feedback__comment check (char_length(comment) <= 500),
  constraint ck_article_feedback__session_hash check (session_hash ~ '^[0-9a-f]{64}$')
);
comment on table content.article_feedback is '"Was this helpful?" votes (23 §2.2). class:append_only (retention-deletable after 13 months); scope:staff; retention:content_feedback. No IP stored';
create trigger article_feedback__append_only before update or delete on content.article_feedback
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger article_feedback__no_truncate before truncate on content.article_feedback
  for each statement execute function platform.forbid_mutation();

create table content.update_subscriptions (
  id uuid not null default app.uuid_v7(),
  topic text not null,
  user_id uuid,
  lab_org_id uuid,
  email text,
  email_sha256 char(64) not null,
  status text not null default 'pending_confirmation',
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lock_version int not null default 0,
  constraint pk_update_subscriptions primary key (id),
  constraint uq_update_subscriptions__lab_org_id__id unique (lab_org_id, id),
  constraint uq_update_subscriptions__topic_email_sha256 unique (topic, email_sha256),
  constraint ck_update_subscriptions__topic check (topic in ('research','subprocessors','ownership','legal_changes')),
  constraint ck_update_subscriptions__email check ((user_id is not null or email is not null) and (email is null or (char_length(email) <= 320 and email like '%@%'))),
  constraint ck_update_subscriptions__email_sha256 check (email_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_update_subscriptions__status check (status in ('pending_confirmation','active','unsubscribed')),
  constraint ck_update_subscriptions__confirmed check (status <> 'active' or confirmed_at is not null),
  constraint ck_update_subscriptions__unsubscribed check ((status = 'unsubscribed') = (unsubscribed_at is not null))
);
comment on table content.update_subscriptions is 'Double-opt-in topic subscriptions (23 §2.2, §3.8). class:mutable (hard-deleted by app_retention 30 days after unsubscribe); scope:owner+staff; retention:subscriber_contact';
create trigger update_subscriptions__touch before insert or update on content.update_subscriptions
  for each row execute function content.touch();

-- ---------------------------------------------------------------------------------------------------------
-- Benchmarks (M-41, M-42; C16 D-80; R-030)
-- ---------------------------------------------------------------------------------------------------------
create table content.benchmarks (
  id uuid not null default app.uuid_v7(),
  slug text not null,
  title text not null,
  task_family text not null,
  field_ids uuid[] not null default '{}',
  description text not null,
  licence text not null,
  owner_staff_id uuid not null,
  status text not null default 'draft',
  current_version_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_benchmarks primary key (id),
  constraint uq_benchmarks__slug unique (slug),
  constraint ck_benchmarks__slug check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint ck_benchmarks__title check (char_length(title) between 1 and 200),
  constraint ck_benchmarks__task_family check (task_family in ('pairwise_preference','rubric_grading','reference_response','verifier','agreement_ceiling','other')),
  constraint ck_benchmarks__description check (char_length(description) between 1 and 2000),
  constraint ck_benchmarks__licence check (char_length(licence) between 1 and 60),
  constraint ck_benchmarks__status check (status in ('draft','published','retired')),
  constraint ck_benchmarks__published check (status = 'draft' or current_version_id is not null)
);
comment on table content.benchmarks is 'Published evaluation tasks (23 §2.2, §3.5). class:mutable; scope:public when published; retention:permanent';
create trigger benchmarks__set_audit_columns before insert or update on content.benchmarks
  for each row execute function platform.set_audit_columns();

create table content.benchmark_versions (
  id uuid not null default app.uuid_v7(),
  benchmark_id uuid not null,
  version_no int not null,
  method_document_id uuid,
  method_version text not null,
  scoring_spec jsonb not null,
  scoring_spec_schema_version int not null,
  dataset_file_id uuid,
  dataset_sha256 char(64),
  item_count int not null,
  is_dataset_public boolean not null default false,
  uses_client_data boolean not null,
  client_consent_ids uuid[] not null default '{}',
  min_n_items int not null,
  released_on date,
  status text not null default 'draft',
  retraction_note text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_benchmark_versions primary key (id),
  constraint fk_benchmark_versions__benchmark_id foreign key (benchmark_id) references content.benchmarks (id),
  constraint fk_benchmark_versions__method_document_id foreign key (method_document_id) references content.documents (id),
  constraint uq_benchmark_versions__benchmark_id__version_no unique (benchmark_id, version_no),
  constraint ck_benchmark_versions__version_no check (version_no > 0),
  constraint ck_benchmark_versions__method_version check (char_length(method_version) between 1 and 60),
  constraint ck_benchmark_versions__scoring_spec check (jsonb_typeof(scoring_spec) = 'object' and scoring_spec ? 'metrics'),
  constraint ck_benchmark_versions__dataset check ((dataset_file_id is null) = (dataset_sha256 is null) and (dataset_sha256 is null or dataset_sha256 ~ '^[0-9a-f]{64}$')),
  constraint ck_benchmark_versions__public_dataset check (not is_dataset_public or dataset_file_id is not null),
  constraint ck_benchmark_versions__item_count check (item_count >= 0 and min_n_items >= 1),
  constraint ck_benchmark_versions__status check (status in ('draft','published','superseded','retracted')),
  constraint ck_benchmark_versions__published check (status = 'draft' or (method_document_id is not null and released_on is not null)),
  -- CNT-8 (content.client_data_dataset_requires_consent, D-80).
  constraint ck_benchmark_versions__client_data_consent check (
    status = 'draft' or not (uses_client_data and is_dataset_public) or cardinality(client_consent_ids) >= 1),
  constraint ck_benchmark_versions__retracted check ((status = 'retracted') = (retraction_note is not null) and char_length(retraction_note) <= 2000)
);
create unique index uq_benchmark_versions__one_published on content.benchmark_versions (benchmark_id) where status = 'published';
comment on table content.benchmark_versions is 'Benchmark versions (23 §2.2, §3.6). class:versioned_document (mutable while draft; immutable from published, status moves to superseded or retracted); scope:public when published; retention:permanent';
create trigger benchmark_versions__set_audit_columns before insert or update on content.benchmark_versions
  for each row execute function content.set_document_audit_columns();

create function content.benchmark_versions_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'CONTENT.BENCHMARK_VERSION_FROZEN: version % is %', old.version_no, old.status using errcode = 'restrict_violation';
    end if;
    return old;
  end if;
  if old.status = 'draft' then
    if new.status not in ('draft','published') then
      raise exception 'CONTENT.BENCHMARK_TRANSITION_INVALID: draft -> %', new.status using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (pg_catalog.to_jsonb(new) - array['status','retraction_note','updated_at','updated_by'])
     is distinct from (pg_catalog.to_jsonb(old) - array['status','retraction_note','updated_at','updated_by'])
     or (old.retraction_note is not null and new.retraction_note is distinct from old.retraction_note)
     or not (new.status = old.status
             or (old.status = 'published' and new.status in ('superseded','retracted'))
             or (old.status = 'superseded' and new.status = 'retracted')) then
    raise exception 'CONTENT.BENCHMARK_VERSION_FROZEN: a % version is immutable', old.status using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger benchmark_versions__freeze before update or delete on content.benchmark_versions
  for each row execute function content.benchmark_versions_freeze();
create trigger benchmark_versions__no_truncate before truncate on content.benchmark_versions
  for each statement execute function platform.forbid_mutation();

alter table content.benchmarks
  add constraint fk_benchmarks__current_version_id foreign key (current_version_id) references content.benchmark_versions (id) deferrable initially deferred;

create table content.benchmark_results (
  id uuid not null default app.uuid_v7(),
  benchmark_version_id uuid not null,
  subject_kind text not null,
  subject_name text not null,
  subject_version text,
  subject_released_on date,
  metric_key text not null,
  value numeric(12,6) not null,
  ci_low numeric(12,6),
  ci_high numeric(12,6),
  n_items int not null,
  n_raters int,
  source text not null,
  source_ref text,
  definition_ref text not null,
  evaluated_on date not null,
  corrects_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_benchmark_results primary key (id),
  constraint fk_benchmark_results__benchmark_version_id foreign key (benchmark_version_id) references content.benchmark_versions (id),
  constraint fk_benchmark_results__corrects_id foreign key (corrects_id) references content.benchmark_results (id),
  -- CNT-7 (content.no_individual_human_rows): humans appear only as panels or ceilings, with n raters >= 5 (00 §4).
  constraint ck_benchmark_results__subject_kind check (subject_kind in ('model','expert_panel','expert_ceiling','baseline')),
  constraint ck_benchmark_results__human_aggregate check (subject_kind not in ('expert_panel','expert_ceiling') or n_raters >= 5),
  constraint ck_benchmark_results__subject_name check (char_length(subject_name) between 1 and 120),
  constraint ck_benchmark_results__metric_key check (metric_key ~ '^[a-z][a-z0-9_]{0,60}$'),
  constraint ck_benchmark_results__ci check ((ci_low is null) = (ci_high is null) and (ci_low is null or (ci_low <= value and value <= ci_high))),
  constraint ck_benchmark_results__n check (n_items >= 1 and (n_raters is null or n_raters >= 1)),
  constraint ck_benchmark_results__source check (source in ('measured_by_us','reported_by_vendor')),
  constraint ck_benchmark_results__definition_ref check (char_length(definition_ref) between 1 and 120)
);
create index ix_benchmark_results__version_metric_value on content.benchmark_results (benchmark_version_id, metric_key, value);
comment on table content.benchmark_results is 'Leaderboard rows (23 §2.2; X11 definition_ref per 35 R-030). class:append_only (insert only while the version is draft); scope:public when the version is published; retention:permanent';
create trigger benchmark_results__append_only before update or delete on content.benchmark_results
  for each row execute function platform.forbid_mutation();
create trigger benchmark_results__no_truncate before truncate on content.benchmark_results
  for each statement execute function platform.forbid_mutation();

-- CNT-7 (content.benchmark_results_immutable): rows are inserted only while their version is a draft, meet the version's
-- minimum n and name a metric of its scoring spec.
create function content.benchmark_results_version_draft_only()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v content.benchmark_versions;
begin
  select * into v from content.benchmark_versions b where b.id = new.benchmark_version_id;
  if v.status <> 'draft' then
    raise exception 'CONTENT.BENCHMARK_VERSION_FROZEN: results are recorded only while the version is a draft' using errcode = 'restrict_violation';
  end if;
  if new.n_items < v.min_n_items then
    raise exception 'CONTENT.N_TOO_SMALL: % items is below the version minimum %', new.n_items, v.min_n_items using errcode = '22023';
  end if;
  if not (v.scoring_spec -> 'metrics' ? new.metric_key) and not exists (
       select 1 from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(v.scoring_spec -> 'metrics') = 'array' then v.scoring_spec -> 'metrics' else '[]'::jsonb end) m
        where m ->> 'key' = new.metric_key) then
    raise exception 'CONTENT.METRIC_UNKNOWN: % is not in the scoring spec', new.metric_key using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger benchmark_results__version_draft_only before insert on content.benchmark_results
  for each row execute function content.benchmark_results_version_draft_only();

-- ---------------------------------------------------------------------------------------------------------
-- Diligence library and document requests (L-26, M-32; C16)
-- ---------------------------------------------------------------------------------------------------------
create table content.diligence_documents (
  id uuid not null default app.uuid_v7(),
  series_key text not null,
  category text not null,
  title text not null,
  version_label text not null,
  document_on date,
  status_line text not null,
  access_mode text not null,
  file_id uuid,
  jurisdiction text,
  owner_staff_id uuid not null,
  expected_on date,
  status text not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_diligence_documents primary key (id),
  constraint uq_diligence_documents__series_key__version_label unique (series_key, version_label),
  constraint ck_diligence_documents__series_key check (series_key ~ '^[a-z][a-z0-9_]{1,80}$'),
  constraint ck_diligence_documents__category check (category in ('ownership','governance','exclusivity','security_attestation','segregation','subprocessors','insurance','classification_opinion','practitioner_agreement','ip_provenance','authenticity_policy','ai_act_support','open_ledger','litigation','policy','questionnaire_prefill')),
  constraint ck_diligence_documents__title check (char_length(title) between 1 and 200),
  constraint ck_diligence_documents__version_label check (char_length(version_label) between 1 and 40),
  constraint ck_diligence_documents__status_line check (char_length(status_line) between 1 and 200),
  constraint ck_diligence_documents__access_mode check (access_mode in ('public','signed_in_lab','nda_request','on_call')),
  constraint ck_diligence_documents__file check (file_id is not null or status = 'pending' or access_mode = 'on_call' or status = 'withdrawn'),
  constraint ck_diligence_documents__jurisdiction check (jurisdiction ~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$'),
  constraint ck_diligence_documents__status check (status in ('pending','current','superseded','withdrawn')),
  -- C16: a pending document states when it is expected (D-14).
  constraint ck_diligence_documents__pending check (status <> 'pending' or expected_on is not null)
);
create unique index uq_diligence_documents__series_current on content.diligence_documents (series_key) where status = 'current';
comment on table content.diligence_documents is 'L-26 and M-32 diligence library, one row per document version (23 §2.2, §3.7). class:versioned_document (pending rows mutable; afterwards only status moves); scope:by access mode; retention:permanent';
create trigger diligence_documents__set_audit_columns before insert or update on content.diligence_documents
  for each row execute function content.set_document_audit_columns();

create function content.diligence_documents_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'CONTENT.DILIGENCE_IMMUTABLE: diligence documents are withdrawn, never deleted' using errcode = 'restrict_violation';
  end if;
  if old.status = 'pending' then
    if new.status not in ('pending','current','withdrawn') or new.series_key <> old.series_key then
      raise exception 'CONTENT.DILIGENCE_TRANSITION_INVALID: pending -> %', new.status using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (pg_catalog.to_jsonb(new) - array['status','updated_at','updated_by']) is distinct from (pg_catalog.to_jsonb(old) - array['status','updated_at','updated_by'])
     or not (new.status = old.status or (old.status = 'current' and new.status in ('superseded','withdrawn'))) then
    raise exception 'CONTENT.DILIGENCE_IMMUTABLE: a % document is immutable', old.status using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger diligence_documents__guard before update or delete on content.diligence_documents
  for each row execute function content.diligence_documents_guard();

create table content.document_requests (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  requester_kind text not null,
  lab_org_id uuid,
  lead_id uuid,
  requester_user_id uuid,
  contact_name text,
  contact_email text,
  organisation_name text,
  request_type text not null,
  questionnaire_file_id uuid,
  response_file_ids uuid[] not null default '{}',
  nda_status text not null default 'not_required',
  nda_envelope_ref text,
  status text not null default 'submitted',
  decline_reason text,
  assigned_staff_id uuid,
  due_at timestamptz not null,
  submitted_at timestamptz not null default now(),
  fulfilled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lock_version int not null default 0,
  constraint pk_document_requests primary key (id),
  constraint uq_document_requests__lab_org_id_id unique (lab_org_id, id),
  constraint uq_document_requests__ref unique (ref),
  constraint ck_document_requests__ref check (ref ~ '^DQ-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_document_requests__requester_kind check (requester_kind in ('lab_member','prospect')),
  constraint ck_document_requests__requester check (
    (requester_kind = 'lab_member' and lab_org_id is not null and requester_user_id is not null)
    or (requester_kind = 'prospect' and contact_name is not null and contact_email is not null)),
  constraint ck_document_requests__contact check (char_length(contact_name) <= 200 and char_length(contact_email) <= 320),
  constraint ck_document_requests__organisation_name check (char_length(organisation_name) <= 200),
  constraint ck_document_requests__request_type check (request_type in ('documents','questionnaire','diligence_call')),
  constraint ck_document_requests__nda_status check (nda_status in ('not_required','pending','signed')),
  constraint ck_document_requests__nda_envelope_ref check (char_length(nda_envelope_ref) <= 200),
  constraint ck_document_requests__status check (status in ('submitted','nda_pending','in_progress','fulfilled','declined','withdrawn')),
  -- CNT-10 (content.nda_documents_require_signed_nda): no fulfilment while an NDA is outstanding.
  constraint ck_document_requests__nda_before_fulfilment check (status <> 'fulfilled' or (nda_status in ('not_required','signed') and fulfilled_at is not null)),
  constraint ck_document_requests__nda_pending check (status <> 'nda_pending' or nda_status = 'pending'),
  constraint ck_document_requests__declined check (status <> 'declined' or decline_reason is not null),
  constraint ck_document_requests__decline_reason check (char_length(decline_reason) <= 500)
);
create index ix_document_requests__status__due_at on content.document_requests (status, due_at);
comment on table content.document_requests is 'Diligence document requests, questionnaires and calls (23 §2.2, §3.9). class:mutable; scope:tenant (when lab_org_id is set)+staff; retention:contact_request';
create trigger document_requests__touch before insert or update on content.document_requests
  for each row execute function content.touch();

create table content.document_request_items (
  id uuid not null default app.uuid_v7(),
  document_request_id uuid not null,
  diligence_document_id uuid not null,
  released_at timestamptz,
  constraint pk_document_request_items primary key (id),
  constraint fk_document_request_items__document_request_id foreign key (document_request_id) references content.document_requests (id),
  constraint fk_document_request_items__diligence_document_id foreign key (diligence_document_id) references content.diligence_documents (id),
  constraint uq_document_request_items__request_document unique (document_request_id, diligence_document_id)
);
comment on table content.document_request_items is 'Documents requested in a diligence request (23 §2.2). class:mutable (child of document_requests); scope:as parent; retention:contact_request';

-- CNT-10: an item under NDA is released only after the request's NDA is signed.
create function content.document_request_items_release_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.released_at is not null and exists (
       select 1 from content.diligence_documents d, content.document_requests r
        where d.id = new.diligence_document_id and r.id = new.document_request_id
          and d.access_mode = 'nda_request' and r.nda_status <> 'signed') then
    raise exception 'CONTENT.NDA_REQUIRED: this document is released only after a signed NDA' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger document_request_items__release_guard before insert or update on content.document_request_items
  for each row execute function content.document_request_items_release_guard();

-- ---------------------------------------------------------------------------------------------------------
-- Press requests and Open Door (M-23, C21): no reply tracking by design (CNT-11)
-- ---------------------------------------------------------------------------------------------------------
create table content.press_requests (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  request_kind text not null,
  name text not null,
  outlet text not null,
  beat text,
  email text not null,
  topic text not null,
  field_id uuid,
  deadline_on date,
  status text not null default 'submitted',
  ack_due_at timestamptz not null,
  acknowledged_at timestamptz,
  forwarded_at timestamptz,
  closed_at timestamptz,
  forwarded_count int not null default 0,
  decline_reason text,
  assigned_staff_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lock_version int not null default 0,
  constraint pk_press_requests primary key (id),
  constraint uq_press_requests__ref unique (ref),
  constraint ck_press_requests__ref check (ref ~ '^OD-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_press_requests__request_kind check (request_kind in ('press_desk','open_door')),
  constraint ck_press_requests__texts check (char_length(name) between 1 and 200 and char_length(outlet) between 1 and 200
    and char_length(beat) <= 200 and char_length(email) between 3 and 320 and char_length(topic) between 1 and 2000),
  constraint ck_press_requests__status check (status in ('submitted','acknowledged','matching','forwarded','closed','declined')),
  constraint ck_press_requests__forwarded check (status <> 'forwarded' or (forwarded_at is not null and forwarded_count >= 1 and request_kind = 'open_door')),
  constraint ck_press_requests__forwarded_count check (forwarded_count >= 0),
  -- C21: never "unfavourable outlet"; reasons from a fixed list.
  constraint ck_press_requests__decline_reason check (decline_reason in ('out_of_scope','duplicate','spam')),
  constraint ck_press_requests__declined check ((status = 'declined') = (decline_reason is not null))
);
create index ix_press_requests__status__ack_due_at on content.press_requests (status, ack_due_at);
comment on table content.press_requests is 'Press desk and Open Door requests (23 §2.2, §3.10; C21). class:mutable; scope:staff; retention:contact_request. No column records who replied (CNT-11)';
create trigger press_requests__touch before insert or update on content.press_requests
  for each row execute function content.touch();

-- ---------------------------------------------------------------------------------------------------------
-- Open Floor (v2, M-17, C12): threads, posts and erasable post bodies
-- ---------------------------------------------------------------------------------------------------------
create table content.floor_threads (
  id uuid not null default app.uuid_v7(),
  field_id uuid not null,
  title text not null,
  author_practitioner_id uuid not null,
  status text not null default 'open',
  moderation_action_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lock_version int not null default 0,
  constraint pk_floor_threads primary key (id),
  constraint ck_floor_threads__title check (char_length(title) between 1 and 200),
  constraint ck_floor_threads__status check (status in ('open','locked','removed')),
  -- Removal only through 25's DecideModerationReport, with a public log entry.
  constraint ck_floor_threads__removed check (status <> 'removed' or moderation_action_id is not null)
);
comment on table content.floor_threads is 'Open Floor threads (23 §2.2 v2, M-17). class:mutable; scope:practitioners (pseudonymous display)+staff; retention:account_pii';
create trigger floor_threads__touch before insert or update on content.floor_threads for each row execute function content.touch();

create table content.floor_post_texts (
  id uuid not null default app.uuid_v7(),
  text_sha256 char(64) not null,
  salt bytea not null,
  body text not null,
  author_practitioner_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_floor_post_texts primary key (id),
  constraint uq_floor_post_texts__text_sha256 unique (text_sha256),
  constraint ck_floor_post_texts__salt check (octet_length(salt) = 16),
  constraint ck_floor_post_texts__hash check (text_sha256 = encode(sha256(salt || convert_to(body, 'UTF8')), 'hex')),
  constraint ck_floor_post_texts__body check (char_length(body) between 1 and 10000)
);
create index ix_floor_post_texts__author_practitioner_id on content.floor_post_texts (author_practitioner_id);
comment on table content.floor_post_texts is 'Erasable bodies of Open Floor posts keyed by hash (23 §2.2 v2; 00 §8.4). class:append_only (retention-deletable by app_retention); scope:practitioners+staff; retention:account_pii';
create trigger floor_post_texts__append_only before update or delete on content.floor_post_texts
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger floor_post_texts__no_truncate before truncate on content.floor_post_texts
  for each statement execute function platform.forbid_mutation();

create table content.floor_posts (
  id uuid not null default app.uuid_v7(),
  thread_id uuid not null,
  author_practitioner_id uuid not null,
  body_sha256 char(64) not null,
  edited_at timestamptz,
  previous_body_sha256s char(64)[] not null default '{}',
  status text not null default 'visible',
  moderation_action_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lock_version int not null default 0,
  constraint pk_floor_posts primary key (id),
  constraint fk_floor_posts__thread_id foreign key (thread_id) references content.floor_threads (id),
  constraint ck_floor_posts__body_sha256 check (body_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_floor_posts__status check (status in ('visible','removed')),
  constraint ck_floor_posts__removed check (status <> 'removed' or moderation_action_id is not null),
  constraint ck_floor_posts__edited check ((edited_at is null) = (cardinality(previous_body_sha256s) = 0))
);
create index ix_floor_posts__thread_id on content.floor_posts (thread_id, created_at);
comment on table content.floor_posts is 'Open Floor posts with visible edit history (23 §2.2 v2). class:mutable; scope:practitioners+staff; retention:account_pii. Body text lives in floor_post_texts by hash';
create trigger floor_posts__touch before insert or update on content.floor_posts for each row execute function content.touch();

-- ---------------------------------------------------------------------------------------------------------
-- Reporting view for 20 (LG-PRESS-FORWARDED; 34 §6.3)
-- ---------------------------------------------------------------------------------------------------------
create view content.rv_press_requests with (security_invoker = true, security_barrier = true) as
  select p.id as press_request_id, p.request_kind, p.field_id, p.status, p.created_at as received_at, p.ack_due_at,
         p.acknowledged_at, p.forwarded_at, p.closed_at, p.forwarded_count, p.updated_at as recorded_at
    from content.press_requests p;

-- ---------------------------------------------------------------------------------------------------------
-- RLS (23 §6.2)
-- ---------------------------------------------------------------------------------------------------------
do $rls$
declare
  v_table text;
begin
  foreach v_table in array array['documents','document_versions','redirects','legal_documents','legal_document_versions',
    'legal_acceptances','consents','media_assets','article_feedback','update_subscriptions','benchmarks','benchmark_versions',
    'benchmark_results','diligence_documents','document_requests','document_request_items','press_requests','floor_threads',
    'floor_posts','floor_post_texts'] loop
    execute format('alter table content.%I enable row level security', v_table);
    execute format('alter table content.%I force row level security', v_table);
    execute format('revoke all on content.%I from public, anon, authenticated, app_system, app_retention', v_table);
    execute format('create policy %I on content.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('create policy %I on content.%I for select to writer_content using (true)', v_table || '__select__writer', v_table);
    execute format('create policy %I on content.%I for insert to writer_content with check (true)', v_table || '__insert__writer', v_table);
    execute format('grant select on content.%I to app_system, writer_content', v_table);
    execute format('grant insert on content.%I to writer_content', v_table);
  end loop;
  foreach v_table in array array['documents','document_versions','redirects','legal_documents','legal_document_versions','consents',
    'media_assets','update_subscriptions','benchmarks','benchmark_versions','diligence_documents','document_requests',
    'document_request_items','press_requests','floor_threads','floor_posts'] loop
    execute format('create policy %I on content.%I for update to writer_content using (true) with check (true)', v_table || '__update__writer', v_table);
    execute format('grant update on content.%I to writer_content', v_table);
  end loop;
  foreach v_table in array array['documents','document_versions','redirects','legal_acceptances','consents','media_assets',
    'article_feedback','update_subscriptions','diligence_documents','press_requests'] loop
    execute format('create policy %I on content.%I for select to authenticated using ((select app.staff_can(%L)))',
                   v_table || '__select__staff', v_table, 'content:read');
  end loop;
end
$rls$;

create policy documents__select__public on content.documents for select to anon, authenticated using (status = 'published');
create policy document_versions__select__public on content.document_versions for select to anon, authenticated
  using (status = 'published' and exists (select 1 from content.documents d where d.id = document_id and d.status = 'published'));
create policy redirects__select__public on content.redirects for select to anon, authenticated using (is_active);
create policy legal_documents__select__public on content.legal_documents for select to anon, authenticated using (true);
create policy legal_document_versions__select__public on content.legal_document_versions for select to anon, authenticated
  using (status <> 'withdrawn' or (select app.staff_can('content:read')));
grant select on content.documents, content.document_versions, content.redirects, content.legal_documents,
  content.legal_document_versions to anon, authenticated;

create policy legal_acceptances__select__owner on content.legal_acceptances for select to authenticated
  using (user_id = (select app.uid()));
grant select on content.legal_acceptances to authenticated;

create policy consents__select__owner on content.consents for select to authenticated
  using (practitioner_id = (select app.practitioner_id())
         or (lab_org_id is not null and (select app.has_lab_permission(lab_org_id, 'consents:write'))));
grant select on content.consents to authenticated;
grant select on content.consents_masked_v to authenticated;
revoke all on content.consents_masked_v from public, anon;

create policy media_assets__select__public on content.media_assets for select to anon, authenticated
  using (status = 'active' and exists (select 1 from content.document_versions v join content.documents d on d.id = v.document_id
                                         where v.status = 'published' and d.status = 'published' and media_assets.id = any (v.media_asset_ids)));
grant select on content.media_assets to anon, authenticated;

grant select on content.article_feedback to authenticated;
create policy update_subscriptions__select__owner on content.update_subscriptions for select to authenticated
  using (user_id = (select app.uid()));
grant select on content.update_subscriptions to authenticated;

create policy benchmarks__select__public on content.benchmarks for select to anon, authenticated using (status in ('published','retired'));
create policy benchmarks__select__staff on content.benchmarks for select to authenticated using ((select app.staff_can('benchmarks:approve')));
create policy benchmark_versions__select__public on content.benchmark_versions for select to anon, authenticated
  using (status in ('published','superseded','retracted'));
create policy benchmark_versions__select__staff on content.benchmark_versions for select to authenticated using ((select app.staff_can('benchmarks:approve')));
create policy benchmark_results__select__public on content.benchmark_results for select to anon, authenticated
  using (exists (select 1 from content.benchmark_versions v where v.id = benchmark_version_id and v.status in ('published','superseded','retracted')));
create policy benchmark_results__select__staff on content.benchmark_results for select to authenticated using ((select app.staff_can('benchmarks:approve')));
grant select on content.benchmarks, content.benchmark_versions, content.benchmark_results to anon, authenticated;

create policy diligence_documents__select__public on content.diligence_documents for select to anon, authenticated
  using (access_mode = 'public' and status in ('current','pending'));
create policy diligence_documents__select__lab on content.diligence_documents for select to authenticated
  using (access_mode <> 'public' and status in ('current','pending') and (select app.actor_kind()) = 'lab_member');
grant select on content.diligence_documents to anon, authenticated;

create policy document_requests__select__tenant on content.document_requests for select to authenticated
  using (lab_org_id is not null and (select app.has_lab_permission(lab_org_id, 'diligence:read')));
create policy document_requests__select__staff on content.document_requests for select to authenticated
  using ((select app.staff_can('diligence:configure', lab_org_id)));
create policy document_request_items__select__tenant on content.document_request_items for select to authenticated
  using (exists (select 1 from content.document_requests r where r.id = document_request_id and r.lab_org_id is not null
                   and (select app.has_lab_permission(r.lab_org_id, 'diligence:read'))));
create policy document_request_items__select__staff on content.document_request_items for select to authenticated
  using (exists (select 1 from content.document_requests r where r.id = document_request_id
                   and (select app.staff_can('diligence:configure', r.lab_org_id))));
grant select on content.document_requests, content.document_request_items to authenticated;
grant select on content.press_requests to authenticated;

-- Open Floor (v2): signed-in practitioners read visible threads and posts; staff moderate through 25.
create policy floor_threads__select__practitioner on content.floor_threads for select to authenticated
  using (status <> 'removed' and (select app.practitioner_id()) is not null);
create policy floor_posts__select__practitioner on content.floor_posts for select to authenticated
  using (status = 'visible' and (select app.practitioner_id()) is not null);
create policy floor_post_texts__select__practitioner on content.floor_post_texts for select to authenticated
  using ((select app.practitioner_id()) is not null
         and exists (select 1 from content.floor_posts p where p.body_sha256 = floor_post_texts.text_sha256 and p.status = 'visible'));
create policy floor_threads__select__staff on content.floor_threads for select to authenticated using ((select app.staff_can('content:read')));
create policy floor_posts__select__staff on content.floor_posts for select to authenticated using ((select app.staff_can('content:read')));
grant select on content.floor_threads, content.floor_posts, content.floor_post_texts to authenticated;

-- Retention deletes (23 §7): feedback after 13 months, subscriptions 30 days after unsubscribe, erased floor bodies.
create policy article_feedback__select__retention on content.article_feedback for select to app_retention using (true);
create policy article_feedback__delete__retention on content.article_feedback for delete to app_retention using (true);
create policy update_subscriptions__select__retention on content.update_subscriptions for select to app_retention using (status = 'unsubscribed');
create policy update_subscriptions__delete__retention on content.update_subscriptions for delete to app_retention using (status = 'unsubscribed');
create policy floor_post_texts__select__retention on content.floor_post_texts for select to app_retention using (true);
create policy floor_post_texts__delete__retention on content.floor_post_texts for delete to app_retention using (true);
grant select, delete on content.article_feedback, content.update_subscriptions, content.floor_post_texts to app_retention;

revoke all on content.rv_press_requests from public, anon, authenticated;
grant select on content.rv_press_requests to app_system;

-- ---------------------------------------------------------------------------------------------------------
-- Permissions introduced by 23 (23 §6). Verb mapping decided in build (header).
-- ---------------------------------------------------------------------------------------------------------
insert into iam.permissions (code, actor_kind, owner_module, description) values
  ('content:write',        'staff',      'content', 'Fix registry rows, redirects and press requests.'),
  ('content:reveal_pii',   'staff',      'content', 'Reveal external persons'' contact details on consents.'),
  ('legal:approve',        'staff',      'content', 'Publish and withdraw legal document versions (23: legal:publish).'),
  ('benchmarks:approve',   'staff',      'content', 'Publish and retract benchmark versions (23: benchmarks:publish).'),
  ('diligence:configure',  'staff',      'content', 'Upload diligence documents and handle document requests (23: diligence:manage).'),
  ('diligence:read',       'lab_member', 'content', 'Read the diligence pack and the org''s document requests.'),
  ('diligence:write',      'lab_member', 'content', 'Request diligence documents (23: diligence:request).'),
  ('consents:write',       'lab_member', 'content', 'Grant and revoke the lab''s naming consents (23: consents:manage).')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    ('content_designer',      array['content:write']),
    ('comms_editor',          array['content:write']),
    ('legal_approver',        array['legal:approve','diligence:configure']),
    ('data_owner',            array['benchmarks:approve']),
    ('security_admin',        array['diligence:configure']),
    ('delivery_lead',         array['diligence:configure']),
    ('lab_admin',             array['diligence:read','diligence:write','consents:write']),
    ('lab_security_reviewer', array['diligence:read','diligence:write']),
    ('lab_finance',           array['diligence:read','diligence:write']),
    ('lab_project_manager',   array['diligence:read','diligence:write'])
  ) as m(role_code, permission_codes)
  join iam.roles r on r.code = m.role_code
  join iam.permissions p on p.code = any (m.permission_codes)
on conflict (role_id, permission_id) do nothing;

-- ---------------------------------------------------------------------------------------------------------
-- PII classification (00 §14)
-- ---------------------------------------------------------------------------------------------------------
select platform.tag_columns('content.legal_acceptances', 'internal');
select platform.tag_columns('content.consents', 'internal',
  '{"external_person_name":"pii:direct","external_person_email":"pii:direct","revoke_reason":"pii:indirect","scope":"pii:indirect"}');
select platform.tag_columns('content.article_feedback', 'internal', '{"comment":"pii:indirect"}');
select platform.tag_columns('content.update_subscriptions', 'internal', '{"email":"pii:direct","email_sha256":"pii:indirect"}');
select platform.tag_columns('content.document_requests', 'internal',
  '{"contact_name":"pii:direct","contact_email":"pii:direct","organisation_name":"pii:indirect"}');
select platform.tag_columns('content.press_requests', 'internal',
  '{"name":"pii:direct","email":"pii:direct","outlet":"pii:indirect","beat":"pii:indirect","topic":"pii:indirect"}');
select platform.tag_columns('content.floor_threads', 'internal', '{"title":"pii:indirect"}');
select platform.tag_columns('content.floor_posts', 'internal');
select platform.tag_columns('content.floor_post_texts', 'internal', '{"body":"pii:direct"}');

select platform.apply_schema_ownership('content');

revoke all on function content.set_document_audit_columns(), content.touch(), content.documents_guard(),
  content.document_versions_immutable(), content.redirects_no_chain(), content.legal_document_versions_guard(),
  content.consents_grant_immutable(), content.benchmark_versions_freeze(), content.benchmark_results_version_draft_only(),
  content.diligence_documents_guard(), content.document_request_items_release_guard() from public;
