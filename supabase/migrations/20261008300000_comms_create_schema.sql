-- module: comms
-- class: expand
-- forward-fix: tables are fixed by later expand migrations (new columns, indexes, functions with `create or replace`); ledgers (message_deliveries, webhook_delivery_attempts, message_bodies, inbound_messages) are never updated by a migration.
--
-- Module 22 Communications, full schema in final shape (22 §2.2 MVP tables and the v1 tables whose shape is fixed
-- now; 35 R-007, R-034, R-045, R-077, R-149, R-150, R-161, R-165; integration round 2 recipient rules and audience
-- `any`). Sources: 22 §2.2 (tables), §3 (state machines), §4.4 (send budget), §6.2 (RLS), §10.1 (invariants);
-- 00 §5–§8, §14; 34 §6.3 (`comms.rv_rights_notice_delivery`).
--
-- Database-level controls installed here (test IDs in supabase/tests/database/comms):
--   COM-2  rights types lock in-app and email (check), preferences cannot switch a locked cell off
--          (trigger, COMMS.CHANNEL_LOCKED), and a rights message on any channel needs its in-app copy in the same
--          transaction (deferred constraint trigger) - comms.rights_types_locked_on, comms.rights_message_always_in_app
--   COM-1  messages render only from a published template version - comms.no_adhoc_messages
--   COM-6  unique (recipient_user_id, channel, dedupe_key) - comms.notify_idempotent
--   COM-7  send budget: row lock, class allowance with p0/p1 headroom, used_count <= limit_count -
--          comms.budget_reserves_rights_headroom, comms.budget_never_exceeds_limit
--   COM-9  webhook secrets: column SELECT withheld from request and job roles - comms.webhook_secret_not_selectable
--   COM-11 message content immutable from `sending`; template content immutable from `in_review` -
--          comms.message_content_immutable, comms.template_version_immutable
--   COM-12 publish needs a second person, no lint errors, legal_approver for rights templates -
--          comms.publish_requires_second_person, comms.rights_publish_requires_legal
--
-- Decisions where 22 is silent or contradictory (recorded in the build report):
--   * notification_types.status adds `deferred` for the v1 rows of 22 §2.2: they are catalogued now but are not
--     in the union notify_from_catalogue subscribes to (it reads `active` types only).
--   * notification_types.recipient_rule accepts a comma-separated role list for `tenant_role:` and `staff_role:`
--     (22 §5.4 names two roles for lab.delivery_ready, lab.webhook_endpoint_disabled, …).
--   * messages.status_reason adds `test` (22 §5.1 SendTestMessage sets it; the §2.2 check list omits it).
--   * messages.body_id is nullable with ON DELETE SET NULL: the body is an erasable companion (00 §8.4) and the
--     message metadata is kept after erasure (22 §5.4 comms.on_account_deleted).
--   * trigger_events / resolve_on_events hold bare event type names (every 31 §3 registry event is version 1).
--   * notification_types.key allows digits after the dot: 22's own keys staff.lab_p1_page and
--     staff.lab_p1_security_page do not match its `^[a-z_]+\.[a-z_]+$` check.
--   * notification_preferences staff reads are tenant-scoped (staff_can('comms:read', lab_org_id)) for the lab
--     per-project rows (00 §4: staff see tenant data only through a grant covering the tenant).

-- ---------------------------------------------------------------------------------------------------------
-- Pure helpers (immutable, no table access)
-- ---------------------------------------------------------------------------------------------------------

-- True when every element is a dotted event type `<schema>.<aggregate>.<verb>` (00 §6).
create function comms.event_types_valid(p text[]) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p is not null and coalesce(bool_and(e ~ '^[a-z]+\.[a-z_]+\.[a-z_]+$'), true) from pg_catalog.unnest(p) as e
$$;

-- True when every element is a snake_case template variable name.
create function comms.identifiers_valid(p text[]) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p is not null and coalesce(bool_and(v ~ '^[a-z][a-z0-9_]*$'), true) from pg_catalog.unnest(p) as v
$$;

-- True when the commitments include a rights commitment (C2 notice, C3 rate and rule lock, C4 reasons and
-- review, C5 pay): those types are rights-locked on in-app and email (22 §1.3, COM-2).
create function comms.is_rights_commitment(p text[]) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(p && array['C2','C3','C4','C5']::text[], false)
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Notification-type catalogue (22 §2.2; 35 R-034; integration round 2)
-- ---------------------------------------------------------------------------------------------------------
create table comms.notification_types (
  id uuid not null default app.uuid_v7(),
  key text not null,
  audience text not null,
  category text not null,
  in_app_group text,
  priority_class text not null,
  default_channels text[] not null,
  allowed_channels text[] not null,
  locked_channels text[] not null default '{}',
  respects_quiet_hours boolean not null default true,
  is_lock_screen_private boolean not null default false,
  is_action_needed boolean not null default false,
  trigger_events text[] not null default '{}',
  recipient_rule text not null,
  facts_query text not null,
  condition_query text,
  resolve_on_events text[] not null default '{}',
  dedupe_window_seconds int not null default 0,
  digestible boolean not null default false,
  linked_page_id text not null,
  commitments text[] not null default '{}',
  required_variables text[] not null default '{}',
  catalogue_version int not null,
  status text not null,
  synced_at timestamptz not null,
  constraint pk_notification_types primary key (id),
  constraint uq_notification_types__key unique (key),
  constraint ck_notification_types__key check (key ~ '^[a-z_]+\.[a-z0-9_]+$'),
  constraint ck_notification_types__audience check (audience in ('practitioner','lab_member','staff','visitor','any')),
  constraint ck_notification_types__staff_prefix check ((audience = 'staff') = (key like 'staff.%')),
  constraint ck_notification_types__category check (category in ('action_needed','pay','standing','engagements',
    'offers_and_briefs','referrals','product_news','security','account','support','lab_delivery','lab_quality',
    'lab_security','lab_billing','lab_project','staff_alert')),
  constraint ck_notification_types__in_app_group check (in_app_group in ('action_needed','pay','standing','engagements','other')),
  constraint ck_notification_types__priority_class check (priority_class in
    ('p0_auth_security','p1_rights','p2_transactional','p3_nudge','p4_bulk')),
  constraint ck_notification_types__channels check (
    cardinality(default_channels) > 0
    and allowed_channels <@ array['in_app','email','sms','push']::text[]
    and default_channels <@ allowed_channels
    and locked_channels <@ default_channels),
  constraint ck_notification_types__in_app_copy check ((in_app_group is null) = (not ('in_app' = any (allowed_channels)))),
  constraint ck_notification_types__action_needed check (coalesce(in_app_group = 'action_needed', false) = is_action_needed),
  constraint ck_notification_types__rights_locked check (
    not comms.is_rights_commitment(commitments) or locked_channels @> array['in_app','email']::text[]),
  constraint ck_notification_types__quiet_hours check (
    priority_class not in ('p0_auth_security','p1_rights') or not respects_quiet_hours),
  constraint ck_notification_types__trigger_events check (comms.event_types_valid(trigger_events)),
  constraint ck_notification_types__resolve_on_events check (comms.event_types_valid(resolve_on_events)),
  constraint ck_notification_types__recipient_rule check (recipient_rule ~ ('^(subject_practitioner'
    || '|tenant_role:lab_[a-z_]+(,lab_[a-z_]+)*'
    || '|staff_role:[a-z_]+(,[a-z_]+)*(@(tenant|project|field))?'
    || '|contact_point:verified|requester|event_user:[a-z_]+'
    || '|recipient_query:[a-z]+\.[A-Z][A-Za-z]+|topic:[a-z_]+)$')),
  constraint ck_notification_types__facts_query check (facts_query ~ '^[a-z]+\.[A-Z][A-Za-z]+$'),
  constraint ck_notification_types__condition_query check (condition_query is null or condition_query ~ '^[a-z]+\.[A-Z][A-Za-z]+$'),
  constraint ck_notification_types__dedupe_window_seconds check (dedupe_window_seconds >= 0),
  constraint ck_notification_types__linked_page_id check (linked_page_id ~ '^[MEWLAS]-[0-9]{2}$'),
  constraint ck_notification_types__commitments check (commitments <@ array['C1','C2','C3','C4','C5','C6','C7','C8','C9',
    'C10','C11','C12','C13','C14','C15','C16','C17','C18','C19','C20','C21','C22']::text[]),
  constraint ck_notification_types__required_variables check (comms.identifiers_valid(required_variables)),
  constraint ck_notification_types__catalogue_version check (catalogue_version > 0),
  constraint ck_notification_types__status check (status in ('active','deferred','retired'))
);
create index ix_notification_types__trigger_events on comms.notification_types using gin (trigger_events);
create index ix_notification_types__resolve_on_events on comms.notification_types using gin (resolve_on_events);
comment on table comms.notification_types is 'class:reference (written only by comms.sync_catalogue; 35 R-034, R-143); retention:reference';

-- ---------------------------------------------------------------------------------------------------------
-- Templates and versions (22 §2.2, §3.1)
-- ---------------------------------------------------------------------------------------------------------
create table comms.templates (
  id uuid not null default app.uuid_v7(),
  notification_type_id uuid not null,
  channel text not null,
  shell_key text not null,
  is_rights_template boolean not null default false,
  owner_staff_id uuid not null,
  current_version_id uuid,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_templates primary key (id),
  constraint fk_templates__notification_type_id foreign key (notification_type_id) references comms.notification_types (id),
  constraint uq_templates__notification_type_id_channel unique (notification_type_id, channel),
  constraint ck_templates__channel check (channel in ('email','in_app','sms','push')),
  constraint ck_templates__shell_key check (shell_key in ('email_paper','email_lab_dark','in_app_card','push_plain','sms_plain','email_digest')),
  constraint ck_templates__shell_matches_channel check (
    (channel = 'email' and shell_key in ('email_paper','email_lab_dark','email_digest'))
    or (channel = 'in_app' and shell_key = 'in_app_card')
    or (channel = 'push' and shell_key = 'push_plain')
    or (channel = 'sms' and shell_key = 'sms_plain')),
  constraint ck_templates__status check (status in ('active','retired'))
);
comment on table comms.templates is 'class:mutable; retention:reference';

