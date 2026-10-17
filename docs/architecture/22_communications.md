# 22 · Communications

*Module 22 · Code COM · Schema `comms` · Owner: Comms (founder at MVP, acting as `comms_editor`; Legal approves rights templates) · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | Every publishing module, **CF** to their event schemas through the catalogue (`35` R-034): 10, 12, 13, 14, 16, 17, 18, 19, 21, 23, 24, 25, 26 · 10 Identity & Access (**OHS**: recipients, verified contact points, lab members by role, `CheckPermission`) · 23 Content (**OHS**: `GetCopyGate`) · 25 Ops (**OHS**: `GetCommitmentStatus`) · 26 Platform (**SK**: outbox, consumer receipts, audit, config parameters, webhook inbox, idempotency keys, files) · Resend (**ACL**) |
| Depended on by (downstream) | 18 Standing (**C/S**: `RenderPractitionerNotice` supplies the practitioner-visible snapshot for Decision Records; **PL**: `comms.message.sent`) · 24 Support (**PL**: `comms.message.bounced`, `comms.message.failed` for rights messages, `comms.inbound_reply.received`, `comms.webhook_endpoint.disabled`) · 25 Ops (**PL**: `comms.message.sent` stops `SLA-LOCK-NOTIFY`) · 10 IAM and 14 Staffing (**PL**: `comms.message.bounced`, `.complained`) · A-01 reads failed rights messages and send capacity through queries (`35` R-035, R-050) · 20 Open Ledger (reporting view `comms.rv_rights_notice_delivery`, renamed by `35` R-007) · lab systems (**PL**: the outbound webhook catalogue, L-17) |
| Commitments enforced | **C2, C3, C4, C5**: rights notices are locked on for in-app and email, reach the practitioner on two channels, and cannot be published without their required facts · **C9, C15**: no tracking pixels, provider open/click tracking off, minimum data in messages · **C13**: practitioner messages name the client sector, never the client, unless 13 says the name is releasable · **P5**: quiet hours, frequency caps, no urgency language |
| Blueprint pages | Primary: E-48, E-55, A-30, S-24, S-25, S-26, S-27, S-28, S-29, S-30 · Contributes: L-17 (webhooks section), E-47 (bounce banner), E-15 and every app shell (bell, badge), S-01/S-02 (sign-in emails through the auth hook), A-01 (quota and failed-rights tiles), A-10 and A-16 (send-capacity preflight), L-27 lab notification settings (provisional ID, v1; a section of L-21 until then, `35` R-158) |
| Decisions referenced | D-10, D-12, D-41, D-52, D-58, D-59, D-66, D-69, D-73, D-81, D-82 |

## 1. Purpose

Communications is the only module that sends anything to a person. It turns domain events into **messages** rendered from **published, linted template versions**, routes them to channels by the recipient's preferences (with rights categories locked on), delivers them through providers within the free-tier quotas, tracks delivery, keeps the in-app **notification centre** (E-55) in which "Action needed" items stay pinned until resolved, and delivers signed **outbound webhooks** to lab endpoints. Every message is a pointer plus a summary: the full facts live on the in-app page, and the facts box is rendered from the same query as that page (S-24, AP8).

