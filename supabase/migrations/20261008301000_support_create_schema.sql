-- module: support
-- class: expand
-- forward-fix: tables are fixed by later expand migrations; ledgers (ticket_events, ticket_escalations, advocate_assignments, privacy_request_events) are never updated by a migration.
--
-- Module 24 Support, full schema in final shape (24 §2.2; 35 R-017, R-085, R-086, R-122, R-123, R-132, R-149
-- (no helpdesk tables), R-161 (`engagement_notice` link kind, `named_to_client` consent), R-162, R-163;
-- integration round 2 renames: privacy request prefix `pvr`). Sources: 24 §2.2, §2.3, §3, §6.2, §10.1; 00 §4–§8.
--
-- Database-level controls installed here (test IDs in supabase/tests/database/support):
--   I-1  open/reopened tickets of a clocked route carry a current clock (check; FK into platform.sla_clocks,
--        allowed by 00 §4 / R-021) and support.ticket_clock_drift() lists drift for the reconcile job -
--        support.open_ticket_has_running_clock
--   I-2  only a public staff message stops a clock (ck_ticket_messages__clock_stopper) - support.ai_message_cannot_stop_clock
--   I-4  an AI-assisted reply cites the staff draft it came from - support.ai_assisted_reply_labelled
--   I-8  lab tickets carry no practitioner and link no practitioner-scoped object; no thread joins a lab requester
--        and a practitioner - support.lab_ticket_never_exposes_identity, support.no_lab_practitioner_shared_thread
--   I-11 every privacy request references its statutory clock; outcomes need a DR - support.privacy_request_starts_statutory_clock,
--        support.privacy_outcome_requires_dr
--   I-15 practitioner liaisons are pseudonymous unless consented - support.liaison_pseudonymous_by_default
--   C14  the safety and welfare route never opens a ticket - support.welfare_route_bypasses_ai_and_queue
--   C8   AI answers only on AI-eligible routes; a generated answer has a source - support.ai_answer_unsourced_number_blocked (DB part)
--   append-only ticket_events, ticket_escalations, advocate_assignments, privacy_request_events; insert-only erasable
--   ticket_messages, ticket_ratings and ai_answers (only app_retention may null their free text).
--
-- Decisions where 24 is silent or contradictory (recorded in the build report):
--   * contact_routes.also_audiences: 24 §2.3 lists routes for several audiences (account_access, privacy,
--     accessibility, broken_link) but `audience` is a single value with a unique key; the first listed audience
--     is `audience`, the others are `also_audiences`.
--   * ticket_ratings: 24 names the trigger `ticket_ratings__append_only` but lets app_retention null `comment`;
--     the append-only class forbids any UPDATE (00 §8.2), so ratings use the insert-only erasable class of
--     ticket_messages (trigger ticket_ratings__insert_only).
--   * privacy_requests.clock_id is required (check): I-11 "every privacy request has a statutory clock from
--     receipt"; the command starts the clock first with the pre-generated request id, as OpenTicket does.
--   * erasure on account deletion redacts tickets.subject to the marker `[erased]` (the column is not null).

-- ---------------------------------------------------------------------------------------------------------
-- Contact routes (24 §2.2, §2.3)
-- ---------------------------------------------------------------------------------------------------------
create table support.contact_routes (
  id uuid not null default app.uuid_v7(),
  key text not null,
  audience text not null,
  also_audiences text[] not null default '{}',
  label_key text not null,
  sla_clock_code text,
  priority_required boolean not null default false,
  default_priority text,
  default_team text not null,
  breach_escalation_role text not null,
  context_link_kinds text[] not null default '{}',
  redirect_kind text not null default 'none',
  ai_answer_allowed boolean not null default false,
  allows_aal1_session boolean not null default false,
  visible_on_page_ids text[] not null default '{}',
  sort_order int not null,
  catalogue_version int not null,
  status text not null,
  synced_at timestamptz not null,
  constraint pk_contact_routes primary key (id),
  constraint uq_contact_routes__key unique (key),
  constraint ck_contact_routes__key check (key ~ '^[a-z_]+$'),
  constraint ck_contact_routes__audience check (audience in ('practitioner','lab','visitor','system')),
  constraint ck_contact_routes__also_audiences check (also_audiences <@ array['practitioner','lab','visitor']::text[]
    and not (audience = any (also_audiences))),
  constraint ck_contact_routes__label_key check (label_key ~ '^[MEWLAS]-[0-9]{2}\.[a-z_]+\.[a-z_]+$'),
  constraint ck_contact_routes__sla_clock_code check (sla_clock_code ~ '^SLA-[A-Z0-9-]+$'),
  constraint ck_contact_routes__promise check (sla_clock_code is not null or key in ('broken_link','safety_welfare') or key like 'system\_%'),
  constraint ck_contact_routes__default_priority check (default_priority in ('p1','p2','p3','p4')),
  constraint ck_contact_routes__lab_priority check (not priority_required or default_priority is not null),
  constraint ck_contact_routes__default_team check (default_team in ('support','advocacy','finance','delivery','security','privacy','content','welfare')),
  constraint ck_contact_routes__breach_escalation_role check (breach_escalation_role ~ '^[a-z_]+$'),
  constraint ck_contact_routes__context_link_kinds check (context_link_kinds <@ array['statement','pay_line','pay_dispute','brief',
    'submission','review','challenge','record_entry','reference_letter','application','qualification_attempt','offer','engagement',
    'engagement_notice','ending_notice','account_review','appeal','decision_record','data_export','privacy_request','message',
    'error_ref','incident','project','delivery_batch','lab_issue','invoice','webhook_endpoint','ts_signal','welfare_request']::text[]),
  constraint ck_contact_routes__redirect_kind check (redirect_kind in ('none','welfare_request','pay_query_suggest','standing_pages',
    'privacy_request','account_recovery','lab_issue_suggest')),
  -- 24 §2.2: AI answers never on good_standing, safety_welfare, privacy, security_report, account_access or lab routes.
  constraint ck_contact_routes__ai_not_allowed check (not ai_answer_allowed or (audience <> 'lab' and audience <> 'system'
    and key not in ('good_standing','safety_welfare','privacy','security_report','account_access'))),
  constraint ck_contact_routes__aal1 check (not allows_aal1_session or key = 'account_access'),
  constraint ck_contact_routes__visible_on_page_ids check (array_to_string(visible_on_page_ids, ',') ~ '^([MEWLAS]-[0-9]{2}(,[MEWLAS]-[0-9]{2})*)?$'),
  constraint ck_contact_routes__catalogue_version check (catalogue_version > 0),
  constraint ck_contact_routes__status check (status in ('active','retired'))
);
create index ix_contact_routes__audience_status on support.contact_routes (audience, status);
comment on table support.contact_routes is 'class:reference (written only by support.sync_contact_routes, 35 R-143); retention:reference';