create table comms.template_versions (
  id uuid not null default app.uuid_v7(),
  template_id uuid not null,
  version_no int not null,
  locale text not null default 'en',
  status text not null default 'draft',
  subject text,
  preheader text,
  headline text,
  body_source text not null,
  facts_spec jsonb not null default '[]',
  facts_spec_schema_version int not null default 1,
  facts_query text not null,
  cta_label text,
  cta_route text,
  declared_variables jsonb not null default '{}',
  copy_gate_keys text[] not null default '{}',
  lint_result jsonb not null default '{}',
  lint_rule_version int not null,
  lint_status text not null,
  warnings_note text,
  is_ai_drafted boolean not null default false,
  content_sha256 char(64),
  change_note text not null,
  created_by uuid not null,
  submitted_at timestamptz,
  published_at timestamptz,
  published_by uuid,
  approver_role text,
  superseded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pk_template_versions primary key (id),
  constraint fk_template_versions__template_id foreign key (template_id) references comms.templates (id),
  constraint uq_template_versions__template_id_version_no unique (template_id, version_no),
  constraint ck_template_versions__version_no check (version_no > 0),
  constraint ck_template_versions__locale check (locale ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  constraint ck_template_versions__status check (status in ('draft','in_review','published','superseded','retired')),
  constraint ck_template_versions__subject check (char_length(subject) <= 120),
  constraint ck_template_versions__preheader check (char_length(preheader) <= 160),
  constraint ck_template_versions__headline check (char_length(headline) <= 140),
  constraint ck_template_versions__body_source check (char_length(body_source) <= 4000),
  -- C9/C15, LINT-REMOTE-IMAGE: the body is a restricted Markdown subset; the only image (the wordmark) lives in the
  -- React Email shell, so no image syntax may appear in a version body (comms.no_tracking_pixels, DB part).
  constraint ck_template_versions__no_images check (body_source !~* '(<\s*img|!\[)'),
  constraint ck_template_versions__facts_spec check (jsonb_typeof(facts_spec) = 'array'),
  constraint ck_template_versions__facts_spec_schema_version check (facts_spec_schema_version > 0),
  constraint ck_template_versions__facts_query check (facts_query ~ '^[a-z]+\.[A-Z][A-Za-z]+$'),
  constraint ck_template_versions__cta_label check (char_length(cta_label) <= 40),
  constraint ck_template_versions__cta_route check (cta_route is null or (cta_route ~ '^/' and cta_route !~ '^//')),
  constraint ck_template_versions__declared_variables check (jsonb_typeof(declared_variables) = 'object'),
  constraint ck_template_versions__lint_result check (jsonb_typeof(lint_result) = 'object'),
  constraint ck_template_versions__lint_rule_version check (lint_rule_version > 0),
  constraint ck_template_versions__lint_status check (lint_status in ('errors','warnings','pass')),
  constraint ck_template_versions__no_lint_errors_after_draft check (status = 'draft' or lint_status <> 'errors'),
  constraint ck_template_versions__warnings_note check (char_length(warnings_note) <= 1000),
  constraint ck_template_versions__warnings_noted check (status <> 'published' or lint_status <> 'warnings' or warnings_note is not null),
  constraint ck_template_versions__content_sha256 check (content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_template_versions__submitted check (status = 'draft' or (content_sha256 is not null and submitted_at is not null)),
  constraint ck_template_versions__change_note check (char_length(change_note) <= 500),
  constraint ck_template_versions__second_person check (published_by is null or published_by <> created_by),
  constraint ck_template_versions__approver_role check (approver_role in ('comms_editor','legal_approver')),
  constraint ck_template_versions__published check (status <> 'published'
    or (published_at is not null and published_by is not null and approver_role is not null)),
  constraint ck_template_versions__superseded check (status <> 'superseded' or superseded_at is not null)
);
create unique index uq_template_versions__one_published on comms.template_versions (template_id, locale) where status = 'published';
comment on table comms.template_versions is 'class:versioned_document (immutable from in_review, trigger template_versions__immutable_after_draft); retention:reference';

alter table comms.templates add constraint fk_templates__current_version_id foreign key (current_version_id)
  references comms.template_versions (id) deferrable initially deferred;

-- ---------------------------------------------------------------------------------------------------------
-- Messages, bodies, delivery events (22 §2.2, §3.2)
-- ---------------------------------------------------------------------------------------------------------
create table comms.message_bodies (
  id uuid not null default app.uuid_v7(),
  body_sha256 char(64) not null,
  subject text,
  preheader text,
  text_body text not null,
  html_body text,
  facts jsonb not null default '[]',
  facts_as_of timestamptz not null,
  rendered_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_message_bodies primary key (id),
  constraint uq_message_bodies__body_sha256 unique (body_sha256),
  constraint ck_message_bodies__body_sha256 check (body_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_message_bodies__facts check (jsonb_typeof(facts) in ('array','object'))
);
comment on table comms.message_bodies is 'class:append_only_erasable (insert only; whole-row delete by app_retention, 00 §8.4); retention:message';

create table comms.messages (
  id uuid not null default app.uuid_v7(),
  ref text not null default app.new_ref('MSG'),
  notification_type_id uuid not null,
  template_version_id uuid not null,
  channel text not null,
  priority_class text not null,
  recipient_user_id uuid,
  recipient_kind text not null,
  recipient_practitioner_id uuid,
  recipient_lab_org_id uuid,
  contact_point_id uuid,
  to_address_sha256 char(64),
  locale text not null,
  time_zone text not null,
  triggering_event_id uuid,
  triggering_event_type text,
  subject_type text,
  subject_id uuid,
  decision_record_id uuid,
  dedupe_key text not null,
  target_route text,
  body_id uuid,
  status text not null,
  status_reason text,
  scheduled_for timestamptz,
  digest_message_id uuid,
  attempt_count int not null default 0,
  provider text,
  provider_message_id text,
  sent_at timestamptz,
  delivered_at timestamptz,
  first_clicked_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_messages primary key (id),
  constraint uq_messages__ref unique (ref),
  constraint fk_messages__notification_type_id foreign key (notification_type_id) references comms.notification_types (id),
  constraint fk_messages__template_version_id foreign key (template_version_id) references comms.template_versions (id),
  constraint fk_messages__body_id foreign key (body_id) references comms.message_bodies (id) on delete set null,
  constraint fk_messages__digest_message_id foreign key (digest_message_id) references comms.messages (id),
  constraint ck_messages__ref check (ref ~ '^MSG-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_messages__channel check (channel in ('email','in_app','sms','push')),
  constraint ck_messages__priority_class check (priority_class in ('p0_auth_security','p1_rights','p2_transactional','p3_nudge','p4_bulk')),
  constraint ck_messages__recipient_kind check (recipient_kind in ('practitioner','lab_member','staff','visitor')),
  constraint ck_messages__visitor check ((recipient_user_id is null) = (recipient_kind = 'visitor')),
  constraint ck_messages__visitor_channel check (recipient_kind <> 'visitor' or channel = 'email'),
  constraint ck_messages__lab_tenant check (recipient_kind <> 'lab_member' or recipient_lab_org_id is not null),
  constraint ck_messages__to_address_sha256 check (to_address_sha256 is null or to_address_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_messages__triggering_event_type check (triggering_event_type is null or triggering_event_type ~ '^[a-z]+\.[a-z_]+\.[a-z_]+$'),
  constraint ck_messages__dedupe_key check (char_length(dedupe_key) between 1 and 300),
  constraint ck_messages__target_route check (target_route is null or (target_route ~ '^/' and target_route !~ '^//')),
  constraint ck_messages__status check (status in ('queued','deferred','sending','sent','delivered','bounced','complained',
    'failed','suppressed','cancelled','digested')),
  constraint ck_messages__status_reason check (status_reason in ('quiet_hours','budget_day','budget_month','digest',
    'provider_retry','provider_permanent','address_suppressed','no_verified_address','superseded',
    'condition_no_longer_true','recipient_closed','included_in_digest','test')),
  constraint ck_messages__status_reason_required check (status not in ('deferred','suppressed','cancelled') or status_reason is not null),
  constraint ck_messages__deferred check (status <> 'deferred' or scheduled_for is not null),
  constraint ck_messages__digested check (status <> 'digested' or digest_message_id is not null),
  constraint ck_messages__attempt_count check (attempt_count >= 0),
  constraint ck_messages__provider check (provider in ('resend','internal','sms_provider','push_service')),
  constraint ck_messages__in_app_internal check (channel <> 'in_app' or provider is null or provider = 'internal'),
  constraint ck_messages__sent check (status not in ('sent','delivered','bounced','complained') or sent_at is not null or channel = 'in_app'),
  constraint ck_messages__subject check ((subject_type is null) = (subject_id is null))
);
create unique index uq_messages__recipient_user_id_channel_dedupe_key on comms.messages (recipient_user_id, channel, dedupe_key);
create unique index uq_messages__provider_message_id on comms.messages (provider_message_id) where provider_message_id is not null;
create index ix_messages__status_scheduled_for on comms.messages (status, scheduled_for) where status in ('queued','deferred');
create index ix_messages__recipient_user_id_created_at on comms.messages (recipient_user_id, created_at desc);
create index ix_messages__decision_record_id on comms.messages (decision_record_id) where decision_record_id is not null;
create index ix_messages__subject_type_subject_id on comms.messages (subject_type, subject_id);
create index ix_messages__body_id on comms.messages (body_id) where body_id is not null;
comment on table comms.messages is 'class:mutable (status only; content immutable from sending, trigger messages__content_immutable); retention:message_evidence (pay, standing, engagements) or message';

create table comms.message_deliveries (
  id uuid not null default app.uuid_v7(),
  message_id uuid not null,
  event text not null,
  bounce_type text,
  provider text not null,
  provider_event_id text,
  webhook_inbox_id uuid,
  detail jsonb not null default '{}',
  occurred_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_message_deliveries primary key (id),
  constraint fk_message_deliveries__message_id foreign key (message_id) references comms.messages (id),
  constraint ck_message_deliveries__event check (event in ('queued','sent','delivery_delayed','delivered','bounced','complained','clicked','failed')),
  constraint ck_message_deliveries__bounce_type check (bounce_type in ('hard','soft','undetermined')),
  constraint ck_message_deliveries__bounce check (bounce_type is null or event = 'bounced'),
  constraint ck_message_deliveries__provider check (provider in ('resend','internal','sms_provider','push_service','first_party')),
  constraint ck_message_deliveries__detail check (jsonb_typeof(detail) = 'object')
);
create unique index uq_message_deliveries__provider_event_id on comms.message_deliveries (provider_event_id) where provider_event_id is not null;
create index ix_message_deliveries__message_id_occurred_at on comms.message_deliveries (message_id, occurred_at);
comment on table comms.message_deliveries is 'class:append_only (retention-deletable with the parent message metadata); retention:message';

create table comms.in_app_notifications (
  id uuid not null default app.uuid_v7(),
  message_id uuid not null,
  recipient_user_id uuid not null,
  audience_host text not null,
  in_app_group text not null,
  title text not null,
  summary text,
  target_route text not null,
  tone text not null,
  resolve_key text,
  status text not null default 'unread',
  withdrawn_reason text,
  read_at timestamptz,
  resolved_at timestamptz,
  resolved_by_event_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_in_app_notifications primary key (id),
  constraint fk_in_app_notifications__message_id foreign key (message_id) references comms.messages (id),
  constraint uq_in_app_notifications__message_id unique (message_id),
  constraint ck_in_app_notifications__audience_host check (audience_host in ('app','labs','ops')),
  constraint ck_in_app_notifications__in_app_group check (in_app_group in ('action_needed','pay','standing','engagements','other')),
  constraint ck_in_app_notifications__title check (char_length(title) between 1 and 140),
  constraint ck_in_app_notifications__summary check (char_length(summary) <= 280),
  constraint ck_in_app_notifications__target_route check (target_route ~ '^/' and target_route !~ '^//'),
  constraint ck_in_app_notifications__tone check (tone in ('standing','notice','review','restricted','neutral')),
  constraint ck_in_app_notifications__resolve_key check (char_length(resolve_key) <= 200),
  constraint ck_in_app_notifications__status check (status in ('unread','read','resolved','withdrawn')),
  constraint ck_in_app_notifications__withdrawn_reason check (withdrawn_reason in ('target_deleted','superseded','recipient_role_removed')),
  constraint ck_in_app_notifications__withdrawn check ((status = 'withdrawn') = (withdrawn_reason is not null)),
  constraint ck_in_app_notifications__resolved check (status <> 'resolved' or resolved_at is not null),
  constraint ck_in_app_notifications__read check (status <> 'read' or read_at is not null)
);
create index ix_in_app_notifications__recipient_user_id_status_created_at on comms.in_app_notifications (recipient_user_id, status, created_at desc);
create index ix_in_app_notifications__resolve_key on comms.in_app_notifications (resolve_key) where status in ('unread','read');
comment on table comms.in_app_notifications is 'class:mutable; retention:message';

-- ---------------------------------------------------------------------------------------------------------
-- Preferences, quiet hours, suppressions, budgets, schedules (22 §2.2)
-- ---------------------------------------------------------------------------------------------------------
create table comms.notification_preferences (
  id uuid not null default app.uuid_v7(),
  user_id uuid not null,
  category text not null,
  channel text not null,
  is_enabled boolean not null,
  digest text not null default 'off',
  lab_org_id uuid,
  project_id uuid,
  source text not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_notification_preferences primary key (id),
  constraint ck_notification_preferences__category check (category in ('action_needed','pay','standing','engagements',
    'offers_and_briefs','referrals','product_news','security','account','support','lab_delivery','lab_quality',
    'lab_security','lab_billing','lab_project','staff_alert')),
  constraint ck_notification_preferences__channel check (channel in ('in_app','email','sms','push')),
  constraint ck_notification_preferences__digest check (digest in ('off','daily','weekly')),
  constraint ck_notification_preferences__project check (project_id is null or lab_org_id is not null),
  constraint ck_notification_preferences__source check (source in ('default','settings','unsubscribe_link','staff_support'))
);
create unique index uq_notification_preferences__user_category_channel_project on comms.notification_preferences
  (user_id, category, channel, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid));
comment on table comms.notification_preferences is 'class:mutable; retention:message (life of account, erased on deletion)';

create table comms.quiet_hours (
  id uuid not null default app.uuid_v7(),
  user_id uuid not null,
  is_enabled boolean not null default true,
  start_local time not null default '21:00',
  end_local time not null default '08:00',
  time_zone text,
  push_daily_cap int not null default 3,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_quiet_hours primary key (id),
  constraint uq_quiet_hours__user_id unique (user_id),
  constraint ck_quiet_hours__time_zone check (time_zone is null or time_zone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$'),
  constraint ck_quiet_hours__push_daily_cap check (push_daily_cap >= 0)
);
comment on table comms.quiet_hours is 'class:mutable; defaults mirror comms.quiet_hours_default_start / comms.push_daily_cap, written by SetQuietHours from the parameters; retention:message (life of account)';

create table comms.suppressions (
  id uuid not null default app.uuid_v7(),
  channel text not null,
  address_sha256 char(64) not null,
  reason text not null,
  scope text not null,
  source_message_id uuid,
  lifted_at timestamptz,
  lifted_by uuid,
  lift_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_suppressions primary key (id),
  constraint fk_suppressions__source_message_id foreign key (source_message_id) references comms.messages (id),
  constraint ck_suppressions__channel check (channel in ('email','sms')),
  constraint ck_suppressions__address_sha256 check (address_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_suppressions__reason check (reason in ('hard_bounce','complaint','manual','provider_suppressed')),
  constraint ck_suppressions__scope check (scope in ('all_non_rights','all')),
  constraint ck_suppressions__complaint_scope check (reason <> 'complaint' or scope = 'all_non_rights'),
  constraint ck_suppressions__lift_reason check (char_length(lift_reason) <= 300),
  constraint ck_suppressions__lifted check ((lifted_at is null) = (lifted_by is null) and (lifted_at is null) = (lift_reason is null))
);
create unique index uq_suppressions__channel_address_active on comms.suppressions (channel, address_sha256) where lifted_at is null;
comment on table comms.suppressions is 'class:mutable (lifted, never deleted by commands); retention:suppression';

create table comms.send_budgets (
  id uuid not null default app.uuid_v7(),
  provider text not null,
  period text not null,
  period_start date not null,
  limit_count int not null,
  reserve_count int not null,
  used_count int not null default 0,
  deferred_count int not null default 0,
  alert_70_at timestamptz,
  upgrade_trigger_at timestamptz,
  updated_at timestamptz not null default now(),
  lock_version int not null default 0,
  constraint pk_send_budgets primary key (id),
  constraint uq_send_budgets__provider_period_period_start unique (provider, period, period_start),
  constraint ck_send_budgets__provider check (provider in ('resend','sms_provider')),
  constraint ck_send_budgets__period check (period in ('day','month')),
  constraint ck_send_budgets__period_start check (period = 'day' or extract(day from period_start) = 1),
  constraint ck_send_budgets__limit_count check (limit_count > 0),
  constraint ck_send_budgets__reserve_count check (reserve_count >= 0 and reserve_count <= limit_count),
  -- COM-7: the last line of defence (comms.budget_never_exceeds_limit).
  constraint ck_send_budgets__used_count check (used_count >= 0 and used_count <= limit_count),
  constraint ck_send_budgets__deferred_count check (deferred_count >= 0)
);
comment on table comms.send_budgets is 'class:mutable (counter rows locked FOR UPDATE by comms.reserve_send_budget); retention:operational_log_400d';

create table comms.scheduled_notifications (
  id uuid not null default app.uuid_v7(),
  notification_type_id uuid not null,
  recipient_user_id uuid not null,
  subject_type text not null,
  subject_id uuid not null,
  condition_query text not null,
  due_at timestamptz not null,
  repeat_every_seconds int,
  cancel_on_events text[] not null default '{}',
  status text not null default 'pending',
  fired_message_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_scheduled_notifications primary key (id),
  constraint fk_scheduled_notifications__notification_type_id foreign key (notification_type_id) references comms.notification_types (id),
  constraint fk_scheduled_notifications__fired_message_id foreign key (fired_message_id) references comms.messages (id),
  constraint ck_scheduled_notifications__condition_query check (condition_query ~ '^[a-z]+\.[A-Z][A-Za-z]+$'),
  constraint ck_scheduled_notifications__repeat check (repeat_every_seconds is null or repeat_every_seconds > 0),
  constraint ck_scheduled_notifications__cancel_on_events check (comms.event_types_valid(cancel_on_events)),
  constraint ck_scheduled_notifications__status check (status in ('pending','fired','cancelled'))
);
create index ix_scheduled_notifications__status_due_at on comms.scheduled_notifications (status, due_at) where status = 'pending';
create unique index uq_scheduled_notifications__type_subject on comms.scheduled_notifications (notification_type_id, subject_type, subject_id) where status = 'pending';
comment on table comms.scheduled_notifications is 'class:ephemeral (deleted 30 days after firing or cancellation); retention:ephemeral';

-- ---------------------------------------------------------------------------------------------------------
-- Inbound email (22 §2.2, §4.8; 35 R-149)
-- ---------------------------------------------------------------------------------------------------------
create table comms.reply_routes (
  id uuid not null default app.uuid_v7(),
  route_kind text not null,
  token_sha256 char(64),
  static_address text,
  message_id uuid,
  target_module text not null default 'support',
  target_type text not null,
  target_id uuid,
  allowed_sender_sha256 char(64),
  spam_score_threshold numeric,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint pk_reply_routes primary key (id),
  constraint fk_reply_routes__message_id foreign key (message_id) references comms.messages (id),
  constraint ck_reply_routes__route_kind check (route_kind in ('message_reply','static_inbound')),
  constraint ck_reply_routes__token_sha256 check (token_sha256 is null or token_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_reply_routes__allowed_sender_sha256 check (allowed_sender_sha256 is null or allowed_sender_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_reply_routes__static_address check (static_address is null or static_address ~ '^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$'),
  constraint ck_reply_routes__message_reply check (route_kind <> 'message_reply' or (token_sha256 is not null and message_id is not null
    and allowed_sender_sha256 is not null and expires_at is not null and static_address is null and target_type = 'ticket')),
  constraint ck_reply_routes__static_inbound check (route_kind <> 'static_inbound' or (static_address is not null
    and spam_score_threshold is not null and token_sha256 is null and message_id is null and allowed_sender_sha256 is null
    and target_type = 'support_inbox')),
  constraint ck_reply_routes__target_module check (target_module in ('support')),
  constraint ck_reply_routes__target_type check (target_type in ('ticket','support_inbox')),
  constraint ck_reply_routes__target_id check ((target_type = 'ticket') = (target_id is not null))
);
create unique index uq_reply_routes__token_sha256 on comms.reply_routes (token_sha256) where token_sha256 is not null;
create unique index uq_reply_routes__static_address on comms.reply_routes (static_address) where static_address is not null;
comment on table comms.reply_routes is 'class:ephemeral (per-message routes) and reference (static routes); retention:ephemeral';

create table comms.inbound_messages (
  id uuid not null default app.uuid_v7(),
  webhook_inbox_id uuid not null,
  reply_route_id uuid,
  thread_key char(64),
  from_address_sha256 char(64) not null,
  text_body text not null,
  attachment_file_ids uuid[] not null default '{}',
  status text not null,
  reject_reason text,
  received_at timestamptz not null,
  constraint pk_inbound_messages primary key (id),
  constraint uq_inbound_messages__webhook_inbox_id unique (webhook_inbox_id),
  constraint fk_inbound_messages__reply_route_id foreign key (reply_route_id) references comms.reply_routes (id),
  constraint ck_inbound_messages__thread_key check (thread_key is null or thread_key ~ '^[0-9a-f]{64}$'),
  constraint ck_inbound_messages__from_address_sha256 check (from_address_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_inbound_messages__text_body check (char_length(text_body) <= 20000),
  constraint ck_inbound_messages__status check (status in ('routed','rejected')),
  constraint ck_inbound_messages__reject_reason check (reject_reason in ('no_route','route_expired','sender_mismatch','spam','too_large')),
  constraint ck_inbound_messages__rejected check ((status = 'rejected') = (reject_reason is not null)),
  constraint ck_inbound_messages__routed check (status <> 'routed' or reply_route_id is not null)
);
create index ix_inbound_messages__thread_key on comms.inbound_messages (thread_key) where thread_key is not null;
comment on table comms.inbound_messages is 'class:append_only_erasable (status set once at insert; whole-row delete by app_retention after 90 days); retention:message';

-- ---------------------------------------------------------------------------------------------------------
-- Outbound lab webhooks (22 §2.2, §3.4, §3.5; L-17)
-- ---------------------------------------------------------------------------------------------------------
create table comms.webhook_endpoints (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  url text not null,
  description text,
  event_types text[] not null,
  project_ids uuid[] not null default '{}',
  api_version text not null default '2026-10',
  secret_ciphertext bytea not null,
  secret_key_id text not null,
  secret_version int not null default 1,
  previous_secret_ciphertext bytea,
  previous_secret_expires_at timestamptz,
  status text not null default 'pending_verification',
  verified_at timestamptz,
  failure_streak int not null default 0,
  disabled_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_webhook_endpoints primary key (id),
  constraint uq_webhook_endpoints__lab_org_id_id unique (lab_org_id, id),
  constraint ck_webhook_endpoints__url check (url ~ '^https://' and char_length(url) <= 2048),
  constraint ck_webhook_endpoints__description check (char_length(description) <= 200),
  constraint ck_webhook_endpoints__event_types check (cardinality(event_types) > 0
    and event_types <@ array['delivery.ready','quality.alert','standard.published','issue.updated']::text[]),
  constraint ck_webhook_endpoints__api_version check (api_version ~ '^[0-9]{4}-[0-9]{2}$'),
  constraint ck_webhook_endpoints__secret_key_id check (secret_key_id ~ '^kek_secrets_v[0-9]+$'),
  constraint ck_webhook_endpoints__secret_version check (secret_version > 0),
  constraint ck_webhook_endpoints__previous_secret check ((previous_secret_ciphertext is null) = (previous_secret_expires_at is null)),
  constraint ck_webhook_endpoints__status check (status in ('pending_verification','active','disabled','revoked')),
  constraint ck_webhook_endpoints__verified check (status <> 'active' or verified_at is not null),
  constraint ck_webhook_endpoints__failure_streak check (failure_streak >= 0),
  constraint ck_webhook_endpoints__disabled_reason check (disabled_reason in ('failure_streak','lab_request','gone_410','security')),
  constraint ck_webhook_endpoints__disabled check ((status = 'disabled') = (disabled_reason is not null))
);
create index ix_webhook_endpoints__lab_org_id_status on comms.webhook_endpoints (lab_org_id, status);
comment on table comms.webhook_endpoints is 'class:mutable; secret columns are envelope-encrypted (KEK_SECRETS, ADR-0017) and not selectable by request or job roles; retention:operational';

create table comms.webhook_deliveries (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  endpoint_id uuid not null,
  event_id uuid not null,
  event_type text not null,
  payload jsonb not null,
  payload_sha256 char(64) not null,
  status text not null default 'pending',
  attempt_count int not null default 0,
  next_attempt_at timestamptz,
  last_status_code int,
  last_error_class text,
  succeeded_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_webhook_deliveries primary key (id),
  constraint uq_webhook_deliveries__lab_org_id_id unique (lab_org_id, id),
  constraint fk_webhook_deliveries__endpoint foreign key (lab_org_id, endpoint_id) references comms.webhook_endpoints (lab_org_id, id),
  constraint uq_webhook_deliveries__endpoint_id_event_id unique (endpoint_id, event_id),
  constraint ck_webhook_deliveries__event_type check (event_type in ('delivery.ready','quality.alert','standard.published','issue.updated','ping')),
  constraint ck_webhook_deliveries__payload check (jsonb_typeof(payload) = 'object'),
  constraint ck_webhook_deliveries__payload_sha256 check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_webhook_deliveries__status check (status in ('pending','delivering','succeeded','retrying','failed','cancelled')),
  constraint ck_webhook_deliveries__attempt_count check (attempt_count >= 0),
  constraint ck_webhook_deliveries__last_error_class check (last_error_class in ('timeout','dns','tls','connection','http_4xx','http_5xx','http_410')),
  constraint ck_webhook_deliveries__retrying check (status <> 'retrying' or next_attempt_at is not null),
  constraint ck_webhook_deliveries__succeeded check ((status = 'succeeded') = (succeeded_at is not null))
);
create index ix_webhook_deliveries__status_next_attempt_at on comms.webhook_deliveries (status, next_attempt_at) where status in ('pending','retrying');
comment on table comms.webhook_deliveries is 'class:mutable; retention:webhook_delivery_log';

create table comms.webhook_delivery_attempts (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  delivery_id uuid not null,
  attempt_no int not null,
  requested_at timestamptz not null,
  status_code int,
  duration_ms int not null,
  error_class text,
  response_excerpt text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_webhook_delivery_attempts primary key (id),
  constraint fk_webhook_delivery_attempts__delivery foreign key (lab_org_id, delivery_id) references comms.webhook_deliveries (lab_org_id, id),
  constraint uq_webhook_delivery_attempts__delivery_id_attempt_no unique (delivery_id, attempt_no),
  constraint ck_webhook_delivery_attempts__attempt_no check (attempt_no > 0),
  constraint ck_webhook_delivery_attempts__status_code check (status_code is null or status_code between 100 and 599),
  constraint ck_webhook_delivery_attempts__duration_ms check (duration_ms >= 0),
  constraint ck_webhook_delivery_attempts__error_class check (error_class in ('timeout','dns','tls','connection','http_4xx','http_5xx','http_410')),
  constraint ck_webhook_delivery_attempts__response_excerpt check (char_length(response_excerpt) <= 200)
);
comment on table comms.webhook_delivery_attempts is 'class:append_only (retention-deletable after 90 days); retention:webhook_delivery_log';

-- ---------------------------------------------------------------------------------------------------------
-- v1 tables, shape fixed now (22 §2.2 "v1 tables")
-- ---------------------------------------------------------------------------------------------------------
create table comms.push_subscriptions (
  id uuid not null default app.uuid_v7(),
  user_id uuid not null,
  endpoint_sha256 char(64) not null,
  endpoint_ciphertext bytea not null,
  keys_ciphertext bytea not null,
  key_id text not null,
  user_agent_class text not null,
  revoked_at timestamptz,
  revoked_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_push_subscriptions primary key (id),
  constraint ck_push_subscriptions__endpoint_sha256 check (endpoint_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_push_subscriptions__key_id check (key_id ~ '^kek_secrets_v[0-9]+$'),
  constraint ck_push_subscriptions__user_agent_class check (user_agent_class in ('desktop','mobile','tablet','other')),
  constraint ck_push_subscriptions__revoked_reason check (revoked_reason in ('user','expired','gone_410','account_closed')),
  constraint ck_push_subscriptions__revoked check ((revoked_at is null) = (revoked_reason is null))
);
create unique index uq_push_subscriptions__endpoint_active on comms.push_subscriptions (endpoint_sha256) where revoked_at is null;
create index ix_push_subscriptions__user_id on comms.push_subscriptions (user_id) where revoked_at is null;
comment on table comms.push_subscriptions is 'class:mutable (v1, S-29, D-81; endpoint and keys envelope-encrypted, ADR-0017); retention:account_pii';

create table comms.sms_consents (
  id uuid not null default app.uuid_v7(),
  user_id uuid not null,
  contact_point_id uuid not null,
  category text not null,
  consent_kind text not null,
  status text not null,
  granted_at timestamptz not null,
  withdrawn_at timestamptz,
  withdrawn_via text,
  country_code char(2) not null,
  sender_id text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_sms_consents primary key (id),
  constraint ck_sms_consents__category check (category in ('action_needed','pay','standing','engagements','offers_and_briefs',
    'referrals','product_news','security','account','support')),
  constraint ck_sms_consents__consent_kind check (consent_kind in ('informational','promotional')),
  constraint ck_sms_consents__status check (status in ('granted','withdrawn')),
  constraint ck_sms_consents__withdrawn check ((status = 'withdrawn') = (withdrawn_at is not null) and (withdrawn_at is null) = (withdrawn_via is null)),
  constraint ck_sms_consents__withdrawn_via check (withdrawn_via in ('stop_reply','settings','support','contact_point_removed')),
  constraint ck_sms_consents__country_code check (country_code ~ '^[A-Z]{2}$'),
  constraint ck_sms_consents__sender_id check (char_length(sender_id) <= 20)
);
create unique index uq_sms_consents__active on comms.sms_consents (user_id, contact_point_id, category, consent_kind) where status = 'granted';
comment on table comms.sms_consents is 'class:mutable (v1, S-29, D-52: informational and promotional consents separate, STOP honoured); retention:consent_record';

create table comms.chat_integrations (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  provider text not null,
  workspace_ref text not null,
  channel_label text,
  project_ids uuid[] not null default '{}',
  token_ciphertext bytea not null,
  token_key_id text not null,
  scopes text[] not null default '{}',
  status text not null default 'active',
  installed_by uuid not null,
  installed_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_chat_integrations primary key (id),
  constraint uq_chat_integrations__lab_org_id_id unique (lab_org_id, id),
  constraint ck_chat_integrations__provider check (provider in ('slack','teams')),
  constraint ck_chat_integrations__workspace_ref check (char_length(workspace_ref) between 1 and 200),
  constraint ck_chat_integrations__channel_label check (char_length(channel_label) <= 120),
  constraint ck_chat_integrations__token_key_id check (token_key_id ~ '^kek_secrets_v[0-9]+$'),
  constraint ck_chat_integrations__status check (status in ('active','revoked')),
  constraint ck_chat_integrations__revoked check ((status = 'revoked') = (revoked_at is not null))
);
create unique index uq_chat_integrations__active on comms.chat_integrations (lab_org_id, provider, workspace_ref) where status = 'active';
comment on table comms.chat_integrations is 'class:mutable (v1, S-30, D-59; install token envelope-encrypted, not selectable by request roles); retention:operational';

create table comms.topic_subscriptions (
  id uuid not null default app.uuid_v7(),
  topic text not null,
  user_id uuid,
  address_sha256 char(64),
  address_ciphertext bytea,
  address_key_id text,
  opt_in_token_sha256 char(64),
  opt_in_sent_at timestamptz,
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_topic_subscriptions primary key (id),
  constraint ck_topic_subscriptions__topic check (topic ~ '^[a-z_]+$'),
  constraint ck_topic_subscriptions__subscriber check ((user_id is null) <> (address_sha256 is null)),
  constraint ck_topic_subscriptions__visitor_address check ((address_sha256 is null) = (address_ciphertext is null)
    and (address_ciphertext is null) = (address_key_id is null)),
  constraint ck_topic_subscriptions__address_sha256 check (address_sha256 is null or address_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_topic_subscriptions__address_key_id check (address_key_id is null or address_key_id ~ '^kek_pii_v[0-9]+$'),
  constraint ck_topic_subscriptions__opt_in_token_sha256 check (opt_in_token_sha256 is null or opt_in_token_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_topic_subscriptions__status check (status in ('pending','confirmed','unsubscribed')),
  constraint ck_topic_subscriptions__confirmed check (status = 'pending' or confirmed_at is not null),
  constraint ck_topic_subscriptions__unsubscribed check ((status = 'unsubscribed') = (unsubscribed_at is not null)),
  constraint ck_topic_subscriptions__double_opt_in check (user_id is not null or status = 'pending' or opt_in_token_sha256 is not null)
);
create unique index uq_topic_subscriptions__user on comms.topic_subscriptions (topic, user_id) where user_id is not null and status <> 'unsubscribed';
create unique index uq_topic_subscriptions__address on comms.topic_subscriptions (topic, address_sha256) where address_sha256 is not null and status <> 'unsubscribed';
comment on table comms.topic_subscriptions is 'class:mutable (v1, M-20, 35 R-161; double opt-in; visitor address envelope-encrypted under KEK_PII so the edition can be sent); retention:subscriber_contact';

-- ---------------------------------------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------------------------------------
create trigger templates__set_audit_columns before insert or update on comms.templates
  for each row execute function platform.set_audit_columns();
create trigger messages__set_audit_columns before insert or update on comms.messages
  for each row execute function platform.set_audit_columns();
create trigger in_app_notifications__set_audit_columns before insert or update on comms.in_app_notifications
  for each row execute function platform.set_audit_columns();
create trigger notification_preferences__set_audit_columns before insert or update on comms.notification_preferences
  for each row execute function platform.set_audit_columns();
create trigger quiet_hours__set_audit_columns before insert or update on comms.quiet_hours
  for each row execute function platform.set_audit_columns();
create trigger suppressions__set_audit_columns before insert or update on comms.suppressions
  for each row execute function platform.set_audit_columns();
create trigger scheduled_notifications__set_audit_columns before insert or update on comms.scheduled_notifications
  for each row execute function platform.set_audit_columns();
create trigger webhook_endpoints__set_audit_columns before insert or update on comms.webhook_endpoints
  for each row execute function platform.set_audit_columns();
create trigger webhook_deliveries__set_audit_columns before insert or update on comms.webhook_deliveries
  for each row execute function platform.set_audit_columns();
create trigger push_subscriptions__set_audit_columns before insert or update on comms.push_subscriptions
  for each row execute function platform.set_audit_columns();
create trigger sms_consents__set_audit_columns before insert or update on comms.sms_consents
  for each row execute function platform.set_audit_columns();
create trigger chat_integrations__set_audit_columns before insert or update on comms.chat_integrations
  for each row execute function platform.set_audit_columns();
create trigger topic_subscriptions__set_audit_columns before insert or update on comms.topic_subscriptions
  for each row execute function platform.set_audit_columns();

-- send_budgets carries only updated_at and lock_version (22 §2.2).
create function comms.send_budgets_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.updated_at := pg_catalog.now();
    if new.lock_version is not distinct from old.lock_version then
      new.lock_version := old.lock_version + 1;
    end if;
  end if;
  return new;
end;
$$;
create trigger send_budgets__touch before update on comms.send_budgets
  for each row execute function comms.send_budgets_touch();

-- Templates copy their rights flag from the type (22 §2.2 is_rights_template: true when commitments && C2–C5).
create function comms.templates_derive_rights() returns trigger
language plpgsql set search_path = '' as $$
begin
  select comms.is_rights_commitment(t.commitments) into new.is_rights_template
    from comms.notification_types t where t.id = new.notification_type_id;
  if tg_op = 'UPDATE' and new.notification_type_id <> old.notification_type_id then
    raise exception 'COMMS.TEMPLATE_TYPE_IMMUTABLE' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger templates__derive_rights before insert or update on comms.templates
  for each row execute function comms.templates_derive_rights();

-- Template versions (22 §3.1; COM-11, COM-12). Content is frozen from in_review; only the §3.1 transitions move
-- the status; leaving draft needs the type's required variables declared and, for email, a subject; publishing
-- a rights template needs a legal_approver.
create function comms.template_versions_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_exempt constant text[] := array['status','published_at','published_by','approver_role','warnings_note',
                                    'superseded_at','updated_at'];
  v_required text[];
  v_channel text;
  v_rights boolean;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'COMMS.NOT_DRAFT: a template version starts as a draft' using errcode = 'check_violation';
    end if;
    new.created_at := coalesce(new.created_at, pg_catalog.now());
    new.updated_at := new.created_at;
    return new;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'APPEND_ONLY_VIOLATION: comms.template_versions rows are never deleted' using errcode = 'restrict_violation';
  end if;
  new.updated_at := pg_catalog.now();
  new.created_at := old.created_at;
  if old.status = 'draft' then
    if new.status = 'draft' then
      return new;
    elsif new.status <> 'in_review' then
      raise exception 'COMMS.TEMPLATE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'check_violation';
    end if;
    select nt.required_variables, t.channel into v_required, v_channel
      from comms.templates t join comms.notification_types nt on nt.id = t.notification_type_id
     where t.id = new.template_id;
    if not (new.declared_variables ?& coalesce(v_required, '{}')) then
      raise exception 'COMMS.LINT_ERRORS: LINT-REQUIRED-FACTS, the type requires %', v_required using errcode = 'check_violation';
    end if;
    if v_channel = 'email' and new.subject is null then
      raise exception 'COMMS.LINT_ERRORS: an email template needs a subject' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if (pg_catalog.to_jsonb(new) - v_exempt) is distinct from (pg_catalog.to_jsonb(old) - v_exempt) then
    raise exception 'APPEND_ONLY_VIOLATION: template version content is immutable once %', old.status
      using errcode = 'restrict_violation';
  end if;
  if new.status = old.status then
    if (new.published_at, new.published_by, new.approver_role, new.warnings_note, new.superseded_at)
       is distinct from (old.published_at, old.published_by, old.approver_role, old.warnings_note, old.superseded_at) then
      raise exception 'APPEND_ONLY_VIOLATION: template version % is %', old.id, old.status using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if (old.status, new.status) not in (('in_review','published'), ('in_review','superseded'),
                                      ('published','superseded'), ('published','retired')) then
    raise exception 'COMMS.TEMPLATE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'check_violation';
  end if;
  if new.status = 'published' then
    select t.is_rights_template into v_rights from comms.templates t where t.id = new.template_id;
    if v_rights and new.approver_role is distinct from 'legal_approver' then
      raise exception 'COMMS.APPROVER_INELIGIBLE: a rights template is published by a legal_approver' using errcode = 'check_violation';
    end if;
  elsif old.status = 'published'
        and (new.published_at, new.published_by, new.approver_role, new.warnings_note)
            is distinct from (old.published_at, old.published_by, old.approver_role, old.warnings_note) then
    raise exception 'APPEND_ONLY_VIOLATION: publication facts are immutable' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger template_versions__immutable_after_draft before insert or update or delete on comms.template_versions
  for each row execute function comms.template_versions_guard();
create trigger template_versions__no_truncate before truncate on comms.template_versions
  for each statement execute function platform.forbid_mutation();

-- Messages at insert (COM-1): the version is published (or the DR-pinned version, or a self-test of a draft), it
-- belongs to the message's type and channel, the class is the type's, and the initial status is one Notify,
-- RecordAuthEmailDelivery or SendTestMessage can write (22 §3.2).
create function comms.messages_guard_insert() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_version_status text;
  v_type uuid;
  v_channel text;
  v_class text;
  v_is_test boolean := coalesce(new.status_reason = 'test', false);
begin
  select v.status, t.notification_type_id, t.channel into v_version_status, v_type, v_channel
    from comms.template_versions v join comms.templates t on t.id = v.template_id
   where v.id = new.template_version_id;
  if not (v_version_status = 'published'
          or v_is_test
          or (new.decision_record_id is not null and v_version_status in ('superseded','retired'))) then
    raise exception 'COMMS.TEMPLATE_MISSING: messages render only from a published template version (COM-1)'
      using errcode = 'check_violation';
  end if;
  if v_type <> new.notification_type_id or v_channel <> new.channel then
    raise exception 'COMMS.TEMPLATE_MISMATCH: the version belongs to another type or channel' using errcode = 'check_violation';
  end if;
  select nt.priority_class into v_class from comms.notification_types nt where nt.id = new.notification_type_id;
  if not v_is_test and new.priority_class <> v_class then
    raise exception 'COMMS.PRIORITY_MISMATCH: priority class % is not the type''s %', new.priority_class, v_class
      using errcode = 'check_violation';
  end if;
  if not (new.status in ('queued','suppressed')
          or (new.status = 'delivered' and new.channel = 'in_app')
          or (new.status = 'sent' and new.channel = 'email' and new.priority_class = 'p0_auth_security')) then
    raise exception 'COMMS.MESSAGE_TRANSITION_INVALID: a message cannot start as %', new.status using errcode = 'check_violation';
  end if;
  if new.body_id is null then
    raise exception 'COMMS.BODY_REQUIRED: a message is rendered before it is stored' using errcode = 'not_null_violation';
  end if;
  return new;
end;
$$;
create trigger messages__guard_insert before insert on comms.messages
  for each row execute function comms.messages_guard_insert();

-- Messages after insert (COM-11 and 22 §3.2): identity columns never change, rendered content is frozen from
-- `sending`, the body may only be erased (set to null by ON DELETE SET NULL), and status moves along §3.2.
create function comms.messages_content_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.ref, new.notification_type_id, new.channel, new.priority_class, new.recipient_user_id, new.recipient_kind,
      new.recipient_practitioner_id, new.recipient_lab_org_id, new.triggering_event_id, new.triggering_event_type,
      new.decision_record_id, new.dedupe_key)
     is distinct from
     (old.ref, old.notification_type_id, old.channel, old.priority_class, old.recipient_user_id, old.recipient_kind,
      old.recipient_practitioner_id, old.recipient_lab_org_id, old.triggering_event_id, old.triggering_event_type,
      old.decision_record_id, old.dedupe_key) then
    raise exception 'APPEND_ONLY_VIOLATION: message identity columns are immutable' using errcode = 'restrict_violation';
  end if;
  if new.body_id is distinct from old.body_id and new.body_id is not null then
    raise exception 'APPEND_ONLY_VIOLATION: a message body is never replaced' using errcode = 'restrict_violation';
  end if;
  if old.status not in ('queued','deferred')
     and (new.template_version_id, new.locale, new.time_zone, new.subject_type, new.subject_id, new.target_route)
         is distinct from
         (old.template_version_id, old.locale, old.time_zone, old.subject_type, old.subject_id, old.target_route) then
    raise exception 'APPEND_ONLY_VIOLATION: message content is immutable from sending (COM-11)' using errcode = 'restrict_violation';
  end if;
  if new.status is distinct from old.status and (old.status, new.status) not in (
       ('queued','deferred'), ('queued','digested'), ('queued','cancelled'), ('queued','sending'), ('queued','delivered'),
       ('deferred','queued'), ('deferred','digested'), ('deferred','cancelled'),
       ('sending','sent'), ('sending','queued'), ('sending','failed'),
       ('sent','delivered'), ('sent','bounced'), ('sent','complained'), ('delivered','complained')) then
    raise exception 'COMMS.MESSAGE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'check_violation';
  end if;
  if new.status = 'delivered' and old.status = 'queued' and new.channel <> 'in_app' then
    raise exception 'COMMS.MESSAGE_TRANSITION_INVALID: only in-app messages go straight to delivered' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger messages__content_immutable before update on comms.messages
  for each row execute function comms.messages_content_immutable();

-- COM-2 (S-29 two-channel rule): a message of a type whose locked channels include in_app, sent on any other
-- channel to an account holder, has its in-app copy (same recipient, type and dedupe key) by commit.
create function comms.messages_rights_in_app_copy() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.channel <> 'in_app' and new.recipient_user_id is not null and coalesce(new.status_reason, '') <> 'test'
     and exists (select 1 from comms.notification_types t
                  where t.id = new.notification_type_id and 'in_app' = any (t.locked_channels))
     and not exists (select 1 from comms.messages m
                      where m.recipient_user_id = new.recipient_user_id and m.channel = 'in_app'
                        and m.dedupe_key = new.dedupe_key and m.notification_type_id = new.notification_type_id) then
    raise exception 'COMMS.RIGHTS_IN_APP_REQUIRED: message % of a locked type has no in-app copy', new.ref
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;
create constraint trigger messages__rights_in_app_copy after insert on comms.messages
  deferrable initially deferred
  for each row execute function comms.messages_rights_in_app_copy();

-- In-app notifications move along 22 §3.3.
create function comms.in_app_notifications_transition() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'unread' then
      raise exception 'COMMS.NOTIFICATION_TRANSITION_INVALID: starts unread' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if (new.message_id, new.recipient_user_id, new.audience_host, new.in_app_group)
     is distinct from (old.message_id, old.recipient_user_id, old.audience_host, old.in_app_group) then
    raise exception 'APPEND_ONLY_VIOLATION: notification identity is immutable' using errcode = 'restrict_violation';
  end if;
  if new.status is distinct from old.status and (old.status, new.status) not in (
       ('unread','read'), ('unread','resolved'), ('read','resolved'), ('unread','withdrawn'), ('read','withdrawn')) then
    raise exception 'COMMS.NOTIFICATION_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger in_app_notifications__transition before insert or update on comms.in_app_notifications
  for each row execute function comms.in_app_notifications_transition();

-- COM-2 E-48 write guard: a preference row may not switch off a channel that an active type of that category
-- locks (COMMS.CHANNEL_LOCKED; Unsubscribe on a rights category fails the same way).
create function comms.notification_preferences_locked_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not new.is_enabled and exists (
       select 1 from comms.notification_types t
        where t.status = 'active' and t.category = new.category and new.channel = any (t.locked_channels)) then
    raise exception 'COMMS.CHANNEL_LOCKED: % on % is a rights channel', new.channel, new.category
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger notification_preferences__locked_guard before insert or update on comms.notification_preferences
  for each row execute function comms.notification_preferences_locked_guard();

-- Webhook endpoints move along 22 §3.4; revoked is terminal.
create function comms.webhook_endpoints_transition() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending_verification' then
      raise exception 'COMMS.ENDPOINT_TRANSITION_INVALID: starts pending_verification' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.lab_org_id <> old.lab_org_id then
    raise exception 'APPEND_ONLY_VIOLATION: tenant is immutable' using errcode = 'restrict_violation';
  end if;
  if new.status is distinct from old.status and (old.status, new.status) not in (
       ('pending_verification','active'), ('pending_verification','revoked'), ('active','disabled'),
       ('active','revoked'), ('disabled','pending_verification'), ('disabled','revoked')) then
    raise exception 'COMMS.ENDPOINT_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger webhook_endpoints__transition before insert or update on comms.webhook_endpoints
  for each row execute function comms.webhook_endpoints_transition();

-- Webhook deliveries move along 22 §3.5.
create function comms.webhook_deliveries_transition() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then
      raise exception 'COMMS.DELIVERY_TRANSITION_INVALID: starts pending' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if (new.lab_org_id, new.endpoint_id, new.event_id, new.event_type, new.payload, new.payload_sha256)
     is distinct from (old.lab_org_id, old.endpoint_id, old.event_id, old.event_type, old.payload, old.payload_sha256) then
    raise exception 'APPEND_ONLY_VIOLATION: delivery payload is immutable (receivers dedupe on webhook-id)' using errcode = 'restrict_violation';
  end if;
  if new.status is distinct from old.status and (old.status, new.status) not in (
       ('pending','delivering'), ('retrying','delivering'), ('delivering','succeeded'), ('delivering','retrying'),
       ('delivering','failed'), ('retrying','failed'), ('pending','cancelled'), ('retrying','cancelled'), ('failed','pending')) then
    raise exception 'COMMS.DELIVERY_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger webhook_deliveries__transition before insert or update on comms.webhook_deliveries
  for each row execute function comms.webhook_deliveries_transition();

-- Append-only and retention-deletable ledgers (00 §8.1, §8.2; 35 R-115(d), R-126).
create trigger message_bodies__append_only before update or delete on comms.message_bodies
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger message_bodies__no_truncate before truncate on comms.message_bodies
  for each statement execute function platform.forbid_mutation();
create trigger message_deliveries__append_only before update or delete on comms.message_deliveries
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger message_deliveries__no_truncate before truncate on comms.message_deliveries
  for each statement execute function platform.forbid_mutation();
create trigger inbound_messages__append_only before update or delete on comms.inbound_messages
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger inbound_messages__no_truncate before truncate on comms.inbound_messages
  for each statement execute function platform.forbid_mutation();
create trigger webhook_delivery_attempts__append_only before update or delete on comms.webhook_delivery_attempts
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger webhook_delivery_attempts__no_truncate before truncate on comms.webhook_delivery_attempts
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- Functions (22 §4.1 catalogue resolution, §4.4 send budget, deploy check comms.catalogue_complete)
-- Security invoker: the only callers are writer_comms (commands) and app_system (jobs and queries), so RLS stays
-- in force; nothing here needs elevated rights.
-- ---------------------------------------------------------------------------------------------------------

-- Active types an event triggers or resolves (22 §4.1 step 1).
create function comms.types_for_event(p_event_type text)
returns table (notification_type_id uuid, type_key text, match_kind text)
language sql stable set search_path = '' as $$
  select t.id, t.key, 'trigger' from comms.notification_types t
   where t.status = 'active' and p_event_type = any (t.trigger_events)
  union all
  select t.id, t.key, 'resolve' from comms.notification_types t
   where t.status = 'active' and p_event_type = any (t.resolve_on_events)
  order by 2, 3;
$$;

-- The union notify_from_catalogue subscribes to (35 R-034): trigger and resolving events of active types.
create function comms.subscribed_event_types()
returns setof text
language sql stable set search_path = '' as $$
  select distinct e from comms.notification_types t,
         lateral pg_catalog.unnest(t.trigger_events || t.resolve_on_events) as e
   where t.status = 'active'
   order by 1;
$$;

-- Deploy check comms.catalogue_complete (22 §2.2, §7): every active type has, for each of its default channels
-- among email and in_app, an active template with a published version. Returns the gaps (empty = complete).
create function comms.catalogue_gaps()
returns table (type_key text, channel text, gap text)
language sql stable set search_path = '' as $$
  select t.key, c.channel,
         case when tp.id is null then 'no_template'
              when tp.status <> 'active' then 'template_retired'
              else 'no_published_version' end
    from comms.notification_types t
    cross join lateral pg_catalog.unnest(t.default_channels) as c(channel)
    left join comms.templates tp on tp.notification_type_id = t.id and tp.channel = c.channel
   where t.status = 'active'
     and c.channel in ('email','in_app')
     and not exists (select 1 from comms.template_versions v
                      where v.template_id = tp.id and v.status = 'published' and tp.status = 'active')
   order by 1, 2;
$$;

-- Creates the day or month counter row for a period (job comms.budget_monitor; limits and reserve read by the
-- caller with getParameter at row creation, 22 §2.2). Idempotent.
create function comms.ensure_send_budget(p_provider text, p_period text, p_period_start date, p_limit_count int,
                                         p_reserve_count int)
returns uuid
language plpgsql set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into comms.send_budgets (provider, period, period_start, limit_count, reserve_count)
  values (p_provider, p_period,
          case when p_period = 'month' then pg_catalog.date_trunc('month', p_period_start)::date else p_period_start end,
          p_limit_count, p_reserve_count)
  on conflict (provider, period, period_start) do nothing
  returning id into v_id;
  if v_id is null then
    select b.id into v_id from comms.send_budgets b
     where b.provider = p_provider and b.period = p_period
       and b.period_start = case when p_period = 'month' then pg_catalog.date_trunc('month', p_period_start)::date else p_period_start end;
  end if;
  return v_id;
end;
$$;

-- ReserveSendBudget (22 §4.4, COM-7). Locks the UTC day and month rows FOR UPDATE (day first, then month, so two
-- reservations never deadlock) and admits n sends of a class:
--   p0_auth_security, p1_rights : used + n <= limit
--   p2_transactional            : used + n <= limit - reserve
--   p3_nudge, p4_bulk           : used + n <= limit - reserve - nudge_headroom
-- On success used_count grows on both rows; on refusal deferred_count grows on the refusing row and nothing is
-- reserved. Alerts: alert_70_at once per period at p_alert_bps of the limit; upgrade_trigger_at once when the day
-- exceeds p_upgrade_day_sends or the month p_upgrade_month_sends (02 row 9, 35 R-150). Missing rows fail closed.
create function comms.reserve_send_budget(p_provider text, p_priority_class text, p_count int, p_nudge_headroom int,
                                          p_at timestamptz default now(), p_alert_bps int default null,
                                          p_upgrade_day_sends int default null, p_upgrade_month_sends int default null)
returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_day_start date := (p_at at time zone 'UTC')::date;
  v_month_start date := pg_catalog.date_trunc('month', (p_at at time zone 'UTC'))::date;
  v_day comms.send_budgets%rowtype;
  v_month comms.send_budgets%rowtype;
  v_day_cap int;
  v_month_cap int;
  v_alert boolean := false;
  v_upgrade boolean := false;
begin
  if p_priority_class not in ('p0_auth_security','p1_rights','p2_transactional','p3_nudge','p4_bulk') then
    raise exception 'COMMS.VALUE_INVALID: priority class %', p_priority_class using errcode = '22023';
  end if;
  if p_count is null or p_count < 1 or p_nudge_headroom is null or p_nudge_headroom < 0 then
    raise exception 'COMMS.VALUE_INVALID: count and headroom' using errcode = '22023';
  end if;
  select * into v_day from comms.send_budgets b
   where b.provider = p_provider and b.period = 'day' and b.period_start = v_day_start for update;
  if not found then
    raise exception 'COMMS.BUDGET_PERIOD_MISSING: % day %', p_provider, v_day_start using errcode = 'P0001';
  end if;
  select * into v_month from comms.send_budgets b
   where b.provider = p_provider and b.period = 'month' and b.period_start = v_month_start for update;
  if not found then
    raise exception 'COMMS.BUDGET_PERIOD_MISSING: % month %', p_provider, v_month_start using errcode = 'P0001';
  end if;

  v_day_cap := v_day.limit_count - case p_priority_class
                 when 'p0_auth_security' then 0 when 'p1_rights' then 0 when 'p2_transactional' then v_day.reserve_count
                 else v_day.reserve_count + p_nudge_headroom end;
  v_month_cap := v_month.limit_count - case p_priority_class
                 when 'p0_auth_security' then 0 when 'p1_rights' then 0 when 'p2_transactional' then v_month.reserve_count
                 else v_month.reserve_count + p_nudge_headroom end;

  if v_day.used_count + p_count > v_day_cap then
    update comms.send_budgets b set deferred_count = b.deferred_count + p_count where b.id = v_day.id;
    return pg_catalog.jsonb_build_object('allowed', false, 'reason', 'budget_day',
      'day_remaining', greatest(v_day_cap - v_day.used_count, 0), 'month_remaining', greatest(v_month_cap - v_month.used_count, 0));
  end if;
  if v_month.used_count + p_count > v_month_cap then
    update comms.send_budgets b set deferred_count = b.deferred_count + p_count where b.id = v_month.id;
    return pg_catalog.jsonb_build_object('allowed', false, 'reason', 'budget_month',
      'day_remaining', greatest(v_day_cap - v_day.used_count, 0), 'month_remaining', greatest(v_month_cap - v_month.used_count, 0));
  end if;

  update comms.send_budgets b set used_count = b.used_count + p_count where b.id = v_day.id returning * into v_day;
  update comms.send_budgets b set used_count = b.used_count + p_count where b.id = v_month.id returning * into v_month;

  if p_alert_bps is not null then
    if v_day.alert_70_at is null and v_day.used_count::bigint * 10000 >= v_day.limit_count::bigint * p_alert_bps then
      update comms.send_budgets b set alert_70_at = pg_catalog.now() where b.id = v_day.id;
      v_alert := true;
    end if;
    if v_month.alert_70_at is null and v_month.used_count::bigint * 10000 >= v_month.limit_count::bigint * p_alert_bps then
      update comms.send_budgets b set alert_70_at = pg_catalog.now() where b.id = v_month.id;
      v_alert := true;
    end if;
  end if;
  if p_upgrade_day_sends is not null and v_day.upgrade_trigger_at is null and v_day.used_count > p_upgrade_day_sends then
    update comms.send_budgets b set upgrade_trigger_at = pg_catalog.now() where b.id = v_day.id;
    v_upgrade := true;
  end if;
  if p_upgrade_month_sends is not null and v_month.upgrade_trigger_at is null and v_month.used_count > p_upgrade_month_sends then
    update comms.send_budgets b set upgrade_trigger_at = pg_catalog.now() where b.id = v_month.id;
    v_upgrade := true;
  end if;
  return pg_catalog.jsonb_build_object('allowed', true, 'reason', null,
    'day_remaining', v_day_cap - v_day.used_count, 'month_remaining', v_month_cap - v_month.used_count,
    'alert_70', v_alert, 'upgrade_trigger', v_upgrade);
end;
$$;

-- Releases slots reserved at p_reserved_at after a retryable provider error (22 §3.2 sending -> queued).
create function comms.release_send_budget(p_provider text, p_count int, p_reserved_at timestamptz)
returns void
language plpgsql set search_path = '' as $$
begin
  if p_count is null or p_count < 1 then
    raise exception 'COMMS.VALUE_INVALID: count' using errcode = '22023';
  end if;
  update comms.send_budgets b set used_count = greatest(b.used_count - p_count, 0)
   where b.provider = p_provider
     and ((b.period = 'day' and b.period_start = (p_reserved_at at time zone 'UTC')::date)
          or (b.period = 'month' and b.period_start = pg_catalog.date_trunc('month', (p_reserved_at at time zone 'UTC'))::date));
end;
$$;

-- GetSendCapacity (22 §4.4 preflight, A-01 tile): what each class may still send today and this month.
create function comms.send_capacity(p_provider text, p_nudge_headroom int, p_at timestamptz default now())
returns table (priority_class text, day_remaining int, month_remaining int, deferred_today int, upgrade_triggered boolean)
language sql stable set search_path = '' as $$
  with d as (select * from comms.send_budgets b where b.provider = p_provider and b.period = 'day'
              and b.period_start = (p_at at time zone 'UTC')::date),
       m as (select * from comms.send_budgets b where b.provider = p_provider and b.period = 'month'
              and b.period_start = pg_catalog.date_trunc('month', (p_at at time zone 'UTC'))::date),
       c(priority_class, uses_reserve, uses_headroom) as (values
         ('p0_auth_security', 0, 0), ('p1_rights', 0, 0), ('p2_transactional', 1, 0), ('p3_nudge', 1, 1), ('p4_bulk', 1, 1))
  select c.priority_class,
         greatest(d.limit_count - d.reserve_count * c.uses_reserve - p_nudge_headroom * c.uses_headroom - d.used_count, 0),
         greatest(m.limit_count - m.reserve_count * c.uses_reserve - p_nudge_headroom * c.uses_headroom - m.used_count, 0),
         d.deferred_count,
         (d.upgrade_trigger_at is not null or m.upgrade_trigger_at is not null)
    from c cross join d cross join m
   order by 1;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Reporting view (34 §6.3, 35 R-007, 20 §8.2): one row per rights message (types with C2–C5), the LG-NOTICE input
-- "notice delivered on both channels". Pseudonymous; app_system only.
-- ---------------------------------------------------------------------------------------------------------
create view comms.rv_rights_notice_delivery with (security_invoker = true, security_barrier = true) as
select m.id as message_id,
       t.key as type_key,
       t.commitments,
       m.channel,
       m.priority_class,
       m.subject_type,
       m.subject_id,
       m.decision_record_id,
       m.triggering_event_id,
       m.status,
       m.created_at as issued_at,
       case when m.channel = 'in_app' then m.created_at
            else (select min(d.occurred_at) from comms.message_deliveries d
                   where d.message_id = m.id and d.event in ('queued','sent')) end as accepted_at,
       case when m.channel = 'in_app' then m.created_at
            else (select min(d.occurred_at) from comms.message_deliveries d
                   where d.message_id = m.id and d.event = 'delivered') end as delivered_at,
       (select min(d.occurred_at) from comms.message_deliveries d
         where d.message_id = m.id and d.event in ('bounced','failed')) as failed_at,
       m.created_at as recorded_at
  from comms.messages m
  join comms.notification_types t on t.id = m.notification_type_id
 where comms.is_rights_commitment(t.commitments)
   and coalesce(m.status_reason, '') <> 'test';
comment on view comms.rv_rights_notice_delivery is 'Reporting view (34 §6.3, R-007): rights message delivery per channel; LG-NOTICE input. app_system only.';

-- ---------------------------------------------------------------------------------------------------------
-- Row-level security (22 §6.2)
-- ---------------------------------------------------------------------------------------------------------
do $rls$
declare
  v_table text;
begin
  foreach v_table in array array['notification_types','templates','template_versions','messages','message_bodies',
      'message_deliveries','in_app_notifications','notification_preferences','quiet_hours','suppressions',
      'send_budgets','scheduled_notifications','reply_routes','inbound_messages','webhook_endpoints',
      'webhook_deliveries','webhook_delivery_attempts','push_subscriptions','sms_consents','chat_integrations',
      'topic_subscriptions'] loop
    execute format('alter table comms.%I enable row level security', v_table);
    execute format('alter table comms.%I force row level security', v_table);
    -- Jobs and the module's own writer read every row (00 §5.4 System, Writer).
    execute format('create policy %I on comms.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('create policy %I on comms.%I for select to writer_comms using (true)', v_table || '__select__writer', v_table);
    execute format('create policy %I on comms.%I for insert to writer_comms with check (true)', v_table || '__insert__writer', v_table);
  end loop;
  -- Mutable tables: writer updates (append-only ones get no update policy at all).
  foreach v_table in array array['notification_types','templates','template_versions','messages','in_app_notifications',
      'notification_preferences','quiet_hours','suppressions','send_budgets','scheduled_notifications','reply_routes',
      'webhook_endpoints','webhook_deliveries','push_subscriptions','sms_consents','chat_integrations','topic_subscriptions'] loop
    execute format('create policy %I on comms.%I for update to writer_comms using (true) with check (true)', v_table || '__update__writer', v_table);
  end loop;
  -- Retention executor and the registered eraser comms.on_account_deleted (22 §5.4, §7; 35 R-123).
  foreach v_table in array array['messages','message_bodies','message_deliveries','in_app_notifications',
      'notification_preferences','quiet_hours','suppressions','send_budgets','scheduled_notifications','reply_routes',
      'inbound_messages','webhook_endpoints','webhook_deliveries','webhook_delivery_attempts','push_subscriptions',
      'sms_consents','chat_integrations','topic_subscriptions'] loop
    execute format('create policy %I on comms.%I for select to app_retention using (true)', v_table || '__select__retention', v_table);
    execute format('create policy %I on comms.%I for delete to app_retention using (true)', v_table || '__delete__retention', v_table);
  end loop;
end
$rls$;

create policy notification_types__select__authenticated on comms.notification_types
  for select to authenticated using (true);

create policy templates__select__staff on comms.templates
  for select to authenticated using ((select app.staff_can('templates:read')));
create policy template_versions__select__staff on comms.template_versions
  for select to authenticated using ((select app.staff_can('templates:read')));

create policy messages__select__owner on comms.messages
  for select to authenticated using (recipient_user_id = (select app.uid()));
create policy messages__select__staff on comms.messages
  for select to authenticated
  using ((select app.staff_can('comms:read'))
         and (recipient_lab_org_id is null or (select app.staff_can('comms:read', recipient_lab_org_id))));

create policy message_bodies__select__owner on comms.message_bodies
  for select to authenticated
  using (exists (select 1 from comms.messages m where m.body_id = message_bodies.id and m.recipient_user_id = (select app.uid())));
create policy message_bodies__select__staff on comms.message_bodies
  for select to authenticated using ((select app.staff_can('comms:read')));

create policy message_deliveries__select__owner on comms.message_deliveries
  for select to authenticated
  using (exists (select 1 from comms.messages m where m.id = message_deliveries.message_id and m.recipient_user_id = (select app.uid())));
create policy message_deliveries__select__staff on comms.message_deliveries
  for select to authenticated using ((select app.staff_can('comms:read')));

create policy in_app_notifications__select__owner on comms.in_app_notifications
  for select to authenticated using (recipient_user_id = (select app.uid()));
create policy in_app_notifications__select__staff on comms.in_app_notifications
  for select to authenticated using ((select app.staff_can('comms:read')));

create policy notification_preferences__select__owner on comms.notification_preferences
  for select to authenticated using (user_id = (select app.uid()));
-- Lab per-project subscriptions are tenant rows: staff need a grant covering the tenant (00 §4).
create policy notification_preferences__select__staff on comms.notification_preferences
  for select to authenticated using ((select app.staff_can('comms:read', lab_org_id)));
create policy quiet_hours__select__owner on comms.quiet_hours
  for select to authenticated using (user_id = (select app.uid()));
create policy quiet_hours__select__staff on comms.quiet_hours
  for select to authenticated using ((select app.staff_can('comms:read')));

create policy suppressions__select__staff on comms.suppressions
  for select to authenticated using ((select app.staff_can('comms:read')));
create policy send_budgets__select__staff on comms.send_budgets
  for select to authenticated using ((select app.staff_can('comms:read')));
create policy scheduled_notifications__select__staff on comms.scheduled_notifications
  for select to authenticated using ((select app.staff_can('comms:read')));
create policy reply_routes__select__staff on comms.reply_routes
  for select to authenticated using ((select app.staff_can('comms:read')));

create policy inbound_messages__select__staff on comms.inbound_messages
  for select to authenticated using ((select app.staff_can('support:read')));

create policy webhook_endpoints__select__tenant on comms.webhook_endpoints
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'webhooks:read')));
create policy webhook_endpoints__select__staff on comms.webhook_endpoints
  for select to authenticated using ((select app.staff_can('webhooks:read', lab_org_id)));
create policy webhook_deliveries__select__tenant on comms.webhook_deliveries
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'webhooks:read')));
create policy webhook_deliveries__select__staff on comms.webhook_deliveries
  for select to authenticated using ((select app.staff_can('webhooks:read', lab_org_id)));
create policy webhook_delivery_attempts__select__tenant on comms.webhook_delivery_attempts
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'webhooks:read')));
create policy webhook_delivery_attempts__select__staff on comms.webhook_delivery_attempts
  for select to authenticated using ((select app.staff_can('webhooks:read', lab_org_id)));

create policy push_subscriptions__select__owner on comms.push_subscriptions
  for select to authenticated using (user_id = (select app.uid()));
create policy push_subscriptions__select__staff on comms.push_subscriptions
  for select to authenticated using ((select app.staff_can('comms:read')));
create policy sms_consents__select__owner on comms.sms_consents
  for select to authenticated using (user_id = (select app.uid()));
create policy sms_consents__select__staff on comms.sms_consents
  for select to authenticated using ((select app.staff_can('comms:read')));
create policy chat_integrations__select__tenant on comms.chat_integrations
  for select to authenticated using ((select app.has_lab_permission(lab_org_id, 'webhooks:read')));
create policy chat_integrations__select__staff on comms.chat_integrations
  for select to authenticated using ((select app.staff_can('webhooks:read', lab_org_id)));
create policy topic_subscriptions__select__owner on comms.topic_subscriptions
  for select to authenticated using (user_id = (select app.uid()));
create policy topic_subscriptions__select__staff on comms.topic_subscriptions
  for select to authenticated using ((select app.staff_can('comms:read')));

-- ---------------------------------------------------------------------------------------------------------
-- Privileges (00 §5.2, §8.2; 22 §6.2 column privileges on secrets, COM-9)
-- ---------------------------------------------------------------------------------------------------------
revoke all on all tables in schema comms from public, anon, authenticated, app_system, app_retention;

grant select on all tables in schema comms to writer_comms;
grant select on comms.notification_types, comms.templates, comms.template_versions, comms.messages, comms.message_bodies,
  comms.message_deliveries, comms.in_app_notifications, comms.notification_preferences, comms.quiet_hours,
  comms.suppressions, comms.send_budgets, comms.scheduled_notifications, comms.reply_routes, comms.inbound_messages,
  comms.webhook_deliveries, comms.webhook_delivery_attempts, comms.sms_consents, comms.topic_subscriptions
  to authenticated, app_system;
-- Secrets and encrypted values are never selectable by request or job roles (only the writer that signs).
grant select (id, lab_org_id, url, description, event_types, project_ids, api_version, secret_version,
  previous_secret_expires_at, status, verified_at, failure_streak, disabled_reason, created_at, created_by,
  updated_at, updated_by, lock_version) on comms.webhook_endpoints to authenticated, app_system;
grant select (id, user_id, endpoint_sha256, user_agent_class, revoked_at, revoked_reason, created_at, created_by,
  updated_at, updated_by, lock_version) on comms.push_subscriptions to authenticated, app_system;
grant select (id, lab_org_id, provider, workspace_ref, channel_label, project_ids, scopes, status, installed_by,
  installed_at, revoked_at, created_at, created_by, updated_at, updated_by, lock_version)
  on comms.chat_integrations to authenticated, app_system;
grant select on comms.rv_rights_notice_delivery to app_system;
revoke select on comms.rv_rights_notice_delivery from writer_comms, authenticated;

grant insert, update on comms.notification_types, comms.templates, comms.template_versions, comms.messages,
  comms.in_app_notifications, comms.notification_preferences, comms.quiet_hours, comms.suppressions,
  comms.send_budgets, comms.scheduled_notifications, comms.reply_routes, comms.webhook_endpoints,
  comms.webhook_deliveries, comms.push_subscriptions, comms.sms_consents, comms.chat_integrations,
  comms.topic_subscriptions to writer_comms;
grant insert on comms.message_bodies, comms.message_deliveries, comms.inbound_messages, comms.webhook_delivery_attempts
  to writer_comms;

grant select, delete on comms.messages, comms.message_bodies, comms.message_deliveries, comms.in_app_notifications,
  comms.notification_preferences, comms.quiet_hours, comms.suppressions, comms.send_budgets,
  comms.scheduled_notifications, comms.reply_routes, comms.inbound_messages, comms.webhook_deliveries,
  comms.webhook_delivery_attempts, comms.sms_consents, comms.topic_subscriptions to app_retention;
grant select (id, lab_org_id, status, created_at, updated_at) , delete on comms.webhook_endpoints to app_retention;
grant select (id, user_id, revoked_at, created_at, updated_at), delete on comms.push_subscriptions to app_retention;
grant select (id, lab_org_id, status, revoked_at, created_at, updated_at), delete on comms.chat_integrations to app_retention;

-- ---------------------------------------------------------------------------------------------------------
-- Classification (00 §14) and ownership
-- ---------------------------------------------------------------------------------------------------------
select platform.tag_columns('comms.notification_types', 'internal');
select platform.tag_columns('comms.templates', 'internal', '{"owner_staff_id":"pii:indirect","created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('comms.template_versions', 'internal', '{"created_by":"pii:indirect","published_by":"pii:indirect"}');
select platform.tag_columns('comms.messages', 'internal', '{"recipient_user_id":"pii:indirect","recipient_practitioner_id":"pii:indirect",
  "recipient_lab_org_id":"pii:indirect","contact_point_id":"pii:indirect","to_address_sha256":"pii:indirect",
  "created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('comms.message_bodies', 'pii:indirect', '{"id":"internal","body_sha256":"internal","text_body":"pii:direct",
  "html_body":"pii:direct","facts_as_of":"internal","rendered_at":"internal","recorded_at":"internal","recorded_by":"internal"}');
select platform.tag_columns('comms.message_deliveries', 'internal');
select platform.tag_columns('comms.in_app_notifications', 'internal', '{"recipient_user_id":"pii:indirect","title":"pii:indirect","summary":"pii:indirect",
  "created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('comms.notification_preferences', 'internal', '{"user_id":"pii:indirect","created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('comms.quiet_hours', 'internal', '{"user_id":"pii:indirect","time_zone":"pii:indirect","created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('comms.suppressions', 'internal', '{"address_sha256":"pii:indirect","lifted_by":"pii:indirect","lift_reason":"pii:indirect",
  "created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('comms.send_budgets', 'internal');
select platform.tag_columns('comms.scheduled_notifications', 'internal', '{"recipient_user_id":"pii:indirect","created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('comms.reply_routes', 'internal', '{"allowed_sender_sha256":"pii:indirect"}');
select platform.tag_columns('comms.inbound_messages', 'internal', '{"from_address_sha256":"pii:indirect","text_body":"pii:direct"}');
select platform.tag_columns('comms.webhook_endpoints', 'tenant:confidential', '{"id":"internal","created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('comms.webhook_deliveries', 'tenant:confidential', '{"id":"internal","created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('comms.webhook_delivery_attempts', 'tenant:confidential', '{"id":"internal"}');
select platform.tag_columns('comms.push_subscriptions', 'internal', '{"user_id":"pii:indirect","endpoint_ciphertext":"pii:sensitive",
  "keys_ciphertext":"pii:sensitive","endpoint_sha256":"pii:indirect","created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('comms.sms_consents', 'internal', '{"user_id":"pii:indirect","contact_point_id":"pii:indirect","country_code":"pii:indirect",
  "created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('comms.chat_integrations', 'tenant:confidential', '{"id":"internal","installed_by":"pii:indirect",
  "created_by":"pii:indirect","updated_by":"pii:indirect"}');
select platform.tag_columns('comms.topic_subscriptions', 'internal', '{"user_id":"pii:indirect","address_sha256":"pii:indirect",
  "address_ciphertext":"pii:direct","created_by":"pii:indirect","updated_by":"pii:indirect"}');

select platform.apply_schema_ownership('comms');

do $fn$
declare r record;
begin
  for r in select p.oid::regprocedure as fn from pg_catalog.pg_proc p where p.pronamespace = 'comms'::regnamespace loop
    execute format('revoke all on function %s from public', r.fn);
  end loop;
end
$fn$;
grant execute on function comms.event_types_valid(text[]), comms.is_rights_commitment(text[]), comms.identifiers_valid(text[])
  to writer_comms, app_system, authenticated;
grant execute on function comms.types_for_event(text), comms.subscribed_event_types(), comms.catalogue_gaps()
  to writer_comms, app_system;
grant execute on function comms.ensure_send_budget(text, text, date, int, int),
  comms.reserve_send_budget(text, text, int, int, timestamptz, int, int, int),
  comms.release_send_budget(text, int, timestamptz) to writer_comms;
grant execute on function comms.send_capacity(text, int, timestamptz) to writer_comms, app_system, authenticated;