It does not decide anything. It never chooses whether a practitioner is notified of a decision (the deciding module does, and 18 records the snapshot); it never owns the facts it renders (it calls the owning module's query); it never stores help or marketing content (23).

### 1.1 Responsibilities
- Template catalogue, versions, lint (banned words, required facts per type, placeholders, link hosts, copy gates), approval and publication (A-30).
- The notification-type catalogue: category, in-app group, priority class, default and locked channels, quiet-hours behaviour, lock-screen privacy, dedupe window, resolving events (S-29 table).
- `Notify`: idempotent fan-out of one domain event to recipients × channels, with preferences, suppressions, quiet hours, digest and dedupe applied. **Catalogue-driven** (`35` R-034, ADR-0022): one generic subscriber `comms.notify_from_catalogue` subscribes to the union of every active type's `trigger_events` and `resolve_on_events`; a new notice is a catalogue row, not a new handler.
- Staff alerts as ordinary notification types (`audience = staff`, key prefix `staff.`, `recipient_rule = staff_role:<role>[@scope]`); infrastructure alerts (dead letters, quotas) stay on Better Stack and Sentry from 26 and are mirrored on A-01.
- Rendering, including the practitioner-visible snapshot that a deciding module passes to `standing.RecordDecision` in the same transaction.
- Email delivery through Resend under a **send budget** that never exceeds the free-tier caps, reserves headroom for auth and rights messages, and defers or digests the rest.
- Delivery tracking from provider webhooks; suppression of hard-bounced and complaining addresses; the "we couldn't reach your email" signal.
- In-app notifications, Realtime signals, read and resolve state.
- Notification preferences, quiet hours, one-click unsubscribe for non-rights categories.
- Outbound lab webhooks: endpoints, signing secrets, deliveries, retries, auto-disable (L-17 webhooks section; S-30).
- Inbound email: per-message reply routes and one static support route (`support@in.pantheonsai.com`, `35` R-149), through the Resend inbound adapter, handed to 24 Support as `comms.inbound_reply.received`.
- Templates, `EmailPort` and delivery records for sign-in and MFA emails: 10's Send Email Hook handler sends them with 22's published template version and `EmailPort`, and 22 records the delivery on `iam.auth_email.sent`, so they share one template system and one budget (`35` R-165).

### 1.2 Out of scope
- Deciding whether a consequential action is notified, and recording what was said: the deciding module and 18 (`standing.decision_records.practitioner_snapshot`).
- Help articles, FAQ, legal text, copy-gate definitions: 23 Content.
- Support threads and their SLA: 24 Support (Comms delivers the emails and routes inbound replies).
- Contact points (emails, phone numbers), their verification and the "looking for work" pause shown on E-48: 10 IAM and 11 Profile.
- Commitment claimability: 25 Ops (Comms reads it to pick live or pre-live copy).
- Lab API keys (L-17 keys table): 10 IAM. Comms owns only the webhooks section of L-17.
- Status page incidents (S-12): 26 Platform and Better Stack.
- Marketing newsletters (M-41 "Get new research by email"): 23 owns the subscription list; Comms delivers in priority class `p4_bulk` only. Exception: "Get the first edition by email" (M-20) is a 22 topic subscription with double opt-in (`35` R-161; v1 table `comms.topic_subscriptions`).

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C2 Notice and Wind-Down Pay | Notification types `staffing.ending_notice` and `staffing.ending_notice_amended` have `locked_channels = {in_app,email}`; publish lint requires `{notice_days}`, `{end_on}`, `{wind_down_amount}`, `{reason_category}`, `{contact_name}` and a CTA to E-40 | `comms.rights_types_locked_on`, `comms.lint_requires_ending_notice_facts` | LG-NOTICE (input: `comms.rv_rights_notice_delivery`) |
| C3 Rate Lock and Rule Lock | `labs.standards_change_notice` and `labs.engagement_notice` locked on; lint requires effective date, grace period, reason, CTA to E-24/E-25 | `comms.lint_requires_standards_change_facts` | Rule changes with full grace (via 13) |
| C4 Reasons and Review | `standing.*` types locked on; account-review templates require reason category, what is restricted, pay effect, review route + SLA date, DR reference; push and SMS bodies for these types are lock-screen private | `comms.lint_requires_restriction_facts`, `comms.push_standing_lock_screen_private` | LG-APPEALS (delivery input) |
| C5 Paid in Full, On Time | `pay.pay_delayed` locked on; lint requires cause, new date and compensation; budget class `p1_rights` cannot be starved by nudges | `comms.lint_requires_delay_facts`, `comms.budget_reserves_rights_headroom` | LG-ONTIME, LG-LATE-COMP (via 17) |
| C2/C4/C5 two-channel rule (S-29) | `Notify` always creates the in-app notification for rights types, even when email fails or is deferred; a rights email still undelivered after `comms.rights_email_alert_minutes` raises an ops alert | `comms.rights_message_always_in_app`, `comms.rights_email_failure_alerts` | — |
| C9 / C15 minimal data | Provider open and click tracking disabled per domain; templates may not contain remote images other than the wordmark from our own host; first-party CTA click only | `comms.no_tracking_pixels`, `comms.provider_tracking_disabled` | — |
| C13 Client Clarity | Practitioner templates may reference `{client_sector}`; `{client_name}` is available only when 13's `GetEngagementTerms` returns `client_name_releasable = true` | `comms.client_name_requires_release_flag` | LG-SECTOR (via 13) |

## 2. Entities

### 2.1 Entity-relationship diagram

Templates, messages and the notification centre:

```mermaid
erDiagram
  NOTIFICATION_TYPE ||--o{ TEMPLATE : "rendered by"
  TEMPLATE ||--|{ TEMPLATE_VERSION : "versioned as"
  TEMPLATE_VERSION ||--o{ MESSAGE : "renders"
  NOTIFICATION_TYPE ||--o{ MESSAGE : "classifies"
  MESSAGE ||--|| MESSAGE_BODY : "body stored in"
  MESSAGE ||--o{ MESSAGE_DELIVERY : "tracked by"
  MESSAGE ||--o| IN_APP_NOTIFICATION : "shown as"
  MESSAGE ||--o| REPLY_ROUTE : "accepts replies via"
  REPLY_ROUTE ||--o{ INBOUND_MESSAGE : "receives"
  NOTIFICATION_TYPE ||--o{ SCHEDULED_NOTIFICATION : "scheduled as"
  SEND_BUDGET ||--o{ MESSAGE : "counts"
  NOTIFICATION_TYPE {
    uuid id PK
    text key UK "e.g. pay.statement_ready"
    text category "preference row on E-48"
    text in_app_group "E-55 group"
    text priority_class "p0 to p4"
    text[] locked_channels "rights channels"
    text[] default_channels
    boolean is_action_needed
    text[] resolve_on_events
    text[] trigger_events
    text recipient_rule
    text facts_query
  }
  TEMPLATE {
    uuid id PK
    uuid notification_type_id FK
    text channel "email in_app sms push"
    text linked_page_id "blueprint ID"
    boolean is_rights_template
    uuid current_version_id FK
    text status
  }
  TEMPLATE_VERSION {
    uuid id PK
    uuid template_id FK
    int version_no
    text status "see state machine"
    text facts_query "registered query key"
    jsonb lint_result
    char content_sha256
    uuid approved_by FK
  }
  MESSAGE {
    uuid id PK
    text ref UK "MSG code"
    uuid template_version_id FK
    uuid recipient_user_id FK
    text channel
    text status "see state machine"
    uuid triggering_event_id
    uuid decision_record_id
    text dedupe_key
    uuid body_id FK
  }
  MESSAGE_BODY {
    uuid id PK
    char body_sha256 UK
    text subject
    text text_body
    text html_body
    jsonb facts
  }
  MESSAGE_DELIVERY {
    uuid id PK
    uuid message_id FK
    text event "provider event"
    text provider_event_id UK
    timestamptz occurred_at
  }
  IN_APP_NOTIFICATION {
    uuid id PK
    uuid message_id FK
    uuid recipient_user_id FK
    text in_app_group
    text status
    text resolve_key
  }
  SEND_BUDGET {
    uuid id PK
    text provider
    text period "day or month"
    date period_start
    int limit_count
    int used_count
  }
```

Preferences, suppressions and outbound webhooks:

```mermaid
erDiagram
  USER ||--o{ NOTIFICATION_PREFERENCE : "sets"
  USER ||--o| QUIET_HOURS : "sets"
  USER ||--o{ IN_APP_NOTIFICATION : "receives"
  CONTACT_POINT ||--o{ SUPPRESSION : "may be suppressed"
  LAB_ORG ||--o{ WEBHOOK_ENDPOINT : "registers"
  WEBHOOK_ENDPOINT ||--o{ WEBHOOK_DELIVERY : "receives"
  WEBHOOK_DELIVERY ||--|{ WEBHOOK_DELIVERY_ATTEMPT : "attempted as"
  NOTIFICATION_PREFERENCE {
    uuid id PK
    uuid user_id FK "iam.users"
    text category
    text channel
    boolean is_enabled
    text digest
    uuid project_id "lab per-project scope"
  }
  QUIET_HOURS {
    uuid id PK
    uuid user_id FK
    time start_local
    time end_local
    text time_zone "IANA"
  }
  SUPPRESSION {
    uuid id PK
    char address_sha256
    text channel
    text reason
    timestamptz lifted_at
  }
  WEBHOOK_ENDPOINT {
    uuid id PK
    uuid lab_org_id FK "tenant"
    text url
    text[] event_types
    bytea secret_ciphertext
    int secret_version
    text status
  }
  WEBHOOK_DELIVERY {
    uuid id PK
    uuid lab_org_id FK "tenant"
    uuid endpoint_id FK
    uuid event_id "outbox event"
    text status
    int attempt_count
    timestamptz next_attempt_at
  }
  WEBHOOK_DELIVERY_ATTEMPT {
    uuid id PK
    uuid delivery_id FK
    int attempt_no
    int status_code
    int duration_ms
  }
```

`USER`, `CONTACT_POINT` and `LAB_ORG` belong to 10 and 13 and are drawn only to show the references (`iam.users`, `iam.contact_points`, `labs.lab_orgs`).

### 2.2 Tables

Typed-ID prefixes added to `00_conventions.md` §3.2 by this module: `nty` notification type, `tpl` template, `tpv` template version, `msg` message (registered), `ntf` in-app notification, `whe` webhook endpoint, `whd` webhook delivery, `rpr` reply route, `inb` inbound message, `snt` scheduled notification. Human ref: `MSG-<6 Crockford>` (registered).

#### comms.notification_types

The catalogue of message kinds (S-29 table, S-25–S-30 rows, staff alerts). Declared in code (`comms/catalogue.ts` in the `comms` module package; module paths are package paths per `33` §2.3, `35` R-145) and mirrored into this table by the two-phase release sync (validated by `platform.release_preflight` before the traffic switch, applied by `platform.release_sync` after it, `35` R-143), so A-30, E-48 and RLS can read it. **This table drives the generic subscriber** (`35` R-034): `comms.notify_from_catalogue` subscribes to the union of `trigger_events` and `resolve_on_events` of all `active` types, and §5.4 is a generated view of it. Class: reference data (mutable only by the sync). Scope: staff-readable; categories are public to the owning user through E-48. Retention: life of system.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | typed prefix `nty` |
| key | text | no | UK `uq_notification_types__key`; `ck ~ '^[a-z_]+\.[a-z_]+$'` | e.g. `pay.statement_ready`, `standing.account_review_opened` |
| audience | text | no | check in (`practitioner`,`lab_member`,`staff`,`visitor`,`any`) | `staff` types carry key prefix `staff.` (`35` R-034); `any` = the recipient's own actor kind (account-security types that reach practitioners, lab members and staff alike, and `requester` types whose requester may be a visitor; integration round 2) |
| category | text | no | check in (`action_needed`,`pay`,`standing`,`engagements`,`offers_and_briefs`,`referrals`,`product_news`,`security`,`account`,`support`,`lab_delivery`,`lab_quality`,`lab_security`,`lab_billing`,`lab_project`,`staff_alert`) | The E-48 row (practitioners), S-30 / L-27 row (labs) or `staff_alert` (staff in-app and email) |
| in_app_group | text | yes | check in (`action_needed`,`pay`,`standing`,`engagements`,`other`) | E-55 tab; null = no in-app copy (e.g. sign-in codes) |
| priority_class | text | no | check in (`p0_auth_security`,`p1_rights`,`p2_transactional`,`p3_nudge`,`p4_bulk`) | Drives the send budget (§4.4) |
| default_channels | text[] | no | each in (`in_app`,`email`,`sms`,`push`) | S-29 "●" cells |
| allowed_channels | text[] | no | superset of default_channels | S-29 "●" and "○" cells |
| locked_channels | text[] | no | default `'{}'`; subset of default_channels | Rights cells E-48 cannot switch off |
| respects_quiet_hours | boolean | no | default true | false for p0 and for email/in-app of p1 |
| is_lock_screen_private | boolean | no | default false | Push/SMS text says only "You have a notice" (S-29) |
| is_action_needed | boolean | no | default false | Pinned in E-55 until resolved |
| trigger_events | text[] | no | default `'{}'`; each must resolve in the `31` §3 registry (CI `events_subscribers_resolve`) | Event types (with version) that create this notification (`35` R-034) |
| recipient_rule | text | no | check: one of `subject_practitioner`, `tenant_role:<lab_role>`, `staff_role:<staff_role>[@scope]`, `contact_point:verified`, `requester`, `event_user:<payload_field>`, `recipient_query:<query_key>`, `topic:<topic_key>` | Who receives it (`35` R-034); `contact_point:verified` never uses a contact point changed in the last 72 h. The last four were added in integration round 2 to name what earlier types already did implicitly (visitor acknowledgements, placement fan-out): `requester` = the person who made the request, whose address (account user or visitor contact) the `facts_query` returns, never the event; `event_user:<payload_field>` = user, staff-member or practitioner IDs carried in that payload field (single or array), resolved through 10's and 11's queries; `recipient_query:<query_key>` = a read-only query of the owning module that returns recipient IDs for the event (e.g. `work.ListPractitionersWithWorkInWindow`); `topic:<topic_key>` = confirmed topic subscribers (23's `content.update_subscriptions` through `content.ListTopicSubscribers`, or 22's v1 `comms.topic_subscriptions`) |
| facts_query | text | no | registered query key | Owning module's query for the facts box (same query as the target page) |
| condition_query | text | yes | registered query key | Optional: send only when it returns `still_relevant = true` |
| resolve_on_events | text[] | no | default `'{}'` | Event types that resolve the notification, matched on `resolve_key` |
| dedupe_window_seconds | int | no | default 0; `>= 0` | Same `dedupe_key` inside the window is dropped |
| digestible | boolean | no | default false | May be batched by the user's digest setting |
| linked_page_id | text | no | `ck ~ '^[MEWLAS]-[0-9]{2}$'` | Target in-app page |
| commitments | text[] | no | default `'{}'` | e.g. `{C2}` |
| required_variables | text[] | no | default `'{}'` | Lint: every template version must use these |
| catalogue_version | int | no | | Bumped by the sync |
| status | text | no | check in (`active`,`retired`) | |
| synced_at | timestamptz | no | | |

Indexes: `uq_notification_types__key`; GIN on `trigger_events` and `resolve_on_events`. Triggers: none (writes only by `comms.sync_catalogue`, run as part of `platform.release_sync`). Deploy check `comms.catalogue_complete` (in `platform.release_preflight`) fails when an active type lacks a published template, or when an event that a producer documents as notifying a person has no type with it in `trigger_events` or `resolve_on_events` (`35` R-034).

#### Catalogue additions, integration round 2

Applying `35` R-032 struck every producer "22" link that no notification type owned. Integration round 2 reviewed each struck or still-claimed person-facing notice (open questions `13` Q-24, `14` Q-25, `15` Q-C8, `19` Q-19, `23` Q-CNT-13, `24` Q-24-20, `25` Q-25-17, `21` §5.3 note, `11` §5.3 note, and producers' §5.3 columns in 10, 11, 12, 16, 17, 18, 20 and 21 that still named 22) and either added a type below or recorded why none is needed (list after the table). These rows are catalogue entries in `comms/catalogue.ts`; each type's **template key is its type key** (one `comms.templates` row per type and channel, `uq_templates__notification_type_id_channel`), and §5.4 lists the same triggers per event. Tier: **MVP** types must have published templates before launch (deploy check `comms.catalogue_complete`); **v1** types enter `comms/catalogue.ts` with their pages; until then `comms.catalogue_complete` accepts their trigger events as documented-but-deferred through the v1 rows of this table, the pages state each fact, and no copy promises a message. Channels: `in_app`, `email` (SMS and push join per S-29 in v1). Recipient rules use the §2.2 `recipient_rule` forms, including the four added in this round.

| Type key | Audience · recipient rule | Trigger events (resolved by) | Channels · priority · category | Facts query → page | Tier | Source |
|---|---|---|---|---|---|---|
| `security.mfa_changed` | any · `contact_point:verified` | `iam.mfa_factor.enrolled`, `iam.mfa_factor.removed` | in-app + email (locked) · `p0_auth_security` · `security` | `iam.GetSecurityEvents` → E-50 | MVP | `10` §5.3 |
| `security.unrecognised_sign_in` | any · `contact_point:verified` | `iam.unrecognised_sign_in.reported` | in-app + email (locked) · `p0_auth_security` · `security` | `iam.GetSecurityEvents` → E-50 | MVP | `10` §5.3 |
| `lab.security_event` (S-30.7) | lab_member · `tenant_role:lab_admin` | `iam.lab_member.joined`, `.role_changed`, `.suspended`, `iam.api_key.created`, `iam.api_key.revoked`, `iam.sso_connection.changed` | in-app + email · `p2_transactional` · `lab_security` | `iam.ListLabMembers` → L-21 | MVP | `10` §5.3; names the S-30.7 type the §5.4 row for `.suspended` and `.role_changed` already used |
| `lab.break_glass_access` | lab_member · `tenant_role:lab_security_reviewer` | `iam.break_glass.invoked` | in-app + email (locked) · `p1_rights` · `lab_security` | `iam.ListStaffWithTenantAccess` → L-20 | MVP | `10` §5.3 (client security contacts) |
| `staff.access_changed` | staff · `event_user:staff_member_id` | `iam.staff_access.granted`, `.revoked`, `.expired` | in-app + email · `p2_transactional` · `staff_alert` | `iam.ListStaffGrants` → A-29 | MVP | `10` §5.3 |
| `staff.access_request` | staff · `staff_role:security_admin` | `iam.access_request.submitted` | in-app + email · `p2_transactional` · `staff_alert` | `iam.ListAccessRequests` → A-29 | MVP | `10` §5.3 |
| `staff.access_review_opened` | staff · `staff_role:security_admin` | `iam.access_review.opened` | in-app + email · `p2_transactional` · `staff_alert` | `iam.GetAccessReview` → A-29 | MVP | `10` §5.3 |
| `profile.cv_parse_failed` | practitioner · `subject_practitioner` | `profile.cv.parse_failed` (condition `profile.GetProfile`: still unparsed and the practitioner has left E-02) | in-app + email · `p2_transactional` · `account` | `profile.GetProfile` → E-02 | MVP | `11` §5.3 |
| `profile.verification_update` | practitioner · `subject_practitioner` | `profile.credential.verified`, `.unverifiable`, `.expired`, `profile.identity_verification.passed`, `.manual_review_requested` | in-app + email · `p2_transactional` · `account` | `profile.GetVerificationStatus` → E-07 | MVP | `11` §5.3 |
| `profile.credential_needs_attention` | practitioner · `subject_practitioner` | `profile.credential.needs_attention` (resolved by `profile.credential.verified`, `.withdrawn`) | in-app + email · `p2_transactional` · `action_needed` | `profile.GetVerificationStatus` → E-07 | MVP | `11` §5.3 |
| `profile.background_check_update` | practitioner · `subject_practitioner` | `profile.background_check.required` (action needed, resolved by `.started`, `.declined`), `.completed`, `.expired` | in-app + email · `p2_transactional` · `engagements` | `profile.GetReusableSteps` → E-10 | v1 | `11` §5.3 |
| `vetting.checklist_reopened` | practitioner · `subject_practitioner` | `vetting.application.checklist_reopened` (resolved by `vetting.application.completed`, `.withdrawn`) | in-app · `p2_transactional` · `action_needed` | `vetting.GetApplicationStatus` → E-05 | MVP | `12` §5.3 |
| `vetting.qualification_submitted` | practitioner · `subject_practitioner` | `vetting.qualification_attempt.submitted` | in-app + email · `p2_transactional` · `account` | `vetting.GetApplicationStatus` → E-11 | MVP | `12` §5.3 (confirmation with the result date) |
| `vetting.qualification_ended` | practitioner · `subject_practitioner` | `vetting.qualification_attempt.expired`, `.withdrawn` | in-app + email · `p2_transactional` · `account` | `vetting.GetApplicationStatus` → E-11 | MVP | `12` §5.3 |
| `vetting.qualification_result` | practitioner · `subject_practitioner` | `vetting.qualification_result.issued` | in-app + email · `p2_transactional` · `account` | `vetting.GetQualificationResult` → E-14 | MVP | `12` §5.3 (result email; admission is still told only by 14's membership events, `35` R-036) |
| `vetting.screening_update` | practitioner · `subject_practitioner` | `vetting.screening_conversation.booked` (+ reminder scheduled 24 h before), `.completed` | in-app + email · `p2_transactional` · `account` | `vetting.GetScreeningConversation` → E-13 | v1 | `12` §5.3 |
| `labs.lead_received` | visitor · `requester` | `labs.lead.submitted` | email · `p2_transactional` · `account` | `labs.GetLead` → M-43 | MVP | `13` Q-24 (lead confirmation with reply-by date) |
| `staff.lab_lead_submitted` | staff · `staff_role:delivery_lead` | `labs.lead.submitted` | in-app + email · `p2_transactional` · `staff_alert` | `labs.GetLead` → A-06 | MVP | `13` Q-24 (internal alert; `SLA-LEAD-REPLY`) |
| `staff.scope_submitted` | staff · `staff_role:delivery_lead@tenant` | `labs.project_scope.submitted` (resolved by `labs.project_scope.returned`, `labs.sow.sent`) | in-app + email · `p2_transactional` · `staff_alert` | `labs.GetProjectScope` → A-06 | MVP | `13` Q-24 |
| `lab.scope_returned` | lab_member · `tenant_role:lab_project_manager` | `labs.project_scope.returned` (action needed, resolved by `labs.project_scope.submitted`) | in-app + email · `p2_transactional` · `lab_project` | `labs.GetProjectScope` → L-02 | MVP | `13` Q-24 |
| `staff.sow_changes_requested` | staff · `staff_role:delivery_lead@tenant` | `labs.sow.changes_requested` (resolved by `labs.sow.sent`) | in-app + email · `p2_transactional` · `staff_alert` | `labs.GetSow` → A-07 | MVP | `13` Q-24 |
| `staff.standard_approval_needed` | staff · `staff_role:qa_lead@tenant` | `labs.standard_version.submitted` (condition `labs.GetStandardVersion`: platform side not yet approved; resolved by `labs.standard_version.approved`) | in-app + email · `p2_transactional` · `staff_alert` | `labs.GetStandardVersion` → A-09 | MVP | `13` Q-24 |
| `lab.standard_approval_needed` | lab_member · `tenant_role:lab_researcher` | `labs.standard_version.submitted` (condition: lab side not yet approved; action needed, resolved by `labs.standard_version.approved`) | in-app + email · `p2_transactional` · `lab_project` | `labs.GetStandardVersion` → L-05 | MVP | `13` Q-24 |
| `lab.standard_version_approved` | lab_member · `tenant_role:lab_researcher` | `labs.standard_version.approved` | in-app · `p3_nudge` · `lab_project` | `labs.GetStandardVersion` → L-05 | MVP | `13` Q-24 |
| `labs.training_required` | practitioner · `recipient_query:staffing.ListActivePlacements` (placements on engagements pinned to the module's Standard version) | `labs.training_module.published` (condition `is_required`; action needed, resolved by `work.training.completed`) | in-app + email · `p2_transactional` · `engagements` | `labs.GetTrainingModule` → E-21 | MVP | `13` §3 training module, Q-24 (paid refresher, C1) |
| `lab.invoice_paid` | lab_member · `tenant_role:lab_finance` | `labs.invoice.paid` (also resolves `labs.invoice_overdue`) | in-app + email · `p2_transactional` · `lab_billing` | `labs.GetInvoice` → L-22 | MVP | `13` Q-24 |
| `lab.project_paused` | lab_member · `tenant_role:lab_admin` | `labs.project.paused`, `labs.project.resumed` | in-app + email · `p2_transactional` · `lab_project` | `labs.GetProject` → L-04 | MVP | `13` Q-24 (lab confirmation) |
| `lab.pause_deadline_reached` | lab_member · `tenant_role:lab_admin` | `labs.project.pause_deadline_reached` (action needed, resolved by `labs.project.resumed`, `labs.project.phase_changed`) | in-app + email · `p2_transactional` · `lab_project` | `labs.GetProject` → L-04 | MVP | `13` Q-24 |
| `staff.pause_deadline_reached` | staff · `staff_role:delivery_lead@tenant` | `labs.project.pause_deadline_reached` (resolved as above) | in-app + email · `p2_transactional` · `staff_alert` | `staffing.GetWindDownPlan` → A-10 | MVP | `13` Q-24 |
| `staffing.waitlist_opening` | visitor · `requester` | `staffing.waitlist.notified` | email · `p2_transactional` · `offers_and_briefs` | `staffing.GetWaitlistContact` → M-04 | MVP | `14` Q-25 (M-19 "one email when briefs open") |
| `staffing.offer_withdrawn` | practitioner · `subject_practitioner` | `staffing.offer.withdrawn` (also resolves `staffing.offer` and cancels `staffing.offer_reminder`) | in-app + email · `p2_transactional` · `offers_and_briefs` | `staffing.GetOffer` → E-17 | MVP | `14` Q-25 |
| `staffing.placement_extended` | practitioner · `subject_practitioner` | `staffing.placement.extended` | in-app + email · `p2_transactional` · `engagements` | `staffing.GetPlacementTerms` → E-23 | MVP | `14` Q-25 |
| `staffing.panel_left` | practitioner · `subject_practitioner` | `staffing.panel_membership.left` | in-app · `p3_nudge` · `engagements` | `staffing.GetPractitionerHome` → E-15 | v1 | `14` Q-25 |
| `staffing.referral_update` | practitioner · `recipient_query:staffing.GetReferrals` (the referrer) | `staffing.referral.attributed`, `.qualified`, `.not_eligible` | in-app (+ email for `.qualified`, `.not_eligible`) · `p3_nudge` · `referrals` | `staffing.GetReferrals` → E-44 | v1 | `14` Q-25 |
| `lab.item_import_result` | lab_member · `tenant_role:lab_project_manager` | `work.item_import.completed`, `work.item_import.failed` | in-app + email · `p2_transactional` · `lab_delivery` | `work.GetItemImport` → L-04 | v1 | `15` Q-C8 (S-30 lab notice) |
| `work.brief_returned` | practitioner · `subject_practitioner` | `work.brief.returned`, `work.brief.voided` | in-app · `p3_nudge` · `offers_and_briefs` | `work.GetWorkLog` → E-31 | v1 | `15` Q-C8 ("went back to the queue … your N min are paid") |
| `staff.time_correction_review` | staff · `staff_role:delivery_lead@tenant` | `work.time_correction.requested` (resolved by `work.time_correction.decided`) | in-app + email · `p2_transactional` · `staff_alert` | `work.ListPendingTimeCorrections` → A-07 | MVP | `15` Q-C8, §3.7 |
| `work.time_correction_decided` | practitioner · `subject_practitioner` | `work.time_correction.decided` (condition: outcome `accepted` or `rejected`, not `auto_accepted`) | in-app + email · `p2_transactional` · `pay` | `work.GetWorkLog` → E-31 | MVP | `15` Q-C8 (rejection reason, DR snapshot) |
| `work.problem_report_update` | practitioner · `subject_practitioner` (the reporter) | `work.problem_report.submitted`, `.acknowledged`, `.resolved` | in-app + email · `p2_transactional` · `offers_and_briefs`; lock-screen private | `work.ListProblemReports` → W-08 | MVP | `15` Q-C8 (W-08 acknowledgement) |
| `quality.review_completed` | practitioner · `subject_practitioner` | `quality.review.approved` (condition `purpose` ≠ `qualification`; qualification grading is told by `vetting.qualification_result`) | in-app · `p3_nudge` · `offers_and_briefs`; digestible | `quality.GetReviewDetail` → E-27 | MVP | `16` §3 ("A Referee reviewed your brief") |
| `staff.review_escalated` | staff · `staff_role:qa_lead@project` | `quality.review.escalated` | in-app + email · `p2_transactional` · `staff_alert` | `quality.GetQaOverview` → A-11 | MVP | `16` §5.3 |
| `quality.challenge_update` | practitioner · `subject_practitioner` | `quality.challenge.submitted` (in-app + email, with the decision date), `quality.challenge.assigned` (in-app, E-28 timeline) | in-app + email · `p2_transactional` · `standing` | `quality.GetChallenge` → E-28 | MVP | `16` §5.3 |
| `quality.calibration_result` | practitioner · `subject_practitioner` | `quality.calibration_round.completed` | in-app + email · `p2_transactional` · `engagements` | `quality.GetCalibrationResults` → E-20 | MVP | `16` §5.3 |
| `staff.gold_item_disputed` | staff · `staff_role:qa_lead` | `quality.gold_item.disputed` | in-app · `p2_transactional` · `staff_alert` | `quality.GetGoldSets` → A-13 | MVP | `16` §5.3 |
| `quality.referee_status` | practitioner · `subject_practitioner` | `quality.referee.qualified`, `quality.referee.status_changed` | in-app + email · `p2_transactional` · `account` | `quality.GetRefereeEligibilityForField` → E-45 | v1 | `16` §5.3 |
| `staff.referee_calibration_flagged` | staff · `staff_role:qa_lead` | `quality.referee.calibration_flagged` | in-app · `p3_nudge` · `staff_alert` | `quality.GetRefereeRoster` → A-12 | v1 | `16` §5.3 |
| `quality.lab_issue_raised` | any · `recipient_query:quality.GetLabIssue` (the issue owner: Referee or delivery lead) | `quality.lab_issue.raised` | in-app + email · `p2_transactional` · `engagements` | `quality.GetLabIssue` → E-27 | v1 | `16` §5.3 |
| `lab.lab_issue_resolved` | lab_member · `tenant_role:lab_researcher` | `quality.lab_issue.resolved` | in-app + email · `p3_nudge` · `lab_quality` | `quality.GetLabIssue` → L-14 | v1 | `16` §5.3 |
| `pay.tax_form_status` | practitioner · `subject_practitioner` | `pay.tax_form.status_changed` (`invalid`, `expiring` at 60 and 14 days, `expired`; action needed, resolved by `pay.tax_form.submitted`) | in-app + email · `p2_transactional` · `pay` | `pay.GetPaySetup` → E-33 | MVP | `17` §5.3 |
| `pay.pay_rail_changed` | practitioner · `recipient_query:pay.ListPayeesOnRail` | `pay.pay_rail.changed` (30-day notice before `retire_on` or a fee change) | in-app + email · `p2_transactional` · `pay` | `pay.GetPaySetup` → E-33 | MVP | `17` §5.3 |
| `staff.appeal_escalated` | staff · `staff_role:appeals_lead` | `standing.appeal.escalated` | in-app + email · `p2_transactional` · `staff_alert` | `standing.GetAppealsQueue` → A-24 | MVP | `18` §5.3 |
| `staff.appeal_information_added` | staff · `recipient_query:standing.GetAppealCase` (assigned reviewer) | `standing.appeal.information_added` | in-app · `p2_transactional` · `staff_alert` | `standing.GetAppealCase` → A-25 | MVP | `18` §5.3 |
| `staff.chain_verification_failed` | staff · `staff_role:security_admin` | `standing.chain.verification_failed` | in-app + email · `p0_auth_security` · `staff_alert` | `standing.VerifyChainDay` → A-27 | MVP | `18` §5.3, `35` R-050 (26 also opens the integrity incident) |
| `record.letter_signer_task` | any · `event_user:signer_user_id` | `record.letter.signer_assigned` (action needed, resolved by `record.letter.signed`, `.declined`, or a later `.signer_assigned` for the same request) | in-app + email · `p2_transactional` · `action_needed` | `record.ListLetterRequestsForSigner` → E-37 | v1 | `19` Q-19 |
| `record.promotion_update` | practitioner · `subject_practitioner` | `record.promotion.submitted`, `.assigned`, `.withdrawn` | in-app · `p3_nudge` · `account` | `record.GetPromotionApplication` → E-38 | v1 | `19` Q-19 |
| `record.promotion_decided` | practitioner · `subject_practitioner` | `record.promotion.decided` (condition: outcome ≠ `promoted`; a promotion is told by `record.level_changed`) | in-app + email · `p2_transactional` · `account` | `record.GetPromotionApplication` → E-38 | v1 | `19` Q-19 (declines are reviewable, C4) |
| `record.entry_updated` | practitioner · `subject_practitioner` | `record.entry.superseded` | in-app · `p3_nudge` · `account` | `record.GetRecord` → E-35 | v1 | `19` Q-19 |
| `staff.promotion_decision_at_risk` | staff · `staff_role:qa_lead` | `platform.sla_clock.at_risk` (condition `clock_code = 'SLA-PROMOTION'`) | in-app + email · `p2_transactional` · `staff_alert` | `record.ListPromotionQueue` → A-12 | v1 | `19` §5.4 `onPromotionClock` |
| `ledger.first_edition` | any · `topic:ledger_first_edition` (22's `comms.topic_subscriptions`, `35` R-161) | `ledger.quarter.published` (condition `revision_no = 0`) | email · `p4_bulk` · `product_news` | `ledger.GetPublicLedger` → M-20 | v1 | `20` §5.3 |
| `lab.delivery_destination_failed` | lab_member · `tenant_role:lab_engineer` | `delivery.destination.failed` | in-app + email · `p2_transactional` · `lab_delivery` | `delivery.ListDestinations` → L-15 | MVP | `21` §5.3 |
| `lab.delivery_schedule_changed` | lab_member · `tenant_role:lab_project_manager` | `delivery.schedule.revised` (condition: a date moved) | in-app + email · `p2_transactional` · `lab_delivery` | `delivery.GetDeliverySchedule` → L-04 | MVP | `21` §5.3 |
| `lab.datasheet_corrected` | lab_member · `tenant_role:lab_researcher` | `delivery.datasheet.generated` (condition `version_no > 1`) | in-app + email · `p2_transactional` · `lab_delivery` | `delivery.GetDatasheet` → L-16 | MVP | `21` §5.3 |
| `lab.batch_content_deleted` | lab_member · `tenant_role:lab_security_reviewer` | `delivery.batch.content_deleted` | in-app + email · `p3_nudge` · `lab_security` | `delivery.ListDeletionCertificates` → L-20 | MVP | `21` §5.3 (deletion certificate) |
| `lab.batch_auto_accepted` | lab_member · `tenant_role:lab_project_manager` | `delivery.batch.accepted` (condition `decision = 'auto_accepted'`) | in-app + email · `p2_transactional` · `lab_delivery` | `delivery.GetBatch` → L-16 | v1 | `21` (round 2: auto-acceptance happens only when the SOW says so, Q-21.10, and the lab did not act) |
| `staff.batch_rework_requested` | staff · `staff_role:delivery_lead@project` | `delivery.batch.rework_requested` | in-app + email · `p2_transactional` · `staff_alert` | `delivery.GetDeliveryControlRoom` → A-07 | MVP | `21` (round 2) |
| `support.ticket_acknowledged` | any · `requester` | `support.ticket.opened` (condition: `route_key` ≠ `privacy` and `origin_channel` ≠ `system`) | email (+ in-app for account holders) · `p2_transactional` · `support` | `support.GetTicketNotificationFacts` → E-54 | MVP | `24` Q-24-20 (E-53 acknowledgement; a visitor's only email) |
| `staff.lab_p1_page` | staff · `staff_role:delivery_lead@tenant` | `support.ticket.opened` (condition: `audience = lab` and `priority = p1`) | in-app + email (push with S-29) · `p0_auth_security` · `staff_alert`; ignores quiet hours | `support.GetTicketNotificationFacts` → A-31 | MVP | `24` Q-24-20 (lab P1 paging) |
| `staff.lab_p1_security_page` | staff · `staff_role:security_admin` | `support.ticket.opened` (condition: `priority = p1` and `route_key = 'lab_security'`) | in-app + email (push with S-29) · `p0_auth_security` · `staff_alert`; ignores quiet hours | `support.GetTicketNotificationFacts` → A-31 | MVP | `24` Q-24-20 (security contact) |
| `support.ticket_overdue` | any · `requester` | `support.ticket.overdue` | in-app (+ email for visitors) · `p2_transactional` · `support` | `support.GetTicketNotificationFacts` → E-54 | MVP | `24` §4.7 ("Overdue, escalated to [role]") |
| `staff.ticket_overdue` | staff · `recipient_query:support.GetTicketNotificationFacts` (holders of the payload's `escalated_role` in scope) | `support.ticket.overdue` | in-app + email · `p2_transactional` · `staff_alert` | `support.GetTicketNotificationFacts` → A-31 | v1 | `24` Q-24-20 |
| `staff.ticket_assigned` | staff · `event_user:assignee_staff_id` | `support.ticket.assigned` | in-app · `p3_nudge` · `staff_alert` | `support.GetTicketNotificationFacts` → A-31 | v1 | `24` Q-24-20 |
| `staff.ticket_escalated` | staff · `recipient_query:support.GetTicketNotificationFacts` (owning role of `target_module`) | `support.ticket.escalated` | in-app · `p2_transactional` · `staff_alert` | `support.GetTicketNotificationFacts` → A-31 | v1 | `24` Q-24-20 |
| `staff.ticket_at_risk` | staff · `staff_role:support_agent` | `platform.sla_clock.at_risk` (condition `owner_module = 'support'`) | in-app · `p2_transactional` · `staff_alert` | `support.GetSupportQueue` → A-31 | v1 | `24` Q-24-20 |
| `support.privacy_request_received` | any · `requester` | `support.privacy_request.opened` | email + in-app · `p2_transactional` · `account` | `support.GetPrivacyRequest` → E-49 | MVP | `24` Q-24-20 (C15; a visitor's only record of the due date; the companion ticket sends no `support.ticket_acknowledged`) |
| `support.privacy_request_decided` | any · `requester` | `support.privacy_request.decided` | email + in-app (locked) · `p1_rights` · `account` | `support.GetPrivacyRequest` → E-49 | MVP | `24` Q-24-20 (outcome with the complaint route, C15) |
| `support.advocate_assigned` | practitioner · `subject_practitioner` | `support.advocate.assigned` | in-app · `p3_nudge` · `standing` | `support.GetContactOptions` → E-39 | v1 | `24` §4.8 ("your Advocate is …"; also sent after `support.reassign_orphaned_advocates`) |
| `staff.advocate_case_opened` | staff · `event_user:advocate_staff_member_id` | `support.advocate.case_notified` | in-app + email · `p2_transactional` · `staff_alert` | `standing.GetAccountReview` → A-31 | v1 | `24` §4.8 |
| `lab.account_team_changed` | lab_member · `tenant_role:lab_admin` | `support.account_team.changed` | in-app · `p3_nudge` · `lab_project` | `support.GetLabSupport` → L-25 | v1 | `24` Q-24-20 |
| `content.ownership_update` | any · `topic:ownership` | `content.diligence_document.published` (condition `category = 'ownership'`) | email · `p2_transactional` · `product_news` | `content.ListDiligenceDocuments` → M-31 | MVP | `23` Q-CNT-13 (M-31 `Subscribe(ownership)`) |
| `lab.ownership_change` | lab_member · `recipient_query:iam.ListLabMembers` (`lab_admin` of every active tenant) | `content.diligence_document.published` (condition `category = 'ownership'`) | in-app + email · `p2_transactional` · `lab_security` | `content.ListDiligenceDocuments` → L-26 | v1 | `23` §4 ("notification to all org admins", L-26) |
| `content.subprocessors_update` | any · `topic:subprocessors` | `content.legal_document.published` (condition `legal_document_key = 'subprocessors'`) | email · `p2_transactional` · `product_news` | `content.GetLegalDocument` → S-18 | MVP | `23` Q-CNT-13 (S-18 `Subscribe(subprocessors)`) |
| `content.research_update` | any · `topic:research` | `content.document.published` (condition `type = 'research_article'`), `content.benchmark.published` | email · `p4_bulk` · `product_news` | `content.ListBenchmarks` → M-41 | v1 | `23` Q-CNT-13 |
| `content.subscription_confirm` | any · `requester` | `content.subscription.pending` | email · `p2_transactional` · `product_news` | `content.GetSubscriptionContact` → M-41 | MVP | `23` §5.3 (double opt-in, one confirmation email only; the facts carry the confirm and unsubscribe **tokens**, never URLs, and the recipient is a `visitor`, so the link is prefixed with `CommsOrigins.public`) |
| `content.document_request_fulfilled` | any · `requester` | `content.document_request.fulfilled` | email (+ in-app for lab members) · `p2_transactional` · `lab_security` | `content.ListDocumentRequests` → L-26 | v1 | `23` Q-CNT-13 |
| `content.open_door_request` | practitioner · `event_user:practitioner_ids` | `content.open_door.forwarded` | email + in-app · `p3_nudge` · `product_news` | `content.ListPressRequests` (request summary only) → E-47 | v1 | `23` Q-CNT-13 (C21; replies are never tracked) |
| `staff.welfare_request_opened` | staff · `staff_role:welfare_lead` | `ops.welfare_request.opened` (resolved by `ops.welfare_request.acknowledged`) | in-app + email (push with S-29) · `p1_rights` · `staff_alert`; ignores quiet hours; lock-screen private | `ops.GetWelfareOverview` → A-01 (A-23 from v1) | MVP | `25` Q-25-17 (`SLA-WELFARE`, C14) |
| `ops.protective_lock_update` | any · `contact_point:verified` | `ops.protective_lock.reviewed`, `ops.protective_lock.released` | in-app + email · `p0_auth_security` · `security`; lock-screen private | `ops.GetProtectiveLockStatus` → E-50 | MVP | `25` Q-25-17 (pairs with `ops.protective_lock_applied`, `35` R-043) |
| `staff.restriction_approval_needed` | staff · `staff_role:ts_lead` | `ops.case.restriction_proposed` | in-app + email · `p2_transactional` · `staff_alert` | `ops.GetCase` → A-22 | v1 | `25` Q-25-17 |
| `staff.critical_signal` | staff · `staff_role:ts_lead` | `ops.signal.recorded` (condition `severity = 'critical'`) | in-app + email · `p1_rights` · `staff_alert` | `ops.ListSignalsAndCases` → A-21 | v1 | `25` Q-25-17 |
| `ops.protected_status` | practitioner · `subject_practitioner` | `ops.protected.stepped_away`, `ops.protected.cap_reached` | in-app · `p3_nudge` · `engagements`; lock-screen private | `ops.GetExposureAllowance` → E-56 | v1 | `25` Q-25-17 (step-away and cap-reached confirmations) |
| `staff.claimability_changed` | staff · `recipient_query:ops.GetCommitmentDetail` (commitment owner) | `ops.commitment.claimability_changed` | in-app + email · `p2_transactional` · `staff_alert` | `ops.GetCommitmentDetail` → A-27 | v1 | `25` Q-25-17 |

Resolving events added to existing types in the same round: `labs.engagement_notice.acknowledged` resolves `labs.engagement_notice` (per practitioner, `resolve_key = engagement_notice:<id>`); `vetting.application.information_provided` resolves `vetting.information_requested`; `vetting.application.withdrawn` cancels the S-25.2 and S-25.4 schedules; `standing.appeal.withdrawn` resolves `standing.appeal_extension_requested`; `delivery.batch.accepted`, `.rework_requested` and `.superseded` resolve the acceptance item of `lab.delivery_ready` (S-30.1). `staffing.panel.expected_wait_published` is not a trigger: S-26.8 fires on `staffing.panel_membership.expected_wait_slipped` (`35` R-054).

**Reviewed, no notification type (decided in integration round 2).** Each stays page-only or is told by another message; producers keep 22 out of their consumer column:
- `delivery.batch.rework_requested` (lab side) and `delivery.destination.verified`: the lab took the action itself (rework request on L-15/L-16; `ApproveDestination` by a lab admin) and L-15 and L-19 show the result; only the staff side (`staff.batch_rework_requested`) and failures (`lab.delivery_destination_failed`) need a message.
- `delivery.batch.superseded`: the replacement batch's `delivery.batch.delivered` sends S-30.1, whose facts (`delivery.GetBatch`) name the batch it replaces; a second message would duplicate it. `.superseded` only resolves the old batch's acceptance item.
- `delivery.batch.accepted` with `decision = accepted`: the accepting lab member acted on L-15; others in the tenant see it on L-01 and L-19 (auto-acceptance is told, above).
- `iam.contact_point.verified`, `iam.user.created`, `profile.practitioner.created`: the person is on the page that did it; 22 re-reads consents at send time.
- `labs.sow.sent`: the lab signer receives the signature request from the e-signature provider (13's Documenso job); a 22 email would be a second request.
- `pay.pay_line.accrued` (W-06 "Pay credited") and `pay.pay_line.superseded` (E-31 edit confirmation): shown synchronously on W-06 and E-31 (`pay.GetBriefPayStatus`); one notice per brief would flood E-55 and the email budget, and a superseded line after a time correction is told by `work.time_correction_decided`. `pay.tax_form.submitted` is confirmed on E-33 (it only resolves `pay.tax_form_status`).
- `standing.reason_codes.published`: not a notice; A-30 lint reads `standing.ListReasonCodes` when a template version is submitted, and published versions keep their reason-code snapshot.
- `ledger.metric.restated`: M-20 and M-21 show the restatement marker; first-edition subscribers get the next edition.
- `record.letter.requested` and the requester's "With [name]" line on `record.letter.signer_assigned`: the requester initiated the letter on E-37, which shows the signer; the requester is told on `record.letter.signed` / `.declined` (`record.letter_update`).
- `record.promotion.assigned` to the decider: the payload names a `decider_kind`, not a person; the decider works from A-12/E-45, and the clock alert `staff.promotion_decision_at_risk` covers lateness.
- `support.privacy_request.extended`: the requester is told the reason in the same command by a public staff message on the companion ticket (`support.ticket_reply`); `support.ticket.reopened` reaches the assignee through the existing `support.ticket.replied` in-app notice.
- `content.document.published` (help articles, pages), `content.copy_gate.changed`, `content.consent.revoked`: not person-facing notices; templates read `GetCopyGate` at render, and consent withdrawal is confirmed on E-47 / L-21.
- `platform.sla_clock.started`, `.paused`, `.resumed`, `.breach_explained`, `platform.retention.executed`, `platform.file.scanned`: clock and file facts are told by the owning module's own notice (for example 18's information request, 24's ticket acknowledgement); L-20 lists deletion certificates.
- Staff-only stage facts (`ops.welfare_request.referred`, `ops.case.*` stages other than restriction proposals, `vetting.application.information_provided` and `vetting.qualification_attempt.submitted` for A-01): A-01, A-21 and A-22 read them through queries (`35` R-035).

#### comms.templates

One template per notification type and channel (A-30 list). Class: mutable aggregate. Scope: staff-only. Retention: life of system.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `tpl` |
| notification_type_id | uuid | no | FK `notification_types` | |
| channel | text | no | check in (`email`,`in_app`,`sms`,`push`) | |
| shell_key | text | no | check in (`email_paper`,`email_lab_dark`,`in_app_card`,`push_plain`,`sms_plain`,`email_digest`) | The React Email shell in code (S-24 anatomy), versioned by release |
| is_rights_template | boolean | no | default false | Copied from type: true when `commitments && {C2,C3,C4,C5}`; requires `legal_approver` |
| owner_staff_id | uuid | no | FK `iam.staff_members` | |
| current_version_id | uuid | yes | FK `template_versions` (deferrable) | The published version; null until first publish |
| status | text | no | check in (`active`,`retired`) | |
| created_at, created_by, updated_at, updated_by, lock_version | | no | | Audit columns |

Indexes: `uq_templates__notification_type_id_channel`. Rule: a `notification_types` row with `status = active` must have an active email or in-app template with a published version before any producer event of that type is consumed (deploy check `comms.catalogue_complete`).

#### comms.template_versions

The text of a template at one point in time. Class: versioned document (immutable from `in_review`; trigger `template_versions__immutable_after_draft`). Scope: staff-only. Retention: life of system (snapshots and DRs cite them).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `tpv` |
| template_id | uuid | no | FK `templates` | |
| version_no | int | no | UK with template_id | |
| locale | text | no | default `'en'` | BCP 47; `en` only at v1 (D-58) |
| status | text | no | check in (`draft`,`in_review`,`published`,`superseded`,`retired`) | §3.1 |
| subject | text | yes | `char_length <= 120`; required when channel = email | ICU MessageFormat |
| preheader | text | yes | `<= 160` | The one-sentence fact (S-24 item 1) |
| headline | text | yes | `<= 140` | Serif headline: the fact, never a thank-you |
| body_source | text | no | `<= 4000` | ICU + a restricted Markdown subset (paragraphs, lists, bold, links to allowed hosts) |
| facts_spec | jsonb | no | | Ordered rows: `{label_key, variable, format}`; 2–5 rows for email (S-24 item 4) |
| facts_spec_schema_version | int | no | | |
| facts_query | text | no | | Registered query key of the target page, e.g. `staffing.GetEndingNotice` |
| cta_label | text | yes | `<= 40` | Exactly one CTA (email, in-app) |
| cta_route | text | yes | must start with `/` and match a known page route | Rendered as `https://app.pantheonsai.com…` or `labs.` by audience |
| declared_variables | jsonb | no | | Name → type; lint rejects undeclared variables |
| copy_gate_keys | text[] | no | default `'{}'` | 23 gates used; each renders live or pre-live per 25 |
| lint_result | jsonb | no | | Rule ID → pass/warn/error with spans |
| lint_rule_version | int | no | | |
| lint_status | text | no | check in (`errors`,`warnings`,`pass`) | |
| warnings_note | text | yes | `<= 1000` | Required when lint_status = warnings at publish |
| is_ai_drafted | boolean | no | default false | Shown in version history (A-30) |
| content_sha256 | char(64) | yes | set on submit | Hash over all content columns |
| change_note | text | no | `<= 500` | |
| created_by | uuid | no | FK `iam.staff_members` | Author |
| submitted_at | timestamptz | yes | | |
| published_at | timestamptz | yes | | |
| published_by | uuid | yes | FK `iam.staff_members`; `ck published_by <> created_by` | Approver |
| approver_role | text | yes | check in (`comms_editor`,`legal_approver`) | `legal_approver` required when the template is a rights template |
| superseded_at | timestamptz | yes | | |
| created_at, updated_at | timestamptz | no | | No lock_version (versioned document rule) |

Indexes: `uq_template_versions__template_id_version_no`; partial `uq_template_versions__one_published` on (template_id, locale) where status = `published`. Trigger `template_versions__immutable_after_draft` raises when any content column changes and `old.status <> 'draft'`.

#### comms.messages

One rendered message to one recipient on one channel. Class: mutable aggregate for `status` only; content columns immutable from `sending` (trigger `messages__content_immutable`). Scope: recipient-owned; staff with `comms:read`. Retention: metadata 7 years for categories `pay`, `standing`, `engagements` (they evidence notice; D-08), 13 months otherwise; bodies per `comms.message_bodies`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `msg` |
| ref | text | no | UK `uq_messages__ref`; `~ '^MSG-[0-9A-HJKMNP-TV-Z]{6}$'` | Footer reference (S-24 item 9) |
| notification_type_id | uuid | no | FK | |
| template_version_id | uuid | no | FK `template_versions` | Must be `published` at render time |
| channel | text | no | check in (`email`,`in_app`,`sms`,`push`) | |
| priority_class | text | no | same check as type | Copied for budget queries |
| recipient_user_id | uuid | yes | FK `iam.users` | Null only for visitor messages (M-19 double opt-in, M-23 acknowledgements) |
| recipient_kind | text | no | check in (`practitioner`,`lab_member`,`staff`,`visitor`) | |
| recipient_practitioner_id | uuid | yes | | Set for practitioner messages (data export, erasure) |
| recipient_lab_org_id | uuid | yes | | Set for lab messages; tenant for RLS |
| contact_point_id | uuid | yes | | `iam.contact_points` used; address resolved at send time |
| to_address_sha256 | char(64) | yes | | Hash of the address actually used (`pii:indirect`) |
| locale | text | no | | |
| time_zone | text | no | | Recipient IANA zone at render |
| triggering_event_id | uuid | yes | | `platform.outbox_events.id`; null for test, auth and digest messages |
| triggering_event_type | text | yes | | |
| subject_type | text | yes | | Polymorphic target, e.g. `ending_notice` |
| subject_id | uuid | yes | | |
| decision_record_id | uuid | yes | | `standing.decision_records.id` when the message is a DR's practitioner snapshot |
| dedupe_key | text | no | | `<event_id>:<type_key>` by default; nudges use `<type_key>:<subject_id>` |
| target_route | text | yes | | The CTA route, also used by E-55 |
| body_id | uuid | no | FK `message_bodies` | |
| status | text | no | check in (`queued`,`deferred`,`sending`,`sent`,`delivered`,`bounced`,`complained`,`failed`,`suppressed`,`cancelled`,`digested`) | §3.2 |
| status_reason | text | yes | check in (`quiet_hours`,`budget_day`,`budget_month`,`digest`,`provider_retry`,`provider_permanent`,`address_suppressed`,`no_verified_address`,`superseded`,`condition_no_longer_true`,`recipient_closed`,`included_in_digest`) | |
| scheduled_for | timestamptz | yes | | When `deferred` or `queued` with a delay |
| digest_message_id | uuid | yes | FK `messages` | Set when `digested` |
| attempt_count | int | no | default 0 | |
| provider | text | yes | check in (`resend`,`internal`,`sms_provider`,`push_service`) | `internal` for in-app |
| provider_message_id | text | yes | UK partial where not null | Resend email ID |
| sent_at, delivered_at, first_clicked_at | timestamptz | yes | | First-party click only |
| created_at, updated_at, lock_version | | no | | |

Indexes: `uq_messages__recipient_user_id_channel_dedupe_key` (unique; `Notify` idempotency); `ix_messages__status_scheduled_for` (partial, status in (`queued`,`deferred`)); `ix_messages__recipient_user_id_created_at`; `ix_messages__decision_record_id` (partial); `ix_messages__subject_type_subject_id`. PII tags: `to_address_sha256` `pii:indirect`; `recipient_*` `pii:indirect`.

#### comms.message_bodies

Erasable companion holding the rendered text (§8.4 of `00`). Class: erasable companion (insert-only for writers; delete only by `app_retention`). Scope: as the parent message. Retention: 13 months, or the life of the linked DR snapshot for messages with `decision_record_id` (the DR keeps its own copy in `standing.decision_record_texts`; this copy may go after 13 months); erased on account deletion.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| body_sha256 | char(64) | no | UK | Hash of the canonical JSON of the columns below |
| subject | text | yes | | `pii:indirect` (amounts, engagement titles) |
| preheader | text | yes | | |
| text_body | text | no | | Plain-text part, always present (S-24 a11y) |
| html_body | text | yes | | Email only |
| facts | jsonb | no | | Rendered facts rows; `pii:indirect` |
| facts_as_of | timestamptz | no | | "As of" time printed in the email (S-24) |
| rendered_at | timestamptz | no | | |
| recorded_at, recorded_by | | no | | |

Trigger `message_bodies__append_only` (`platform.forbid_mutation()` on UPDATE; DELETE allowed only to `app_retention` by grant).

#### comms.message_deliveries

Provider and first-party delivery events. Class: append-only ledger. Scope: as the parent message. Retention: as the parent message metadata.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| message_id | uuid | no | FK `messages` | |
| event | text | no | check in (`queued`,`sent`,`delivery_delayed`,`delivered`,`bounced`,`complained`,`clicked`,`failed`) | `queued` = accepted by provider; no `opened` (no pixels) |
| bounce_type | text | yes | check in (`hard`,`soft`,`undetermined`) | |
| provider | text | no | | |
| provider_event_id | text | yes | UK partial | Resend/Svix message ID for dedupe |
| webhook_inbox_id | uuid | yes | | `platform.webhook_inbox.id` with the raw payload |
| detail | jsonb | no | default `'{}'` | SMTP code, diagnostic class; never addresses or free text |
| occurred_at | timestamptz | no | | Provider time |
| recorded_at, recorded_by | | no | | |

Trigger `message_deliveries__append_only`. Index `ix_message_deliveries__message_id_occurred_at`.

#### comms.in_app_notifications

The E-55 items. Class: mutable aggregate. Scope: practitioner-private / user-private. Retention: 13 months after `resolved_at` or `read_at`, action-needed items kept while unresolved; erased on account deletion.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `ntf` |
| message_id | uuid | no | FK `messages`, UK | The `in_app` message |
| recipient_user_id | uuid | no | FK `iam.users` | |
| audience_host | text | no | check in (`app`,`labs`,`ops`) | Which shell shows it (one user may hold several actor kinds) |
| in_app_group | text | no | check in (`action_needed`,`pay`,`standing`,`engagements`,`other`) | |
| title | text | no | `<= 140` | States the fact ("Statement ready: 1–14 Oct, $1,240.00"); `pii:indirect` |
| summary | text | yes | `<= 280` | |
| target_route | text | no | | |
| tone | text | no | check in (`standing`,`notice`,`review`,`restricted`,`neutral`) | `restricted` only while a restriction is in force (E-55) |
| resolve_key | text | yes | | e.g. `offer:<offer_id>`; matched by `resolve_on_events` |
| status | text | no | check in (`unread`,`read`,`resolved`,`withdrawn`) | §3.3 |
| withdrawn_reason | text | yes | check in (`target_deleted`,`superseded`,`recipient_role_removed`) | E-55 "no longer available" |
| read_at, resolved_at | timestamptz | yes | | |
| resolved_by_event_id | uuid | yes | | |
| created_at, updated_at, lock_version | | no | | |

Indexes: `ix_in_app_notifications__recipient_user_id_status_created_at`; partial `ix_in_app_notifications__resolve_key` where status in (`unread`,`read`). Realtime: after commit, `comms` broadcasts `{kind: 'notifications_changed'}` on the private channel `user:<user_id>` (signal only; the client re-reads `ListNotifications`).

#### comms.notification_preferences

E-48 channel × category matrix and the S-30 lab per-project subscriptions. Class: mutable aggregate. Scope: owner. Retention: life of account; erased on deletion.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| user_id | uuid | no | FK `iam.users` | |
| category | text | no | same check as `notification_types.category` | |
| channel | text | no | check in (`in_app`,`email`,`sms`,`push`) | WhatsApp is a provider of `sms` (D-52) |
| is_enabled | boolean | no | | |
| digest | text | no | default `'off'`; check in (`off`,`daily`,`weekly`) | Only for digestible types |
| lab_org_id | uuid | yes | | Lab subscriptions |
| project_id | uuid | yes | | Lab per-project subscription (S-30) |
| source | text | no | check in (`default`,`settings`,`unsubscribe_link`,`staff_support`) | |
| created_at, updated_at, lock_version | | no | | |

Indexes: `uq_notification_preferences__user_category_channel_project` on (user_id, category, channel, coalesce(project_id, '00000000-0000-0000-0000-000000000000')). Missing row = the type's default. Domain rule: a write that disables a locked channel for a category containing locked types is rejected (`COMMS.CHANNEL_LOCKED`).

#### comms.quiet_hours

Class: mutable aggregate. Scope: owner. Retention: life of account.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| user_id | uuid | no | FK, UK | |
| is_enabled | boolean | no | default true | Default on (S-29) |
| start_local | time | no | default `'21:00'` | Parameter `comms.quiet_hours_default_start` |
| end_local | time | no | default `'08:00'` | |
| time_zone | text | yes | IANA | Null = `iam.users.time_zone` |
| push_daily_cap | int | no | default from `comms.push_daily_cap` (3) | Non-security pushes per day |
| created_at, updated_at, lock_version | | no | | |

#### comms.suppressions

Addresses we must not send to. Class: mutable aggregate (lifted, never deleted). Scope: staff-only. Retention: 3 years after lift; the hash is kept after account deletion so a re-created account with a complaining address stays suppressed for marketing.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| channel | text | no | check in (`email`,`sms`) | |
| address_sha256 | char(64) | no | | Lower-cased, trimmed address |
| reason | text | no | check in (`hard_bounce`,`complaint`,`manual`,`provider_suppressed`) | |
| scope | text | no | check in (`all_non_rights`,`all`) | `complaint` → `all_non_rights` (rights messages still go in-app; email only after a staff lift) |
| source_message_id | uuid | yes | FK `messages` | |
| lifted_at | timestamptz | yes | | |
| lifted_by | uuid | yes | | |
| lift_reason | text | yes | `<= 300` | |
| created_at, updated_at, lock_version | | no | | |

Index: partial `uq_suppressions__channel_address_active` on (channel, address_sha256) where lifted_at is null.

#### comms.send_budgets

Free-tier send counters (Resend Free: 100/day, 3,000/month, `02` row 9). Class: mutable aggregate (counter rows locked `FOR UPDATE`). Scope: staff-only. Retention: 400 days.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| provider | text | no | check in (`resend`,`sms_provider`) | |
| period | text | no | check in (`day`,`month`) | |
| period_start | date | no | | UTC day or first day of UTC month; the budget counts per email per UTC day, including sign-in emails and inbound support mail **[verify Resend daily-cap semantics in the week-1 spike, `35` R-150, R-157]** |
| limit_count | int | no | `> 0` | From `comms.resend_daily_limit` / `comms.resend_monthly_limit` at row creation |
| reserve_count | int | no | `>= 0` | Headroom kept for `p0`/`p1` (`comms.resend_daily_reserve`, default 30) |
| used_count | int | no | default 0; `used_count <= limit_count` | Check constraint is the last line of defence |
| deferred_count | int | no | default 0 | |
| alert_70_at | timestamptz | yes | | 70% alert fired (`01` §3.6); also raised by `platform.check_quota_usage` (`35` R-150) |
| upgrade_trigger_at | timestamptz | yes | | Any day > 80 sends, month > 2,400, or sign-in emails > 50/day for 3 days (Resend Pro triggers, `02` row 9, `35` R-150) |
| updated_at, lock_version | | no | | |

Index `uq_send_budgets__provider_period_period_start`.

#### comms.scheduled_notifications

Delayed, conditional sends: reminders and nudges (S-25.2 step open > 48 h, S-25.4 waiting update every 14 days, S-26.2 offer reminder, S-27.4 payout setup). The condition is re-checked against the owning module's query at fire time, so a nudge is never sent for a step already done (S-24). Class: ephemeral. Scope: system and staff. Retention: deleted 30 days after firing or cancellation.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `snt` |
| notification_type_id | uuid | no | FK | |
| recipient_user_id | uuid | no | | |
| subject_type, subject_id | text, uuid | no | | |
| condition_query | text | no | | Registered query key returning `{still_relevant: boolean, facts}` |
| due_at | timestamptz | no | | |
| repeat_every_seconds | int | yes | | 14-day waiting update |
| cancel_on_events | text[] | no | | e.g. `{staffing.offer.accepted,staffing.offer.declined,staffing.offer.expired}` |
| status | text | no | check in (`pending`,`fired`,`cancelled`) | §3.6 |
| fired_message_id | uuid | yes | | |
| created_at, updated_at, lock_version | | no | | |

Index `ix_scheduled_notifications__status_due_at` (partial pending); `uq_scheduled_notifications__type_subject` (one pending nudge per type and subject).

#### comms.reply_routes

Address tokens that let a person reply to an email (S-24 human line; E-54 at MVP "email replies carry the ticket thread"), plus one **static inbound route** for new support mail (`35` R-149, ADR-0021): `support@in.pantheonsai.com` (`route_kind = static_inbound`, `target_type = support_inbox`, no sender allow-list, spam score threshold), to which the public `support@pantheonsai.com` Zoho alias forwards **[verify Zoho Mail Free forwarding]**; fallback: MX for `help.pantheonsai.com` points at Resend inbound and the published address is `support@help.pantheonsai.com`. There is no `helpdesk-bridge@` route and no third-party helpdesk. Class: ephemeral (per-message routes); reference data (static routes). Scope: system. Retention: per-message routes until `expires_at` + 30 days; static routes while active.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `rpr` |
| route_kind | text | no | check in (`message_reply`,`static_inbound`) | `35` R-149 |
| token_sha256 | char(64) | yes | UK partial; required when `message_reply` | The token is in the reply-to `r-<token>@in.pantheonsai.com`; only its hash is stored |
| static_address | text | yes | UK partial; required when `static_inbound` | e.g. `support@in.pantheonsai.com` |
| message_id | uuid | yes | FK `messages`; required when `message_reply` | |
| target_module | text | no | check in (`support`) | v1 may add `standing` for "add information" (E-42) |
| target_type | text | no | check in (`ticket`,`support_inbox`) | `support_inbox`: 24 opens a ticket with `OpenTicketFromEmail` |
| target_id | uuid | yes | required when `target_type = ticket` | |
| allowed_sender_sha256 | char(64) | yes | required when `message_reply` | The recipient's address hash; other senders are rejected; null for the static route (any sender) |
| spam_score_threshold | numeric | yes | required when `static_inbound` | Inbound above it is `rejected` with `spam` |
| expires_at | timestamptz | yes | required when `message_reply` | `comms.reply_route_days` (default 30) |
| revoked_at | timestamptz | yes | | |
| created_at | timestamptz | no | | |

#### comms.inbound_messages

Parsed inbound replies. Class: erasable record (insert, then status update once). Scope: system; staff with `support:read`. Retention: 90 days (the ticket keeps the copied text).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `inb` |
| webhook_inbox_id | uuid | no | | Raw payload in `platform.webhook_inbox` |
| reply_route_id | uuid | yes | FK | |
| thread_key | char(64) | yes | | Hash of the root `Message-ID` (static route), so 24 threads replies (`35` R-149) |
| from_address_sha256 | char(64) | no | | 24 matches the sender with `iam.FindUserByContactHash` |
| text_body | text | no | `<= 20000` | Quoted history stripped; `pii:direct` possible |
| attachment_file_ids | uuid[] | no | default `'{}'` | `platform.files`, scanned before linking |
| status | text | no | check in (`routed`,`rejected`) | No state diagram: set once at insert |
| reject_reason | text | yes | check in (`no_route`,`route_expired`,`sender_mismatch`,`spam`,`too_large`) | |
| received_at | timestamptz | no | | |

#### comms.webhook_endpoints

Lab receivers for the outbound webhook catalogue (L-17 webhooks section, S-30). Class: mutable aggregate. Scope: tenant. Retention: life of the lab org + 1 year after revocation.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK; `uq_webhook_endpoints__lab_org_id_id` | `whe` |
| lab_org_id | uuid | no | FK `labs.lab_orgs` | tenant |
| url | text | no | `~ '^https://'`; `<= 2048`; host not private or link-local (checked in domain) | |
| description | text | yes | `<= 200` | |
| event_types | text[] | no | each in the published catalogue (§5.3.1) | e.g. `{delivery.ready,quality.alert}` |
| project_ids | uuid[] | no | default `'{}'` | Empty = all projects the creator may see |
| api_version | text | no | default `'2026-10'` | Payload schema version |
| secret_ciphertext | bytea | no | | Envelope-encrypted signing secret (`00` §14): per-value AES-256-GCM DEK wrapped with AES-KW under the `KEK_SECRETS_V<n>` family, AAD `comms.webhook_endpoints.secret_ciphertext:<id>`; registered in `encryptedFields.ts` (`35` R-077, ADR-0017); column `SELECT` revoked from `authenticated` |
| secret_key_id | text | no | | The KEK id that wraps the DEK, e.g. `kek_secrets_v1` (no cloud KMS, `35` R-077) |
| secret_version | int | no | default 1 | |
| previous_secret_ciphertext | bytea | yes | | Valid until `previous_secret_expires_at` (rotation overlap) |
| previous_secret_expires_at | timestamptz | yes | | `comms.webhook_secret_overlap_hours` (24) |
| status | text | no | check in (`pending_verification`,`active`,`disabled`,`revoked`) | §3.4 |
| verified_at | timestamptz | yes | | |
| failure_streak | int | no | default 0 | Consecutive failed deliveries |
| disabled_reason | text | yes | check in (`failure_streak`,`lab_request`,`gone_410`,`security`) | |
| created_at, created_by, updated_at, updated_by, lock_version | | no | | `created_by` = lab member user |

#### comms.webhook_deliveries

One event to one endpoint. Class: mutable aggregate. Scope: tenant. Retention: 90 days (L-17 recent deliveries).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `whd`; also the `webhook-id` header |
| lab_org_id | uuid | no | composite FK (`lab_org_id`, `endpoint_id`) → `webhook_endpoints` | tenant |
| endpoint_id | uuid | no | | |
| event_id | uuid | no | | Source outbox event |
| event_type | text | no | | Catalogue name, e.g. `delivery.ready` |
| payload | jsonb | no | | Pseudonymous; no signed URLs stored (generated at send) |
| payload_sha256 | char(64) | no | | |
| status | text | no | check in (`pending`,`delivering`,`succeeded`,`retrying`,`failed`,`cancelled`) | §3.5 |
| attempt_count | int | no | default 0 | |
| next_attempt_at | timestamptz | yes | | |
| last_status_code | int | yes | | |
| last_error_class | text | yes | check in (`timeout`,`dns`,`tls`,`connection`,`http_4xx`,`http_5xx`,`http_410`) | |
| succeeded_at | timestamptz | yes | | |
| created_at, updated_at, lock_version | | no | | |

Indexes: `uq_webhook_deliveries__endpoint_id_event_id`; `ix_webhook_deliveries__status_next_attempt_at` (partial).

#### comms.webhook_delivery_attempts

Class: append-only ledger. Scope: tenant. Retention: 90 days.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| lab_org_id | uuid | no | | tenant |
| delivery_id | uuid | no | FK | |
| attempt_no | int | no | UK with delivery_id | |
| requested_at | timestamptz | no | | |
| status_code | int | yes | | |
| duration_ms | int | no | | |
| error_class | text | yes | as above | |
| response_excerpt | text | yes | `<= 200` | First bytes of the response body, for the lab's own debugging only |
| recorded_at, recorded_by | | no | | |

Trigger `webhook_delivery_attempts__append_only`.

#### v1 tables (deferred, shape fixed now)

| Table | Version | Purpose |
|---|---|---|
| `comms.push_subscriptions` | v1 (S-29, D-81) | Web Push endpoint, keys (encrypted), user agent class, created/revoked at |
| `comms.sms_consents` | v1 (S-29, D-52) | Per category informational vs promotional consent, STOP handling, sender ID per country |
| `comms.chat_integrations` | v1 (S-30, D-59) | Slack/Teams app installs per lab org |
| `comms.topic_subscriptions` | v1 (M-20, `35` R-161) | Topic (e.g. `ledger_first_edition`, read by `ledger.first_edition`), visitor address hash or user, double opt-in token hash, confirmed at, unsubscribed at |

## 3. State machines

### 3.1 Template version (`comms.template_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> draft : SaveTemplateDraft / re-run lint
  draft --> in_review : SubmitTemplateVersion [lint has no errors] / freeze content, content_sha256
  in_review --> draft : RequestTemplateChanges / new draft copies content
  in_review --> published : PublishTemplateVersion [approver differs from author, legal_approver for rights template, warnings noted] / supersede previous, emit comms.template.published
  published --> superseded : PublishTemplateVersion of a newer version
  published --> retired : RetireTemplate [type retired]
  superseded --> [*]
  retired --> [*]
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|
| — | draft | `SaveTemplateDraft` (new) | actor holds `templates:write` | Insert version `version_no = max + 1`; lint snapshot; audit `comms.template_version.drafted` |
| draft | draft | `SaveTemplateDraft` | `lock_version` matches | Update content; re-lint |
| draft | in_review | `SubmitTemplateVersion` | `lint_status <> 'errors'`; required variables of the type present; one CTA; links only to allowed hosts | Set `submitted_at`, `content_sha256`; trigger now blocks content edits; in-app notice to approvers (`staff.template_review_requested`) |
| in_review | draft | `RequestTemplateChanges` | actor is an eligible approver | New draft row copying content with `change_note`; the in-review row becomes `superseded` without ever being published |
| in_review | published | `PublishTemplateVersion` | `published_by <> created_by`; if `is_rights_template` then approver holds `legal_approver`; if lint warnings, `warnings_note` present; every `copy_gate_keys` exists in 23 | Previous published row → `superseded`; `templates.current_version_id` set; outbox `comms.template.published`; `RecordAudit` with both actors. Not a Decision Record (no practitioner, money, Standard, rate, Ledger figure or permission changes), but two-person by rule |
| published | superseded | `PublishTemplateVersion` (newer) | — | `superseded_at` set; messages already rendered keep pointing to the old version |
| published | retired | `RetireTemplate` | notification type `retired` or replaced | Producers' events of that type now fail closed to the category fallback template (§10.2) |

### 3.2 Message (`comms.messages.status`)

```mermaid
stateDiagram-v2
  [*] --> queued : Notify / render body, reserve nothing yet
  [*] --> suppressed : Notify [address suppressed or no verified address]
  queued --> deferred : DeliverMessage [quiet hours or budget exhausted for class or digest]
  deferred --> queued : deferral sweep [scheduled_for reached]
  queued --> digested : SendDigest / included in digest message
  deferred --> digested : SendDigest
  queued --> cancelled : condition re-check false or superseded
  deferred --> cancelled : condition re-check false or recipient closed
  queued --> sending : DeliverMessage [budget reserved]
  sending --> sent : provider accepted
  sending --> queued : retryable provider error [attempts below max] / release budget
  sending --> failed : permanent error or attempts exhausted
  sent --> delivered : ApplyProviderStatus delivered
  sent --> bounced : ApplyProviderStatus bounced
  delivered --> complained : ApplyProviderStatus complained
  sent --> complained : ApplyProviderStatus complained
  delivered --> [*]
  bounced --> [*]
  complained --> [*]
  failed --> [*]
  suppressed --> [*]
  cancelled --> [*]
  digested --> [*]
```

In-app messages go straight from `queued` to `delivered` inside `Notify` (provider `internal`); they never consume budget.

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | queued | `Notify` | published template version exists; recipient resolved; channel allowed by type and preference, or locked | Body rendered and hashed; for in-app also `in_app_notifications` row and Realtime signal; reply route if the type accepts replies |
| — | suppressed | `Notify` | active suppression for the address, or no verified contact point | `status_reason`; for rights types the in-app copy is still created and the user sees the E-47 banner "We couldn't reach your email"; outbox `comms.message.bounced` is **not** emitted (no send happened); A-01 tile counts it |
| queued | deferred | `DeliverMessage` | `respects_quiet_hours` and recipient-local time is inside quiet hours → `quiet_hours`; budget refuses the class → `budget_day`/`budget_month`; digest setting → `digest` | `scheduled_for` = quiet-hours end, next UTC day start, or digest time; `send_budgets.deferred_count += 1` |
| deferred | queued | `comms.sweep_deferred` | `scheduled_for <= now()` | — |
| queued/deferred | cancelled | `DeliverMessage` re-check, or event in `cancel_on_events`, or `iam.account_deletion.completed` | nudge condition false; newer message with same `dedupe_key` family; recipient closed | `status_reason` set |
| queued/deferred | digested | `SendDigest` | type `digestible` and user digest ≠ off | `digest_message_id` set |
| queued | sending | `DeliverMessage` | `ReserveSendBudget` succeeded (§4.4) | `attempt_count += 1`; contact address resolved from 10 and its hash stored |
| sending | sent | provider 2xx | — | `provider_message_id`, `sent_at`; `message_deliveries` row `queued`; outbox `comms.message.sent` |
| sending | queued | provider 429/5xx/timeout | `attempt_count < comms.max_send_attempts` (5) | Budget slot released; `scheduled_for` = backoff (1, 5, 15, 60 min) |
| sending | failed | 4xx validation, or attempts exhausted | — | outbox `comms.message.failed`; for `p1_rights` 24 opens a system ticket from that event (`35` R-048) and A-01 lists it through `ListMessagesForSubject` (query, `35` R-035) |
| sent | delivered | `ApplyProviderStatus` (`email.delivered`) | provider event not seen before | `delivered_at`; outbox `comms.message.delivered` |
| sent | bounced | `ApplyProviderStatus` (`email.bounced`) | — | hard bounce → `suppressions` row; outbox `comms.message.bounced`; E-47 banner |
| sent/delivered | complained | `ApplyProviderStatus` (`email.complained`) | — | suppression scope `all_non_rights`; outbox `comms.message.complained` |

`clicked` is recorded as a `message_deliveries` event and `first_clicked_at`; it does not change status.

### 3.3 In-app notification (`comms.in_app_notifications.status`)

```mermaid
stateDiagram-v2
  [*] --> unread : Notify
  unread --> read : MarkNotificationRead or MarkAllNotificationsRead [not action needed for mark all]
  unread --> resolved : resolving event or ResolveActionNotification
  read --> resolved : resolving event or ResolveActionNotification
  unread --> withdrawn : target deleted or superseded
  read --> withdrawn : target deleted or superseded
  resolved --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | unread | `Notify` (in-app channel) | — | Realtime signal; badge count +1 |
| unread | read | `MarkNotificationRead` / `MarkAllNotificationsRead` | owner; `MarkAll` skips `in_app_group = 'action_needed'` (E-55) | `read_at`; an action-needed item stays pinned |
| unread/read | resolved | event in the type's `resolve_on_events` whose subject matches `resolve_key`, or `ResolveActionNotification` by the owner where the type allows manual resolution (e.g. "dismiss payout-setup reminder" after setup elsewhere) | — | `resolved_at`, `resolved_by_event_id`; outbox `comms.notification.resolved` |
| unread/read | withdrawn | `staffing.offer.revised` (old offer item), target deleted, lab membership removed | — | `withdrawn_reason`; E-55 shows "This item is no longer available" with the reason |

### 3.4 Webhook endpoint (`comms.webhook_endpoints.status`)

```mermaid
stateDiagram-v2
  [*] --> pending_verification : RegisterWebhookEndpoint / secret shown once
  pending_verification --> active : VerifyWebhookEndpoint [ping answered 2xx within timeout]
  pending_verification --> revoked : RevokeWebhookEndpoint
  active --> disabled : failure streak reached or 410 Gone or DisableWebhookEndpoint
  disabled --> pending_verification : EnableWebhookEndpoint / re-verify
  active --> revoked : RevokeWebhookEndpoint
  disabled --> revoked : RevokeWebhookEndpoint
  revoked --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | pending_verification | `RegisterWebhookEndpoint` | `webhooks:configure` on the tenant; https; public host; ≤ `comms.webhook_endpoints_per_lab` (10) | Secret generated, encrypted, returned once; audit mirrored to L-19 (`RecordAudit` with tenant) |
| pending_verification | active | `VerifyWebhookEndpoint` | signed `ping` event answered 2xx within 10 s | `verified_at`; outbox `comms.webhook_endpoint.verified` (audit/analytics only) |
| active | disabled | delivery job | `failure_streak >= comms.webhook_disable_after_failures` (default 20 consecutive failures spanning ≥ 24 h), or a 410 response | Pending deliveries → `cancelled`; outbox `comms.webhook_endpoint.disabled`; email + in-app to lab members with `webhooks:configure` (S-30.7 class) |
| active | disabled | `DisableWebhookEndpoint` | lab admin or `security_admin` staff | as above, reason `lab_request` or `security` |
| disabled | pending_verification | `EnableWebhookEndpoint` | lab permission | Re-verification ping |
| any | revoked | `RevokeWebhookEndpoint` | lab permission or `security_admin` | Secret ciphertext overwritten with zero bytes; terminal |

### 3.5 Webhook delivery (`comms.webhook_deliveries.status`)

```mermaid
stateDiagram-v2
  [*] --> pending : DeliverWebhook fan-out
  pending --> delivering : delivery job picks it
  delivering --> succeeded : 2xx
  delivering --> retrying : timeout or 429 or 5xx [attempts below max and age below 24 h]
  retrying --> delivering : next_attempt_at reached
  delivering --> failed : 4xx other than 429 or attempts exhausted
  retrying --> failed : max age reached
  pending --> cancelled : endpoint disabled or revoked
  retrying --> cancelled : endpoint disabled or revoked
  failed --> pending : ReplayWebhookDelivery
  succeeded --> [*]
  cancelled --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | pending | consumer of a catalogue source event | endpoint `active`, subscribed to the type, project in scope | Payload built from the source module's query; unique per (endpoint, event) |
| pending/retrying | delivering | `comms.deliver_webhooks` | endpoint still `active` | `webhook_delivery_attempts` row |
| delivering | succeeded | 2xx | — | `failure_streak = 0`; outbox `comms.webhook.delivered` |
| delivering | retrying | 429, 5xx, timeout | `attempt_count < comms.webhook_max_attempts` (8) | Backoff 30 s, 2 m, 10 m, 30 m, 1 h, 3 h, 6 h, 12 h; `failure_streak += 1` |
| delivering/retrying | failed | other 4xx, or exhausted | — | outbox `comms.webhook.failed`; L-17 shows the row with "Replay" |
| failed | pending | `ReplayWebhookDelivery` | lab `webhooks:configure` | Same `webhook-id` header so the receiver can dedupe |
| pending/retrying | cancelled | endpoint `disabled` or `revoked` | — | — |

### 3.6 Scheduled notification (`comms.scheduled_notifications.status`)

```mermaid
stateDiagram-v2
  [*] --> pending : ScheduleNotification
  pending --> fired : due and condition still true / Notify
  pending --> cancelled : cancel event or condition false
  fired --> pending : repeat_every_seconds set / next due_at
  fired --> [*]
  cancelled --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | pending | `ScheduleNotification` (from a comms subscriber, e.g. on `staffing.offer.sent` schedule S-26.2 at respond-by − 48 h) | one pending per (type, subject) | — |
| pending | fired | `comms.run_scheduled_notifications` | `condition_query` returns `still_relevant = true` | `Notify` with dedupe key `<type>:<subject>:<due_at>` |
| pending | cancelled | event in `cancel_on_events`, or condition false at fire time | — | — |
| fired | pending | same job | `repeat_every_seconds` not null and condition still true | `due_at += repeat` (S-25.4 every 14 days) |

## 4. Key workflows

### 4.1 Domain event to in-app notification and email (`Notify`)

```mermaid
sequenceDiagram
  autonumber
  participant P as Producer module
  participant OB as Outbox and relay
  participant SUB as COM notify_from_catalogue
  participant Q as Owning module query
  participant IAM as IAM queries
  participant DB as comms schema
  participant RT as Supabase Realtime
  participant EQ as Queue email
  P->>OB: event, e.g. pay.statement.published v1
  OB->>SUB: deliver at least once
  SUB->>DB: insert consumer receipt, duplicate means done
  SUB->>DB: find active types whose trigger_events or resolve_on_events contain the event
  SUB->>IAM: resolve recipients by recipient_rule, locale, time zone, verified email
  SUB->>Q: facts query of the target page, e.g. pay.GetStatement
  rect rgb(235,240,250)
  Note over SUB,DB: one transaction as writer_comms
  SUB->>DB: load type, preferences, quiet hours, suppressions
  SUB->>DB: render each channel from the published template version
  SUB->>DB: insert message_bodies, messages in_app delivered and email queued
  SUB->>DB: insert in_app_notifications unread
  SUB->>DB: outbox comms.message.sent for the in-app copy
  end
  SUB->>RT: signal user channel notifications_changed
  SUB->>EQ: enqueue message id
  alt facts query fails or template missing
    SUB-->>OB: throw, retry with backoff, dead letter after max, ops alert
  end
```

Steps:
1. The relay delivers the event to the one generic subscriber `comms.notify_from_catalogue`, which subscribes to the union of `trigger_events` and `resolve_on_events` of all active notification types (`35` R-034, ADR-0022). It looks up the types the event triggers or resolves, and inserts `(consumer = 'comms.notify_from_catalogue', event_id)` into `platform.consumer_receipts` as the first statement of its own transaction, so redelivery is a no-op. Resolving events run `ResolveActionNotification` by `resolve_key`; an optional `condition_query` is checked before sending.
2. Recipient resolution follows the type's `recipient_rule` and reads only queries: `subject_practitioner` → the event's subject practitioner; `tenant_role:<lab_role>` → `iam.ListLabMembers` filtered by role; `staff_role:<staff_role>[@scope]` → staff holding that role (scope from the event); `contact_point:verified` → verified contact points not changed in the last 72 h; `requester` → the requester the type's `facts_query` returns (a visitor's address is read there, never carried in the event); `event_user:<field>` → the IDs in that payload field; `recipient_query:<key>` → the owning module's recipient query; `topic:<key>` → confirmed topic subscribers (integration round 2). The subscriber never selects from `iam` tables.
3. Facts are read from the **target page's query** with the system actor (`app_system`), then projected by the template's `facts_spec`. The email therefore shows exactly the values E-30, E-40 or L-16 will show, with `facts_as_of`.
4. Channel set = `allowed_channels ∩ (enabled preferences ∪ locked_channels)`. Rights types always include in-app and email.
5. `Notify` writes everything in one transaction, then (after commit) sends the Realtime signal and enqueues email IDs. No provider is called inside the transaction (`00` §10).
6. Failure handling: if the facts query or rendering fails, the transaction rolls back and the event is retried; after 8 attempts (`maxAttempts` for this consumer in the subscriber registry, within `platform.consumer_max_attempts` ≤ 10, enforced by `DeliverEvent`, `35` R-134) it is dead-lettered and A-01 shows it. For rights types a dead-lettered notify is a **P1 ops alert**, because C2/C4/C5 promise two channels. The deciding module's DR already holds the practitioner snapshot (§4.2), so a support agent can resend from the snapshot.

### 4.2 Consequential notice with the Decision Record snapshot (ending notice)

The practitioner-visible snapshot on a Decision Record must be "the exact rendered text of the notice/email the practitioner received, with its template version" (A §0.2). The deciding command renders it synchronously through a Comms **query**, stores it on the DR, and Comms later sends that same rendering.

```mermaid
sequenceDiagram
  autonumber
  participant OPS as A-10 Ops staff
  participant STF as STF IssueEndingNotices
  participant COMQ as COM RenderPractitionerNotice query
  participant STD as STD RecordDecision kernel
  participant OB as Outbox
  participant COM as COM Notify
  participant RS as Resend
  OPS->>STF: issue notices, preview sheet checklist passed
  rect rgb(235,240,250)
  Note over STF,OB: one transaction in 14
  STF->>COMQ: render ending_notice for practitioner with facts
  COMQ-->>STF: template_version_id, rendered subject and text, body_sha256
  STF->>STD: RecordDecision with practitioner_snapshot and template version
  STD-->>STF: DR id
  STF->>OB: staffing.placement.ending_notice_issued with decision_record_id
  end
  OB->>COM: event
  COM->>STD: GetDecisionRecord snapshot hash and template version
  COM->>COM: re-render with the pinned template version and same facts
  alt hash equals snapshot
    COM->>COM: insert in-app delivered and email queued
  else hash differs
    COM->>COM: send the stored snapshot text verbatim, flag drift, alert
  end
  COM->>RS: send email via delivery job
  RS-->>COM: accepted, later delivered webhook
```

Steps:
1. `comms.RenderPractitionerNotice` is read-only and in-process, so the deciding module may call it inside its transaction (`03` §2.6 rule 2). It returns `{template_version_id, subject, text_body, html_body, facts, body_sha256}` using the **currently published** version.
2. 18 stores the text through `standing.decision_record_texts` (erasable by hash) and the template version on the DR.
3. When the event arrives, Comms pins the DR's template version (not the latest) and re-renders. If the hash matches, the normal path runs. If it differs (a facts value changed between decision and send, for example an amended wind-down amount), Comms sends the **stored snapshot** text unchanged, because "what did we tell them?" must equal what the DR says; it raises a drift alert so ops can issue an amendment through `AmendEndingNotice` (its own DR and message).
4. The message row carries `decision_record_id`; E-40 shows the DR reference and the email footer shows `MSG-…` and `DR-…`.
5. The notice period is counted from the in-app issuance recorded by 14, never from email delivery. Email delays are visible on A-10 (message status) and the A-01 tile, not silent.

### 4.3 Email delivery job and provider status

```mermaid
sequenceDiagram
  autonumber
  participant EQ as Queue email
  participant JOB as COM DeliverMessage job
  participant DB as comms schema
  participant IAM as IAM GetContactPoint
  participant RS as Resend API
  participant WH as Resend webhook
  participant INB as Platform webhook inbox
  EQ->>JOB: message ids, batch up to 100
  JOB->>DB: lock budget rows, check class allowance
  alt budget refuses class
    JOB->>DB: status deferred, scheduled_for next window
  else allowed
    JOB->>DB: used_count plus n, status sending
    JOB->>IAM: resolve current verified address
    JOB->>RS: POST emails batch, idempotency key per message
    alt 2xx
      RS-->>JOB: provider ids
      JOB->>DB: status sent, outbox comms.message.sent
    else 429 or 5xx or timeout
      JOB->>DB: release budget, status queued with backoff
    else 4xx validation
      JOB->>DB: status failed, outbox comms.message.failed
    end
  end
  WH->>INB: POST signed event, raw body stored
  INB->>JOB: ApplyProviderStatus via webhooks-in queue
  JOB->>DB: insert message_deliveries, update status
  opt bounced or complained
    JOB->>DB: insert suppression, outbox comms.message.bounced or complained
  end
```

Rules:
- Resend calls use the batch endpoint (up to 100 messages per call) and a per-message idempotency key (`msg_…`) so a retried batch never double-sends. The queue consumer runs with concurrency 1 and a token bucket of `comms.resend_requests_per_second` (default 2 **[assumption: Resend's default API rate; verify]**).
- Open and click tracking are switched off on the sending domain; the CTA URL carries `?m=<MSG ref>`, and the app records a first-party `clicked` delivery event when the target page loads with it (S-24 "opened tracked only via first-party click").
- Provider webhooks arrive at `/api/webhooks/resend`, are verified (Svix signature headers) before parsing, stored raw in `platform.webhook_inbox`, and processed by `ApplyProviderStatus` from the `webhooks-in` queue declared by 26 (`00` §14, ADR-0020, `35` R-134). Events are deduplicated on `provider_event_id`.
- A message stuck in `sent` for more than 24 h is reconciled by `comms.reconcile_provider_status` against the Resend API (data kept 30 days on Free).

### 4.4 Free-tier send budget (Resend Free: 100/day, 3,000/month)

```mermaid
flowchart TB
  A["DeliverMessage picks n messages of class c"] --> B["Lock send_budgets day and month rows FOR UPDATE"]
  B --> C{"class c"}
  C -->|"p0 auth and security, p1 rights"| D{"used plus n within limit"}
  C -->|"p2 transactional"| E{"used plus n within limit minus reserve"}
  C -->|"p3 nudge, p4 bulk"| F{"used plus n within limit minus reserve minus nudge headroom"}
  D -->|"yes"| G["Reserve: used_count plus n, send"]
  D -->|"no"| H["Defer to next window, P1 ops alert, in-app copy already delivered"]
  E -->|"yes"| G
  E -->|"no"| I["Defer to next UTC day, warn if respond-by or deadline passes first"]
  F -->|"yes"| G
  F -->|"no"| J["Re-check condition tomorrow or fold into digest"]
  G --> K{"used at 70 percent of day or month"}
  K -->|"yes"| L["Alert once per period: comms.send_budget.threshold_reached"]
  K -->|"no"| M["Done"]
  L --> N{"day over 80 or month over 2400<br/>or sign-in over 50 a day for 3 days"}
  N -->|"yes"| O["Upgrade trigger: Resend Pro, 02 row 9"]
  N -->|"no"| M
```

Numbers are parameters, read with `getParameter(…, now())`: `comms.resend_daily_limit` (100), `comms.resend_monthly_limit` (3000), `comms.resend_daily_reserve` (30, kept for p0/p1), `comms.resend_nudge_headroom` (20), `comms.budget_alert_bps` (7000). The budget counts per email per UTC day **[verify]**, and it counts sign-in emails (recorded from `iam.auth_email.sent`) and inbound support mail as well as our sends (`35` R-150). Upgrade triggers recorded in `02` row 9: any day > 80 sends, a month > 2,400, or sign-in emails > 50/day for 3 days → Resend Pro; `platform.check_quota_usage` also raises the 70% alert. After the Resend Pro upgrade the daily limit parameter is raised to the Pro value and nothing else changes.

**Send-capacity preflight.** Bulk actions that create many rights messages at once (A-10 `IssueEndingNotices` for a whole panel, A-16 `PublishStatements`, S-30 delivery fan-out) call the query `comms.GetSendCapacity({count, priority_class})` before confirmation. The preview sheet shows "This sends 150 emails. Today's remaining free quota is 62: 88 emails will go tomorrow at 00:00 UTC. In-app notices go now." The action is not blocked (the in-app notice is the record and the clock starts at issuance), but the founder sees the upgrade trigger before it bites (`02` §9 R5).

Sign-in codes go through the same budget (§4.7), so a busy day of applications cannot silently stop sign-ins: p0 always has the reserve.

### 4.5 Template authoring, lint and publish (A-30)

```mermaid
sequenceDiagram
  autonumber
  participant ED as Comms editor
  participant A30 as A-30 template manager
  participant COM as COM commands
  participant CNT as CNT GetCopyGate
  participant OTS as OTS GetCommitmentStatus
  participant AP as Approver, Legal for rights templates
  participant OB as Outbox
  ED->>A30: edit draft with variables
  A30->>COM: SaveTemplateDraft
  COM->>COM: lint banned words, placeholders, required facts, one CTA, link hosts, reading level
  COM->>CNT: resolve copy gate keys
  CNT->>OTS: claimability per commitment
  COM-->>A30: lint panel and preview with sample data at mobile and desktop
  ED->>COM: SendTestMessage to own staff address
  ED->>COM: SubmitTemplateVersion
  COM-->>AP: in-app review request
  AP->>COM: PublishTemplateVersion with warnings note if any
  alt approver is author or lacks legal_approver for a rights template
    COM-->>AP: COMMS.APPROVER_INELIGIBLE
  else ok
    COM->>OB: comms.template.published, audit with both actors
  end
```

Lint rules (rule IDs are stable; `lint_rule_version` increments when the list changes). The rules are exported as pure library functions from the `comms` contracts package so `pnpm copy:lint` runs them in CI without a database, alongside 23's copy lint (`35` R-147):

| Rule | Severity | Check |
|---|---|---|
| `LINT-BANNED` | error | Playbook §5.2 and A-30 list: contributor, tasker, labeler, annotator, fellow, elite, "up to $", offboard, deactivate, "decision is final", "no appeal", "final" (in Standing types), transparent, "irregular activity", payout (in practitioner copy), gig, side hustle; counsel list in practitioner copy: hiring, promotion, dismissal, severance, "our team" |
| `LINT-PRETEXT` | error | "quality", "fit", "performance", "calibration drift" without an `{evidence_list}` or `{reason_text}` variable in the same block (A §0.6) |
| `LINT-PLACEHOLDER` | error | Unresolved `[...]`, `{{…}}`, "TBD", "[ten]" style tokens |
| `LINT-REQUIRED-FACTS` | error | The notification type's `required_variables` all present (ending notice, restriction, pay delay; A-30) |
| `LINT-ONE-CTA` | error | Exactly one CTA for email and in-app; route matches a known page |
| `LINT-LINK-HOST` | error | Links only to `pantheonsai.com`, `app.`, `labs.`, `status.` (anti-phishing, S-24, S-29 "no links in SMS except app.") |
| `LINT-REMOTE-IMAGE` | error | No image except the wordmark from our own host (C9/C15, no pixels) |
| `LINT-GATE` | error | A sentence that states a commitment (phrase list maintained with 23) must be inside a copy gate |
| `LINT-RAW-NUMBER` | warning | A digit sequence in body text that is not a variable (numbers come from facts, AP7) |
| `LINT-CLIENT-NAME` | error | `{client_name}` used without the `client_name_releasable` guard (C13) |
| `LINT-LOCK-SCREEN` | error | Push/SMS text for `is_lock_screen_private` types contains any variable other than `{app_link}` |
| `LINT-EMOJI` | error | Emoji in subject or push text (S-24, S-29) |
| `LINT-LENGTH` | warning | Body ≤ 120 words (S-24), push/SMS ≤ 90 chars (S-29) |
| `LINT-READING` | warning | Reading-level score above the target |

### 4.6 Outbound lab webhook

```mermaid
sequenceDiagram
  autonumber
  participant SRC as Source module, e.g. DLV
  participant OB as Outbox
  participant COM as COM webhook fan-out
  participant Q as Source query
  participant WQ as Queue webhooks-out
  participant JOB as COM DeliverWebhook job
  participant LAB as Lab receiver
  SRC->>OB: delivery.batch.delivered with tenant_id
  OB->>COM: event
  COM->>COM: find active endpoints of the tenant subscribed to delivery.ready and in project scope
  COM->>Q: delivery.GetBatch pseudonymous projection
  COM->>COM: insert webhook_deliveries pending, one per endpoint
  COM->>WQ: enqueue delivery ids
  WQ->>JOB: delivery id
  JOB->>JOB: build body, add short-lived signed download URL, sign HMAC-SHA256
  JOB->>LAB: POST with webhook-id, webhook-timestamp, webhook-signature
  alt 2xx within 10 s
    JOB->>JOB: succeeded, outbox comms.webhook.delivered
  else timeout, 429 or 5xx
    JOB->>JOB: retrying with backoff, failure_streak plus 1
  else 410 Gone
    JOB->>JOB: endpoint disabled, deliveries cancelled, notify lab admins
  end
```

Rules:
- Signing follows the Standard Webhooks scheme: `webhook-signature: v1,<base64 HMAC-SHA256(secret, "<id>.<timestamp>.<body>")>`. During a rotation both secrets sign (two signatures in the header) until `previous_secret_expires_at`.
- Payloads are pseudonymous (`00` §4, X10): typed IDs, pseudonyms, counts, checksums, metric values with n and method. Signed download URLs are minted at send time (`platform.IssueSignedUrl`, lifetime `comms.webhook_download_url_minutes`, 15) and never stored.
- Each attempt is an outbound HTTP call from the job worker, never inside a transaction; the job records the attempt afterwards.
- Receivers dedupe on `webhook-id` (the delivery ID), which stays the same across retries and replays.

### 4.7 Sign-in and MFA emails through the Supabase Auth hook

Accepted cross-module design (`35` R-165): the Send Email Hook handler belongs to 10; it renders with 22's published template version (read-only query `comms.RenderAuthEmail`) and sends through 22's `EmailPort` adapter; 22 records the delivery from `iam.auth_email.sent`.

```mermaid
sequenceDiagram
  autonumber
  participant U as Person on S-01
  participant SA as Supabase Auth
  participant HK as IAM 10 Send Email Hook handler
  participant COMQ as COM RenderAuthEmail query and EmailPort
  participant RS as Resend API
  participant OB as Outbox
  participant COM as COM RecordAuthEmailDelivery
  U->>SA: request code or link
  SA->>HK: Send Email Hook with token data, signed
  HK->>HK: verify hook signature
  HK->>COMQ: render with the published auth template version, p0 capacity check
  COMQ-->>HK: subject and body with the token, body hash with the token redacted
  HK->>RS: EmailPort send immediately, not queued
  alt accepted
    RS-->>HK: provider id
    HK->>OB: iam.auth_email.sent with provider id, template version, redacted body hash
    HK-->>SA: 200
    SA-->>U: S-02 check your email
    OB->>COM: event
    COM->>COM: insert p0 message with token redacted, count it in send_budgets
  else quota or provider error
    HK-->>SA: error
    SA-->>U: S-02 shows could not send, try again or use Google sign-in
  end
```

Why: Supabase's built-in SMTP sends 2 emails/hour and its SMTP path to Resend would consume quota invisibly (`02` §2 trap 4). Routing auth emails through the hook gives one template system (S-24 shell), one budget, and a `MSG-…` reference on every sign-in email. The hook must answer within the Auth hook timeout, so this one path calls Resend inline, not via the queue; p0 always has the budget reserve. **The code or link is never stored**: the recorded body replaces it with `[sign-in code]` before hashing, and the event carries only the redacted hash.

### 4.8 Inbound email: replies to a ticket and new support mail

Two kinds of reply route reach 24 (`35` R-149, ADR-0021): per-message tokens `r-<token>@in.pantheonsai.com` thread a reply into an existing ticket; the static route `support@in.pantheonsai.com` (the target of the public `support@pantheonsai.com` Zoho alias **[verify Zoho Mail Free forwarding]**; fallback `support@help.pantheonsai.com` with MX on Resend inbound) opens or threads a ticket by the root `Message-ID`. There is no third-party helpdesk.

```mermaid
sequenceDiagram
  autonumber
  participant R as Requester mail client
  participant RS as Resend inbound in.pantheonsai.com
  participant INB as Platform webhook inbox
  participant COM as COM ReceiveInboundEmail
  participant OB as Outbox
  participant SUP as SUP subscriber
  R->>RS: reply to r-token, or new mail to support@
  RS->>INB: inbound webhook, raw stored
  INB->>COM: process from webhooks-in queue
  COM->>COM: find reply route by token hash or static address, check expiry, sender hash, spam score
  alt per-message route valid
    COM->>COM: strip quoted history, scan attachments, insert inbound_messages routed
    COM->>OB: comms.inbound_reply.received target ticket id
    OB->>SUP: event
    SUP->>COM: GetInboundMessage text and files
    SUP->>SUP: ReplyToTicket as requester, restart SLA clock if staff replied last
  else static support route
    COM->>COM: thread_key from root Message-ID, insert inbound_messages routed
    COM->>OB: comms.inbound_reply.received target support_inbox
    OB->>SUP: event
    SUP->>SUP: OpenTicketFromEmail, sender matched with iam.FindUserByContactHash, clock from received time
  else invalid
    COM->>COM: inbound_messages rejected with reason
    COM->>R: one automatic reply pointing to the in-app thread, at most one per sender per day
  end
```

### 4.9 Preferences, quiet hours and unsubscribe (E-48)

1. E-48 renders `GetNotificationPreferences`: the category × channel matrix with locked cells (and the reason text), the SMS column disabled until 10 reports a verified phone (E-09), quiet hours, digest per category, and the "Looking for new engagements" toggle (a command of 11, `PauseLookingForWork`, issued from this page).
2. Each toggle posts `SetNotificationPreferences` (autosave, Server Action, works without JS as a form submit). The domain rejects disabling a locked cell with `COMMS.CHANNEL_LOCKED`; the UI never offers it.
3. Every non-rights email carries a one-click unsubscribe (`List-Unsubscribe` with `List-Unsubscribe-Post`, RFC 8058) that maps to `Unsubscribe(token)` for that category and channel only, and a link to E-48 with the category highlighted ("Turned off email for Offers"). Rights emails carry no unsubscribe header; their footer explains why and links to E-48 to add channels (S-24 item 9).
4. Quiet hours are evaluated in the recipient's zone at send time, so DST changes need no migration.
5. Lab users manage S-30 subscriptions per project on **L-27** Lab notification settings (route `labs.pantheonsai.com/settings/notifications`; provisional ID confirmed by D-66 via D-85; v1, a section of L-21 until then; `35` R-158, §11 Q-COM-3) with the same command.

## 5. Commands, queries, events

### 5.1 Commands

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `comms.Notify` | system (`comms.notify_from_catalogue` only) | `event`, `notificationTypeKey`, `recipients[]` (from `recipient_rule`), `factsRef` | Type `active`; published template per channel; recipient not closed | Messages, bodies, in-app notifications, reply routes; outbox `comms.message.sent` (in-app); enqueue email | `COMMS.TEMPLATE_MISSING` (dependency), `COMMS.FACTS_UNAVAILABLE` (dependency) | Unique (`recipient_user_id`, `channel`, `dedupe_key`) | S-24–S-30, E-55 |
| `comms.ScheduleNotification` | system | `typeKey`, `recipientUserId`, `subject`, `dueAt`, `conditionQuery`, `cancelOnEvents`, `repeatEverySeconds?` | One pending per type and subject | `scheduled_notifications` pending | — | Unique (type, subject) pending | S-25.2, S-25.4, S-26.2, S-27.4 |
| `comms.DeliverMessage` | system job | `messageIds[]` | Status `queued`; budget reserved | §3.2 transitions; outbox `comms.message.sent` / `comms.message.failed` | `COMMS.BUDGET_EXHAUSTED` (internal → defer), `COMMS.PROVIDER_UNAVAILABLE` (dependency → retry) | Provider idempotency key = message ID | — |
| `comms.RecordAuthEmailDelivery` | system (on `iam.auth_email.sent`; replaces `SendAuthEmail`, the send itself is 10's hook handler, `35` R-165) | `eventId`, `userId?`, `actionType` (`magic_link`,`otp`,`email_change`,`reauthentication`), `templateVersionId`, `providerMessageId`, `redactedBodySha256` | Event from 10 | Message `p0_auth_security` with `status = sent` and the token-redacted body; `send_budgets.used_count += 1` | — | `event_id` receipt | S-01, S-02, S-03, S-04 |
| `comms.ApplyProviderStatus` | system (ACL) | `webhookInboxId`, provider event | Signature verified at ingress | `message_deliveries`; status; suppressions; outbox `comms.message.delivered/bounced/complained` | — | `provider_event_id` unique | S-24 states |
| `comms.ReceiveInboundEmail` | system (ACL) | `webhookInboxId` | Signature verified | `inbound_messages` (per-message route, or static route `support@in.pantheonsai.com` with `thread_key`, `35` R-149); outbox `comms.inbound_reply.received` when routed | — | `webhook_inbox_id` unique | E-54 (MVP email thread), A-31 |
| `comms.SaveTemplateDraft` | `comms_editor`, `content_designer` | `templateId`, content fields, `lockVersion` | Version `draft` | Lint snapshot | `COMMS.NOT_DRAFT` (conflict) | `lock_version` | A-30 |
| `comms.SubmitTemplateVersion` | `comms_editor`, `content_designer` | `templateVersionId` | No lint errors | `in_review`; content hash | `COMMS.LINT_ERRORS` (precondition) | state check | A-30 |
| `comms.RequestTemplateChanges` | eligible approver | `templateVersionId`, `note` | `in_review` | New draft | — | state check | A-30 |
| `comms.PublishTemplateVersion` | `comms_editor` (≠ author); `legal_approver` for rights templates | `templateVersionId`, `warningsNote?` | §3.1 guards | `published`; previous `superseded`; outbox `comms.template.published`; `RecordAudit` | `COMMS.APPROVER_INELIGIBLE` (forbidden), `COMMS.GATE_UNKNOWN` (precondition), `COMMS.WARNINGS_NOTE_REQUIRED` (validation) | state check | A-30 |
| `comms.RetireTemplate` | `comms_editor` + `legal_approver` for rights | `templateId`, `replacementTemplateId?` | Type retired or replacement published | `retired` | `COMMS.TEMPLATE_IN_USE` (precondition) | state check | A-30 |
| `comms.SendTestMessage` | `comms_editor`, `content_designer`, `legal_approver` | `templateVersionId`, `sampleDataSet` | Recipient = the actor's own staff address only | Message with `status_reason = test`, class p4 | `COMMS.TEST_RECIPIENT_NOT_SELF` (forbidden) | per request | A-30 |
| `comms.MarkNotificationRead` | owner | `notificationId` | Owner | `read` | `not_found` | idempotent | E-55 |
| `comms.MarkAllNotificationsRead` | owner | `group?` | — | All `unread` except action-needed → `read` | — | idempotent | E-55 |
| `comms.ResolveActionNotification` | system (resolving events), owner where the type allows | `notificationId` or `resolveKey` | `is_action_needed` | `resolved`; outbox `comms.notification.resolved` | `COMMS.NOT_MANUALLY_RESOLVABLE` (precondition) | idempotent | E-55 |
| `comms.SetNotificationPreferences` | owner (practitioner, lab member, staff); `support_agent` on request (`source = staff_support`, audited) | `changes[] {category, channel, isEnabled, digest?, projectId?}` | Locked cells unchanged; SMS needs verified phone; lab project in scope | Upsert rows | `COMMS.CHANNEL_LOCKED` (precondition), `COMMS.CHANNEL_UNVERIFIED` (precondition) | last write wins per cell with `lock_version` | E-48, lab settings |
| `comms.SetQuietHours` | owner | `isEnabled`, `startLocal`, `endLocal`, `timeZone?` | Valid IANA zone | Upsert | validation | — | E-48 |
| `comms.Unsubscribe` | anonymous with signed token | `token` | Token valid (HMAC over user, category, channel); category not rights | Preference off, `source = unsubscribe_link` | `COMMS.CANNOT_UNSUBSCRIBE_RIGHTS` (precondition) | idempotent | E-48 (deep link) |
| `comms.LiftSuppression` | `support_agent`, `comms_editor` | `suppressionId`, `reason` | Requester confirmed address in E-47 | `lifted_at`; audit | — | state check | A-30 (deliverability tab) |
| `comms.RegisterWebhookEndpoint` | lab member with `webhooks:configure` (`lab_admin`, `lab_engineer`) | `url`, `eventTypes[]`, `projectIds[]` | §3.4 | `pending_verification`; secret returned once; `RecordAudit` (tenant) | `COMMS.URL_NOT_ALLOWED`, `COMMS.ENDPOINT_LIMIT` | idempotency key | L-17 |
| `comms.VerifyWebhookEndpoint` | same | `endpointId` | Ping 2xx | `active` | `COMMS.VERIFY_FAILED` (dependency) | — | L-17 |
| `comms.RotateWebhookSecret` | same | `endpointId` | `active` or `disabled` | New secret returned once; previous valid 24 h; audit | — | idempotency key | L-17 |
| `comms.DisableWebhookEndpoint` / `EnableWebhookEndpoint` / `RevokeWebhookEndpoint` | same; `security_admin` staff (disable, revoke) | `endpointId`, `reason` | §3.4 | Status; audit mirrored to L-19 | — | state check | L-17 |
| `comms.ReplayWebhookDelivery` | lab `webhooks:configure` | `deliveryId` | `failed`; age ≤ 90 days | `pending` | — | state check | L-17 |
| `comms.DeliverWebhook` | system job | `deliveryIds[]` | Endpoint `active` | §3.5 | — | delivery ID | — |
| `comms.SendDigest` | system job | `userId`, `period` | Digest setting on; ≥ 1 digestible item | One `email_digest` message; items `digested` | — | (`user`, `period_start`) | E-48 |

No Comms command is consequential under `00` §12.1: Comms changes no one's access, money, level, record, terms or notice. The consequential decision and its DR belong to the module that decided; Comms carries its notice.

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `comms.ListNotifications` | owner | Items grouped Action needed · Pay · Standing · Engagements · All; badge counts; pinned action items first | `recipient_user_id = app.uid()` and `audience_host` = current host | E-55, bell on every app page |
| `comms.GetNotificationPreferences` | owner | Matrix with locked cells and reasons, verified channels, quiet hours, digest | Owner | E-48, lab settings |
| `comms.GetDeliverabilityStatus` | owner; `support_agent` | Last bounce or complaint per channel, suppression state | Owner; staff `comms:read` | E-47 banner, E-53 context |
| `comms.ListTemplates` | staff `templates:read` | ID, channel, linked page, commitments, version, approver, last sent, lint status | Staff | A-30 |
| `comms.PreviewTemplate` | staff `templates:read` | Rendered email/in-app/push at mobile and desktop with a named sample data set; lint panel | Staff | A-30, every ops preview sheet (A §0.7) |
| `comms.RenderPractitionerNotice` | deciding modules (sync, inside their transaction) | `{template_version_id, subject, text_body, html_body, facts, body_sha256}` | System and the calling command's actor | A-03, A-10, A-14, A-16, A-22, A-25 preview sheets |
| `comms.GetMessageSnapshot` | owner; staff `comms:read`; 18 (DR drawer) | Rendered body, template version, delivery timeline | Owner or staff | E-40, E-41 ("the email we sent"), A §0.3 audit drawer |
| `comms.ListMessagesForSubject` | staff `comms:read` | Messages and statuses for a subject (`ending_notice`, `account_review`, `statement`) | Staff | A-10, A-17, A-22 (delivery state of notices) |
| `comms.GetSendCapacity` | ops pages | Remaining day/month quota per class, deferred count, upgrade-trigger state | Staff | A-10, A-16, A-01 |
| `comms.GetInboundMessage` | 24 Support subscriber | Text, file IDs, `thread_key` and sender hash of a routed inbound message | System | E-54, A-31 |
| `comms.RenderAuthEmail` | 10 Send Email Hook handler (in-process, read-only) | Subject, text and HTML with the token placed, `template_version_id`, token-redacted `body_sha256`, p0 capacity state (`35` R-165) | System | S-01–S-04 |
| `comms.ExportPractitionerData` | 10 export workflow (exporter registry) | `34` §9.4 parts: messages (metadata and bodies still held), in-app notifications, preferences, quiet hours (`35` R-125) | System; practitioner scope | E-49 |
| `comms.ListWebhookEndpoints` | lab `webhooks:read` | Endpoints, status, event types, last delivery | Tenant | L-17 |
| `comms.ListWebhookDeliveries` | lab `webhooks:read` | Recent deliveries with status codes and attempts | Tenant | L-17 |
| `comms.GetWebhookCatalogue` | anyone (public docs) | Event types, versions, payload schemas | Public | L-17 docs link |

### 5.3 Events published

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `comms.message.sent` | 1 | Provider accepted, or in-app created | `message_id`, `channel`, `type_key`, `recipient_user_id`, `subject_type`, `subject_id`, `decision_record_id?` | 18 (notice delivery on the DR), 25 (stops `SLA-LOCK-NOTIFY` for `ops.protective_lock_applied`, `35` R-043), (20) reporting view `rv_rights_notice_delivery`, analytics |
| `comms.message.delivered` | 1 | Provider delivered | `message_id`, `channel`, `type_key`, `delivered_at` | (20) reporting view `rv_rights_notice_delivery`, analytics |
| `comms.message.bounced` | 1 | Hard or soft bounce | `message_id`, `recipient_user_id`, `bounce_type`, `type_key`, `priority_class` | 24 (contact follow-up for rights messages), 10 (`contact_points.is_bouncing`, `35` R-049), 14 (candidate contactability) |
| `comms.message.complained` | 1 | Spam complaint | `message_id`, `recipient_user_id`, `type_key` | 14 (candidate contactability), analytics (24 struck, `35` R-032) |
| `comms.message.failed` | 1 (registered, `35` R-066) | Permanent failure | `message_id`, `priority_class`, `type_key`, `reason`, `subject_type` (null when the message has no subject), `subject_id` (null when the message has no subject) | 24 (system ticket for rights messages, `35` R-048); A-01 reads it through `ListMessagesForSubject` (25 struck, `35` R-035) |
| `comms.notification.resolved` | 1 | Action item resolved | `notification_id`, `resolve_key`, `resolved_by_event_id` | analytics (time to resolve) |
| `comms.template.published` | 1 | Version published | `template_id`, `template_version_id`, `type_key`, `commitments`, `approver_role` | audit/analytics (25 struck: A-27 reads `ListTemplates`, `35` R-032, R-035) |
| `comms.webhook.delivered` | 1 | 2xx | `delivery_id`, `endpoint_id`, `event_type` (tenant) | analytics (L-17 failure rate) |
| `comms.webhook.failed` | 1 | Exhausted | `delivery_id`, `endpoint_id`, `last_status_code` (tenant) | analytics (24 subscribes to `comms.webhook_endpoint.disabled` instead, `35` R-056) |
| `comms.webhook_endpoint.disabled` | 1 (registered, `35` R-066) | Auto or manual disable | `endpoint_id`, `reason` (tenant) | 22 own catalogue (S-30.7 notice to lab admins), 24 (lab ticket, `35` R-056) (26 struck, `35` R-032) |
| `comms.inbound_reply.received` | 1 (registered, `35` R-066) | Routed inbound email | `inbound_message_id`, `target_type` (`ticket`, `support_inbox`), `target_id?`, `thread_key?`, `recipient_user_id?`, `received_at` | 24 (`ReplyToTicket` or `OpenTicketFromEmail`, `35` R-149) |
| `comms.send_budget.threshold_reached` | 1 (registered, `35` R-066) | 70% or upgrade trigger | `provider`, `period`, `period_start`, `used`, `limit`, `kind` (`alert_70`,`upgrade_trigger`,`exhausted`) | 22 own catalogue (`staff.send_budget_threshold` → `data_owner`, `35` R-050); A-01 reads `GetSendCapacity` (25 and 26 struck) |

The Consumers column is informational and regenerated from consumers' subscriber registries (`35` R-032); 20 appears only as "(20) reporting view" (`35` R-033).

#### 5.3.1 Outbound webhook catalogue (published language for labs, L-17)

| Webhook event | Source event | Payload (key fields, pseudonymous) | Version |
|---|---|---|---|
| `delivery.ready` | `delivery.batch.delivered` (`35` R-055; the signed download exists only after `DeliverBatch`) | `batch_id`, `project_id`, `item_count`, `schema_version`, `standard_version`, `files[] {name, sha256, bytes}`, `datasheet_url`, `download_url` (signed, 15 min) | 2026-10 |
| `quality.alert` | `quality.quality_alert.raised` / `quality.quality_alert.recovered` (`35` R-044; 16 adds `.recovered`) | `project_id`, `metric_key`, `value`, `threshold`, `window`, `n`, `method_version`, `state` (`raised`,`recovered`) | 2026-10 |
| `standard.published` | `labs.standard_release.published` and `.effective` | `standard_id`, `version`, `effective_at`, `grace_days`, `phase` (`published`,`effective`) | 2026-10 |
| `issue.updated` | `quality.lab_issue.raised` / `quality.lab_issue.resolved` | `issue_id`, `project_id`, `status`, `resolution_type?` | 2026-10 |
| `ping` | `VerifyWebhookEndpoint` | `endpoint_id`, `sent_at` | 2026-10 |

### 5.4 Events consumed

**Generated view of the catalogue** (`35` R-034, ADR-0022). Comms runs one generic subscriber, `comms.notify_from_catalogue` (`maxAttempts` 8 in the subscriber registry, `35` R-134), subscribed to the union of `trigger_events` and `resolve_on_events` of every active `comms.notification_types` row, plus three non-notification handlers (erasure, auth-email delivery record, webhook fan-out). In code this table is generated from `comms/catalogue.ts` and `subscribers.ts`; the deploy check `comms.catalogue_complete` fails when an event that a producer documents as notifying a person has no type with it in `trigger_events` or `resolve_on_events`. Comms is conformist to producers' schemas; where a producer and this module disagreed on a name, the producer's name is used (`35` R-031, R-044). Recipient rules: `subject_practitioner` (sp), `tenant_role:<role>` (tr), `staff_role:<role>[@scope]` (st), `contact_point:verified` (cp).

| Event | Producer | Handler → notification type | Effect | Failure handling |
|---|---|---|---|---|
| `vetting.application.started` | 12 | `vetting.application_received` (S-25.1, sp) + schedule `vetting.step_needs_action` (S-25.2, +48 h, condition `vetting.GetApplicationStatus` has an open required step) + schedule `vetting.waiting_update` (S-25.4, every 14 days while undecided) | In-app + email | Retry; dead letter alert |
| `vetting.application.information_requested` | 12 | `vetting.information_requested` (action needed, sp) | Pinned until `vetting.application.completed` | Retry |
| `vetting.qualification.invited` | 12 (added to 12's §5.3 by `35` R-066) | `vetting.qualification_ready` (S-25.3, sp) | In-app + email | Retry |
| `vetting.application.decided` | 12 | outcome `decline` → `vetting.decision_declined` (S-25.6, rights-locked: C4/C8, sp); outcomes `admit` and `waitlist` send nothing here and only resolve the S-25.2/S-25.4 schedules (`35` R-036) | Facts from `vetting.GetQualificationResult` / `GetApplicationStatus`; DR snapshot path §4.2 | Rights path alert |
| `staffing.panel_membership.admitted` | 14 | `vetting.decision_admitted` (S-25.5, sp) (`35` R-036: 14 owns the final capacity outcome) | Facts `vetting.GetApplicationStatus`, `staffing.GetPractitionerHome` | Retry |
| `staffing.panel_membership.waitlisted` | 14 | `vetting.decision_waitlisted` (S-25.7, sp) (`35` R-036) | Facts `vetting.GetApplicationStatus`, `staffing.GetPanelOutlook` | Retry |
| `quality.challenge.decided`, `standing.appeal.decided` (subject application) | 16, 18 | `vetting.decision_review_outcome` (S-25.8, sp) | — | Retry |
| `staffing.offer.sent` | 14 | `staffing.offer` (S-26.1, action needed, sp; resolve on accepted/declined/expired) + schedule `staffing.offer_reminder` (S-26.2, respond-by − 48 h, condition: offer open and not opened) | — | Retry |
| `staffing.offer.revised` | 14 | Withdraw previous offer notification; new `staffing.offer` | — | Retry |
| `staffing.offer.accepted` / `declined` / `expired` | 14 | Resolve the offer item; cancel reminder | — | Retry |
| `staffing.placement.ready` | 14 | `staffing.engagement_starts` (S-26.3, sp) | — | Retry |
| `labs.standard_release.published` | 13 | `labs.standards_change_notice` (S-26.4, rights-locked C3) to practitioners placed on affected engagements (`staffing` query) (lab researchers: next row) | Facts `labs.GetStandardDiff` | Rights path alert |
| `labs.standard_release.effective` | 13 | `lab.standards_change` (S-30.5, tr) to the lab's researchers (split from the `.published` row in integration round 3) | Facts `labs.GetStandardDiff` | Retry |
| `labs.standard_release.withdrawn` | 13 | `labs.standards_change_withdrawn` (p1, C3, sp) (`35` R-045) | Facts `labs.GetStandardDiff` | Rights path alert |
| `labs.engagement_notice.issued`, `staffing.placement.rate_raised` | 13, 14 | `labs.engagement_notice` (S-26.5, rights-locked C3, sp) | — | Rights path alert |
| `labs.engagement_notice.withdrawn` | 13 | `labs.engagement_notice_withdrawn` (p1, C3, sp) (`35` R-045) | — | Rights path alert |
| `labs.invoice.overdue` | 13 | `labs.invoice_overdue` (lab, `tenant_role:lab_finance`, category `lab_billing`) (`35` R-045) | — | Retry |
| `staffing.placement.ending_notice_issued`, `.ending_notice_amended` | 14 | `staffing.ending_notice` / `staffing.ending_notice_amended` (S-26.6, rights-locked C2/C4, sp) | §4.2 snapshot path; facts `staffing.GetEndingNotice` | Rights path alert |
| `staffing.placement.ending_notice_withdrawn` | 14 | `staffing.ending_notice_withdrawn` (p1, C2, sp) (`35` R-045) | Facts `staffing.GetEndingNotice` | Rights path alert |
| `staffing.placement.ended` | 14 | `staffing.engagement_ended` (S-26.7, sp) | Facts `pay.GetStatement` (final) | Retry |
| `staffing.panel_membership.expected_wait_slipped` | 14 | `staffing.panel_outlook_changed` (S-26.8, p3 nudge, sp); the slip threshold (D-41) lives in 14 and `comms.wait_slip_notify_days` is deleted (`35` R-054) | p3 nudge | Retry |
| `staffing.waitlist.subscribed` | 14 | `staffing.waitlist_confirm` (M-19 double opt-in; visitor) | — | Retry |
| `pay.statement.published` | 17 | `pay.statement_ready` (S-27.1, sp) | Facts `pay.GetStatement` | Retry |
| `pay.payout.succeeded` | 17 | `pay.paid` (S-27.2, sp) | — | Retry |
| `pay.pay_run.late`, `pay.late_compensation.issued`, `pay.late_pay.detected` | 17 | `pay.pay_delayed` (S-27.3, rights-locked C5, sp; trigger `pay.late_pay.detected` added by `35` R-045) | Facts `pay.GetLateCompensationLog` | Rights path alert |
| `pay.cycle.closed` | 17 | Schedule `pay.payout_setup_needed` (S-27.4) when `pay.GetPaySetup` shows no ready method before the pay date | — | Retry |
| `pay.payout.failed`, `pay.payout.returned` | 17 | `pay.payout_failed` (S-27.5, action needed, sp, resolved on `pay.payout_method.ready`) | — | Retry |
| `pay.payout_method.needs_attention` | 17 | `pay.payout_method_needs_attention` (action needed, sp, resolved by `pay.payout_method.ready`) (`35` R-045) | — | Retry |
| `pay.dispute.opened`, `pay.dispute.acknowledged`, `pay.dispute.information_requested`, `pay.dispute.decided`, `pay.hold.created`, `pay.hold.released` | 17 | `pay.dispute_update` (S-27.6, sp; holds rights-locked C5; `.acknowledged` and `.information_requested` added by `35` R-045) | — | Retry |
| `pay.hold.forfeited` | 17 | `pay.hold_forfeited` (p1, rights-locked C5, sp) (`35` R-045) | Facts `pay.ListDisputesAndHolds` | Rights path alert |
| `pay.tax_document.ready` | 17 (added to 17's §5.3 by `35` R-066; v1) | `pay.tax_document_ready` (S-27.7, sp) | — | Retry |
| `pay.payout_method.changed` | 17 | `security.payout_method_changed` (p0, all channels, sp) | — | Retry |
| `pay.reconciliation.exception_raised` | 17 | `staff.reconciliation_exception` (staff alert, `staff_role:finance_approver`) (`35` R-050) | Mirrored as an A-01 query tile | Retry |
| `standing.account_review.opened` | 18 | `standing.account_review_opened` (S-28.1, rights-locked C4/C5, lock-screen private, sp; `dedupe_key = account_review:<id>`) | §4.2 snapshot path; facts `standing.GetAccountReview` | Rights path alert |
| `standing.restriction.imposed` | 18 | `standing.restriction_imposed` (rights-locked C4, p1, lock-screen private, sp; deduplicated for 1 h with S-28.1 on the same `account_review_id`, `dedupe_key = account_review:<id>`) (`35` R-042) | Facts `standing.GetAccountReview` | Rights path alert |
| `standing.account_review.information_requested` | 18 (added to 18's §5.3 by `35` R-066) | `standing.information_requested` (S-28.2, action needed, sp) | — | Rights path alert |
| `standing.account_review.response_due_soon` | 18 | `standing.response_due_soon` (p1, C4, sp) (`35` R-045) | — | Rights path alert |
| `standing.appeal.submitted` | 18 | `standing.review_request_received` (S-28.3, sp) | — | Retry |
| `standing.appeal.extension_requested` | 18 | `standing.appeal_extension_requested` (action needed, p1, sp; resolved by `standing.appeal.deadline_extended`) (`35` R-045) | — | Rights path alert |
| `standing.appeal.decided`, `standing.account_review.decided` | 18 | `standing.review_outcome` (S-28.4, rights-locked, sp) | Reasoning verbatim from `standing.GetAppealOutcome` | Rights path alert |
| `standing.restriction.lifted`, `standing.status.changed` (to `good_standing`) | 18 | `standing.standing_restored` (S-28.5, sp) | Dedupe within 1 h across both events | Retry |
| `platform.sla_clock.breached` (clock `SLA-APPEAL`) | 26 | `standing.review_late` (S-28.6, sp) | — | Retry |
| `quality.challenge.decided` (review subject) | 16 | `quality.challenge_decided` (S-29 row, sp) | — | Retry |
| `quality.review.rework_requested` | 16 | `quality.rework_requested` (action needed, sp; resolved by `work.brief.resubmitted`) (`35` R-045) | — | Retry |
| `quality.submission.not_accepted` | 16 | `quality.submission_not_accepted` (in-app + email, p2, sp) (`35` R-039) | Facts `quality.GetReviewDetail` | Retry |
| `record.letter.signed`, `record.letter.declined` | 19 | `record.letter_update` (sp) | — | Retry |
| `record.level.changed` | 19 | `record.level_changed` (p2, sp) (`35` R-045) | Facts `record.GetLevelProgress` | Retry |
| `record.entry.finalised` | 19 | `record.entry_finalised` (in-app only, p3, sp) (`35` R-045) | Facts `record.GetRecord` | Retry |
| `record.description.proposed` | 19 | `record.description_approval_needed` (lab, `tenant_role:lab_admin` and `lab_signer` holding `record_descriptions:approve`, action needed; resolved by `record.description.approved`, `.declined`, `.lapsed`; v1 with `35` R-159) (`35` R-045) | Links to L-04 "Record descriptions" | Retry |
| `iam.lab_member.invited` | 10 | `iam.lab_invitation` (email only, p2) | — | Retry |
| `iam.sign_in.new_device` | 10 | `security.new_sign_in` (p0, all verified channels, S-29, cp) (`35` R-044: producer's name) | — | Retry |
| `iam.data_export.ready` | 10 | `iam.data_export_ready` (sp) | Download link points to E-49, never a file link in email | Retry |
| `iam.account_deletion.scheduled` / `.cancelled` | 10 | `iam.account_deletion_update` (sp) | — | Retry |
| `iam.account_deletion.completed` | 10 | `comms.on_account_deleted` (registered eraser, not a notification): `platform.IsUnderLegalHold` first; cancel queued messages, delete preferences, quiet hours, in-app notifications and message bodies; keep message metadata with hashes; keep suppression hashes; then `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, module = 'comms', status in ('erased','scheduled','held'))` | — | Retry; a missing receipt is reported by 10's `iam.confirm_account_erasures` after `iam.erasure_confirmation_alert_hours` (`35` R-123) |
| `iam.auth_email.sent` | 10 | `comms.RecordAuthEmailDelivery` (not a notification): records the p0 message and counts it against the send budget (`35` R-165) | Token never stored | Retry |
| `iam.lab_member.suspended`, `iam.lab_member.role_changed` | 10 | Withdraw notifications the member may no longer see; `lab.security_event` (S-30.7) to lab admins (tr) | — | Retry |
| `delivery.batch.delivered` | 21 | `lab.delivery_ready` (S-30.1, tr) + webhook `delivery.ready` (`35` R-055) | Facts `delivery.GetBatch` | Retry |
| `delivery.batch.ready` | 21 | `staff.batch_ready` (staff alert, `staff_role:delivery_lead@project`) (`35` R-055) | — | Retry |
| `quality.quality_alert.raised` / `quality.quality_alert.recovered` | 16 | `lab.quality_alert` (S-30.2, tr; dedupe per metric per 24 h; "it recovered" follow-up on `.recovered`) + webhook `quality.alert` (`35` R-044) | — | Retry |
| `quality.investigation.finding_recorded` | 16 | `lab.authenticity_summary` (S-30.3, aggregate per project per day, tr) | No practitioner identifiers | Retry |
| `quality.pilot.decided` | 16 | `lab.pilot_results` (S-30.4, tr) | — | Retry |
| `labs.invoice.issued` | 13 | `lab.invoice_ready` (S-30.8, Finance role, tr) | — | Retry |
| `support.ticket.replied` (staff reply) | 24 | `support.ticket_reply` (with reply route) | — | Retry |
| `support.ticket.resolved` | 24 | `support.ticket_resolved` (rating ask, reopen window) | — | Retry |
| `content.legal_document.published` | 23 | `content.legal_change_notice` to the document's audience when `effective_on` is in the future (S-13 "at least 30 days before") | p2, digest not allowed | Retry |
| `content.press_request.submitted`, `content.document_request.submitted` | 23 | Acknowledgement to the requester (visitor or lab) and staff in-app task | — | Retry |
| `ops.welfare_request.acknowledged` | 25 | `ops.welfare_acknowledged` (lock-screen private, sp) | — | Retry |
| `ops.protective_lock.applied` | 25 | `ops.protective_lock_applied` (`p0_auth_security`, `recipient_rule = contact_point:verified`, never to a contact point changed in the last 72 h); its `comms.message.sent` stops 25's `SLA-LOCK-NOTIFY` (`35` R-043) | Lock-screen private | P1 alert on dead letter |
| `ops.enforcement_test.failed` | 25 | `staff.enforcement_test_failed` (staff alert, `staff_role:` the commitment owner) (`35` R-050) | Mirrored as an A-01 query tile | Retry |
| `comms.send_budget.threshold_reached` | 22 | `staff.send_budget_threshold` (staff alert, `staff_role:data_owner`) (`35` R-050) | — | Retry |
| `comms.webhook_endpoint.disabled` | 22 | `lab.webhook_endpoint_disabled` (S-30.7, `tenant_role:lab_admin` and `lab_engineer`) | — | Retry |
| `platform.maintenance_window.changed` | 26 | `platform.maintenance_scheduled` (`recipient_query:work.ListPractitionersWithWorkInWindow`: practitioners holding reservations or due dates inside the window, 15 §5.2, Q-COM-12 resolved in integration round 2; S-08 subscribers are notified by Better Stack) (`35` R-063) | — | Retry |
| `platform.incident.updated` (`affects_tenant_data = true`) | 26 | `platform.tenant_incident_notice` (lab security contacts, `tenant_role:lab_security_reviewer`, category `lab_security`; timing from `C16.lab_breach_notice_hours`, `35` R-131) (`35` R-064) | — | P1 alert on dead letter |
| `iam.mfa_factor.enrolled`, `iam.mfa_factor.removed` | 10 | `security.mfa_changed` (p0, cp; integration round 2) | Locked in-app + email | Retry |
| `iam.unrecognised_sign_in.reported` | 10 | `security.unrecognised_sign_in` (p0, cp; round 2) | Locked in-app + email | Retry |
| `iam.lab_member.joined`, `iam.api_key.created`, `iam.api_key.revoked`, `iam.sso_connection.changed` | 10 | `lab.security_event` (S-30.7, `tenant_role:lab_admin`; round 2) | — | Retry |
| `iam.break_glass.invoked` | 10 | `lab.break_glass_access` (p1, `tenant_role:lab_security_reviewer`; round 2) | Locked in-app + email | Rights path alert |
| `iam.staff_access.granted`, `.revoked`, `.expired`; `iam.access_request.submitted`; `iam.access_review.opened` | 10 | `staff.access_changed` (`event_user:staff_member_id`); `staff.access_request`, `staff.access_review_opened` (`staff_role:security_admin`) (round 2) | A-29 | Retry |
| `profile.cv.parse_failed` | 11 | `profile.cv_parse_failed` (sp, condition: left E-02; round 2) | — | Retry |
| `profile.credential.verified`, `.unverifiable`, `.expired`, `.needs_attention`, `.withdrawn`; `profile.identity_verification.passed`, `.manual_review_requested` | 11 | `profile.verification_update` (sp); `.needs_attention` → `profile.credential_needs_attention` (action needed, resolved by `.verified`, `.withdrawn`) (round 2) | Facts `profile.GetVerificationStatus` | Retry |
| `profile.background_check.required`, `.started`, `.declined`, `.completed`, `.expired` (v1) | 11 | `profile.background_check_update` (sp; `.required` is action needed, resolved by `.started`, `.declined`) (round 2) | E-10 | Retry |
| `vetting.application.checklist_reopened` | 12 | `vetting.checklist_reopened` (action needed, sp; resolved by `vetting.application.completed`, `.withdrawn`) (round 2) | In-app | Retry |
| `vetting.application.completed`, `vetting.application.information_provided`, `vetting.application.withdrawn` | 12 | Resolve only: `.completed` resolves S-25.2 and `vetting.information_requested`; `.information_provided` resolves `vetting.information_requested`; `.withdrawn` cancels the S-25.2/S-25.4 schedules (round 2) | — | Retry |
| `vetting.qualification_attempt.submitted`, `.expired`, `.withdrawn`; `vetting.qualification_result.issued` | 12 | `vetting.qualification_submitted`, `vetting.qualification_ended`, `vetting.qualification_result` (sp; round 2) | Facts `vetting.GetQualificationResult` | Retry |
| `vetting.screening_conversation.booked`, `.completed` (v1) | 12 | `vetting.screening_update` (sp, reminder 24 h before; round 2) | — | Retry |
| `labs.lead.submitted` | 13 | `labs.lead_received` (visitor, `requester`) + `staff.lab_lead_submitted` (`staff_role:delivery_lead`) (round 2) | Facts `labs.GetLead` | Retry |
| `labs.project_scope.submitted`, `labs.project_scope.returned`, `labs.sow.changes_requested`, `labs.sow.sent` | 13 | `staff.scope_submitted`; `lab.scope_returned` (action needed, `tenant_role:lab_project_manager`); `staff.sow_changes_requested`; `.sow.sent` resolves only (round 2) | — | Retry |
| `labs.standard_version.submitted`, `labs.standard_version.approved` | 13 | `staff.standard_approval_needed` (`staff_role:qa_lead@tenant`) and `lab.standard_approval_needed` (`tenant_role:lab_researcher`), each when its side has not approved; `.approved` resolves both and sends `lab.standard_version_approved` (round 2) | Facts `labs.GetStandardVersion` | Retry |
| `labs.training_module.published` | 13 | `labs.training_required` (`recipient_query:staffing.ListActivePlacements`, condition `is_required`; resolved by `work.training.completed`) (round 2) | Action needed | Retry |
| `labs.engagement_notice.acknowledged` | 13 | Resolve only: the practitioner's `labs.engagement_notice` item (round 2) | — | Retry |
| `labs.invoice.paid` | 13 | `lab.invoice_paid` (`tenant_role:lab_finance`); resolves `labs.invoice_overdue` (round 2) | — | Retry |
| `labs.project.paused`, `labs.project.resumed`, `labs.project.pause_deadline_reached`, `labs.project.phase_changed` | 13 | `lab.project_paused` (`tenant_role:lab_admin`); `lab.pause_deadline_reached` + `staff.pause_deadline_reached` (action needed; resolved by `.resumed` or `.phase_changed`) (round 2) | — | Retry |
| `staffing.waitlist.notified` | 14 | `staffing.waitlist_opening` (visitor, `requester`; M-19) (round 2) | Facts `staffing.GetWaitlistContact` | Retry |
| `staffing.offer.withdrawn` | 14 | `staffing.offer_withdrawn` (sp); resolves `staffing.offer`, cancels the reminder (round 2) | — | Retry |
| `staffing.placement.extended`, `staffing.panel_membership.left` | 14 | `staffing.placement_extended`; `staffing.panel_left` (v1) (sp; round 2) | — | Retry |
| `staffing.referral.attributed`, `.qualified`, `.not_eligible` (v1) | 14 | `staffing.referral_update` (`recipient_query:staffing.GetReferrals`; round 2) | — | Retry |
| `work.item_import.completed`, `work.item_import.failed` | 15 | `lab.item_import_result` (v1, `tenant_role:lab_project_manager`; round 2) | Facts `work.GetItemImport` | Retry |
| `work.brief.returned`, `work.brief.voided` | 15 | `work.brief_returned` (v1, in-app, sp; round 2) | — | Retry |
| `work.time_correction.requested`, `work.time_correction.decided` | 15 | `staff.time_correction_review` (`staff_role:delivery_lead@tenant`, resolved by `.decided`); `work.time_correction_decided` (sp, not for `auto_accepted`) (round 2) | — | Retry |
| `work.problem_report.submitted`, `.acknowledged`, `.resolved` | 15 | `work.problem_report_update` (sp, lock-screen private; W-08 acknowledgement) (round 2) | Facts `work.ListProblemReports` | Retry |
| `work.brief.resubmitted`, `work.training.completed` | 15 | Resolve only: `quality.rework_requested` (`35` R-045); `labs.training_required` (round 2) | — | Retry |
| `quality.review.approved`, `quality.review.escalated` | 16 | `quality.review_completed` (sp, in-app, not for `purpose = qualification`); `staff.review_escalated` (`staff_role:qa_lead@project`) (round 2) | — | Retry |
| `quality.challenge.submitted`, `quality.challenge.assigned` | 16 | `quality.challenge_update` (sp; round 2) | Facts `quality.GetChallenge` | Retry |
| `quality.calibration_round.completed`, `quality.gold_item.disputed` | 16 | `quality.calibration_result` (sp); `staff.gold_item_disputed` (`staff_role:qa_lead`) (round 2) | — | Retry |
| `quality.referee.qualified`, `quality.referee.status_changed`, `quality.referee.calibration_flagged`, `quality.lab_issue.raised`, `quality.lab_issue.resolved` (v1) | 16 | `quality.referee_status` (sp); `staff.referee_calibration_flagged`; `quality.lab_issue_raised` (`recipient_query:quality.GetLabIssue`); `lab.lab_issue_resolved` (round 2) | — | Retry |
| `pay.tax_form.status_changed`, `pay.tax_form.submitted` | 17 | `pay.tax_form_status` (action needed, sp; resolved by `.submitted`) (round 2) | — | Retry |
| `pay.pay_rail.changed` | 17 | `pay.pay_rail_changed` (`recipient_query:pay.ListPayeesOnRail`; round 2) | — | Retry |
| `standing.appeal.escalated`, `standing.appeal.information_added`, `standing.appeal.withdrawn` | 18 | `staff.appeal_escalated` (`staff_role:appeals_lead`); `staff.appeal_information_added` (`recipient_query:standing.GetAppealCase`); `.withdrawn` resolves `standing.appeal_extension_requested` (round 2) | — | Retry |
| `standing.chain.verification_failed` | 18 | `staff.chain_verification_failed` (p0, `staff_role:security_admin`; round 2; 26 opens the incident, `35` R-050) | — | P1 alert on dead letter |
| `record.letter.signer_assigned` (v1) | 19 | `record.letter_signer_task` (action needed, `event_user:signer_user_id`; resolved by `record.letter.signed`, `.declined`) (round 2) | — | Retry |
| `record.promotion.submitted`, `.assigned`, `.withdrawn`, `.decided`; `record.entry.superseded` (v1) | 19 | `record.promotion_update` (in-app); `record.promotion_decided` (not for `promoted`); `record.entry_updated` (in-app) (sp; round 2) | Facts `record.GetPromotionApplication`, `record.GetRecord` | Retry |
| `platform.sla_clock.at_risk` (`SLA-PROMOTION`; support clocks) | 26 | `staff.promotion_decision_at_risk` (`staff_role:qa_lead`, v1); `staff.ticket_at_risk` (`staff_role:support_agent`, v1) (round 2) | Condition on `clock_code` / `owner_module` | Retry |
| `ledger.quarter.published` (v1) | 20 | `ledger.first_edition` (`topic:ledger_first_edition`, `p4_bulk`, first publication only; round 2) | Facts `ledger.GetPublicLedger` | Retry |
| `delivery.batch.accepted`, `.rework_requested`, `.superseded` | 21 | Resolve the S-30.1 acceptance item; `decision = auto_accepted` → `lab.batch_auto_accepted` (v1); `.rework_requested` → `staff.batch_rework_requested` (`staff_role:delivery_lead@project`) (round 2; no lab-side notice, §2.2 review list) | — | Retry |
| `delivery.destination.failed`, `delivery.schedule.revised`, `delivery.datasheet.generated` (`version_no > 1`), `delivery.batch.content_deleted` | 21 | `lab.delivery_destination_failed` (`lab_engineer`); `lab.delivery_schedule_changed` (`lab_project_manager`); `lab.datasheet_corrected` (`lab_researcher`); `lab.batch_content_deleted` (`lab_security_reviewer`) (round 2) | — | Retry |
| `support.ticket.opened` | 24 | `support.ticket_acknowledged` (`requester`, not for the privacy route or system tickets); lab `p1` → `staff.lab_p1_page` (`staff_role:delivery_lead@tenant`) and, on `lab_security`, `staff.lab_p1_security_page` (`staff_role:security_admin`) (round 2) | Facts `support.GetTicketNotificationFacts` | P1 alert on dead letter (paging) |
| `support.ticket.overdue`, `support.ticket.assigned`, `support.ticket.escalated` | 24 | `support.ticket_overdue` (`requester`); `staff.ticket_overdue` (v1); `staff.ticket_assigned` (v1); `staff.ticket_escalated` (v1) (round 2) | — | Retry |
| `support.privacy_request.opened`, `support.privacy_request.decided` | 24 | `support.privacy_request_received`; `support.privacy_request_decided` (`p1_rights`, locked) (`requester`; round 2) | Facts `support.GetPrivacyRequest` | Rights path alert |
| `support.advocate.assigned`, `support.advocate.case_notified`, `support.account_team.changed` (v1) | 24 | `support.advocate_assigned` (sp, in-app); `staff.advocate_case_opened` (`event_user:advocate_staff_member_id`); `lab.account_team_changed` (`tenant_role:lab_admin`) (round 2) | — | Retry |
| `content.diligence_document.published` (`category = ownership`), `content.legal_document.published` (`subprocessors`), `content.document.published` (`research_article`), `content.benchmark.published` | 23 | `content.ownership_update` (`topic:ownership`) and `lab.ownership_change` (v1, all lab admins); `content.subprocessors_update` (`topic:subprocessors`); `content.research_update` (v1, `topic:research`) (round 2) | Subscribers from `content.ListTopicSubscribers` | Retry |
| `content.document_request.fulfilled`, `content.open_door.forwarded` (v1) | 23 | `content.document_request_fulfilled` (`requester`); `content.open_door_request` (`event_user:practitioner_ids`, C21) (round 2) | — | Retry |
| `content.subscription.pending` | 23 | `content.subscription_confirm` (`requester`; the one double-opt-in confirmation email, 23 §5.3) | Facts `content.GetSubscriptionContact` — address and confirm token are read at send time, never carried in the event; `stillRelevant: false` on an already-confirmed address cancels the send | Retry |
| `ops.welfare_request.opened` | 25 | `staff.welfare_request_opened` (`p1_rights`, `staff_role:welfare_lead`, ignores quiet hours, lock-screen private; resolved by `ops.welfare_request.acknowledged`) (round 2; C14) | Facts `ops.GetWelfareOverview` | P1 alert on dead letter |
| `ops.protective_lock.reviewed`, `ops.protective_lock.released` | 25 | `ops.protective_lock_update` (p0, cp; round 2) | Lock-screen private | P1 alert on dead letter |
| `ops.case.restriction_proposed`, `ops.signal.recorded` (`critical`), `ops.commitment.claimability_changed`, `ops.protected.stepped_away`, `ops.protected.cap_reached` (v1) | 25 | `staff.restriction_approval_needed` (`staff_role:ts_lead`); `staff.critical_signal` (`staff_role:ts_lead`); `staff.claimability_changed` (commitment owner); `ops.protected_status` (sp, in-app) (round 2) | — | Retry |
| `pay.payout_method.ready`, `standing.appeal.deadline_extended`, `record.description.approved` / `.declined` / `.lapsed` | 17, 18, 19 | Resolve only: `pay.payout_failed` and `pay.payout_method_needs_attention` (on `pay.payout_method.ready`); `standing.appeal_extension_requested` (on `standing.appeal.deadline_extended`); `record.description_approval_needed` (on the three description events). These are `resolve_on_events` of the types above, listed as their own row in integration round 3 so the generated subscriber covers them | — | Retry |
| Every event in §5.3.1's "Source event" column | various | `comms.webhook_fanout` (not a notification): §4.6 | — | Retry |

## 6. Permissions and RLS policies

Permissions introduced (added to the role catalogue in 10): `templates:read`, `templates:write`, `templates:approve`, `templates:approve_rights`, `comms:read` (message metadata, bodies and delivery timelines), `comms:configure` (suppressions, budgets), lab `webhooks:read`, lab `webhooks:configure`.

### 6.1 Role × action matrix

| Action | practitioner | lab_admin | lab_engineer | other lab roles | comms_editor | content_designer | legal_approver | support_agent | security_admin | system |
|---|---|---|---|---|---|---|---|---|---|---|
| `ListNotifications`, `MarkNotificationRead`, `MarkAllNotificationsRead` | own | own | own | own | own | own | own | own | own | — |
| `ResolveActionNotification` | own (where allowed) | own | own | own | — | — | — | — | — | ✓ |
| `Get/SetNotificationPreferences`, `SetQuietHours` | own | own | own | own | own | own | own | scoped (on request, audited) | — | — |
| `Unsubscribe` (token) | own | own | own | own | — | — | — | — | — | — |
| `GetDeliverabilityStatus` | own | own | own | own | ✓ | — | — | ✓ | — | ✓ |
| `ListTemplates`, `PreviewTemplate` | — | — | — | — | ✓ | ✓ | ✓ | ✓ | — | ✓ |
| `SaveTemplateDraft`, `SubmitTemplateVersion` | — | — | — | — | ✓ | ✓ | — | — | — | — |
| `PublishTemplateVersion` (non-rights) | — | — | — | — | 2p | — | 2p | — | — | — |
| `PublishTemplateVersion` (rights C2/C3/C4/C5) | — | — | — | — | — | — | 2p | — | — | — |
| `SendTestMessage` | — | — | — | — | ✓ (self) | ✓ (self) | ✓ (self) | — | — | — |
| `GetMessageSnapshot`, `ListMessagesForSubject` | own | — | — | — | ✓ | — | ✓ | ✓ | — | ✓ |
| `LiftSuppression` | — | — | — | — | ✓ | — | — | ✓ | — | — |
| `GetSendCapacity` | — | — | — | — | ✓ | — | — | — | ✓ | ✓ (any staff page preflight) |
| `Register/Verify/Rotate/Enable/ReplayWebhook…` | — | ✓ | ✓ | — | — | — | — | — | — | — |
| `DisableWebhookEndpoint`, `RevokeWebhookEndpoint` | — | ✓ | ✓ | — | — | — | — | — | ✓ | ✓ (auto-disable) |
| `ListWebhookEndpoints`, `ListWebhookDeliveries` | — | ✓ | ✓ | `lab_security_reviewer` ✓ | — | — | — | scoped | ✓ | ✓ |
| `Notify`, `DeliverMessage`, `DeliverWebhook`, `SendDigest`, `ApplyProviderStatus`, `ReceiveInboundEmail`, `RecordAuthEmailDelivery` | — | — | — | — | — | — | — | — | — | ✓ |

`2p` here means author and publisher must be different people (§3.1). Staff `own` rows are ops-host notifications (`audience_host = 'ops'`).

### 6.2 RLS policies

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| `comms.notification_types` | `notification_types__select__authenticated` | select | authenticated | `true` (catalogue is not sensitive) |
| `comms.notification_types` | `notification_types__write__writer` | insert, update | writer_comms | `true` (sync job only) |
| `comms.templates`, `comms.template_versions` | `<table>__select__staff` | select | authenticated | `(select app.staff_can('templates:read'))` |
| same | `<table>__write__writer` | insert, update | writer_comms | `true`; trigger enforces immutability after draft |
| `comms.messages` | `messages__select__owner` | select | authenticated | `recipient_user_id = (select app.uid())` |
| `comms.messages` | `messages__select__staff` | select | authenticated | `(select app.staff_can('comms:read'))` and (`recipient_lab_org_id is null` or `(select app.staff_can('comms:read', recipient_lab_org_id))`) |
| `comms.messages` | `messages__select__system` | select | app_system | `true` |
| `comms.messages` | `messages__insert__writer`, `messages__update__writer` | insert, update | writer_comms | `true`; trigger `messages__content_immutable` |
| `comms.message_bodies` | `message_bodies__select__owner` | select | authenticated | `exists (select 1 from comms.messages m where m.body_id = id and m.recipient_user_id = (select app.uid()))` |
| `comms.message_bodies` | `message_bodies__select__staff` | select | authenticated | `(select app.staff_can('comms:read'))` |
| `comms.message_bodies` | `message_bodies__insert__writer` | insert | writer_comms | `true` (no update policy) |
| `comms.message_bodies` | `message_bodies__delete__retention` | delete | app_retention | `true` |
| `comms.message_deliveries` | `message_deliveries__select__owner`, `__select__staff`, `__insert__writer` | select / insert | authenticated / writer_comms | as `messages`; append-only trigger |
| `comms.in_app_notifications` | `in_app_notifications__select__owner` | select | authenticated | `recipient_user_id = (select app.uid())` |
| `comms.in_app_notifications` | `in_app_notifications__select__staff` | select | authenticated | `(select app.staff_can('comms:read'))` |
| `comms.in_app_notifications` | `in_app_notifications__write__writer` | insert, update | writer_comms | `true` (read/resolve go through commands, no self-service update policy) |
| `comms.notification_preferences`, `comms.quiet_hours` | `<table>__select__owner` | select | authenticated | `user_id = (select app.uid())` |
| same | `<table>__select__staff` | select | authenticated | `(select app.staff_can('comms:read'))` |
| same | `<table>__write__writer` | insert, update | writer_comms | `true` |
| `comms.suppressions`, `comms.send_budgets`, `comms.scheduled_notifications`, `comms.reply_routes` | `<table>__select__staff` | select | authenticated | `(select app.staff_can('comms:read'))` |
| same | `<table>__select__system`, `<table>__write__writer` | select / insert, update | app_system / writer_comms | `true` |
| `comms.inbound_messages` | `inbound_messages__select__staff` | select | authenticated | `(select app.staff_can('support:read'))` |
| `comms.webhook_endpoints` | `webhook_endpoints__select__tenant` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'webhooks:read'))`; column privileges: `secret_ciphertext`, `previous_secret_ciphertext`, `secret_key_id` revoked from `authenticated` |
| `comms.webhook_endpoints` | `webhook_endpoints__select__staff` | select | authenticated | `(select app.staff_can('webhooks:read', lab_org_id))` |
| `comms.webhook_endpoints` | `webhook_endpoints__write__writer` | insert, update | writer_comms | `true` |
| `comms.webhook_deliveries`, `comms.webhook_delivery_attempts` | `<table>__select__tenant` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'webhooks:read'))` |
| same | `<table>__select__staff`, `__write__writer` | select / insert(, update) | authenticated / writer_comms | `app.staff_can('webhooks:read', lab_org_id)` / `true`; attempts append-only |

Cross-tenant denial tests: a lab member of tenant A cannot read tenant B's endpoints, deliveries or attempts; a lab member never reads `comms.messages` of practitioners.

## 7. Background jobs and schedules

Every cron job below is a `platform.schedules` row declared in `jobs.ts` and dispatched by 26's single cron (ADR-0020); queue names are 26's declarations (`35` R-134).

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `comms.notify_from_catalogue` (the generic subscriber) | Outbox events in §5.4 (union of catalogue `trigger_events` and `resolve_on_events`) via the `domain-events` queue | `(consumer, event_id)` receipt | `Notify` / `ScheduleNotification` / `ResolveActionNotification` | Backoff, dead letter after 8 attempts (`maxAttempts` in the subscriber registry, `35` R-134); rights types → P1 alert |
| `comms.deliver_messages` | `email` queue; plus `* * * * *` sweep of `queued` with `scheduled_for <= now()` | message ID (provider idempotency key) | §4.3 with budget | Provider outage → retries; > 15 min outage → Better Stack alert; status page not affected |
| `comms.sweep_deferred` | `* * * * *` | message ID | `deferred` → `queued` when due | — |
| `comms.run_scheduled_notifications` | `*/5 * * * *` | `(scheduled_id, due_at)` | Re-check condition, fire or cancel | Condition query error → retry next run; 3 errors → cancel + alert |
| `comms.send_digests` | `5 * * * *` (hourly; sends to users whose local 07:30 fell in the last hour) | `(user_id, period_start)` | Build digest messages | Skip and retry next hour |
| `comms.apply_provider_status` | `webhooks-in` queue (Resend events) | `provider_event_id` | `ApplyProviderStatus` | Dead letter → alert |
| `comms.receive_inbound` | `webhooks-in` queue (Resend inbound, reply routes and the static support route) | `webhook_inbox_id` | `ReceiveInboundEmail` | Dead letter → alert |
| `comms.deliver_webhooks` | `webhooks-out` queue (declared by 26, `35` R-134) + retry sweep as a `platform.schedules` row every minute | delivery ID + attempt no | §4.6 | Per-endpoint backoff; auto-disable; never blocks other tenants (one consumer invocation per delivery) |
| `comms.reconcile_provider_status` | `17 * * * *` | message ID | `sent` > 24 h → query Resend | Leaves status; alerts if > 5% unknown |
| `comms.budget_monitor` | `*/15 * * * *` and `1 0 * * *` (create next day row; `1 0 1 * *` month row) | `(provider, period, period_start)` | 70% and upgrade-trigger alerts (`staff.send_budget_threshold`, `35` R-050); daily usage metric read by 26's `platform.check_quota_usage` (`35` R-150) | Alert to `data_owner` through the catalogue + A-01 query tile |
| `comms.rights_delivery_watch` | `*/10 * * * *` | message ID | Rights emails not `sent` after `comms.rights_email_alert_minutes` (60) → P1 alert with message ref | — |
| `comms.lint_drift` | `23 3 * * *` | `(template_version_id, lint_rule_version)` | Re-lint published versions against the current rule version; warnings to A-30 | — |
| `comms.sync_catalogue` | Two-phase release sync (ADR-0032, `35` R-143): validated by `platform.release_preflight` before the traffic switch, applied by `platform.release_sync` after it | catalogue version | Preflight runs `comms.catalogue_complete` (active type without a published template, or a person-notifying event with no type) and can fail the deploy cleanly; the apply step upserts `notification_types`, and a failure there rolls the Worker back | Deploy blocked (preflight) or Worker rolled back (apply) |
| `comms.expire_reply_routes` | `41 2 * * *` | route ID | Mark expired; retention deletes after 30 days | — |
| Retention (26 executor) | Daily (platform) | policy + row | Message bodies after 13 months, inbound after 90 days, deliveries after 90 days, scheduled after 30 days | Receipt in `platform.deletion_receipts` |

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| Resend (email out) | out | `EmailSender.sendBatch(messages)` | From `mail.pantheonsai.com`; subject, HTML, text, reply-to, headers (`List-Unsubscribe`), idempotency key; open/click tracking off | 429/5xx → retry with backoff; outage → queue holds, in-app unaffected, A-01 alert; second adapter (Cloudflare Email Service or Amazon SES) can be added behind the same port by ADR | Free 3,000/month, **100/day** (counted per email per UTC day **[verify]**, including sign-in and inbound support mail), 30-day data; **Pro $20/month** when any day needs > 80 sends, a month > 2,400, or sign-in emails exceed 50/day for 3 days (`02` row 9, R5; `35` R-150) |
| Resend (webhooks: delivery events) | in | `ProviderStatusIngress` at `/api/webhooks/resend` | Svix-signed JSON: sent, delivered, delivery_delayed, bounced, complained | Signature fail → 401, nothing stored beyond the inbox row; replays deduped | Included |
| Resend (inbound) | in | `InboundEmailIngress` at `/api/webhooks/resend-inbound` | Parsed email for `*@in.pantheonsai.com`: per-message reply routes and the static `support@in.pantheonsai.com` route (public `support@pantheonsai.com` is a Zoho alias forwarding to it **[verify Zoho Mail Free forwarding]**; fallback `support@help.pantheonsai.com`); no third-party helpdesk (ADR-0021, `35` R-149) | As above; inbound counts against quota | Same quota |
| Supabase Auth Send Email Hook | in (to 10's handler) | 10's `AuthEmailHook` at `/api/hooks/auth-email` uses 22's `comms.RenderAuthEmail` and `EmailPort`; 22 records the send from `iam.auth_email.sent` (`35` R-165) | User, email, action type, token data | Our error → Supabase shows failure, user retries (S-02/S-03) | Auth Hooks available on Free (`02` row 6) |
| Supabase Realtime | out | `NotificationSignal.publish(userId)` | Signal only (no payload facts) | Missed signal → client re-reads on focus/reconnect | Free: concurrency and message caps **[assumption: 200 concurrent connections, 2 M messages/month; verify]**; Pro at the DB upgrade (`02` row 5) |
| Cloudflare Queues (`domain-events`, `email`, `webhooks-in`, `webhooks-out`, declared by 26 with their DLQs) | both | `EventBus`, `JobScheduler` (ADR-0020, which supersedes ADR-0003; `35` R-134) | Event, message and delivery IDs only | Dead-letter queue → `MarkConsumerDead`, alert | Included in Workers Paid: 1 M ops/month |
| Lab webhook receivers | out | `WebhookSender.post(endpoint, body, signature)` | §5.3.1 catalogue | Retries, auto-disable, replay | — |
| SMS / WhatsApp provider | out | `SmsSender` (v1) | Lock-screen-safe text, links only to `app.` | — | Deferred; pay-per-use vendor chosen by ADR (`02` row 34, D-52) |
| Web Push | out | `PushSender` (v1) | VAPID-signed push | — | Free; PWA (D-81) |
| 10 IAM | in (queries) | `iam.GetActorContext`, contact points, `ListLabMembers`, `CheckPermission` | Recipient, verified addresses, roles | Query failure → retry the consumer | — |
| 23 Content | in (query) | `content.GetCopyGate` | Live / pre-live variant text keys | Unknown gate → publish blocked; render uses pre-live (fail closed, AP11) | — |
| 25 Ops | in (query) | `ops.GetCommitmentStatus` | Claimability per C-ID | Unknown → pre-live | — |
| Producing modules | in (queries) | Target-page queries listed in §5.4 | Facts | Failure → retry; never render without facts | — |
| 18 Standing | out (query consumer) | `comms.RenderPractitionerNotice` called by deciding modules; `standing.GetDecisionRecord` read by Comms | Snapshot text and template version | Drift → send stored snapshot (§4.2) | — |
| 26 Platform | SK | Outbox, receipts, `RecordAudit`, `getParameter`, `IssueSignedUrl`, `webhook_inbox` | — | — | — |

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| E-48 | Settings: notifications | MVP | Primary | `GetNotificationPreferences`, `GetDeliverabilityStatus`; 11 `GetProfile` (looking-for-work state); 10 contact points | `SetNotificationPreferences`, `SetQuietHours`; 11 `PauseLookingForWork` / `ResumeLookingForWork` |
| E-55 | Notifications centre | MVP | Primary | `ListNotifications` | `MarkNotificationRead`, `MarkAllNotificationsRead`, `ResolveActionNotification` |
| A-30 | Notification template manager | MVP | Primary | `ListTemplates`, `PreviewTemplate`, `GetSendCapacity` (deliverability tab), 23 `GetCopyGate` | `SaveTemplateDraft`, `SubmitTemplateVersion`, `RequestTemplateChanges`, `PublishTemplateVersion`, `RetireTemplate`, `SendTestMessage`, `LiftSuppression` |
| S-24 | Email: transactional template system | MVP | Primary (shell and rules) | `PreviewTemplate` | — (system) |
| S-25 | Email set: application | MVP | Primary | Facts: 12 `GetApplicationStatus`, `GetQualificationResult` | `Notify`, `ScheduleNotification` |
| S-26 | Email set: engagement | MVP | Primary | Facts: 14 `GetOffer`, `GetEndingNotice`, `GetOnboarding`; 13 `GetStandardDiff`, `ListEngagementNotices` | `Notify`, `ScheduleNotification` |
| S-27 | Email set: pay | MVP | Primary | Facts: 17 `GetStatement`, `GetPayOverview`, `GetLateCompensationLog`, `ListPayDisputes`, `GetPaySetup` | `Notify`, `ScheduleNotification` |
| S-28 | Email set: Standing | MVP | Primary | Facts: 18 `GetAccountReview`, `GetAppealDraft`, `GetAppealOutcome`, `GetStandingCentre` | `Notify` |
| S-29 | Push / SMS catalogue | v1 | Primary (catalogue live at MVP for in-app and email cells) | `ListNotifications` | `Notify` |
| S-30 | Lab notifications | v1 | Primary | Facts: 21 `GetBatch`; 16 `GetQualityDashboard`, `GetPilot`; 13 `ListInvoices`; 26 `GetAuditLog` | `Notify`, `DeliverWebhook` |
| L-17 | API keys and integrations | v1 | Contributes (webhooks section; keys are 10) | `ListWebhookEndpoints`, `ListWebhookDeliveries`, `GetWebhookCatalogue` | `RegisterWebhookEndpoint`, `VerifyWebhookEndpoint`, `RotateWebhookSecret`, `Disable/Enable/RevokeWebhookEndpoint`, `ReplayWebhookDelivery` |
| E-47 | Settings: profile | MVP | Contributes (bounce banner) | `GetDeliverabilityStatus` | — |
| E-15 and every app, lab and ops shell | Bell and badge | MVP | Contributes | `ListNotifications` (counts) | — |
| S-01, S-02, S-03, S-04 | Sign-in, code sent, link expired, MFA | MVP | Contributes (template version, `EmailPort`, delivery record; 10's hook handler sends, `35` R-165) | `RenderAuthEmail` | `RecordAuthEmailDelivery` (on `iam.auth_email.sent`) |
| A-01 | Ops home | MVP | Contributes (quota tile, failed rights messages) | `GetSendCapacity`, `ListMessagesForSubject` | — |
| A-10, A-16 | Wind-down planner, pay runs | MVP | Contributes (send-capacity preflight, notice delivery state) | `GetSendCapacity`, `ListMessagesForSubject` | — |
| E-40, E-41, E-43 | Ending notice, account review, outcome | MVP | Contributes ("the email we sent you" link) | `GetMessageSnapshot` | — |
| L-27 (provisional, D-85; `35` R-158) | Lab notification settings `labs.…/settings/notifications` (a section of L-21 until v1) | v1 | Primary | `GetNotificationPreferences` | `SetNotificationPreferences` |
| A-31 | Support desk (provisional, D-85) | MVP | Contributes (inbound support mail routed to 24 tickets, `35` R-149, R-158) | `GetInboundMessage` (through 24) | — |

## 10. Invariants and edge cases

### 10.1 Invariants

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| COM-1 | Every outbound message renders from a `published` template version; no ad-hoc text path exists | Domain (`Notify` loads the published version only); FK not null; no command takes free text for a recipient | `comms.no_adhoc_messages` |
| COM-2 | Rights types (C2/C3/C4/C5) always produce an in-app notification and an email message, whatever the preferences | Domain (`locked_channels` union); E-48 write guard; DB check `locked_channels <@ default_channels` | `comms.rights_types_locked_on`, `comms.rights_message_always_in_app` |
| COM-3 | A message linked to a DR is byte-identical to the DR's practitioner snapshot (same template version and body hash), or is the stored snapshot itself | Domain (§4.2); drift alert | `comms.dr_snapshot_equals_sent_message` |
| COM-4 | Each email and in-app message has exactly one CTA to an in-app route on our hosts; links only to allowed hosts | Lint `LINT-ONE-CTA`, `LINT-LINK-HOST` at publish; render-time assertion | `comms.single_cta_allowed_hosts` |
| COM-5 | No tracking pixels; provider open and click tracking disabled | Lint `LINT-REMOTE-IMAGE`; domain configuration checked at deploy (`comms.provider_tracking_disabled`) | `comms.no_tracking_pixels` |
| COM-6 | `Notify` is idempotent per event, type, recipient and channel | Unique index on (`recipient_user_id`, `channel`, `dedupe_key`) + consumer receipt | `comms.notify_idempotent` |
| COM-7 | Sends never exceed the provider's daily or monthly cap; p0/p1 keep their reserve | Budget row lock + check `used_count <= limit_count` | `comms.budget_never_exceeds_limit`, `comms.budget_reserves_rights_headroom` |
| COM-8 | Lab-facing messages and webhook payloads carry no practitioner direct identifiers | Payload builders read pseudonymous projections only; contract test on every lab template and webhook schema (X10) | `comms.lab_payloads_pseudonymous` |
| COM-9 | Webhook signing secrets are shown once and never readable afterwards | Column privileges; no query returns them | `comms.webhook_secret_not_selectable` |
| COM-10 | "Mark all read" never clears an Action-needed item; only resolution unpins it | Domain | `comms.mark_all_skips_action_needed` |
| COM-11 | Message content is immutable from `sending`; template content is immutable from `in_review` | Triggers `messages__content_immutable`, `template_versions__immutable_after_draft` | `comms.message_content_immutable`, `comms.template_version_immutable` |
| COM-12 | A template version cannot be published with lint errors, by its author, or (rights templates) without a Legal approver | Domain + check `published_by <> created_by` | `comms.publish_requires_second_person`, `comms.rights_publish_requires_legal` |
| COM-13 | Push and SMS for lock-screen-private types contain no facts | Lint `LINT-LOCK-SCREEN` + render-time assertion | `comms.push_standing_lock_screen_private` |
| COM-14 | Sign-in codes and links are never persisted | `RenderAuthEmail` returns a token-redacted hash; `RecordAuthEmailDelivery` stores only the redacted body (`35` R-165) | `comms.auth_token_not_stored` |
| COM-15 | No nudge is sent when its condition is no longer true | Condition re-check at fire and at send (`cancelled`) | `comms.nudge_rechecked_before_send` |
| COM-16 | Every published commitment-stating sentence is gated; the pre-live variant renders until 25 says live | Lint `LINT-GATE`; render via 23/25 | `comms.gated_copy_renders_prelive` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Resend daily cap reached during a 150-person wind-down | In-app notices issued at once (notice clock starts at issuance); emails beyond the budget deferred to 00:00 UTC; A-10 preflight warned; P1 alert; upgrade trigger recorded | `02` R5, S-26.6, C2 |
| Email to a hard-bounced address for an account review | Message `suppressed`; in-app item created; E-47 banner; `comms.message.bounced` not emitted but A-01 counts "rights messages without email"; Support gets a follow-up task to reach the person (E-53 route) | S-24 states, C4 |
| Recipient changes email between queue and send | Delivery job resolves the current verified address and stores its hash | S-24 |
| Template retired while messages are queued | Queued messages keep their rendered body and are sent; new events of a retired type fall back to the category's generic published template ("You have a notice about [category]. Open to read.") and raise an alert | AP11 |
| Event arrives for which no template is published | Fail closed: retry, then dead letter + alert; for rights types the generic fallback template above is used so the in-app copy still exists | AP11, C4 |
| Offer revised before the practitioner opened it | Old notification `withdrawn` ("superseded"); new action item; reminder rescheduled | E-55, S-26.2 |
| Practitioner is also staff (D-17) | Notifications carry `audience_host`; the app bell shows only `app` items, the ops bell only `ops` items | `00` §5.1 |
| Quiet hours across a DST change | Evaluated at send time in the recipient's IANA zone | S-29 |
| Account deleted with messages queued | Queued and deferred messages cancelled; bodies, preferences and notifications erased; message metadata and suppression hashes kept | E-51, D-08 |
| Lab member loses project access | Notifications for that project withdrawn; future S-30 messages skip them | L-21 |
| Webhook receiver slow (> 10 s) | Treated as timeout → retry; receivers advised to acknowledge fast and process asynchronously | L-17 |
| Duplicate provider webhook | Deduped by `provider_event_id` | — |
| Standing email detail level | Email facts box shows the reason **category**; full reasons only in-app, with an opt-in per-user setting for full text by email once Legal decides | D-10, S-24 open question |
| Locale other than `en` requested | v1 renders `en`; no locale ships until C2/C4/C5 templates are human-translated | D-58 |
| Inbound reply from a different address than the recipient | Rejected (`sender_mismatch`), one automatic reply pointing to the in-app thread | E-54 |
| New mail to `support@pantheonsai.com` from an unknown sender | Static route accepts any sender under the spam threshold; 24 opens a ticket, matching the sender with `iam.FindUserByContactHash` (a user only for exactly one verified contact point); the clock starts at the received time | A-31, `35` R-149 |

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-COM-1 | How much reason detail do Standing and ending-notice emails carry? | D-10, S-24, S-26.6, S-28, C4 | Default adopted per `35` R-166 (D-10). Reason category in email, full reasons in-app; per-user opt-in to full text by email after Legal review. `facts_spec` already supports both | Yes (Legal) |
| Q-COM-2 | Events this module consumes that `03` does not list: `vetting.qualification.invited`, `standing.account_review.information_requested`, `pay.tax_document.ready`, `iam.session.new_device`, `quality.alert.raised` / `quality.alert.recovered`; and events this module publishes that `03` does not list: `comms.message.failed`, `comms.inbound_reply.received`, `comms.webhook_endpoint.disabled`, `comms.send_budget.threshold_reached` | `03` §3.13, S-25.3, S-28.2, S-27.7, S-29, S-30.2 | **Resolved by `35` R-066, R-044, R-045** (producers add `vetting.qualification.invited`, `standing.account_review.information_requested`, `pay.tax_document.ready`; 22 uses the producers' names `iam.sign_in.new_device` and `quality.quality_alert.raised`/`.recovered`; 22's four events enter the `31` §3 registry). Add them to `03` §3 and to the owning module docs; until then the matching notification types stay inactive (deploy check fails if a type's event is missing) | Yes for `standing.account_review.information_requested` (S-28.2 is MVP); others v1 |
| Q-COM-3 | The lab notification settings page (`labs.…/settings/notifications`, S-30) has no blueprint ID | S-30, D-66 | **Resolved by `35` R-158** (provisional **L-27**, confirmed through D-85). Assign an L-ID alongside the D-66 candidates; until then it is a section of L-21 | No (v1) |
| Q-COM-4 | Does Resend count its 100/day per UTC day or rolling 24 h? Does the batch endpoint count per email? | `02` row 9 | **Resolved by `35` R-150, R-157** (budget counts per email per UTC day, including sign-in and inbound mail; verified in the week-1 spike checklist in ADR-0001). Assume UTC day and per email; verify in the week-1 spike and set `period_start` semantics accordingly | No |
| Q-COM-5 | Second email adapter for resilience (Cloudflare Email Service or Amazon SES via AWS Activate credits)? | `02` §8, §10.3 | Not at MVP; add by ADR when Resend Pro is bought or after the first > 1 h outage | No |
| Q-COM-6 | WhatsApp and SMS at MVP? | D-52, S-29, E-48 | v1; E-48 shows the SMS/WhatsApp columns disabled with "Verify phone" (E-09) until then | No |
| Q-COM-7 | Native push vs PWA push | D-81, S-29 | PWA web push in v1 behind `comms.push`; native in v2 | No |
| Q-COM-8 | Client-set quality-alert thresholds and their timing against our QA response | D-82, S-30.2 | v1; alerts go to clients simultaneously with our QA response (D-82 recommendation) | No |
| Q-COM-9 | Pay-email digest for small payments | D-69, S-27 open question | `pay.paid` is `digestible`; `pay_delayed` and `payout_failed` never are | No |
| Q-COM-10 | Should staff-to-staff ops alerts (A-01, review requests) go through Comms or the platform alerting path? | A-01, `26` | **Resolved by `35` R-034** (staff alerts are ordinary catalogue types with `audience = staff` and key prefix `staff.`; the proposed `comms.staff_alert` subscriber is not built). In-app ops notifications go through Comms (`audience_host = ops`); infrastructure alerts (dead letters, quota) go to Better Stack/Sentry from 26 and are mirrored in A-01 | No |
| Q-COM-11 | Templates are React Email code (02 row 9) but A-30 edits them in the console | A-30, `02` row 9 | **Resolved by `35` R-165.** Split: the shell (S-24 anatomy, dark-mode, a11y) is React Email code versioned by release; per-type content (subject, headline, facts spec, body, CTA) is a `template_versions` row edited in A-30. Recorded here; ADR if contested | No |
| Q-COM-12 | `platform.maintenance_scheduled` (`35` R-063) must reach practitioners holding reservations inside the window, but 15 publishes no query that lists them | `35` R-063, R-047, D-58 | **Resolved in integration round 2:** 15 adds the read-only query `work.ListPractitionersWithWorkInWindow(startsAt, endsAt)` (§5.2 of 15); the type's `recipient_rule` is `recipient_query:work.ListPractitionersWithWorkInWindow`, so it is active at MVP; S-08 (Better Stack) still carries the public notice | No |
| Q-COM-13 | Applying `35` R-032 left person-facing notices with no catalogue type (`13` Q-24, `14` Q-25, `15` Q-C8, `19` Q-19, `23` Q-CNT-13, `24` Q-24-20, `25` Q-25-17; producers' columns in 10, 11, 12, 16, 17, 18, 20, 21 still naming 22) | `35` R-032, R-034, C1–C5, C14, C15, C21 | **Resolved in integration round 2:** §2.2 "Catalogue additions, integration round 2" adds the types (with tier) and the resolving events, and lists the notices deliberately left page-only with the reason; `recipient_rule` gains `requester`, `event_user:<field>`, `recipient_query:<key>` and `topic:<key>`; `31` §3 and the producers' §5.3 columns list 22 again for every trigger | Yes for the MVP rows (E-53 visitor acknowledgement, lab P1 paging, Welfare-lead alert, M-19 opening email, W-08 acknowledgement) |