-- ---------------------------------------------------------------------------------------------------------
-- Tickets and threads (24 §2.2, §3.1)
-- ---------------------------------------------------------------------------------------------------------
create table support.tickets (
  id uuid not null default app.uuid_v7(),
  ref text not null default app.new_ref('TK'),
  audience text not null,
  contact_route_id uuid not null,
  origin_channel text not null,
  origin_page_id text,
  requester_user_id uuid,
  requester_practitioner_id uuid,
  requester_email text,
  requester_email_sha256 char(64),
  lab_org_id uuid,
  project_id uuid,
  visibility text not null default 'requester_only',
  subject text not null,
  priority text,
  sla_tier_clock_code text,
  status text not null default 'open',
  assigned_team text not null,
  assignee_staff_id uuid,
  current_clock_id uuid,
  reply_due_at timestamptz,
  clock_round int not null default 0,
  first_human_reply_at timestamptz,
  is_overdue boolean not null default false,
  overdue_escalated_role text,
  requester_unreachable boolean not null default false,
  incident_id uuid,
  error_ref_code text,
  follow_up_of_ticket_id uuid,
  resolution_no int not null default 0,
  resolution_code text,
  resolved_at timestamptz,
  reopen_until timestamptz,
  reopened_count int not null default 0,
  last_requester_message_at timestamptz,
  last_staff_message_at timestamptz,
  ai_answer_viewed boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_tickets primary key (id),
  constraint uq_tickets__ref unique (ref),
  constraint uq_tickets__lab_org_id__id unique (lab_org_id, id),
  constraint fk_tickets__contact_route_id foreign key (contact_route_id) references support.contact_routes (id),
  constraint fk_tickets__current_clock_id foreign key (current_clock_id) references platform.sla_clocks (id),
  constraint fk_tickets__follow_up_of_ticket_id foreign key (follow_up_of_ticket_id) references support.tickets (id),
  constraint ck_tickets__ref check (ref ~ '^TK-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_tickets__audience check (audience in ('practitioner','lab','visitor','system')),
  constraint ck_tickets__origin_channel check (origin_channel in ('in_app','public_form','support_email','system')),
  constraint ck_tickets__origin_page_id check (origin_page_id ~ '^[MEWLAS]-[0-9]{2}$'),
  constraint ck_tickets__requester_user_id check (audience in ('visitor','system') or requester_user_id is not null),
  -- I-8: only practitioner tickets carry a practitioner; lab and visitor threads never do.
  constraint ck_tickets__requester_practitioner check ((audience = 'practitioner') = (requester_practitioner_id is not null)),
  constraint ck_tickets__requester_email check (audience = 'visitor' or requester_email is null),
  constraint ck_tickets__requester_email_length check (char_length(requester_email) <= 320),
  constraint ck_tickets__requester_email_sha256 check (requester_email_sha256 is null or requester_email_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_tickets__lab_org_id check ((audience = 'lab') = (lab_org_id is not null)
    or (audience = 'system' and lab_org_id is not null)),
  constraint ck_tickets__project_id check (project_id is null or lab_org_id is not null),
  constraint ck_tickets__visibility check (visibility in ('requester_only','lab_org','lab_security','lab_finance')),
  constraint ck_tickets__visibility_lab check (lab_org_id is not null or visibility = 'requester_only'),
  constraint ck_tickets__subject check (char_length(subject) between 3 and 200),
  constraint ck_tickets__priority check (priority in ('p1','p2','p3','p4')),
  constraint ck_tickets__lab_priority check (audience <> 'lab' or priority is not null),
  constraint ck_tickets__sla_tier_clock_code check (sla_tier_clock_code ~ '^SLA-[A-Z0-9-]+$'),
  constraint ck_tickets__status check (status in ('open','waiting_on_requester','resolved','reopened')),
  constraint ck_tickets__assigned_team check (assigned_team in ('support','advocacy','finance','delivery','security','privacy','content','welfare')),
  -- I-1 (24 §2.2): an open or reopened ticket of a clocked tier has its running clock.
  constraint ck_tickets__current_clock check (status not in ('open','reopened') or current_clock_id is not null or sla_tier_clock_code is null),
  constraint ck_tickets__reply_due check (current_clock_id is null or reply_due_at is not null),
  constraint ck_tickets__clock_round check (clock_round >= 0),
  constraint ck_tickets__overdue check (not is_overdue or overdue_escalated_role is not null),
  constraint ck_tickets__error_ref_code check (error_ref_code ~ '^ERR-[0-9A-HJKMNP-TV-Z]{4,6}$'),
  constraint ck_tickets__resolution_no check (resolution_no >= 0),
  constraint ck_tickets__resolution_code check (resolution_code in ('answered','routed','duplicate','no_response','withdrawn','spam','requester_resolved')),
  constraint ck_tickets__resolved check (status <> 'resolved' or (resolution_code is not null and resolved_at is not null and reopen_until is not null)),
  constraint ck_tickets__reopened_count check (reopened_count >= 0)
);
create index ix_tickets__requester_user_id__status on support.tickets (requester_user_id, status);
create index ix_tickets__lab_org_id__status on support.tickets (lab_org_id, status) where lab_org_id is not null;
create index ix_tickets__queue on support.tickets (assigned_team, status, reply_due_at) where status in ('open','reopened');
create index ix_tickets__assignee_staff_id on support.tickets (assignee_staff_id) where status in ('open','reopened','waiting_on_requester');
create index ix_tickets__requester_practitioner_id on support.tickets (requester_practitioner_id) where requester_practitioner_id is not null;
create index ix_tickets__requester_email_sha256 on support.tickets (requester_email_sha256) where requester_email_sha256 is not null;
create index ix_tickets__incident_id on support.tickets (incident_id) where incident_id is not null;
create index ix_tickets__current_clock_id on support.tickets (current_clock_id) where current_clock_id is not null;
comment on table support.tickets is 'class:mutable (status through §3.1 transitions; history in ticket_events); retention:support_ticket_metadata (subject and visitor email: support_ticket_body)';

create table support.ai_answers (
  id uuid not null default app.uuid_v7(),
  purpose text not null,
  ticket_id uuid,
  requester_user_id uuid,
  contact_route_id uuid not null,
  question_text text,
  question_sha256 char(64) not null,
  answer_text text,
  source_document_version_ids uuid[] not null default '{}',
  status text not null,
  block_reason text,
  model text not null,
  prompt_version int not null,
  scrub_rule_version int not null,
  input_tokens int,
  output_tokens int,
  latency_ms int,
  was_helpful boolean,
  sent_anyway boolean,
  used_in_message_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_ai_answers primary key (id),
  constraint fk_ai_answers__ticket_id foreign key (ticket_id) references support.tickets (id),
  constraint fk_ai_answers__contact_route_id foreign key (contact_route_id) references support.contact_routes (id),
  constraint ck_ai_answers__purpose check (purpose in ('requester_instant','staff_draft')),
  constraint ck_ai_answers__staff_draft check (purpose <> 'staff_draft' or ticket_id is not null),
  constraint ck_ai_answers__requester check (purpose <> 'requester_instant' or requester_user_id is not null),
  constraint ck_ai_answers__question_text check (char_length(question_text) <= 5000),
  constraint ck_ai_answers__question_sha256 check (question_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_ai_answers__answer_text check (char_length(answer_text) <= 6000),
  constraint ck_ai_answers__status check (status in ('generated','no_confident_answer','blocked','failed')),
  constraint ck_ai_answers__block_reason check (block_reason in ('unsourced_number','banned_words','pii_in_output','policy')),
  constraint ck_ai_answers__blocked check ((status = 'blocked') = (block_reason is not null)),
  -- 24 §3.7: a generated answer cites at least one source above the threshold; nothing else shows an answer.
  constraint ck_ai_answers__generated_sourced check (status <> 'generated' or cardinality(source_document_version_ids) >= 1),
  constraint ck_ai_answers__answer_only_when_generated check (status = 'generated' or answer_text is null),
  constraint ck_ai_answers__model check (char_length(model) between 1 and 100),
  constraint ck_ai_answers__versions check (prompt_version > 0 and scrub_rule_version > 0),
  constraint ck_ai_answers__counts check (coalesce(input_tokens, 0) >= 0 and coalesce(output_tokens, 0) >= 0 and coalesce(latency_ms, 0) >= 0)
);
create index ix_ai_answers__requester_user_id__recorded_at on support.ai_answers (requester_user_id, recorded_at);
create index ix_ai_answers__ticket_id on support.ai_answers (ticket_id) where ticket_id is not null;
comment on table support.ai_answers is 'class:insert_only_erasable (status set once; feedback columns set once by writer_support; texts nulled or rows deleted by app_retention); retention:support_ai_answer';

create table support.ticket_messages (
  id uuid not null default app.uuid_v7(),
  ticket_id uuid not null,
  lab_org_id uuid,
  seq int not null,
  author_kind text not null,
  author_user_id uuid,
  author_staff_id uuid,
  author_public_label text,
  visibility text not null,
  body text,
  body_sha256 char(64) not null,
  ai_assisted boolean not null default false,
  ai_answer_id uuid,
  stops_clock boolean not null default false,
  attachment_file_ids uuid[] not null default '{}',
  source text not null,
  inbound_message_id uuid,
  email_message_key_sha256 char(64),
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  redacted_at timestamptz,
  redaction_receipt_id uuid,
  constraint pk_ticket_messages primary key (id),
  constraint fk_ticket_messages__ticket_id foreign key (ticket_id) references support.tickets (id),
  constraint fk_ticket_messages__ticket foreign key (lab_org_id, ticket_id) references support.tickets (lab_org_id, id),
  constraint fk_ticket_messages__ai_answer_id foreign key (ai_answer_id) references support.ai_answers (id),
  constraint uq_ticket_messages__ticket_id__seq unique (ticket_id, seq),
  constraint ck_ticket_messages__seq check (seq > 0),
  constraint ck_ticket_messages__author_kind check (author_kind in ('requester','staff','ai','system')),
  constraint ck_ticket_messages__author_staff check (author_kind <> 'staff' or author_staff_id is not null),
  constraint ck_ticket_messages__author_public_label check (char_length(author_public_label) <= 80),
  constraint ck_ticket_messages__visibility check (visibility in ('public','internal_note')),
  constraint ck_ticket_messages__internal_note check (author_kind in ('staff','system') or visibility = 'public'),
  constraint ck_ticket_messages__body check (char_length(body) <= 10000),
  constraint ck_ticket_messages__body_present check (redacted_at is not null or body is not null),
  constraint ck_ticket_messages__body_sha256 check (body_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_ticket_messages__ai_answer check (not ai_assisted or ai_answer_id is not null),
  constraint ck_ticket_messages__ai_author check (author_kind <> 'ai' or ai_answer_id is not null),
  constraint ck_ticket_messages__ai_assisted_staff check (not ai_assisted or author_kind = 'staff'),
  -- I-2 (C8): only a public message by a human staff member stops an SLA clock.
  constraint ck_ticket_messages__clock_stopper check (not stops_clock or (author_kind = 'staff' and visibility = 'public')),
  constraint ck_ticket_messages__attachments check (cardinality(attachment_file_ids) <= 5),
  constraint ck_ticket_messages__source check (source in ('app','email_reply','support_email','system')),
  constraint ck_ticket_messages__email_message_key_sha256 check (email_message_key_sha256 is null or email_message_key_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_ticket_messages__redaction check ((redacted_at is null) = (redaction_receipt_id is null))
);
create unique index uq_ticket_messages__email_message_key_sha256 on support.ticket_messages (email_message_key_sha256) where email_message_key_sha256 is not null;
create index ix_ticket_messages__ticket_id__recorded_at on support.ticket_messages (ticket_id, recorded_at);
comment on table support.ticket_messages is 'class:insert_only_erasable (trigger ticket_messages__insert_only: only app_retention redacts the body); retention:support_ticket_body';

create table support.ticket_links (
  id uuid not null default app.uuid_v7(),
  ticket_id uuid not null,
  lab_org_id uuid,
  link_kind text not null,
  target_id uuid,
  target_ref text,
  target_lab_org_id uuid,
  added_by_kind text not null,
  is_requester_visible boolean not null default true,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  constraint pk_ticket_links primary key (id),
  constraint fk_ticket_links__ticket_id foreign key (ticket_id) references support.tickets (id),
  constraint fk_ticket_links__ticket foreign key (lab_org_id, ticket_id) references support.tickets (lab_org_id, id),
  constraint ck_ticket_links__link_kind check (link_kind in ('statement','pay_line','pay_dispute','brief','submission','review',
    'challenge','record_entry','reference_letter','application','qualification_attempt','offer','engagement','engagement_notice',
    'ending_notice','account_review','appeal','decision_record','data_export','privacy_request','message','error_ref','incident',
    'project','delivery_batch','lab_issue','invoice','webhook_endpoint','ts_signal','welfare_request')),
  constraint ck_ticket_links__target check (target_id is not null or target_ref is not null),
  constraint ck_ticket_links__target_ref check (char_length(target_ref) <= 40),
  constraint ck_ticket_links__added_by_kind check (added_by_kind in ('requester','staff','system')),
  constraint ck_ticket_links__staff_only check (link_kind not in ('ts_signal') or not is_requester_visible)
);
create unique index uq_ticket_links__ticket_kind_target on support.ticket_links (ticket_id, link_kind, coalesce(target_id::text, target_ref)) where removed_at is null;
create index ix_ticket_links__kind_target on support.ticket_links (link_kind, target_id);
comment on table support.ticket_links is 'class:mutable (insert; staff soft removal with removed_at); retention:support_ticket_metadata';

create table support.ticket_events (
  id uuid not null default app.uuid_v7(),
  ticket_id uuid not null,
  lab_org_id uuid,
  event_type text not null,
  from_status text,
  to_status text,
  clock_id uuid,
  clock_round int,
  detail jsonb not null default '{}',
  detail_schema_version int not null default 1,
  actor_kind text not null,
  actor_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_ticket_events primary key (id),
  constraint fk_ticket_events__ticket_id foreign key (ticket_id) references support.tickets (id),
  constraint fk_ticket_events__ticket foreign key (lab_org_id, ticket_id) references support.tickets (lab_org_id, id),
  constraint ck_ticket_events__event_type check (event_type in ('opened','status_changed','assigned','rerouted','priority_changed',
    'clock_started','clock_stopped','overdue','escalated','linked','rated','requester_unreachable','merged_into')),
  constraint ck_ticket_events__status check (coalesce(from_status, 'open') in ('open','waiting_on_requester','resolved','reopened')
    and coalesce(to_status, 'open') in ('open','waiting_on_requester','resolved','reopened')),
  constraint ck_ticket_events__clock check (event_type not in ('clock_started','clock_stopped') or (clock_id is not null and clock_round is not null)),
  constraint ck_ticket_events__detail check (jsonb_typeof(detail) = 'object'),
  constraint ck_ticket_events__detail_schema_version check (detail_schema_version > 0),
  constraint ck_ticket_events__actor_kind check (actor_kind in ('practitioner','lab_member','staff','system','anonymous'))
);
create index ix_ticket_events__ticket_id__recorded_at on support.ticket_events (ticket_id, recorded_at);
create index ix_ticket_events__type_recorded_at on support.ticket_events (event_type, recorded_at);
comment on table support.ticket_events is 'class:append_only; replayable source of support.rv_ticket_first_reply; retention:support_ticket_metadata';

create table support.ticket_ratings (
  id uuid not null default app.uuid_v7(),
  ticket_id uuid not null,
  resolution_no int not null,
  score smallint not null,
  comment text,
  rated_by_user_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_ticket_ratings primary key (id),
  constraint fk_ticket_ratings__ticket_id foreign key (ticket_id) references support.tickets (id),
  constraint uq_ticket_ratings__ticket_id__resolution_no unique (ticket_id, resolution_no),
  constraint ck_ticket_ratings__resolution_no check (resolution_no > 0),
  constraint ck_ticket_ratings__score check (score between 1 and 5),
  constraint ck_ticket_ratings__comment check (char_length(comment) <= 1000)
);
comment on table support.ticket_ratings is 'class:insert_only_erasable (one per resolution round; app_retention may null comment); retention:support_ticket_metadata';

create table support.ticket_escalations (
  id uuid not null default app.uuid_v7(),
  ticket_id uuid not null,
  lab_org_id uuid,
  target_kind text not null,
  target_module text not null,
  handoff_state text not null,
  result_ref text,
  result_id uuid,
  requester_label_key text not null,
  is_requester_visible boolean not null default true,
  supersedes_id uuid,
  actor_kind text not null,
  actor_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_ticket_escalations primary key (id),
  constraint fk_ticket_escalations__ticket_id foreign key (ticket_id) references support.tickets (id),
  constraint fk_ticket_escalations__ticket foreign key (lab_org_id, ticket_id) references support.tickets (lab_org_id, id),
  constraint fk_ticket_escalations__supersedes_id foreign key (supersedes_id) references support.ticket_escalations (id),
  constraint ck_ticket_escalations__target_kind check (target_kind in ('pay_query','standing_advocate','standing_pages','ts_signal',
    'welfare_request','account_recovery','lab_issue','security_incident','privacy_request','content_fix','finance_review','delivery_lead')),
  constraint ck_ticket_escalations__target_module check (target_module in ('pay','standing','ops','iam','quality','platform','support',
    'content','delivery','labs')),
  constraint ck_ticket_escalations__handoff_state check (handoff_state in ('handed_off','linked','declined_by_requester','withdrawn')),
  constraint ck_ticket_escalations__chain check ((handoff_state = 'handed_off') = (supersedes_id is null)),
  constraint ck_ticket_escalations__linked check (handoff_state <> 'linked' or result_ref is not null or result_id is not null),
  constraint ck_ticket_escalations__result_ref check (char_length(result_ref) <= 40),
  constraint ck_ticket_escalations__requester_label_key check (char_length(requester_label_key) between 1 and 120),
  constraint ck_ticket_escalations__staff_only check (target_kind <> 'ts_signal' or not is_requester_visible),
  constraint ck_ticket_escalations__actor_kind check (actor_kind in ('practitioner','lab_member','staff','system','anonymous'))
);
create index ix_ticket_escalations__ticket_id on support.ticket_escalations (ticket_id);
create index ix_ticket_escalations__target_kind__result_id on support.ticket_escalations (target_kind, result_id) where result_id is not null;
comment on table support.ticket_escalations is 'class:append_only (each state change is a new row with supersedes_id); retention:support_ticket_metadata';

-- ---------------------------------------------------------------------------------------------------------
-- Account teams (24 §2.2, §3.5; L-25)
-- ---------------------------------------------------------------------------------------------------------
create table support.account_teams (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  status text not null default 'active',
  shared_channel_kind text not null default 'none',
  shared_channel_label text,
  shared_channel_acknowledged_by uuid,
  shared_channel_acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_account_teams primary key (id),
  constraint uq_account_teams__lab_org_id unique (lab_org_id),
  constraint uq_account_teams__lab_org_id__id unique (lab_org_id, id),
  constraint ck_account_teams__status check (status in ('active','archived')),
  constraint ck_account_teams__shared_channel_kind check (shared_channel_kind in ('none','slack','teams')),
  constraint ck_account_teams__shared_channel_label check (char_length(shared_channel_label) <= 120),
  constraint ck_account_teams__acknowledged check (shared_channel_kind = 'none'
    or (shared_channel_acknowledged_by is not null and shared_channel_acknowledged_at is not null))
);
comment on table support.account_teams is 'class:mutable; retention:operational (life of the tenant + 2 years)';

create table support.account_team_members (
  id uuid not null default app.uuid_v7(),
  account_team_id uuid not null,
  lab_org_id uuid not null,
  slot text not null,
  project_id uuid,
  member_kind text not null,
  staff_member_id uuid,
  practitioner_id uuid,
  lab_display_mode text not null default 'name',
  named_to_client_consent_id uuid,
  is_deputy boolean not null default false,
  deputy_for_member_id uuid,
  working_days smallint[] not null default '{1,2,3,4,5}',
  hours_start time not null default '09:00',
  hours_end time not null default '17:00',
  time_zone text not null,
  preferred_channel text not null default 'in_app',
  booking_url text,
  away_from_on date,
  away_until_on date,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_account_team_members primary key (id),
  constraint fk_account_team_members__team foreign key (lab_org_id, account_team_id) references support.account_teams (lab_org_id, id),
  constraint fk_account_team_members__deputy_for_member_id foreign key (deputy_for_member_id) references support.account_team_members (id),
  constraint ck_account_team_members__slot check (slot in ('delivery_lead','research_liaison','security_contact','account_executive')),
  constraint ck_account_team_members__member_kind check (member_kind in ('staff','practitioner')),
  constraint ck_account_team_members__staff check ((member_kind = 'staff') = (staff_member_id is not null)),
  constraint ck_account_team_members__practitioner check ((member_kind = 'practitioner') = (practitioner_id is not null)),
  constraint ck_account_team_members__practitioner_slot check (member_kind <> 'practitioner' or slot = 'research_liaison'),
  constraint ck_account_team_members__lab_display_mode check (lab_display_mode in ('name','role_and_pseudonym')),
  -- I-15 (AP5): a practitioner is shown by role and pseudonym unless they consented to be named to this client.
  constraint ck_account_team_members__pseudonymous check (member_kind = 'staff' or lab_display_mode = 'role_and_pseudonym'
    or named_to_client_consent_id is not null),
  constraint ck_account_team_members__deputy check (is_deputy = (deputy_for_member_id is not null)),
  constraint ck_account_team_members__working_days check (working_days <@ '{1,2,3,4,5,6,7}'::smallint[] and cardinality(working_days) > 0),
  constraint ck_account_team_members__hours check (hours_end > hours_start),
  constraint ck_account_team_members__time_zone check (time_zone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$'),
  constraint ck_account_team_members__preferred_channel check (preferred_channel in ('in_app','email','shared_channel')),
  constraint ck_account_team_members__booking_url check (booking_url ~ '^https://cal\.com/'),
  constraint ck_account_team_members__away check (away_until_on is null or away_until_on >= away_from_on),
  constraint ck_account_team_members__away_from check ((away_from_on is null) = (away_until_on is null)),
  constraint ck_account_team_members__status check (status in ('active','ended'))
);
create unique index uq_account_team_members__active_slot on support.account_team_members
  (account_team_id, slot, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'active' and not is_deputy;
create index ix_account_team_members__staff_member_id on support.account_team_members (staff_member_id) where staff_member_id is not null;
comment on table support.account_team_members is 'class:mutable (ended rows kept); retention:operational';

-- ---------------------------------------------------------------------------------------------------------
-- Practitioner Advocate (24 §2.2, §4.8; D-49; 35 R-085, R-086)
-- ---------------------------------------------------------------------------------------------------------
create table support.advocate_assignments (
  id uuid not null default app.uuid_v7(),
  scope_kind text not null,
  practitioner_id uuid,
  field_id uuid,
  advocate_staff_member_id uuid not null,
  action text not null,
  reason_code text not null,
  effective_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_advocate_assignments primary key (id),
  constraint ck_advocate_assignments__scope_kind check (scope_kind in ('practitioner','field','default')),
  constraint ck_advocate_assignments__practitioner check ((scope_kind = 'practitioner') = (practitioner_id is not null)),
  constraint ck_advocate_assignments__field check ((scope_kind = 'field') = (field_id is not null)),
  constraint ck_advocate_assignments__action check (action in ('assign','end')),
  constraint ck_advocate_assignments__reason_code check (reason_code in ('new_case','first_contact','rebalance','conflict_detected',
    'advocate_left','practitioner_request','account_closed','rule_change'))
);
create index ix_advocate_assignments__scope on support.advocate_assignments (scope_kind, practitioner_id, field_id, effective_at desc);
comment on table support.advocate_assignments is 'class:append_only (staff assignment decisions, CLAUDE.md rule 2; an assignment ends with an end row); retention:permanent';

create table support.advocate_current (
  id uuid not null default app.uuid_v7(),
  scope_key text not null,
  scope_kind text not null,
  practitioner_id uuid,
  field_id uuid,
  advocate_staff_member_id uuid not null,
  source_assignment_id uuid not null,
  since_at timestamptz not null,
  constraint pk_advocate_current primary key (id),
  constraint uq_advocate_current__scope_key unique (scope_key),
  constraint fk_advocate_current__source_assignment_id foreign key (source_assignment_id) references support.advocate_assignments (id),
  constraint ck_advocate_current__scope_kind check (scope_kind in ('practitioner','field','default')),
  constraint ck_advocate_current__scope_key check (scope_key = case scope_kind when 'practitioner' then 'p:' || practitioner_id::text
                                                                               when 'field' then 'f:' || field_id::text
                                                                               else 'default' end)
);
create index ix_advocate_current__practitioner_id__advocate on support.advocate_current (practitioner_id, advocate_staff_member_id)
  where scope_kind = 'practitioner';
comment on table support.advocate_current is 'class:projection (rebuilt from advocate_assignments in the same transaction and by support.rebuild_advocate_current); retention:projection';

-- ---------------------------------------------------------------------------------------------------------
-- Privacy requests (24 §2.2, §3.2, §4.10; C15)
-- ---------------------------------------------------------------------------------------------------------
create table support.privacy_requests (
  id uuid not null default app.uuid_v7(),
  ref text not null default app.new_ref('PV'),
  request_type text not null,
  regime text not null,
  requester_kind text not null,
  requester_user_id uuid,
  subject_practitioner_id uuid,
  requester_email text,
  description text,
  data_categories text[] not null default '{}',
  identity_status text not null,
  identity_method text,
  status text not null default 'received',
  received_at timestamptz not null,
  clock_id uuid,
  due_at timestamptz not null,
  extension_reason_code text,
  fulfilment_refs jsonb not null default '[]',
  decision_record_id uuid,
  ticket_id uuid,
  assignee_staff_id uuid,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_privacy_requests primary key (id),
  constraint uq_privacy_requests__ref unique (ref),
  constraint fk_privacy_requests__clock_id foreign key (clock_id) references platform.sla_clocks (id),
  constraint fk_privacy_requests__ticket_id foreign key (ticket_id) references support.tickets (id),
  constraint ck_privacy_requests__ref check (ref ~ '^PV-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_privacy_requests__request_type check (request_type in ('access','correct','restrict','object','erase')),
  constraint ck_privacy_requests__regime check (regime in ('gdpr','uk_gdpr','ccpa_cpra','other')),
  constraint ck_privacy_requests__requester_kind check (requester_kind in ('practitioner','lab_member','visitor','authorised_agent')),
  constraint ck_privacy_requests__requester check (requester_user_id is not null or requester_email is not null),
  constraint ck_privacy_requests__requester_email check (char_length(requester_email) <= 320),
  constraint ck_privacy_requests__description check (char_length(description) <= 5000),
  constraint ck_privacy_requests__identity_status check (identity_status in ('verified_session','pending','verified','failed')),
  constraint ck_privacy_requests__identity_method check (identity_method in ('session','email_code','idv_reuse','agent_authorisation')),
  constraint ck_privacy_requests__status check (status in ('received','verifying_identity','in_progress','extended','fulfilled',
    'partially_fulfilled','refused','withdrawn')),
  -- I-11 (C15): the statutory clock exists from receipt.
  constraint ck_privacy_requests__statutory_clock check (clock_id is not null),
  constraint ck_privacy_requests__extension_reason_code check (extension_reason_code in ('complexity','number_of_requests')),
  constraint ck_privacy_requests__extended check (status <> 'extended' or extension_reason_code is not null),
  constraint ck_privacy_requests__fulfilment_refs check (jsonb_typeof(fulfilment_refs) = 'array'),
  -- I-11: every outcome is a Decision Record.
  constraint ck_privacy_requests__outcome_dr check (status not in ('fulfilled','partially_fulfilled','refused') or decision_record_id is not null),
  constraint ck_privacy_requests__closed check ((status in ('fulfilled','partially_fulfilled','refused','withdrawn')) = (closed_at is not null))
);
create index ix_privacy_requests__status_due_at on support.privacy_requests (status, due_at) where status in ('received','verifying_identity','in_progress','extended');
create index ix_privacy_requests__subject_practitioner_id on support.privacy_requests (subject_practitioner_id);
create index ix_privacy_requests__requester_user_id on support.privacy_requests (requester_user_id);
comment on table support.privacy_requests is 'class:mutable (history in privacy_request_events); retention:privacy_request_record';

create table support.privacy_request_events (
  id uuid not null default app.uuid_v7(),
  privacy_request_id uuid not null,
  event_type text not null,
  from_status text,
  to_status text,
  decision_record_id uuid,
  detail jsonb not null default '{}',
  detail_schema_version int not null default 1,
  actor_kind text not null,
  actor_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_privacy_request_events primary key (id),
  constraint fk_privacy_request_events__privacy_request_id foreign key (privacy_request_id) references support.privacy_requests (id),
  constraint ck_privacy_request_events__event_type check (event_type in ('received','identity_checked','started','extended',
    'fulfilment_linked','decided','withdrawn','clock_breached')),
  constraint ck_privacy_request_events__dr check (event_type not in ('decided','extended') or decision_record_id is not null),
  constraint ck_privacy_request_events__detail check (jsonb_typeof(detail) = 'object'),
  constraint ck_privacy_request_events__detail_schema_version check (detail_schema_version > 0),
  constraint ck_privacy_request_events__actor_kind check (actor_kind in ('practitioner','lab_member','staff','system','anonymous','visitor'))
);
create index ix_privacy_request_events__privacy_request_id on support.privacy_request_events (privacy_request_id, recorded_at);
comment on table support.privacy_request_events is 'class:append_only; retention:privacy_request_record';

-- ---------------------------------------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------------------------------------
create trigger tickets__set_audit_columns before insert or update on support.tickets
  for each row execute function platform.set_audit_columns();
create trigger account_teams__set_audit_columns before insert or update on support.account_teams
  for each row execute function platform.set_audit_columns();
create trigger account_team_members__set_audit_columns before insert or update on support.account_team_members
  for each row execute function platform.set_audit_columns();
create trigger privacy_requests__set_audit_columns before insert or update on support.privacy_requests
  for each row execute function platform.set_audit_columns();

-- Tickets at open (24 §3.1, §5.1 OpenTicket guards that the database can hold): the route is active and serves
-- the ticket's audience, the safety and welfare route never opens a ticket (C14: the page calls 25's
-- OpenWelfareRequest), and a ticket starts open.
create function support.tickets_guard_insert() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_route support.contact_routes%rowtype;
begin
  select * into v_route from support.contact_routes r where r.id = new.contact_route_id;
  if v_route.status <> 'active' then
    raise exception 'SUPPORT.ROUTE_RETIRED: %', v_route.key using errcode = 'check_violation';
  end if;
  if v_route.redirect_kind = 'welfare_request' then
    raise exception 'SUPPORT.ROUTE_NOT_AVAILABLE: % opens a welfare request, never a ticket (C14)', v_route.key
      using errcode = 'check_violation';
  end if;
  if not (new.audience = v_route.audience or new.audience = any (v_route.also_audiences)) then
    raise exception 'SUPPORT.ROUTE_NOT_AVAILABLE: route % does not serve %', v_route.key, new.audience using errcode = 'check_violation';
  end if;
  if new.status <> 'open' then
    raise exception 'SUPPORT.INVALID_STATE: a ticket opens as open' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger tickets__guard_insert before insert on support.tickets
  for each row execute function support.tickets_guard_insert();

-- Status transitions (24 §3.1) and the pinned route: the route changes only with a `rerouted` event recorded in
-- the same transaction (tickets__route_pinned); tenant and requester never change.
create function support.tickets_transition() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.ref, new.audience, new.lab_org_id, new.requester_user_id, new.requester_practitioner_id, new.origin_channel)
     is distinct from (old.ref, old.audience, old.lab_org_id, old.requester_user_id, old.requester_practitioner_id, old.origin_channel) then
    raise exception 'APPEND_ONLY_VIOLATION: ticket identity is immutable' using errcode = 'restrict_violation';
  end if;
  if new.contact_route_id <> old.contact_route_id and not exists (
       select 1 from support.ticket_events e
        where e.ticket_id = new.id and e.event_type = 'rerouted' and e.recorded_at = pg_catalog.now()) then
    raise exception 'SUPPORT.ROUTE_PINNED: re-routing needs a rerouted event in the same transaction' using errcode = 'check_violation';
  end if;
  if new.status is distinct from old.status and (old.status, new.status) not in (
       ('open','waiting_on_requester'), ('open','resolved'), ('waiting_on_requester','open'),
       ('waiting_on_requester','resolved'), ('resolved','reopened'), ('reopened','waiting_on_requester'),
       ('reopened','resolved')) then
    raise exception 'SUPPORT.INVALID_STATE: % -> %', old.status, new.status using errcode = 'check_violation';
  end if;
  if new.status = 'reopened' and old.status = 'resolved' and pg_catalog.now() >= old.reopen_until then
    raise exception 'SUPPORT.REOPEN_WINDOW_CLOSED' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger tickets__status_transition before update on support.tickets
  for each row execute function support.tickets_transition();

-- Messages: gap-free seq under the ticket row lock, tenant copied from the ticket, an AI-assisted reply cites a
-- staff draft of the same ticket and an `ai` message cites the requester's instant answer (24 §2.2, I-4).
create function support.ticket_messages_assign() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_ticket support.tickets%rowtype;
  v_ai support.ai_answers%rowtype;
begin
  select * into v_ticket from support.tickets t where t.id = new.ticket_id for update;
  if not found then
    raise exception 'NOT_FOUND: ticket' using errcode = 'foreign_key_violation';
  end if;
  new.lab_org_id := v_ticket.lab_org_id;
  new.seq := coalesce((select max(m.seq) from support.ticket_messages m where m.ticket_id = new.ticket_id), 0) + 1;
  if new.ai_answer_id is not null then
    select * into v_ai from support.ai_answers a where a.id = new.ai_answer_id;
    if new.author_kind = 'staff' and not (v_ai.purpose = 'staff_draft' and v_ai.ticket_id = new.ticket_id) then
      raise exception 'SUPPORT.AI_DRAFT_MISMATCH: the draft belongs to another ticket' using errcode = 'check_violation';
    end if;
    if new.author_kind = 'ai' and not (v_ai.purpose = 'requester_instant' and v_ai.status = 'generated'
                                       and v_ai.requester_user_id is not distinct from v_ticket.requester_user_id) then
      raise exception 'SUPPORT.AI_DRAFT_MISMATCH: an AI message is the requester''s own generated instant answer'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
create trigger ticket_messages__assign before insert on support.ticket_messages
  for each row execute function support.ticket_messages_assign();

-- Insert-only erasable record (00 §8.3–§8.4): no delete; the only update is app_retention redacting the body.
create function support.ticket_messages_insert_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'APPEND_ONLY_VIOLATION: DELETE on support.ticket_messages is not allowed' using errcode = 'restrict_violation';
  end if;
  if current_user <> 'app_retention' or new.body is not null or new.redacted_at is null or new.redaction_receipt_id is null
     or (pg_catalog.to_jsonb(new) - array['body','redacted_at','redaction_receipt_id'])
        is distinct from (pg_catalog.to_jsonb(old) - array['body','redacted_at','redaction_receipt_id']) then
    raise exception 'APPEND_ONLY_VIOLATION: only app_retention redacts a ticket message body' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger ticket_messages__insert_only before update or delete on support.ticket_messages
  for each row execute function support.ticket_messages_insert_only();
create trigger ticket_messages__no_truncate before truncate on support.ticket_messages
  for each statement execute function platform.forbid_mutation();

-- Links: tenant copied from the ticket; a lab ticket never links a practitioner-scoped object (C20, I-8);
-- only removed_at changes afterwards.
create function support.ticket_links_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_ticket support.tickets%rowtype;
begin
  if tg_op = 'UPDATE' then
    if (pg_catalog.to_jsonb(new) - 'removed_at') is distinct from (pg_catalog.to_jsonb(old) - 'removed_at')
       or old.removed_at is not null then
      raise exception 'APPEND_ONLY_VIOLATION: a link is only soft-removed once' using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  select * into v_ticket from support.tickets t where t.id = new.ticket_id;
  new.lab_org_id := v_ticket.lab_org_id;
  if v_ticket.lab_org_id is not null and new.link_kind not in ('project','delivery_batch','lab_issue','invoice',
       'webhook_endpoint','incident','error_ref','privacy_request','message') then
    raise exception 'SUPPORT.LINK_KIND_FORBIDDEN_FOR_LAB: %', new.link_kind using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger ticket_links__guard before insert or update on support.ticket_links
  for each row execute function support.ticket_links_guard();

-- Ticket events carry the ticket's tenant (denormalised for RLS, like messages and links).
create function support.ticket_events_tenant() returns trigger
language plpgsql set search_path = '' as $$
begin
  select t.lab_org_id into new.lab_org_id from support.tickets t where t.id = new.ticket_id;
  return new;
end;
$$;
create trigger ticket_events__tenant before insert on support.ticket_events
  for each row execute function support.ticket_events_tenant();

-- Escalations: tenant copied; T&S and welfare hand-offs only from practitioner tickets; a hand-off starts on an
-- unresolved ticket (24 §3.3, §5.1).
create function support.ticket_escalations_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_ticket support.tickets%rowtype;
begin
  select * into v_ticket from support.tickets t where t.id = new.ticket_id;
  new.lab_org_id := v_ticket.lab_org_id;
  if new.target_kind in ('ts_signal','welfare_request') and v_ticket.audience <> 'practitioner' then
    raise exception 'SUPPORT.ESCALATION_TARGET_NOT_ALLOWED: % only from practitioner tickets', new.target_kind
      using errcode = 'check_violation';
  end if;
  if new.handoff_state = 'handed_off' and v_ticket.status = 'resolved' then
    raise exception 'SUPPORT.ESCALATION_TARGET_NOT_ALLOWED: the ticket is resolved' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger ticket_escalations__guard before insert on support.ticket_escalations
  for each row execute function support.ticket_escalations_guard();

-- Ratings: the requester rates the current resolution of a resolved ticket; afterwards only app_retention nulls
-- the comment.
create function support.ticket_ratings_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_ticket support.tickets%rowtype;
begin
  if tg_op = 'INSERT' then
    select * into v_ticket from support.tickets t where t.id = new.ticket_id;
    if v_ticket.status <> 'resolved' or new.resolution_no <> v_ticket.resolution_no then
      raise exception 'SUPPORT.INVALID_STATE: rate the current resolution of a resolved ticket' using errcode = 'check_violation';
    end if;
    if new.rated_by_user_id is distinct from v_ticket.requester_user_id then
      raise exception 'SUPPORT.RATING_NOT_REQUESTER' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'APPEND_ONLY_VIOLATION: DELETE on support.ticket_ratings is not allowed' using errcode = 'restrict_violation';
  end if;
  if current_user <> 'app_retention' or new.comment is not null
     or (pg_catalog.to_jsonb(new) - 'comment') is distinct from (pg_catalog.to_jsonb(old) - 'comment') then
    raise exception 'APPEND_ONLY_VIOLATION: only app_retention erases a rating comment' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger ticket_ratings__insert_only before insert or update or delete on support.ticket_ratings
  for each row execute function support.ticket_ratings_guard();
create trigger ticket_ratings__no_truncate before truncate on support.ticket_ratings
  for each statement execute function platform.forbid_mutation();

-- AI answers (24 §2.2, §3.7): only on AI-eligible routes; status set once; writer_support sets each feedback
-- column once; app_retention nulls the texts or deletes the row.
create function support.ai_answers_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from support.contact_routes r where r.id = new.contact_route_id and r.ai_answer_allowed) then
      raise exception 'SUPPORT.AI_NOT_ALLOWED_FOR_ROUTE' using errcode = 'check_violation';
    end if;
    if new.was_helpful is not null or new.sent_anyway is not null or new.used_in_message_id is not null then
      raise exception 'SUPPORT.ALREADY_RECORDED: feedback comes after the answer' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if current_user <> 'app_retention' then
      raise exception 'APPEND_ONLY_VIOLATION: only app_retention deletes AI answers' using errcode = 'restrict_violation';
    end if;
    return old;
  end if;
  if current_user = 'app_retention' then
    if new.question_text is not null and new.question_text is distinct from old.question_text
       or new.answer_text is not null and new.answer_text is distinct from old.answer_text
       or (pg_catalog.to_jsonb(new) - array['question_text','answer_text'])
          is distinct from (pg_catalog.to_jsonb(old) - array['question_text','answer_text']) then
      raise exception 'APPEND_ONLY_VIOLATION: retention only erases the texts' using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if (pg_catalog.to_jsonb(new) - array['was_helpful','sent_anyway','used_in_message_id'])
     is distinct from (pg_catalog.to_jsonb(old) - array['was_helpful','sent_anyway','used_in_message_id'])
     or (old.was_helpful is not null and new.was_helpful is distinct from old.was_helpful)
     or (old.sent_anyway is not null and new.sent_anyway is distinct from old.sent_anyway)
     or (old.used_in_message_id is not null and new.used_in_message_id is distinct from old.used_in_message_id) then
    raise exception 'SUPPORT.ALREADY_RECORDED: AI answers change only by first feedback' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger ai_answers__feedback_only before insert or update or delete on support.ai_answers
  for each row execute function support.ai_answers_guard();
create trigger ai_answers__no_truncate before truncate on support.ai_answers
  for each statement execute function platform.forbid_mutation();

-- Account teams and members: archived and ended are terminal (24 §3.5).
create function support.account_teams_transition() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.lab_org_id <> old.lab_org_id or (old.status = 'archived' and new.status <> 'archived') then
    raise exception 'SUPPORT.INVALID_STATE: % -> %', old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger account_teams__transition before update on support.account_teams
  for each row execute function support.account_teams_transition();
create function support.account_team_members_transition() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.account_team_id, new.lab_org_id, new.member_kind, new.staff_member_id, new.practitioner_id, new.slot)
     is distinct from (old.account_team_id, old.lab_org_id, old.member_kind, old.staff_member_id, old.practitioner_id, old.slot)
     or (old.status = 'ended' and new.status <> 'ended') then
    raise exception 'SUPPORT.INVALID_STATE: members change hours, channel, away dates or end' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger account_team_members__transition before update on support.account_team_members
  for each row execute function support.account_team_members_transition();

-- Advocate projection: the scope key and the refresh run in the same transaction as each assignment row.
create function support.advocate_scope_key(p_scope_kind text, p_practitioner_id uuid, p_field_id uuid) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case p_scope_kind when 'practitioner' then 'p:' || p_practitioner_id::text
                           when 'field' then 'f:' || p_field_id::text else 'default' end
$$;

-- Recomputes advocate_current for one scope from the latest effective assignment row (assign: current; end: none).
create function support.refresh_advocate_scope(p_scope_key text) returns void
language plpgsql set search_path = '' as $$
declare
  v_row support.advocate_assignments%rowtype;
begin
  select * into v_row from support.advocate_assignments a
   where support.advocate_scope_key(a.scope_kind, a.practitioner_id, a.field_id) = p_scope_key
     and a.effective_at <= pg_catalog.now()
   order by a.effective_at desc, a.recorded_at desc, a.id desc
   limit 1;
  if not found or v_row.action = 'end' then
    delete from support.advocate_current c where c.scope_key = p_scope_key;
    return;
  end if;
  insert into support.advocate_current (scope_key, scope_kind, practitioner_id, field_id, advocate_staff_member_id,
                                        source_assignment_id, since_at)
  values (p_scope_key, v_row.scope_kind, v_row.practitioner_id, v_row.field_id, v_row.advocate_staff_member_id, v_row.id,
          v_row.effective_at)
  on conflict (scope_key) do update
    set advocate_staff_member_id = excluded.advocate_staff_member_id, source_assignment_id = excluded.source_assignment_id,
        since_at = excluded.since_at;
end;
$$;

create function support.advocate_assignments_project() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform support.refresh_advocate_scope(support.advocate_scope_key(new.scope_kind, new.practitioner_id, new.field_id));
  return null;
end;
$$;
create trigger advocate_assignments__project_current after insert on support.advocate_assignments
  for each row execute function support.advocate_assignments_project();

-- Job support.rebuild_advocate_current (weekly): rebuilds every scope and returns how many rows changed.
create function support.rebuild_advocate_current() returns int
language plpgsql set search_path = '' as $$
declare
  v_before text;
  v_after text;
  r record;
begin
  select coalesce(string_agg(c.scope_key || '=' || c.source_assignment_id::text, ',' order by c.scope_key), '')
    into v_before from support.advocate_current c;
  for r in select distinct support.advocate_scope_key(a.scope_kind, a.practitioner_id, a.field_id) as k
             from support.advocate_assignments a
           union select c.scope_key from support.advocate_current c loop
    perform support.refresh_advocate_scope(r.k);
  end loop;
  select coalesce(string_agg(c.scope_key || '=' || c.source_assignment_id::text, ',' order by c.scope_key), '')
    into v_after from support.advocate_current c;
  return case when v_before = v_after then 0 else 1 end;
end;
$$;

-- Privacy requests move along 24 §3.2.
create function support.privacy_requests_transition() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'received' then
      raise exception 'SUPPORT.INVALID_STATE: a privacy request starts received' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if (new.ref, new.request_type, new.requester_kind, new.requester_user_id, new.received_at)
     is distinct from (old.ref, old.request_type, old.requester_kind, old.requester_user_id, old.received_at) then
    raise exception 'APPEND_ONLY_VIOLATION: privacy request identity is immutable' using errcode = 'restrict_violation';
  end if;
  if new.status is distinct from old.status and (old.status, new.status) not in (
       ('received','verifying_identity'), ('received','in_progress'), ('verifying_identity','in_progress'),
       ('verifying_identity','refused'), ('in_progress','extended'), ('in_progress','fulfilled'),
       ('in_progress','partially_fulfilled'), ('in_progress','refused'), ('extended','fulfilled'),
       ('extended','partially_fulfilled'), ('extended','refused'), ('received','withdrawn'),
       ('verifying_identity','withdrawn'), ('in_progress','withdrawn')) then
    raise exception 'SUPPORT.INVALID_STATE: % -> %', old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger privacy_requests__transition before insert or update on support.privacy_requests
  for each row execute function support.privacy_requests_transition();

-- Append-only ledgers (00 §8.2, 35 R-115(d)).
create trigger ticket_events__append_only before update or delete on support.ticket_events
  for each row execute function platform.forbid_mutation();
create trigger ticket_events__no_truncate before truncate on support.ticket_events
  for each statement execute function platform.forbid_mutation();
create trigger ticket_escalations__append_only before update or delete on support.ticket_escalations
  for each row execute function platform.forbid_mutation();
create trigger ticket_escalations__no_truncate before truncate on support.ticket_escalations
  for each statement execute function platform.forbid_mutation();
create trigger advocate_assignments__append_only before update or delete on support.advocate_assignments
  for each row execute function platform.forbid_mutation();
create trigger advocate_assignments__no_truncate before truncate on support.advocate_assignments
  for each statement execute function platform.forbid_mutation();
create trigger privacy_request_events__append_only before update or delete on support.privacy_request_events
  for each row execute function platform.forbid_mutation();
create trigger privacy_request_events__no_truncate before truncate on support.privacy_request_events
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- RLS predicates (24 §2.2 "Functions and views"; security definer, owned by support_owner)
-- ---------------------------------------------------------------------------------------------------------
create function support.can_read_ticket(p_ticket_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from support.tickets t
     where t.id = p_ticket_id
       and (
         t.requester_user_id = (select app.uid())
         or (t.lab_org_id is not null
             and (select app.has_lab_permission(t.lab_org_id, 'support_tickets:read', t.project_id))
             and (t.visibility = 'lab_org'
                  or (t.visibility = 'lab_security' and (select app.has_lab_permission(t.lab_org_id, 'support_security:read')))
                  or (t.visibility = 'lab_finance' and (select app.has_lab_permission(t.lab_org_id, 'support_billing:read')))))
         or (select app.staff_can('support:read_masked', t.lab_org_id))
         or (t.requester_practitioner_id is not null
             and (select app.staff_can('advocacy:read'))
             and (select app.is_advocate_for(t.requester_practitioner_id)))
       )
  );
$$;
comment on function support.can_read_ticket(uuid) is 'Shared predicate for child-table policies (24 §6.2): messages, links, events and escalations follow the ticket.';

create function support.is_advocate_for_ticket(p_ticket_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select app.is_advocate_for(t.requester_practitioner_id)
                     from support.tickets t where t.id = p_ticket_id and t.requester_practitioner_id is not null), false);
$$;
comment on function support.is_advocate_for_ticket(uuid) is 'True when the caller is the assigned Advocate of the ticket''s practitioner requester; false for lab and visitor tickets (24 §2.2).';

-- Reconcile job support.reconcile_ticket_clocks (24 §7, I-1): open or reopened tickets of a clocked tier whose
-- current clock is missing, stopped, of another subject, or whose reply_due_at differs from the clock's due_at.
create function support.ticket_clock_drift()
returns table (ticket_id uuid, ticket_ref text, problem text)
language sql stable set search_path = '' as $$
  select t.id, t.ref,
         case when t.current_clock_id is null then 'no_clock'
              when c.status = 'stopped' then 'clock_stopped'
              when c.subject_type <> 'ticket' or c.subject_id <> t.id then 'clock_of_other_subject'
              else 'reply_due_mismatch' end
    from support.tickets t
    left join platform.sla_clocks c on c.id = t.current_clock_id
   where t.status in ('open','reopened')
     and t.sla_tier_clock_code is not null
     and (t.current_clock_id is null or c.status = 'stopped' or c.subject_type <> 'ticket' or c.subject_id <> t.id
          or t.reply_due_at is distinct from c.due_at)
   order by t.created_at;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Reporting views (24 §2.2; 34 §6.3; 20 §8.2): app_system only, pseudonymous.
-- ---------------------------------------------------------------------------------------------------------
create view support.rv_ticket_first_reply with (security_invoker = true, security_barrier = true) as
select distinct on (e.ticket_id, e.clock_round)
       e.ticket_id,
       t.audience,
       r.key as route_key,
       t.lab_org_id,
       e.clock_round,
       c.id as clock_id,
       c.clock_code,
       c.started_at as opened_at,
       case when c.stop_reason = 'staff_replied' then c.stopped_at end as first_human_reply_at,
       c.due_at,
       c.outcome,
       c.breached_at,
       e.recorded_at
  from support.ticket_events e
  join support.tickets t on t.id = e.ticket_id
  join support.contact_routes r on r.id = t.contact_route_id
  join platform.sla_clocks c on c.id = e.clock_id
 where e.event_type = 'clock_started'
 order by e.ticket_id, e.clock_round, e.recorded_at desc, e.id desc;
comment on view support.rv_ticket_first_reply is 'One row per ticket and clock round (latest clock of the round, 24 §3.4); LG-SUPPORT-SLA reads round 1 of practitioner and visitor tickets (35 R-017). app_system only.';

create view support.rv_ticket_volume with (security_invoker = true, security_barrier = true) as
select r.key as route_key,
       t.audience,
       pg_catalog.date_trunc('week', t.created_at) as week_start,
       t.resolution_code,
       case when rt.score is null then 'none' when rt.score <= 2 then 'low' when rt.score = 3 then 'mid' else 'high' end as rating_band,
       count(*)::int as ticket_count
  from support.tickets t
  join support.contact_routes r on r.id = t.contact_route_id
  left join lateral (select x.score from support.ticket_ratings x where x.ticket_id = t.id
                      order by x.resolution_no desc limit 1) rt on true
 group by 1, 2, 3, 4, 5;
comment on view support.rv_ticket_volume is 'Tickets per route, audience, week, resolution code and rating band (24 §2.2); staff dashboards, never public. app_system only.';

-- ---------------------------------------------------------------------------------------------------------
-- Row-level security (24 §6.2)
-- ---------------------------------------------------------------------------------------------------------
do $rls$
declare
  v_table text;
begin
  foreach v_table in array array['contact_routes','tickets','ticket_messages','ticket_links','ticket_events','ticket_ratings',
      'ticket_escalations','ai_answers','account_teams','account_team_members','advocate_assignments','advocate_current',
      'privacy_requests','privacy_request_events'] loop
    execute format('alter table support.%I enable row level security', v_table);
    execute format('alter table support.%I force row level security', v_table);
    execute format('create policy %I on support.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('create policy %I on support.%I for select to writer_support using (true)', v_table || '__select__writer', v_table);
    execute format('create policy %I on support.%I for insert to writer_support with check (true)', v_table || '__insert__writer', v_table);
  end loop;
  foreach v_table in array array['contact_routes','tickets','ticket_links','ai_answers','account_teams','account_team_members',
      'advocate_current','privacy_requests'] loop
    execute format('create policy %I on support.%I for update to writer_support using (true) with check (true)', v_table || '__update__writer', v_table);
  end loop;
  foreach v_table in array array['tickets','ticket_messages','ticket_ratings','ai_answers','privacy_requests'] loop
    execute format('create policy %I on support.%I for select to app_retention using (true)', v_table || '__select__retention', v_table);
    execute format('create policy %I on support.%I for update to app_retention using (true) with check (true)', v_table || '__update__retention', v_table);
  end loop;
end
$rls$;
create policy advocate_current__delete__writer on support.advocate_current for delete to writer_support using (true);
create policy ai_answers__delete__retention on support.ai_answers for delete to app_retention using (true);
-- The definer predicates run as support_owner (forced RLS applies to owners).
create policy tickets__select__kernel on support.tickets for select to support_owner using (true);
-- app.is_advocate_for (platform_owner, 35 R-086) reads the projection.
create policy advocate_current__select__helper on support.advocate_current for select to platform_owner using (true);

create policy contact_routes__select__authenticated on support.contact_routes
  for select to authenticated using (status = 'active');
create policy contact_routes__select__anon on support.contact_routes
  for select to anon using (status = 'active' and (audience = 'visitor' or 'visitor' = any (also_audiences)));

create policy tickets__select__requester on support.tickets
  for select to authenticated using (requester_user_id = (select app.uid()));
create policy tickets__select__lab on support.tickets
  for select to authenticated
  using (lab_org_id is not null
         and (select app.has_lab_permission(lab_org_id, 'support_tickets:read', project_id))
         and (visibility = 'lab_org'
              or (visibility = 'lab_security' and (select app.has_lab_permission(lab_org_id, 'support_security:read')))
              or (visibility = 'lab_finance' and (select app.has_lab_permission(lab_org_id, 'support_billing:read')))
              or requester_user_id = (select app.uid())));
create policy tickets__select__staff on support.tickets
  for select to authenticated
  using ((lab_org_id is null and (select app.staff_can('support:read_masked')))
         or (lab_org_id is not null and (select app.staff_can('support:read_masked', lab_org_id))));
create policy tickets__select__advocate on support.tickets
  for select to authenticated
  using (requester_practitioner_id is not null and (select app.staff_can('advocacy:read'))
         and (select app.is_advocate_for(requester_practitioner_id)));

-- Participants are requesters and lab readers: support.can_read_ticket also admits every staff role through
-- support:read_masked (queue metadata), so staff are excluded here and read bodies only through the staff policy
-- (support:read in scope, or the assigned Advocate), as 24 §6.1 intends ([build] decision).
create policy ticket_messages__select__participant on support.ticket_messages
  for select to authenticated
  using (visibility = 'public' and (select app.actor_kind()) <> 'staff' and (select support.can_read_ticket(ticket_id)));
create policy ticket_messages__select__staff on support.ticket_messages
  for select to authenticated
  using ((select support.can_read_ticket(ticket_id))
         and ((lab_org_id is null and (select app.staff_can('support:read')))
              or (lab_org_id is not null and (select app.staff_can('support:read', lab_org_id)))
              or ((select app.staff_can('advocacy:read')) and (select support.is_advocate_for_ticket(ticket_id)))));

create policy ticket_links__select__participant on support.ticket_links
  for select to authenticated using (removed_at is null and is_requester_visible and (select support.can_read_ticket(ticket_id)));
create policy ticket_links__select__staff on support.ticket_links
  for select to authenticated using ((select support.can_read_ticket(ticket_id)) and (select app.staff_can('support:read', lab_org_id)));

create policy ticket_events__select__participant on support.ticket_events
  for select to authenticated
  using (event_type in ('opened','status_changed','escalated','overdue','priority_changed') and (select support.can_read_ticket(ticket_id)));
create policy ticket_events__select__staff on support.ticket_events
  for select to authenticated using ((select app.staff_can('support:read_masked', lab_org_id)));

create policy ticket_ratings__select__owner on support.ticket_ratings
  for select to authenticated using (rated_by_user_id = (select app.uid()));
create policy ticket_ratings__select__staff on support.ticket_ratings
  for select to authenticated using ((select app.staff_can('support:read')));

create policy ticket_escalations__select__participant on support.ticket_escalations
  for select to authenticated using (is_requester_visible and (select support.can_read_ticket(ticket_id)));
create policy ticket_escalations__select__staff on support.ticket_escalations
  for select to authenticated using ((select app.staff_can('support:read', lab_org_id)));

create policy ai_answers__select__owner on support.ai_answers
  for select to authenticated using (requester_user_id = (select app.uid()) and purpose = 'requester_instant');
create policy ai_answers__select__staff on support.ai_answers
  for select to authenticated using ((select app.staff_can('support:read')));

create policy account_teams__select__lab on support.account_teams
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'support_tickets:read')));
create policy account_teams__select__staff on support.account_teams
  for select to authenticated using ((select app.staff_can('support:read_masked', lab_org_id)));
create policy account_team_members__select__lab on support.account_team_members
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'support_tickets:read')));
create policy account_team_members__select__staff on support.account_team_members
  for select to authenticated using ((select app.staff_can('support:read_masked', lab_org_id)));

create policy advocate_assignments__select__staff on support.advocate_assignments
  for select to authenticated using ((select app.staff_can('advocacy:read')));
create policy advocate_current__select__staff on support.advocate_current
  for select to authenticated using ((select app.staff_can('advocacy:read')));

create policy privacy_requests__select__requester on support.privacy_requests
  for select to authenticated using (requester_user_id = (select app.uid()));
create policy privacy_requests__select__staff on support.privacy_requests
  for select to authenticated using ((select app.staff_can('privacy_requests:read')));
create policy privacy_request_events__select__requester on support.privacy_request_events
  for select to authenticated
  using (event_type in ('received','identity_checked','started','extended','decided','withdrawn')
         and exists (select 1 from support.privacy_requests r
                      where r.id = privacy_request_events.privacy_request_id and r.requester_user_id = (select app.uid())));
create policy privacy_request_events__select__staff on support.privacy_request_events
  for select to authenticated using ((select app.staff_can('privacy_requests:read')));

-- ---------------------------------------------------------------------------------------------------------
-- Privileges (00 §5.2, §8.2; 24 §6.2)
-- ---------------------------------------------------------------------------------------------------------
revoke all on all tables in schema support from public, anon, authenticated, app_system, app_retention;
grant select on support.contact_routes, support.tickets, support.ticket_messages, support.ticket_links, support.ticket_events,
  support.ticket_ratings, support.ticket_escalations, support.ai_answers, support.account_teams, support.account_team_members,
  support.advocate_assignments, support.advocate_current, support.privacy_requests, support.privacy_request_events
  to authenticated, app_system, writer_support;
grant select on support.contact_routes to anon;
grant select on support.rv_ticket_first_reply, support.rv_ticket_volume to app_system;

grant insert, update on support.contact_routes, support.tickets, support.ticket_links, support.ai_answers, support.account_teams,
  support.account_team_members, support.privacy_requests to writer_support;
grant insert, update, delete on support.advocate_current to writer_support;
grant insert on support.ticket_messages, support.ticket_events, support.ticket_ratings, support.ticket_escalations,
  support.advocate_assignments, support.privacy_request_events to writer_support;

-- Erasure (24 §4.11; 35 R-123): app_retention redacts free text, never metadata.
grant select, update (subject, requester_email) on support.tickets to app_retention;
grant select, update (body, redacted_at, redaction_receipt_id) on support.ticket_messages to app_retention;
grant select, update (comment) on support.ticket_ratings to app_retention;
grant select, update (question_text, answer_text), delete on support.ai_answers to app_retention;
grant select, update (description, requester_email) on support.privacy_requests to app_retention;

-- The definer predicates and the advocate helper read their tables as owners.
grant select on support.tickets to support_owner;
grant select on support.advocate_current to platform_owner;

-- ---------------------------------------------------------------------------------------------------------
-- Classification (00 §14) and ownership
-- ---------------------------------------------------------------------------------------------------------
select platform.tag_columns('support.contact_routes', 'public');
select platform.tag_columns('support.tickets', 'internal', '{"requester_user_id":"pii:indirect","requester_practitioner_id":"pii:indirect",
  "requester_email":"pii:direct","requester_email_sha256":"pii:indirect","subject":"pii:indirect","lab_org_id":"tenant:confidential",
  "project_id":"tenant:confidential","assignee_staff_id":"pii:indirect","created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('support.ticket_messages', 'internal', '{"body":"pii:direct","author_user_id":"pii:indirect",
  "author_staff_id":"pii:indirect","author_public_label":"pii:indirect","lab_org_id":"tenant:confidential","recorded_by":"pii:indirect"}');
select platform.tag_columns('support.ticket_links', 'internal', '{"lab_org_id":"tenant:confidential","target_lab_org_id":"tenant:confidential","created_by":"pii:indirect"}');
select platform.tag_columns('support.ticket_events', 'internal', '{"lab_org_id":"tenant:confidential","actor_id":"pii:indirect","recorded_by":"pii:indirect"}');
select platform.tag_columns('support.ticket_ratings', 'internal', '{"comment":"pii:indirect","rated_by_user_id":"pii:indirect","recorded_by":"pii:indirect"}');
select platform.tag_columns('support.ticket_escalations', 'internal', '{"lab_org_id":"tenant:confidential","actor_id":"pii:indirect","recorded_by":"pii:indirect"}');
select platform.tag_columns('support.ai_answers', 'internal', '{"question_text":"pii:direct","answer_text":"pii:indirect",
  "requester_user_id":"pii:indirect","recorded_by":"pii:indirect"}');
select platform.tag_columns('support.account_teams', 'tenant:confidential', '{"id":"internal","shared_channel_acknowledged_by":"pii:indirect",
  "created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('support.account_team_members', 'tenant:confidential', '{"id":"internal","staff_member_id":"pii:indirect",
  "practitioner_id":"pii:indirect","booking_url":"pii:indirect","created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('support.advocate_assignments', 'internal', '{"practitioner_id":"pii:indirect","advocate_staff_member_id":"pii:indirect","recorded_by":"pii:indirect"}');
select platform.tag_columns('support.advocate_current', 'internal', '{"practitioner_id":"pii:indirect","advocate_staff_member_id":"pii:indirect","scope_key":"pii:indirect"}');
select platform.tag_columns('support.privacy_requests', 'internal', '{"requester_user_id":"pii:indirect","subject_practitioner_id":"pii:indirect",
  "requester_email":"pii:direct","description":"pii:direct","assignee_staff_id":"pii:indirect","created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('support.privacy_request_events', 'internal', '{"actor_id":"pii:indirect","recorded_by":"pii:indirect"}');

select platform.apply_schema_ownership('support');

do $fn$
declare r record;
begin
  for r in select p.oid::regprocedure as fn from pg_catalog.pg_proc p where p.pronamespace = 'support'::regnamespace loop
    execute format('revoke all on function %s from public', r.fn);
  end loop;
end
$fn$;
grant execute on function support.can_read_ticket(uuid), support.is_advocate_for_ticket(uuid)
  to authenticated, app_system, writer_support;
grant execute on function support.advocate_scope_key(text, uuid, uuid), support.refresh_advocate_scope(text),
  support.rebuild_advocate_current() to writer_support;
grant execute on function support.ticket_clock_drift() to app_system;
