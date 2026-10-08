# 24 · Support

*Module 24 · Code SUP · Schema `support` · Owner: Support (founder at MVP, acting as `support_agent`; a named Practitioner Advocate per D-49; Data owner and Legal for privacy requests) · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 23 Content & Benchmarks (**OHS**: `SearchHelpArticles`, `GetHelpArticle`, `ListDocuments`; article bodies and account-panel kinds) · 22 Communications (**PL**: `comms.inbound_reply.received`, `comms.message.bounced`, `comms.message.failed`, `comms.webhook.failed`; **OHS**: `GetInboundMessage`, `GetDeliverabilityStatus`) · 10 Identity & Access (**OHS**: actor, staff grants, `ListEligibleStaff`, `GetDeliveryAddress`; **PL**: `iam.data_export.ready`, `iam.account_deletion.completed`, `iam.lab_member.suspended`) · 18 Standing (**PL**: `standing.account_review.opened`; OHS `GetStandingCentre` summary for chips) · 17 Pay (**OHS**: `GetPayOverview`, `ListPayDisputes` for chips and pay-route guidance) · 20 Open Ledger (**OHS**: `GetLedgerFigure` for the support SLA figure) · 25 Ops (**OHS**: `GetCommitmentStatus` for gated copy; **PL**: `ops.signal.recorded`, `ops.welfare_request.opened` to close escalation loops) · 26 Platform (**SK**: SLA clocks, outbox, audit, files, config parameters, feature flags, idempotency, incidents, reference codes) · Help Scout, Anthropic API, Cloudflare Turnstile (**ACL**) |
| Depended on by (downstream) | 18 Standing (**OHS**: `support.is_advocate_for`, `GetContactOptions` advocate card) · 22 Communications (**CF** to `support.*` events; facts query `GetTicketNotificationFacts`) · 20 Open Ledger (**PL**: reporting view `support.rv_ticket_first_reply` → LG-SUPPORT-SLA) · 25 Ops (**PL**: support clocks feed the A-01 queue projection) · 13 Labs (**OHS**: `ListTicketsLinkedTo` for E-25 "disputed" notices) · 14 Staffing (**PL**: `support.ticket.opened` with an `offer` link for E-17 "Ask a question") · 16 Quality (**PL**: lab tickets in category `quality` are the MVP intake for lab issues, 16 §4.11) · 10 IAM (`ResetMfaForUser` cites a `TK-` ref) · 23 Content (S-14, S-19, S-21 forms post to `OpenPublicTicket` / `OpenPrivacyRequest`) |
| Commitments enforced | **C8** AI assists, a person decides: AI answers are optional, labelled, sourced, never a gate in front of a person and never stop an SLA clock · **C4 / D-53** Standing items are never tickets: no command here changes Standing state; the Practitioner Advocate reads and helps but never decides · **C5** pay questions about specific lines are routed to a pay query with its own clock; support cannot hold, adjust or release pay · **C14** the safety and welfare route opens 25's welfare request immediately, bypassing AI and ticket queues · **C15** privacy requests carry statutory clocks; minimum data leaves the platform to the LLM and helpdesk · **C16, C20, AP5, AP12** lab tickets are tenant-segregated and pseudonymous; no thread ever joins a lab user and a practitioner · **C9** no session replay, screenshots or automatic capture in any support surface · Support SLA honesty (Ops §0.4 `SLA-SUPPORT-HUMAN`, no C-ID): every awaiting-staff period runs a visible clock; breaches are escalated and explained, never hidden |
| Blueprint pages | Primary: E-52, E-53, E-54 (v1; MVP email thread), L-25 · Contributes: M-16 (signed-out contact and SLA), S-06 (broken-link report), S-07 (contact with reference pre-attached), E-39, E-41, E-43 (advocate card, "Talk to a person"), E-49 (privacy requests), E-25 (disagree with a notice), E-17 (ask about an offer), S-04 (lost MFA device route), S-14, S-19, S-21 (forms), A-01 (support queues via clocks) · Candidate (unnumbered, D-66): Ops support desk `ops./support`, Ops privacy desk `ops./privacy-requests` |
| Decisions referenced | D-04, D-08, D-43, D-49, D-53, D-58, D-66, D-73 |

## 1. Purpose

Support makes sure that **a person can always be reached, with the response time stated before anyone writes in**, and that the answer comes from a person even when AI helps (E-53, C8). It owns tickets and their threads for practitioners, lab users and visitors; the contact routes that set each ticket's SLA clock, routing and context links; the in-app help centre page state (E-52), which assembles articles that 23 Content publishes with personalised "In your account" panels; lab account teams with named contacts, hours and deputies (L-25); the named Practitioner Advocate (D-49); and the intake and tracking of privacy requests with statutory clocks (E-49 "Requests", S-14).

Support does not decide anything about a practitioner. It never opens, decides or changes an account review, appeal, restriction, hold, pay query, challenge or level: those live in 18, 17 and 16 with their own clocks, and a ticket only **links** to them and **routes** the person there (D-53, E-54 Q-5.8). It does not own help content (23), message delivery (22), data export or account deletion (10), T&S cases and welfare requests (25), or lab issues about practitioners' work (16).

### 1.1 Responsibilities
- Tickets (`TK-…`): open from E-53, L-25, error states (S-07), public forms (M-16, S-19, S-21), email (`support@` through the Help Scout bridge) and system triggers; thread messages; context links; status; assignment; resolution; 14-day reopen window; 1–5 rating (E-54).
- Contact routes: the topic catalogue (E-53 topic picker, L-25 categories and priorities) mapping each topic to an SLA clock definition, routing team, breach escalation role, context-link kinds, AI eligibility and redirects (pay query, Standing pages, welfare, privacy).
- SLA clocks for every awaiting-staff period, through 26's clock commands; overdue escalation to a named role (E-54 "Overdue, escalated to [role]"); the reporting view behind LG-SUPPORT-SLA.
- Labelled AI answers: the optional instant answer before sending (E-53) and staff reply drafts, both sourced from published help articles, stored with model, sources and feedback.
- Escalation hand-offs to the modules that decide: pay query (17), Standing pages and the Advocate (18), T&S signal and welfare (25), account recovery (10), lab issue (16), security incident, content fix (23); each recorded as an append-only escalation row and linked to the resulting object.
- E-52 page state: popular-for-you chips from the practitioner's state, category grid, candid questions, contextual drawer, incident strip, contact line with SLA; "In your account" panels resolved through owning modules' queries.
- Lab account teams (L-25): delivery lead, research liaison, security contact, account executive, deputies, working hours, preferred channel, booking link, the opt-in shared-channel acknowledgement.
- Practitioner Advocate assignments and `support.is_advocate_for`, which 18 uses for read access and conflict exclusion.
- Privacy requests (`PV-…`): access, correct, restrict, object, erase; identity check; statutory clocks with extension; fulfilment through 10 and the owning modules; a Decision Record on every outcome.
- The Help Scout helpdesk adapter for `support@` email (§8, §4.9).

### 1.2 Out of scope
- Help articles, FAQ entries, their search index and "Was this helpful?" feedback: **23 Content** (`content.article_feedback`). Support composes them into E-52.
- Sending email, in-app notifications and reply-route tokens; parsing inbound email: **22 Communications**.
- Account reviews, appeals, restrictions, Standing history: **18 Standing** (D-53). Pay queries (`PQ-…`), holds, statements: **17 Pay**. Review challenges: **16 Quality**. Lab issues about practitioners' work: **16 Quality** (L-14; MVP intake via lab tickets).
- Data export (E-49 "Download my data") and account deletion (E-51): **10 IAM**. MFA reset after lost device: **10 IAM** (`ResetMfaForUser`, cites the ticket ref).
- T&S signals and cases, welfare requests, counselling referrals, protective locks: **25 Ops**.
- Press requests (M-23, C21) and diligence document requests (L-26): **23 Content**.
- Status page incidents and maintenance: **26 Platform** (mirrored from Better Stack); Support only reads them and tags tickets.
- Lab leads and scoping calls before a lab is a tenant (M-43): **13 Labs**.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C8 Human-decided (AI assists, a person decides; E-53) | `OpenTicket` never requires an AI answer; the instant answer is a separate query-like command whose result cannot resolve, close or route a ticket; `author_kind = 'ai'` messages cannot stop an SLA clock (only `staff` public replies do, `ck_ticket_messages__clock_stopper`); a staff reply built from an AI draft is stored `ai_assisted = true` and rendered with the "Drafted with AI help, reviewed by <first name>" label; AI answers with numbers not present in their sources are blocked | `support.ai_answer_never_blocks_send`, `support.ai_message_cannot_stop_clock`, `support.ai_assisted_reply_labelled`, `support.ai_answer_unsourced_number_blocked` | LG-SUPPORT-SLA (human replies only) |
| C4 Reasons and Review (D-53, D-49) | No support command writes to 18's tables or calls a Standing command; route `good_standing` links to the account review and assigns the Advocate; the Advocate's grant is read-only on Standing data and `support.is_advocate_for` feeds 18's `practitioner_advocate_for_subject` exclusion | `support.no_standing_write_path`, `support.advocate_is_excluded_from_deciding` | LG-APPEALS (indirect) |
| C5 Paid in Full, On Time | Route `pay` shows "Open a pay query" for statement lines (17 `SLA-DISPUTE`); support has no pay write permission; a ticket can never create, extend or release a hold | `support.no_pay_write_path`, `support.pay_route_offers_pay_query` | LG-ONTIME (indirect) |
| C14 Protected Assignments | Route `safety_welfare` is shown first-class on E-53, is never behind the AI answer, and submits 25's `OpenWelfareRequest` directly (its own `SLA-WELFARE` clock); no ticket SLA delays it | `support.welfare_route_bypasses_ai_and_queue` | 25 welfare acknowledgement metric |
| C15 Your Data Stays Yours | Privacy requests always start a statutory clock (`SLA-PRIVACY-RESPONSE`); an outcome needs a DR; only the question text and published articles go to the LLM, after a PII scrub, under no-training terms (D-43, ADR-0012); ticket bodies follow the retention schedule (D-08) and are erased on account deletion | `support.privacy_request_starts_statutory_clock`, `support.privacy_outcome_requires_dr`, `support.llm_payload_minimised`, `support.erase_on_account_deletion` | — |
| C16, C20 (AP5, AP12) | Lab tickets carry `lab_org_id` and composite-key children; staff need a grant covering the tenant; lab-facing queries render practitioners only as pseudonyms; no ticket has both a lab requester and a practitioner participant; a lab request about one practitioner's work is converted to a 16 lab issue routed through Referees | `support.lab_ticket_cross_tenant_denied`, `support.lab_ticket_never_exposes_identity`, `support.no_lab_practitioner_shared_thread` | — |
| C9 Output, not keystrokes | Support surfaces collect no replay, screenshots, console logs or device fingerprints; attachments are only files the person chooses; error context is the `ERR-` code and component name | `support.no_automatic_capture` | — |
| Support SLA (Ops §0.4, no C-ID; playbook "a human answers when you write in") | Every `open` or `reopened` ticket has exactly one running clock of its route's tier; breaches escalate to the route's role and need an explanation before the Ledger freeze; the E-53 SLA line renders from the clock parameter and the LG-SUPPORT-SLA figure, never a literal | `support.open_ticket_has_running_clock`, `support.breach_escalates`, `support.sla_copy_from_parameter` | LG-SUPPORT-SLA |

---

## 2. Entities

### 2.1 Entity-relationship diagram

Tickets, threads and escalations:

```mermaid
erDiagram
  CONTACT_ROUTE ||--o{ TICKET : "classifies"
  TICKET ||--|{ TICKET_MESSAGE : "threads"
  TICKET ||--o{ TICKET_LINK : "links context"
  TICKET ||--|{ TICKET_EVENT : "history"
  TICKET ||--o{ TICKET_RATING : "rated"
  TICKET ||--o{ TICKET_ESCALATION : "handed off"
  TICKET ||--o{ AI_ANSWER : "suggested"
  TICKET ||--o| HELPDESK_CONVERSATION : "mirrors"
  TICKET ||--o| TICKET : "follows up"
  AI_ANSWER ||--o| TICKET_MESSAGE : "used in"
  CONTACT_ROUTE {
    uuid id PK
    text key UK "e.g. pay, lab_security"
    text audience "practitioner lab visitor"
    text sla_clock_code "SLA-SUPPORT-*"
    text default_team
    text breach_escalation_role
    text redirect_kind
    boolean ai_answer_allowed
  }
  TICKET {
    uuid id PK
    text ref UK "TK code"
    text audience
    uuid requester_user_id FK
    uuid requester_practitioner_id
    uuid lab_org_id "tenant for lab tickets"
    uuid project_id
    uuid contact_route_id FK
    text priority "p1 to p4 for labs"
    text status "see state machine"
    uuid assignee_staff_id
    uuid current_clock_id
    timestamptz reply_due_at
    timestamptz reopen_until
  }
  TICKET_MESSAGE {
    uuid id PK
    uuid ticket_id FK
    int seq
    text author_kind "requester staff ai system"
    text visibility "public internal_note"
    text body "erasable"
    boolean ai_assisted
    boolean stops_clock
  }
  TICKET_LINK {
    uuid id PK
    uuid ticket_id FK
    text link_kind
    uuid target_id
    text target_ref
    boolean is_requester_visible
  }
  TICKET_EVENT {
    uuid id PK
    uuid ticket_id FK
    text event_type
    text from_status
    text to_status
    uuid clock_id
  }
  TICKET_RATING {
    uuid id PK
    uuid ticket_id FK
    int resolution_no
    int score "1 to 5"
  }
  TICKET_ESCALATION {
    uuid id PK
    uuid ticket_id FK
    text target_kind
    text handoff_state
    text result_ref
  }
  AI_ANSWER {
    uuid id PK
    text purpose "requester_instant staff_draft"
    uuid ticket_id FK
    text status
    text model
    uuid[] source_document_version_ids
  }
  HELPDESK_CONVERSATION {
    uuid id PK
    text provider "helpscout"
    text adapter "email_bridge api"
    uuid ticket_id FK
    text status
  }
```

Account teams, advocates and privacy requests:

```mermaid
erDiagram
  ACCOUNT_TEAM ||--|{ ACCOUNT_TEAM_MEMBER : "staffed by"
  ACCOUNT_TEAM_MEMBER ||--o{ ACCOUNT_TEAM_MEMBER : "deputised by"
  ADVOCATE_ASSIGNMENT }o--|| ADVOCATE_CURRENT : "projects to"
  PRIVACY_REQUEST ||--|{ PRIVACY_REQUEST_EVENT : "history"
  PRIVACY_REQUEST ||--o| TICKET : "threaded in"
  ACCOUNT_TEAM {
    uuid id PK
    uuid lab_org_id UK "tenant"
    text status
    text shared_channel_kind "none slack teams"
    timestamptz shared_channel_acknowledged_at
  }
  ACCOUNT_TEAM_MEMBER {
    uuid id PK
    uuid account_team_id FK
    uuid lab_org_id "tenant"
    text slot "delivery_lead etc"
    uuid project_id
    text member_kind "staff practitioner"
    uuid staff_member_id
    uuid practitioner_id
    uuid deputy_for_member_id FK
    text time_zone
    text preferred_channel
    text status
  }
  ADVOCATE_ASSIGNMENT {
    uuid id PK
    text scope_kind "practitioner field default"
    uuid practitioner_id
    uuid field_id
    uuid advocate_staff_member_id
    text action "assign end"
    timestamptz effective_at
  }
  ADVOCATE_CURRENT {
    uuid id PK
    text scope_key UK
    uuid advocate_staff_member_id
    uuid source_assignment_id FK
  }
  PRIVACY_REQUEST {
    uuid id PK
    text ref UK "PV code"
    text request_type "access correct restrict object erase"
    text regime
    uuid subject_practitioner_id
    text identity_status
    text status "see state machine"
    uuid clock_id
    timestamptz due_at
    uuid decision_record_id
    uuid ticket_id FK
  }
  PRIVACY_REQUEST_EVENT {
    uuid id PK
    uuid privacy_request_id FK
    text event_type
    text from_status
    text to_status
    uuid decision_record_id
  }
```

How Support sits between pages and the deciding modules (dashed = reads only, solid = this module's writes or events):

```mermaid
flowchart LR
  subgraph pages["Pages"]
    E52["E-52 Help centre"]
    E53["E-53 Contact a person"]
    E54["E-54 Tickets"]
    L25["L-25 Lab support"]
    DESK["Ops support desk"]
  end
  subgraph sup["24 Support"]
    T["tickets and threads"]
    R["contact routes and clocks"]
    A["AI answers"]
    X["escalations"]
    P["privacy requests"]
  end
  CNT["23 Content articles"]
  COM["22 Comms email and inbound"]
  PLT["26 SLA clocks"]
  STD["18 Standing"]
  PAY["17 Pay query"]
  OTS["25 T and S and welfare"]
  IAM["10 export and deletion"]
  E52 -.-> CNT
  E52 --> T
  E53 --> T
  E53 -->|"safety route"| OTS
  E54 --> T
  L25 --> T
  DESK --> T
  DESK --> X
  T --> R
  R -->|"StartClock StopClock"| PLT
  A -.->|"SearchHelpArticles"| CNT
  T -->|"support.ticket.replied"| COM
  COM -->|"inbound reply"| T
  X -.->|"route, never decide"| STD
  X -.-> PAY
  X -.-> OTS
  P -.-> IAM
```

### 2.2 Tables

Typed-ID prefixes added to `00_conventions.md` §3.2 by this module: `tkt` ticket (registered), `tkm` ticket message, `tkl` ticket link, `tke` ticket event, `tkr` ticket rating, `tes` ticket escalation, `crt` contact route, `aia` AI answer, `hdc` helpdesk conversation, `act` account team, `atm` account team member, `adv` advocate assignment, `prq` privacy request, `pre` privacy request event. Human refs: `TK-<6 Crockford>` (registered) and **`PV-<6 Crockford>`** for privacy requests (new prefix, to register in `00` §3.3).

Storage: bucket `support-attachments`, paths `p/<practitioner_id>/support/tickets/<ticket_id>/<file>` (practitioner tickets), `t/<lab_org_id>/support/tickets/<ticket_id>/<file>` (lab tickets), `s/support/tickets/<ticket_id>/<file>` (visitor and system tickets); registered through `platform.RegisterUpload`, malware-scanned before the message references them.

New staff permissions (registered in `iam.permissions`, `owner_module = 'support'`): `support:read_masked`, `support:read`, `support:write`, `support:reveal_pii`, `support:configure`, `advocacy:read`, `advocacy:write`, `privacy_requests:read`, `privacy_requests:write`, `privacy_requests:decide`, `account_teams:configure`. New lab permissions: `support_tickets:read`, `support_tickets:write`, `support_security:read`, `support_billing:read`, `account_team:configure` (§6.1 maps them to roles).

#### support.contact_routes

The topic catalogue (E-53 topic picker, L-25 categories, public and system routes). Declared in code (`src/modules/support/routes.ts`) and mirrored into this table by a deploy-time sync, like 22's notification types, so RLS, A-01 and the desk can read it. Class: reference data (written only by the sync). Scope: authenticated read; `anon` read of `audience = 'visitor'` rows. Retention: life of system.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | typed prefix `crt` |
| key | text | no | UK `uq_contact_routes__key`; check (`key ~ '^[a-z_]+$'`) | §2.3 lists the catalogue |
| audience | text | no | check in (`practitioner`,`lab`,`visitor`,`system`) | |
| label_key | text | no | | i18n key `E-53.topic.<key>` or `L-25.category.<key>` |
| sla_clock_code | text | yes | check (`sla_clock_code ~ '^SLA-[A-Z0-9-]+$'`) | Null only for `broken_link` and `system_*` routes without a promise |
| priority_required | boolean | no | default false | True for lab routes (P1–P4) |
| default_priority | text | yes | check in (`p1`,`p2`,`p3`,`p4`) | Lab default `p3` |
| default_team | text | no | check in (`support`,`advocacy`,`finance`,`delivery`,`security`,`privacy`,`content`,`welfare`) | Matches `iam.staff_members.team` values (`welfare` routes to 25) |
| breach_escalation_role | text | no | | Staff role code notified on breach, e.g. `practitioner_advocate`, `finance_approver`, `delivery_lead`, `security_admin` |
| context_link_kinds | text[] | no | default `'{}'` | Which context chips E-53/L-25 offer (subset of `ticket_links.link_kind`) |
| redirect_kind | text | no | default `'none'`; check in (`none`,`welfare_request`,`pay_query_suggest`,`standing_pages`,`privacy_request`,`account_recovery`,`lab_issue_suggest`) | What the page shows before or instead of a ticket |
| ai_answer_allowed | boolean | no | default false | False for `good_standing`, `safety_welfare`, `privacy`, `security_report`, `account_access` and every lab route |
| allows_aal1_session | boolean | no | default false | True only for `account_access` (S-04 lost device) |
| visible_on_page_ids | text[] | no | default `'{}'` | e.g. `{E-53}`, `{L-25}`, `{M-16,S-19}` |
| sort_order | int | no | | |
| catalogue_version | int | no | | Bumped by the sync |
| status | text | no | check in (`active`,`retired`) | §3.6 |
| synced_at | timestamptz | no | | |

Indexes: `uq_contact_routes__key`; `ix_contact_routes__audience_status`. Rule (deploy check `support.routes_have_clock_definitions`): every active route's `sla_clock_code` has an active `platform.sla_definitions` row with `owner_module = 'support'`. PII: none.

#### support.tickets

One thread per issue. Class: mutable aggregate (status through commands with `lock_version`; history in `ticket_events`). Scope: requester (own), lab members by tenant permission and `visibility`, staff by grant, the assigned Advocate. Retention: metadata `support_ticket_metadata` policy (D-08; proposed 36 months after resolution), PII columns erased earlier on account deletion or by the body policy.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | typed prefix `tkt` |
| ref | text | no | UK `uq_tickets__ref`; check (`ref ~ '^TK-[0-9A-HJKMNP-TV-Z]{6}$'`) | Random, not sequential (`00` §3.3) |
| audience | text | no | check in (`practitioner`,`lab`,`visitor`,`system`) | `system` = opened by a consumer for staff follow-up |
| contact_route_id | uuid | no | FK `support.contact_routes(id)` | Pinned at open; re-routing is an event |
| origin_channel | text | no | check in (`in_app`,`public_form`,`helpdesk_email`,`system`) | |
| origin_page_id | text | yes | check (`origin_page_id ~ '^[MEWLAS]-[0-9]{2}$'`) | E-53, L-25, S-07, M-16, S-19, S-21, E-25, E-17, S-04 |
| requester_user_id | uuid | yes | check (`audience in ('visitor','system') or requester_user_id is not null`) | `iam.users(id)` (validated through 10) |
| requester_practitioner_id | uuid | yes | | Set when the requester is a practitioner (drives `subject_practitioner_id` on events) |
| requester_email | text | yes | check (`audience = 'visitor' or requester_email is null`); check (`char_length(requester_email) <= 320`) | **pii:direct**; visitors only (no account), erasable |
| requester_email_sha256 | char(64) | yes | | For bridge matching and rate limits; kept after erasure |
| lab_org_id | uuid | yes | check (`(audience = 'lab') = (lab_org_id is not null)`) | Tenant; `uq_tickets__lab_org_id__id` unique (`lab_org_id`, `id`) for composite FKs |
| project_id | uuid | yes | check (`project_id is null or lab_org_id is not null`) | 13's project, validated via `labs.GetProject` in the tenant |
| visibility | text | no | default `'requester_only'`; check in (`requester_only`,`lab_org`,`lab_security`,`lab_finance`) | Lab tickets default `lab_org`; security category → `lab_security`; billing → `lab_finance` |
| subject | text | no | check (`char_length(subject) between 3 and 200`) | **pii:indirect** (free text); erasable with bodies |
| priority | text | yes | check in (`p1`,`p2`,`p3`,`p4`); check (`audience <> 'lab' or priority is not null`) | Lab P1 = data exposure or production stopped (L-25) |
| sla_tier_clock_code | text | yes | | Clock code for the current priority (route code, or lab code by priority) |
| status | text | no | check in (`open`,`waiting_on_requester`,`resolved`,`reopened`) | §3.1 (names fixed by `03` §3.15) |
| assigned_team | text | no | | From route; changes are events |
| assignee_staff_id | uuid | yes | | `iam.staff_members(id)`; never the requester (self-conflict) |
| current_clock_id | uuid | yes | check (`status not in ('open','reopened') or current_clock_id is not null or sla_tier_clock_code is null`) | `platform.sla_clocks(id)` of the running awaiting-staff clock |
| reply_due_at | timestamptz | yes | | Denormalised `due_at` of the current clock, for E-54 "Reply by" |
| clock_round | int | no | default 0 | Increments at each new awaiting-staff period; round 1 is the first-reply measure |
| first_human_reply_at | timestamptz | yes | | Set once by the first public staff reply |
| is_overdue | boolean | no | default false | Set by the breach consumer; cleared at the next staff reply |
| overdue_escalated_role | text | yes | | E-54 "Overdue, escalated to [role]" |
| requester_unreachable | boolean | no | default false | Email bounced or suppressed (22); in-app banner |
| incident_id | uuid | yes | | `platform.incidents(id)` when opened during an incident on a matching component |
| error_ref_code | text | yes | check (`error_ref_code ~ '^ERR-[0-9A-HJKMNP-TV-Z]{4,6}$'`) | S-07 pre-attached reference |
| follow_up_of_ticket_id | uuid | yes | FK `support.tickets(id)` | A reply after the reopen window opens a new ticket that points back |
| resolution_no | int | no | default 0 | Increments each time the ticket is resolved |
| resolution_code | text | yes | check in (`answered`,`routed`,`duplicate`,`no_response`,`withdrawn`,`spam`,`requester_resolved`); check (`status <> 'resolved' or resolution_code is not null`) | |
| resolved_at | timestamptz | yes | check (`status <> 'resolved' or resolved_at is not null`) | |
| reopen_until | timestamptz | yes | | `resolved_at + support.reopen_window_days` (14, E-54) |
| reopened_count | int | no | default 0 | |
| last_requester_message_at | timestamptz | yes | | |
| last_staff_message_at | timestamptz | yes | | |
| ai_answer_viewed | boolean | no | default false | E-53 "share resolved by the AI answer" metric input |
| created_at, created_by, updated_at, updated_by, lock_version | | no | | Audit columns |

Indexes: `uq_tickets__ref`; `uq_tickets__lab_org_id__id`; `ix_tickets__requester_user_id__status` (E-54 list); `ix_tickets__lab_org_id__status` (partial `lab_org_id is not null`; L-25); `ix_tickets__queue` on (`assigned_team`, `status`, `reply_due_at`) where `status in ('open','reopened')` (desk); `ix_tickets__assignee_staff_id` (partial open); `ix_tickets__requester_practitioner_id` (partial); `ix_tickets__requester_email_sha256` (partial); `ix_tickets__incident_id` (partial). Triggers: `tickets__status_transition` (rejects transitions not in §3.1); `tickets__route_pinned` (contact_route_id changes only with a `rerouted` event in the same transaction). PII: `requester_email` pii:direct, `subject` pii:indirect.

#### support.ticket_messages

The thread. Class: **insert-only erasable record**: no `UPDATE` grant for `writer_support`; trigger `ticket_messages__insert_only` rejects updates except by `app_retention` setting `body = null`, `redacted_at`, `redaction_receipt_id` (`00` §8.3, §8.4). Scope: requester and lab readers see `public` rows of visible tickets; staff see all rows in scope. Retention: body `support_ticket_body` policy (D-08; proposed 13 months after resolution), then redacted; row metadata kept with the ticket.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | `tkm` |
| ticket_id | uuid | no | FK `support.tickets(id)` | |
| lab_org_id | uuid | yes | composite FK (`lab_org_id`, `ticket_id`) → `tickets(lab_org_id, id)` when not null | Denormalised tenant for RLS |
| seq | int | no | UK (`ticket_id`, `seq`) | Gap-free per ticket, assigned under the ticket row lock |
| author_kind | text | no | check in (`requester`,`staff`,`ai`,`system`) | `ai` = the requester's instant answer kept in the thread when they send anyway, always labelled |
| author_user_id | uuid | yes | | Requester or staff user |
| author_staff_id | uuid | yes | check (`author_kind <> 'staff' or author_staff_id is not null`) | |
| author_public_label | text | yes | check (`char_length(author_public_label) <= 80`) | Snapshot "Sam · Support" / "Practitioner Advocate" (E-54: staff by first name and role) |
| visibility | text | no | check in (`public`,`internal_note`); check (`author_kind in ('staff','system') or visibility = 'public'`) | Internal notes never reach requesters or labs |
| body | text | yes | check (`char_length(body) <= 10000`); check (`redacted_at is not null or body is not null`) | **pii:direct possible**; null only after redaction |
| body_sha256 | char(64) | no | | Hash of the original body (kept after redaction) |
| ai_assisted | boolean | no | default false | Staff reply built from an AI draft (label shown) |
| ai_answer_id | uuid | yes | FK `support.ai_answers(id)`; check (`not ai_assisted or ai_answer_id is not null`) | |
| stops_clock | boolean | no | default false; check `ck_ticket_messages__clock_stopper` (`not stops_clock or (author_kind = 'staff' and visibility = 'public')`) | Only a public human staff reply stops an SLA clock |
| attachment_file_ids | uuid[] | no | default `'{}'`; check (`cardinality(attachment_file_ids) <= 5`) | `platform.files`, scan status `clean` required before insert |
| source | text | no | check in (`app`,`email_reply`,`helpdesk_bridge`,`system`) | |
| inbound_message_id | uuid | yes | | 22's `comms.inbound_messages(id)` for email replies |
| helpdesk_message_key_sha256 | char(64) | yes | UK partial | Message-ID hash for bridge dedupe |
| recorded_at | timestamptz | no | default now() | |
| recorded_by | uuid | yes | | |
| redacted_at | timestamptz | yes | | |
| redaction_receipt_id | uuid | yes | | `platform.deletion_receipts(id)` |

Indexes: `uq_ticket_messages__ticket_id__seq`; `uq_ticket_messages__helpdesk_message_key_sha256` (partial); `ix_ticket_messages__ticket_id__recorded_at`. PII: `body` pii:direct.

#### support.ticket_links

Context chips: the object the ticket is about (E-53 "linking the relevant statement or review automatically"; `03` §3.15). A link is a pointer only; details are always re-read through the owning module's query under the viewer's actor, so a link never widens access. Class: mutable aggregate (insert; soft removal by staff with `removed_at`). Scope: as the ticket; `is_requester_visible = false` links (for example a T&S signal) are staff-only. Retention: as the ticket.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | `tkl` |
| ticket_id | uuid | no | FK `support.tickets(id)` | |
| lab_org_id | uuid | yes | composite FK to the ticket when not null | |
| link_kind | text | no | check in (`statement`,`pay_line`,`pay_dispute`,`brief`,`submission`,`review`,`challenge`,`record_entry`,`reference_letter`,`application`,`qualification_attempt`,`offer`,`engagement`,`engagement_notice`,`ending_notice`,`account_review`,`appeal`,`decision_record`,`data_export`,`privacy_request`,`message`,`error_ref`,`incident`,`project`,`delivery_batch`,`lab_issue`,`invoice`,`webhook_endpoint`,`ts_signal`,`welfare_request`) | `engagement_notice` per 13 Q-11; `offer` per 14 E-17 |
| target_id | uuid | yes | check (`target_id is not null or target_ref is not null`) | Owning module's ID |
| target_ref | text | yes | check (`char_length(target_ref) <= 40`) | Human ref (`ST-…`, `BR-…`, `AR-…`, `DR-…`, `ERR-…`, `INC-…`) |
| target_lab_org_id | uuid | yes | | Tenant of the linked object (practitioner tickets may link to tenant objects such as a brief) |
| added_by_kind | text | no | check in (`requester`,`staff`,`system`) | |
| is_requester_visible | boolean | no | default true; check (`link_kind not in ('ts_signal') or not is_requester_visible`) | |
| removed_at | timestamptz | yes | | Staff correction; never by requesters after sending |
| created_at, created_by | | no | | |

Indexes: `uq_ticket_links__ticket_kind_target` unique (`ticket_id`, `link_kind`, coalesce(`target_id`::text, `target_ref`)) where `removed_at is null`; `ix_ticket_links__kind_target` on (`link_kind`, `target_id`) (for `ListTicketsLinkedTo`). Validation (domain): on insert the link is resolved through the owning module's query as the **requester** (practitioner and lab links) so a requester can only link objects they can see; a lab ticket may not link `brief`, `submission`, `review`, `record_entry`, `offer`, `account_review` or any practitioner-scoped kind (C20). PII: none.

#### support.ticket_events

Append-only status and routing history; the replayable source for the reporting view (20 §2.4 rule 4). Class: **append-only ledger** (trigger `ticket_events__append_only` → `platform.forbid_mutation()`). Scope: staff; requester and lab see a filtered timeline (`opened`, `status_changed`, `escalated`, `overdue`). Retention: as ticket metadata.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `tke` |
| ticket_id | uuid | no | FK | |
| lab_org_id | uuid | yes | composite FK when not null | |
| event_type | text | no | check in (`opened`,`status_changed`,`assigned`,`rerouted`,`priority_changed`,`clock_started`,`clock_stopped`,`overdue`,`escalated`,`linked`,`rated`,`requester_unreachable`,`merged_into`) | |
| from_status | text | yes | | |
| to_status | text | yes | | |
| clock_id | uuid | yes | | |
| clock_round | int | yes | | |
| detail | jsonb | no | default `'{}'` | Typed by `event_type` (zod `TicketEventDetailV1`): previous and new team, assignee, priority with reason code, escalation target; no free text |
| detail_schema_version | int | no | default 1 | |
| actor_kind | text | no | check in (`practitioner`,`lab_member`,`staff`,`system`,`anonymous`) | |
| actor_id | uuid | yes | | |
| recorded_at | timestamptz | no | default now() | |
| recorded_by | uuid | yes | | |

Indexes: `ix_ticket_events__ticket_id__recorded_at`; `ix_ticket_events__type_recorded_at`.

#### support.ticket_ratings

E-54 "After resolution: a 1–5 rating". Class: **append-only** (one per resolution round). Scope: requester (own), staff. Retention: as ticket metadata; comment erased with bodies.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `tkr` |
| ticket_id | uuid | no | FK | |
| resolution_no | int | no | | UK (`ticket_id`, `resolution_no`) |
| score | smallint | no | check (`score between 1 and 5`) | |
| comment | text | yes | check (`char_length(comment) <= 1000`) | **pii:indirect**, erasable companion rule: `app_retention` may null it |
| rated_by_user_id | uuid | no | | Must equal the ticket requester |
| recorded_at, recorded_by | | no | | |

Trigger: `ticket_ratings__append_only` (except `app_retention` nulling `comment`).

#### support.ticket_escalations

A hand-off from a ticket to the module that decides. Support records **that** it routed the matter and **where**; the decision and its clock live in the target module. Class: **append-only ledger** (each state change is a new row with `supersedes_id`). Scope: staff; the requester sees the `requester_label` ("Routed to Pay: query PQ-8D2KFT"). Retention: as ticket metadata.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `tes` |
| ticket_id | uuid | no | FK | |
| lab_org_id | uuid | yes | composite FK when not null | |
| target_kind | text | no | check in (`pay_query`,`standing_advocate`,`standing_pages`,`ts_signal`,`welfare_request`,`account_recovery`,`lab_issue`,`security_incident`,`privacy_request`,`content_fix`,`finance_review`,`delivery_lead`) | |
| target_module | text | no | check in (`pay`,`standing`,`ops`,`iam`,`quality`,`platform`,`support`,`content`,`delivery`,`labs`) | |
| handoff_state | text | no | check in (`handed_off`,`linked`,`declined_by_requester`,`withdrawn`) | `linked` once the resulting object exists |
| result_ref | text | yes | | e.g. `PQ-…`, signal ID, `AR-…`, `PV-…` |
| result_id | uuid | yes | | |
| requester_label_key | text | no | | i18n key for the requester-visible line |
| is_requester_visible | boolean | no | default true; false for `ts_signal` | |
| supersedes_id | uuid | yes | FK `support.ticket_escalations(id)` | |
| actor_kind | text | no | | |
| actor_id | uuid | yes | | |
| recorded_at, recorded_by | | no | | |

Indexes: `ix_ticket_escalations__ticket_id`; `ix_ticket_escalations__target_kind__result_id` (partial). Trigger: `ticket_escalations__append_only`.

#### support.ai_answers

Labelled AI output: the requester's optional instant answer (E-53) and staff reply drafts. Never a decision (AP4, C8). Class: **erasable record** (insert, then a single update of feedback fields `was_helpful`, `sent_anyway`, `used_in_message_id` by `writer_support`; trigger enforces that only those columns change). Scope: the requester (own instant answers), staff with `support:read`. Retention: `support_ai_answer` policy (proposed 90 days if not attached to a ticket; otherwise as the ticket body).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `aia` |
| purpose | text | no | check in (`requester_instant`,`staff_draft`) | |
| ticket_id | uuid | yes | FK; check (`purpose <> 'staff_draft' or ticket_id is not null`) | Instant answers attach when the person sends |
| requester_user_id | uuid | yes | | |
| contact_route_id | uuid | no | FK | Must have `ai_answer_allowed` |
| question_text | text | yes | check (`char_length(question_text) <= 5000`) | **pii:direct possible**; what was sent after the scrub; erasable |
| question_sha256 | char(64) | no | | |
| answer_text | text | yes | check (`char_length(answer_text) <= 6000`) | Erasable |
| source_document_version_ids | uuid[] | no | default `'{}'` | 23 `document_versions` used; shown as links |
| status | text | no | check in (`generated`,`no_confident_answer`,`blocked`,`failed`) | §3.7 (set once) |
| block_reason | text | yes | check in (`unsourced_number`,`banned_words`,`pii_in_output`,`policy`); check (`status <> 'blocked' or block_reason is not null`) | |
| model | text | no | | e.g. `claude-opus-5-5` (`02` row 29), from `support.ai_answer_model` |
| prompt_version | int | no | | Prompt template version in code |
| scrub_rule_version | int | no | | PII scrubber version |
| input_tokens | int | yes | | Cost accounting (`02` §6) |
| output_tokens | int | yes | | |
| latency_ms | int | yes | | |
| was_helpful | boolean | yes | | E-53 `help.contact.ai_answer_helpful` |
| sent_anyway | boolean | yes | | Person still sent to a human |
| used_in_message_id | uuid | yes | | Staff draft used in a reply (sets `ai_assisted`) |
| recorded_at, recorded_by | | no | | |

Indexes: `ix_ai_answers__requester_user_id__recorded_at` (daily limit); `ix_ai_answers__ticket_id` (partial). PII: `question_text`, `answer_text`.

#### support.helpdesk_conversations

Mirror map between Help Scout conversations (`support@` email) and tickets (§4.9). Class: mutable aggregate. Scope: staff `support:read`. Retention: as the ticket.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `hdc` |
| provider | text | no | check in (`helpscout`) | Port allows others (`02` row 10 runner-up Chatwoot) |
| adapter | text | no | check in (`email_bridge`,`api`) | `email_bridge` on Help Scout Free (no API), `api` after the paid trigger |
| mailbox_key | text | no | | e.g. `support` |
| external_conversation_id | text | yes | UK partial (`provider`, `external_conversation_id`) | Filled only by the `api` adapter |
| thread_key_sha256 | char(64) | no | UK (`provider`, `thread_key_sha256`) | Hash of the root `Message-ID` (or `References` root) |
| from_address_sha256 | char(64) | no | | |
| matched_user_id | uuid | yes | | When the sender hash matches one verified contact point (10) |
| ticket_id | uuid | yes | FK; check (`status <> 'linked' or ticket_id is not null`) | |
| status | text | no | check in (`unmatched`,`linked`,`ignored`) | §3.8 |
| ignored_reason | text | yes | check in (`spam`,`auto_reply`,`bounce`,`internal`,`duplicate`) | |
| last_inbound_at | timestamptz | yes | | |
| last_agent_reply_at | timestamptz | yes | | |
| created_at, updated_at, lock_version | | no | | |

Indexes: `uq_helpdesk_conversations__provider_thread_key`; `uq_helpdesk_conversations__provider_external_id` (partial); `ix_helpdesk_conversations__status`.

#### support.account_teams

One per lab org (L-25 header). Class: mutable aggregate. Scope: tenant (lab members with `support_tickets:read`), staff with `account_teams:configure` or `support:read` scoped to the tenant. Retention: life of the tenant + 2 years.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `act` |
| lab_org_id | uuid | no | UK `uq_account_teams__lab_org_id`; unique (`lab_org_id`, `id`) | Tenant |
| status | text | no | check in (`active`,`archived`) | §3.5 |
| shared_channel_kind | text | no | default `'none'`; check in (`none`,`slack`,`teams`) | L-25 open question: opt-in only |
| shared_channel_label | text | yes | check (`char_length(shared_channel_label) <= 120`) | e.g. channel name; no URL tokens |
| shared_channel_acknowledged_by | uuid | yes | check (`shared_channel_kind = 'none' or shared_channel_acknowledged_by is not null`) | Lab admin who accepted the "content leaves our platform" warning (G2) |
| shared_channel_acknowledged_at | timestamptz | yes | | |
| created_at, created_by, updated_at, updated_by, lock_version | | no | | |

#### support.account_team_members

Named contacts and deputies (L-25 cards). Class: mutable aggregate. Scope: as `account_teams`. Retention: as the team; ended rows kept.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `atm` |
| account_team_id | uuid | no | composite FK (`lab_org_id`, `account_team_id`) → `account_teams(lab_org_id, id)` | |
| lab_org_id | uuid | no | | Tenant |
| slot | text | no | check in (`delivery_lead`,`research_liaison`,`security_contact`,`account_executive`) | L-25 cards |
| project_id | uuid | yes | | Per-project delivery lead; null = org-wide |
| member_kind | text | no | check in (`staff`,`practitioner`) | Research liaison may be a Standards Author or Panel Lead practitioner |
| staff_member_id | uuid | yes | check (`(member_kind = 'staff') = (staff_member_id is not null)`) | |
| practitioner_id | uuid | yes | check (`(member_kind = 'practitioner') = (practitioner_id is not null)`); check (`member_kind <> 'practitioner' or slot = 'research_liaison'`) | |
| lab_display_mode | text | no | default `'name'`; check in (`name`,`role_and_pseudonym`); check (`member_kind = 'staff' or lab_display_mode = 'role_and_pseudonym' or named_to_client_consent_id is not null`) | Practitioners appear by role, field and pseudonym unless they consented to be named to this client (AP5) |
| named_to_client_consent_id | uuid | yes | | 23 `content.consents(id)` of kind `named_to_client` (proposed, §11) |
| is_deputy | boolean | no | default false | |
| deputy_for_member_id | uuid | yes | FK `support.account_team_members(id)`; check (`is_deputy = (deputy_for_member_id is not null)`) | |
| working_days | smallint[] | no | default `'{1,2,3,4,5}'`; check (`working_days <@ '{1,2,3,4,5,6,7}'`) | ISO weekdays |
| hours_start | time | no | default `'09:00'` | Local to `time_zone` |
| hours_end | time | no | default `'17:00'`; check (`hours_end > hours_start`) | |
| time_zone | text | no | | IANA |
| preferred_channel | text | no | default `'in_app'`; check in (`in_app`,`email`,`shared_channel`); check (`preferred_channel <> 'shared_channel'` or the team has a shared channel, domain rule) | |
| booking_url | text | yes | check (`booking_url ~ '^https://cal\.com/'`) | Cal.com Free event type (`02` row 26) |
| away_from_on | date | yes | | Civil date in `time_zone` |
| away_until_on | date | yes | check (`away_until_on is null or away_until_on >= away_from_on`) | Deputy shown while away (L-25 "Contact on leave") |
| status | text | no | check in (`active`,`ended`) | §3.5 |
| created_at, created_by, updated_at, updated_by, lock_version | | no | | |

Indexes: `uq_account_team_members__active_slot` unique (`account_team_id`, `slot`, coalesce(`project_id`, `'00000000-0000-0000-0000-000000000000'`)) where `status = 'active' and not is_deputy`; `ix_account_team_members__staff_member_id` (partial). PII: names come from 10/11 at read time; this table holds IDs only.

#### support.advocate_assignments

Who the Practitioner Advocate is (D-49). Class: **append-only ledger** (staff assignment decisions are auditable, CLAUDE.md rule 2); an assignment ends with a new `end` row. Scope: staff `advocacy:read`; practitioners see their own current advocate through `GetContactOptions`. Retention: life of system (pseudonymous IDs only).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `adv` |
| scope_kind | text | no | check in (`practitioner`,`field`,`default`) | Field and default rows are routing rules; only `practitioner` rows grant read access |
| practitioner_id | uuid | yes | check (`(scope_kind = 'practitioner') = (practitioner_id is not null)`) | |
| field_id | uuid | yes | check (`(scope_kind = 'field') = (field_id is not null)`) | |
| advocate_staff_member_id | uuid | no | | Must hold an active `practitioner_advocate` grant at `effective_at` |
| action | text | no | check in (`assign`,`end`) | |
| reason_code | text | no | check in (`new_case`,`first_contact`,`rebalance`,`conflict_detected`,`advocate_left`,`practitioner_request`,`account_closed`,`rule_change`) | |
| effective_at | timestamptz | no | | |
| recorded_at, recorded_by | | no | | |

Index: `ix_advocate_assignments__scope` on (`scope_kind`, `practitioner_id`, `field_id`, `effective_at` desc). Trigger: `advocate_assignments__append_only`.

#### support.advocate_current

Projection of the current advocate per scope, rebuilt from `advocate_assignments` in the same transaction as each insert (and by `support.rebuild_advocate_current`). Class: projection. Scope: staff `advocacy:read`; read by `support.is_advocate_for`. Retention: rebuilt.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | |
| scope_key | text | no | UK | `p:<practitioner_id>`, `f:<field_id>`, `default` |
| scope_kind | text | no | | |
| practitioner_id | uuid | yes | | Partial index for `is_advocate_for` |
| field_id | uuid | yes | | |
| advocate_staff_member_id | uuid | no | | |
| source_assignment_id | uuid | no | FK `support.advocate_assignments(id)` | |
| since_at | timestamptz | no | | |

Index: `uq_advocate_current__scope_key`; `ix_advocate_current__practitioner_id__advocate` (partial `scope_kind = 'practitioner'`).

#### support.privacy_requests

Data-subject requests (E-49 "Requests", S-14 rights form, `privacy@` mail logged by staff). Class: mutable aggregate (history in `privacy_request_events`). Scope: the requester (own), staff with `privacy_requests:read`. Retention: `privacy_request_record` policy (D-08; proposed 3 years after closure, as evidence of compliance), description erased earlier on account deletion except the facts needed to prove the response.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `prq` |
| ref | text | no | UK; check (`ref ~ '^PV-[0-9A-HJKMNP-TV-Z]{6}$'`) | |
| request_type | text | no | check in (`access`,`correct`,`restrict`,`object`,`erase`) | `03` §3.15 |
| regime | text | no | check in (`gdpr`,`uk_gdpr`,`ccpa_cpra`,`other`) | Chosen from residence and contracting entity (D-02); drives the clock parameter |
| requester_kind | text | no | check in (`practitioner`,`lab_member`,`visitor`,`authorised_agent`) | |
| requester_user_id | uuid | yes | | |
| subject_practitioner_id | uuid | yes | | When the data subject is a practitioner |
| requester_email | text | yes | check (`requester_user_id is not null or requester_email is not null`) | **pii:direct**; visitors and agents |
| description | text | yes | check (`char_length(description) <= 5000`) | **pii:direct**; erasable |
| data_categories | text[] | no | default `'{}'` | E-49 categories named by the requester |
| identity_status | text | no | check in (`verified_session`,`pending`,`verified`,`failed`) | `verified_session` when filed signed in with `aal2` |
| identity_method | text | yes | check in (`session`,`email_code`,`idv_reuse`,`agent_authorisation`) | IDV reuse reads 11's result; never a new document upload |
| status | text | no | check in (`received`,`verifying_identity`,`in_progress`,`extended`,`fulfilled`,`partially_fulfilled`,`refused`,`withdrawn`) | §3.2 |
| received_at | timestamptz | no | | Statutory clock start |
| clock_id | uuid | yes | | Current `SLA-PRIVACY-RESPONSE` or `SLA-PRIVACY-EXTENSION` clock |
| due_at | timestamptz | no | | Denormalised current due |
| extension_reason_code | text | yes | check in (`complexity`,`number_of_requests`); check (`status <> 'extended' or extension_reason_code is not null`) | |
| fulfilment_refs | jsonb | no | default `'[]'` | `[{module, kind, id}]` e.g. 10 export request, 11 correction, 10 closure |
| decision_record_id | uuid | yes | check (`status not in ('fulfilled','partially_fulfilled','refused') or decision_record_id is not null`) | DR `PRIVACY/<outcome>` |
| ticket_id | uuid | yes | FK `support.tickets(id)` | The conversation thread (E-54) |
| assignee_staff_id | uuid | yes | | Holder of `privacy_requests:write` |
| closed_at | timestamptz | yes | | |
| created_at, created_by, updated_at, updated_by, lock_version | | no | | |

Indexes: `uq_privacy_requests__ref`; `ix_privacy_requests__status_due_at` (partial open); `ix_privacy_requests__subject_practitioner_id`; `ix_privacy_requests__requester_user_id`. PII: `requester_email`, `description`.

#### support.privacy_request_events

Append-only history (status, identity checks, extension notice, fulfilment links). Class: **append-only ledger**. Scope: staff `privacy_requests:read`; requester sees a filtered timeline. Retention: as the request.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `pre` |
| privacy_request_id | uuid | no | FK | |
| event_type | text | no | check in (`received`,`identity_checked`,`started`,`extended`,`fulfilment_linked`,`decided`,`withdrawn`,`clock_breached`) | |
| from_status | text | yes | | |
| to_status | text | yes | | |
| decision_record_id | uuid | yes | | Required for `decided` and `extended` |
| detail | jsonb | no | default `'{}'` | zod `PrivacyEventDetailV1`; no free text |
| detail_schema_version | int | no | default 1 | |
| actor_kind | text | no | | |
| actor_id | uuid | yes | | |
| recorded_at, recorded_by | | no | | |

Trigger: `privacy_request_events__append_only`.

#### Functions and views installed by this module

| Object | Kind | Definition |
|---|---|---|
| `support.is_advocate_for(practitioner_id uuid) returns boolean` | `stable security definer`, `set search_path = ''` | True when `advocate_current` has a `scope_kind = 'practitioner'` row for the argument whose `advocate_staff_member_id` is the caller's staff member and the caller holds an active `practitioner_advocate` grant (`app.staff_can('advocacy:read')`). Used by 18's `account_reviews__select__advocate` policy and conflict rule `practitioner_advocate_for_subject` |
| `support.can_read_ticket(ticket_id uuid) returns boolean` | `stable security definer` | Shared predicate for child-table policies (§6.2), so messages, links and events never disagree with the ticket's visibility |
| `support.rv_ticket_first_reply` | view, `security_invoker = true`, select to `app_system` only | One row per ticket and clock round: `ticket_id`, `audience`, `route_key`, `lab_org_id`, `clock_round`, `clock_id`, `clock_code`, `opened_at`, `first_human_reply_at`, `due_at`, `outcome`, `breached_at`, `recorded_at`; built from `ticket_events` and 26's clock history (20 §2.4 rules 1–6). LG-SUPPORT-SLA reads `clock_round = 1` and audiences `practitioner`, `visitor` |
| `support.rv_ticket_volume` | view, `app_system` only | Tickets per route, audience, week, resolution code, rating band; for E-53 and L-25 instrumentation and staff dashboards (never public) |

### 2.3 Contact route catalogue (seed, MVP)

| Key | Audience | Page | Clock (target parameter) | Team · breach role | Redirect · AI | Context links offered |
|---|---|---|---|---|---|---|
| `pay` | practitioner | E-53 | `SLA-SUPPORT-URGENT` (`support.urgent_reply_business_hours`, 4) | finance · `finance_approver` | `pay_query_suggest` · yes | `statement`, `pay_line`, `pay_dispute` |
| `good_standing` | practitioner | E-53, E-39, E-41, E-43 | `SLA-SUPPORT-URGENT` | advocacy · `practitioner_advocate` | `standing_pages` · no | `account_review`, `appeal`, `ending_notice`, `decision_record` |
| `briefs_workspace` | practitioner | E-53 | `SLA-SUPPORT-HUMAN` (`support.human_reply_business_hours`, 8) | support · `delivery_lead` | none · yes | `brief`, `submission`, `review`, `challenge` |
| `qualifications` | practitioner | E-53 | `SLA-SUPPORT-HUMAN` | support · `vetting_reviewer` | none · yes | `application`, `qualification_attempt` |
| `account_security` | practitioner | E-53 | `SLA-SUPPORT-HUMAN` | support · `security_admin` | none · yes | `message` |
| `account_access` | practitioner, visitor | S-04, E-53 | `SLA-SUPPORT-URGENT` | security · `security_admin` | `account_recovery` · no (aal1 allowed) | — |
| `engagement_question` | practitioner | E-17, E-25 | `SLA-SUPPORT-HUMAN` | delivery · `delivery_lead` | none · no | `offer`, `engagement`, `engagement_notice`, `ending_notice` |
| `something_else` | practitioner | E-53, S-07 | `SLA-SUPPORT-HUMAN` | support · `support_agent` lead | none · yes | `error_ref`, `incident`, `record_entry`, `reference_letter` |
| `safety_welfare` | practitioner | E-53 | none here (25's `SLA-WELFARE`) | welfare · `welfare_lead` | `welfare_request` · no | `brief` |
| `privacy` | practitioner, lab, visitor | E-49, S-14 | `SLA-PRIVACY-RESPONSE` (on the privacy request) | privacy · `data_owner` | `privacy_request` · no | `data_export`, `privacy_request` |
| `visitor_general` | visitor | M-16 | `SLA-SUPPORT-HUMAN` | support · `support_agent` | none · yes | — |
| `accessibility` | visitor, practitioner, lab | S-19 | `SLA-SUPPORT-HUMAN` | support · `support_agent` | none · no | — |
| `security_report` | visitor | S-21 | `SLA-SUPPORT-URGENT` | security · `security_admin` | none · no | — |
| `broken_link` | visitor, practitioner, lab | S-06 | none (no promise) | content · `content_designer` | none · no | — |
| `lab_delivery`, `lab_quality`, `lab_standard`, `lab_security`, `lab_billing`, `lab_access`, `lab_other` | lab | L-25 | `SLA-SUPPORT-LAB-P1` … `-P4` by priority (`support.lab_p1_response_hours` 1 [24×7], `support.lab_p2_response_business_hours` 4, `…p3…` 8, `…p4…` 16) | delivery (security → security, billing → finance) · `delivery_lead` (`security_admin`, `finance_approver`) | `lab_quality` → `lab_issue_suggest` · no | `project`, `delivery_batch`, `lab_issue`, `invoice`, `webhook_endpoint`, `incident` |
| `system_rights_message_undelivered` | system | — | `SLA-SUPPORT-URGENT` | support · `support_agent` | none · no | `message`, `account_review`, `ending_notice` |
| `system_webhook_disabled` | system (lab tenant) | L-25 thread | `SLA-SUPPORT-LAB-P3` | delivery · `delivery_lead` | none · no | `webhook_endpoint` |

All targets are **parameters** (`00` §12.3) read with `getParameter(key, at)`; the values above are recommendations from E-53 ("1 business day", "4 business hours"), Ops §0.4 and L-25, pending Ops sign-off. Clock definitions `SLA-SUPPORT-URGENT`, `SLA-SUPPORT-LAB-P1…P4`, `SLA-PRIVACY-RESPONSE` and `SLA-PRIVACY-EXTENSION` are **proposed additions** to 26's catalogue (§11 Q-24-2). Units: `business_hours` (calendar rule `contracting_entity`) for practitioner, visitor and lab P2–P4; `hours` (24×7) for lab P1; `calendar_days` for privacy (statutory periods run in calendar time). None of the support clocks is pausable (`allowed_pause_reasons = '{}'`) except `SLA-PRIVACY-RESPONSE` with `identity_verification_pending`, which needs a `CLOCK/pause` DR (§4.10).

---
## 3. State machines

### 3.1 Ticket (`support.tickets.status`)

"Open" means the next move is ours; "Waiting on you" means it is the requester's (E-54). Every period in `open` or `reopened` has exactly one running clock of the ticket's tier (§3.4).

```mermaid
stateDiagram-v2
  [*] --> open : OpenTicket or OpenPublicTicket or IngestHelpdeskMail / clock round 1 started
  open --> waiting_on_requester : ReplyToTicket staff public [awaits requester] / clock stopped
  open --> open : ReplyToTicket staff public [keep open] / clock stopped, new round started
  open --> open : ReplyToTicket requester or AddInternalNote / no clock change
  waiting_on_requester --> open : ReplyToTicket requester / new round started
  open --> resolved : ResolveTicket staff or requester / clock stopped, reopen window set
  waiting_on_requester --> resolved : ResolveTicket or auto_resolve job [no reply in N days] / reopen window set
  resolved --> reopened : ReopenTicket or requester reply [before reopen_until] / new round started
  resolved --> resolved : RateTicket / rating row
  reopened --> waiting_on_requester : ReplyToTicket staff public [awaits requester] / clock stopped
  reopened --> reopened : ReplyToTicket staff public [keep open] / clock stopped, new round started
  reopened --> resolved : ResolveTicket / clock stopped, reopen window set
  resolved --> [*] : reopen window passed
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|
| — | open | `OpenTicket` (practitioner, lab member), `OpenPublicTicket` (visitor), `IngestHelpdeskMail` / `LogHelpdeskConversation` (email), `OpenSystemTicket` (consumer) | Route active and visible to the audience; requester within `support.open_tickets_max_per_requester` (10) and rate limits; lab route has a priority; links resolvable by the requester; attachments scanned clean; route `redirect_kind` acknowledged (§4.2) | Insert ticket (`ref`), first message, links, `ticket_events.opened`; `platform.StartClock(sla_tier_clock_code, subject ticket)` → `current_clock_id`, `reply_due_at`, `clock_round = 1`; outbox `support.ticket.opened`; 22 acknowledgement with ref, "Reply by" date and channel (E-53 "What happens next"); lab `p1` also pages the security contact and on-call (§4.6) |
| open, reopened | waiting_on_requester | `ReplyToTicket` (staff, `visibility = public`, `awaitsRequester = true`, the default) | Actor holds `support:write` in scope; not the requester; body non-empty | Message `stops_clock = true`; `platform.StopClock(current_clock_id, 'staff_replied')` (outcome `met` or `missed`); `first_human_reply_at` set once; `is_overdue = false`; `ticket_events.status_changed`; outbox `support.ticket.replied` (`author_kind = staff`) → 22 sends the reply with a reply route |
| open, reopened | same | `ReplyToTicket` (staff, public, `awaitsRequester = false`, "We're on it, next update by …") | As above | Clock stopped as above, then `StartClock` round + 1 (an interim reply never leaves an open ticket without a clock); outbox `support.ticket.replied` |
| open, reopened | same | `ReplyToTicket` (requester) or `AddInternalNote` (staff) | Requester owns the ticket; note by staff in scope | Message only; `last_requester_message_at`; requester replies emit `support.ticket.replied` (`author_kind = requester`) for the assignee's in-app notice |
| waiting_on_requester | open | `ReplyToTicket` (requester, in app or by email via `comms.inbound_reply.received`) | Requester owns the ticket; sender matches (22 checks the reply route's sender hash) | Message; `StartClock` round + 1; `ticket_events.status_changed`; outbox `support.ticket.replied` |
| open, reopened, waiting_on_requester | resolved | `ResolveTicket` (staff with `resolutionCode`; requester "Mark as resolved" → `requester_resolved`) | Staff: the last public message is from staff, or `resolutionCode in ('duplicate','spam','routed','withdrawn')`; `routed` requires a `linked` escalation | Running clock stopped (`stop_reason = 'resolved'`; if no staff reply was ever sent the outcome follows `due_at`, so resolving never hides a miss); `resolution_no + 1`, `resolved_at`, `reopen_until = now + support.reopen_window_days`; outbox `support.ticket.resolved` → 22 rating ask |
| waiting_on_requester | resolved | job `support.auto_resolve_waiting` | No requester message for `support.waiting_auto_resolve_days` (7) after a reminder at `support.waiting_reminder_days` (3) | `resolution_code = 'no_response'`; as above |
| resolved | reopened | `ReopenTicket` (requester), or requester reply by email or in app | `now() < reopen_until` | `reopened_count + 1`; `StartClock` round + 1; outbox `support.ticket.reopened` |
| resolved | resolved | `RateTicket` | Requester; no rating yet for this `resolution_no` | `ticket_ratings` row; outbox `support.ticket.rated` (analytics) |
| resolved | (new ticket) | requester reply after `reopen_until` | — | A new ticket with `follow_up_of_ticket_id`, same route and links; the old ticket stays `resolved` |

Not transitions but recorded events: `AssignTicket` (`assigned`), `RerouteTicket` (`rerouted`: route and team change; the running clock is stopped with `stop_reason = 'superseded'` and a new one of the new tier started from the **original** round start, so re-routing cannot buy time, §10.1 I-6), `SetTicketPriority` (`priority_changed`, same clock rule), `EscalateTicket` (`escalated`), clock breach (`overdue`).

### 3.2 Privacy request (`support.privacy_requests.status`)

```mermaid
stateDiagram-v2
  [*] --> received : OpenPrivacyRequest / SLA-PRIVACY-RESPONSE started at receipt
  received --> verifying_identity : identity not verified by session / email code or IDV reuse requested
  received --> in_progress : StartPrivacyRequest [identity verified_session]
  verifying_identity --> in_progress : VerifyPrivacyRequester [verified]
  verifying_identity --> refused : DecidePrivacyRequest refuse [identity failed or no reply] / DR
  in_progress --> extended : ExtendPrivacyRequest [notice before first due, reason] / DR, extension clock
  in_progress --> fulfilled : RecordPrivacyFulfilment [all parts linked] / DR
  in_progress --> partially_fulfilled : DecidePrivacyRequest partial / DR
  in_progress --> refused : DecidePrivacyRequest refuse / DR
  extended --> fulfilled : RecordPrivacyFulfilment / DR
  extended --> partially_fulfilled : DecidePrivacyRequest partial / DR
  extended --> refused : DecidePrivacyRequest refuse / DR
  received --> withdrawn : WithdrawPrivacyRequest
  verifying_identity --> withdrawn : WithdrawPrivacyRequest
  in_progress --> withdrawn : WithdrawPrivacyRequest
  fulfilled --> [*]
  partially_fulfilled --> [*]
  refused --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | received | `OpenPrivacyRequest` (practitioner E-49; lab member; visitor S-14 with Turnstile; staff logging a `privacy@` email with `requester_kind`) | Type valid; for `access` and `erase` by a signed-in account holder, the page first offers the self-service path (10 `RequestDataExport`, E-51) and records the request only if the person still wants a tracked request (§4.10) | Insert; `regime` from 11's residence country (via `profile.GetProfile`) or the form; `StartClock('SLA-PRIVACY-RESPONSE')` target `support.privacy_response_days.<regime>`; companion ticket (route `privacy`) for the conversation; `privacy_request_events.received`; outbox `support.privacy_request.opened` (22 acknowledgement with due date; 10 is a listed consumer in `03`) |
| received | in_progress | `StartPrivacyRequest` (staff `privacy_requests:write`) | `identity_status = 'verified_session'` | `started`; assignee set |
| received | verifying_identity | `RequestPrivacyIdentityCheck` | Visitor, agent, or a session below `aal2` | `identity_status = 'pending'`; 22 sends an email code to the address on the account (never to a new address for an account holder); optional clock pause `identity_verification_pending` with a `CLOCK/pause` DR only where the regime permits (parameter `support.privacy_pause_allowed.<regime>`) |
| verifying_identity | in_progress | `VerifyPrivacyRequester` | Code matched, IDV result reused (11), or agent authorisation document accepted | `identity_checked`; clock resumed if paused (`CLOCK/resume` DR) |
| in_progress | extended | `ExtendPrivacyRequest` | Before the first `due_at`; `extension_reason_code`; requester told the reason (22 template, rights-like p2) | DR `PRIVACY/extend`; first clock stopped `stop_reason = 'extended_with_notice'` (outcome `met`); `StartClock('SLA-PRIVACY-EXTENSION')` target `support.privacy_extension_days.<regime>` |
| in_progress, extended | fulfilled | `RecordPrivacyFulfilment` | Every part linked: `access` → 10 export `ready` (consumer of `iam.data_export.ready`); `erase` → 10 closure `completed` or a documented retention exception; `correct` → owning module's correction reference; `restrict` / `object` → flag set by the owning module | DR `PRIVACY/fulfil` (snapshot of the response text); clock stopped `decided`; outbox `support.privacy_request.decided` |
| in_progress, extended | partially_fulfilled, refused | `DecidePrivacyRequest` | Actor holds `privacy_requests:decide` (`data_owner` or `legal_approver`); refusal and partial need a reason code (`legal_obligation_to_retain`, `manifestly_unfounded`, `identity_not_verified`, `third_party_rights`, `not_our_data`) and reasoning; second approver from Legal (two-person, Ops §0.5 style) | DR `PRIVACY/refuse` or `PRIVACY/partial` with review route (the supervisory authority and how to complain, from the regime's parameter text); clock stopped; outbox `support.privacy_request.decided` |
| received, verifying_identity, in_progress | withdrawn | `WithdrawPrivacyRequest` (requester) | — | Clock stopped `withdrawn_by_requester`; event |

### 3.3 Ticket escalation (`support.ticket_escalations.handoff_state`, append-only rows)

```mermaid
stateDiagram-v2
  [*] --> handed_off : EscalateTicket / requester sees routed line
  handed_off --> linked : target event echoes origin ref, or LinkEscalationResult
  handed_off --> declined_by_requester : requester chooses not to open the pay query or appeal
  handed_off --> withdrawn : WithdrawEscalation staff [wrong target]
  linked --> [*]
  declined_by_requester --> [*]
  withdrawn --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | handed_off | `EscalateTicket` (staff) | Target allowed for the route (§4.5 table); the ticket is not resolved | New row; `ticket_events.escalated`; system message on the thread with the requester label (e.g. "We've routed this to Pay. Open your pay query from the link below so its 5-business-day clock starts"); outbox `support.ticket.escalated` → 22 notifies the target role in-app |
| handed_off | linked | `ops.signal.recorded`, `ops.welfare_request.opened`, `pay.dispute.opened`, `quality.lab_issue.raised` carrying `origin.ref = TK-…` (proposed echo, §11 Q-24-6), or `LinkEscalationResult` (staff) | Result object exists and is in the ticket's tenant scope | New row with `result_ref`; ticket link added; ticket may be resolved with `routed` |
| handed_off | declined_by_requester | `RecordEscalationDeclined` (requester action on E-54, or staff note of a reply) | — | New row; ticket continues as a normal question |
| handed_off | withdrawn | `WithdrawEscalation` | Staff; reason code | New row |

### 3.4 Awaiting-staff clock rounds (26's `platform.sla_clocks` as used here)

Support never edits clocks; it starts and stops them through 26's kernel commands, and 26 publishes the transitions. The table fixes which ticket fact starts and stops which clock.

```mermaid
stateDiagram-v2
  [*] --> running : StartClock on open, requester reply, reopen, interim reply
  running --> stopped : StopClock on public staff reply or resolve
  running --> breached : due passed / overdue escalation
  breached --> stopped : StopClock on public staff reply / outcome missed
  stopped --> [*]
```

| Ticket fact | Clock action | `stop_reason` / outcome |
|---|---|---|
| Ticket opened, reopened, requester replied while `waiting_on_requester`, or staff interim reply with "keep open" | `StartClock(tier code, subject_type 'ticket', subject_id, round)` | — |
| Public staff reply (`stops_clock = true`) | `StopClock` | `staff_replied`; `met` if before `due_at`, else `missed` |
| Resolve while running | `StopClock` | `resolved`; outcome by `due_at` (no free pass) |
| Re-route or priority change | `StopClock` + `StartClock` of the new tier with `started_at` = the round's original start | `superseded` (the old clock never counts as `met`; the reporting view reads the latest clock of the round) |
| AI message, internal note, system message, link, assignment | none | — |
| Breach (`platform.sla_clock.breached`) | none (26 marks it) | Consumer sets `is_overdue`, escalates (§4.7); a later staff reply stops it as `missed`; staff record a breach explanation with `platform.ExplainBreach` before the Ledger freeze |

### 3.5 Account team (`support.account_teams.status`) and member (`support.account_team_members.status`)

```mermaid
stateDiagram-v2
  [*] --> active : SetAccountTeam on tenant activation
  active --> active : SetAccountTeamMember or SetSharedChannel
  active --> archived : ArchiveAccountTeam [tenant offboarded]
  archived --> [*]
```

```mermaid
stateDiagram-v2
  [*] --> active : SetAccountTeamMember / replaces previous holder of the slot
  active --> active : SetAwayPeriod or UpdateMemberHours
  active --> ended : EndAccountTeamMember or slot replaced or staff offboarded
  ended --> [*]
```

| Entity | From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|---|
| team | — | active | `SetAccountTeam` (staff `account_teams:configure`), or on `labs.lab_org.activated`* | One per tenant | Insert; audit; requires a `delivery_lead` member before the first project starts (deploy check against 13's project phase, §10.1 I-12) |
| team | active | active | `SetSharedChannel` (lab admin, `account_team:configure`) | Lab admin acknowledges the warning that content discussed there leaves our platform (L-25 G2); `none` → `slack`/`teams` only by a lab admin | Columns set; audit mirrored to L-19 (26 `RecordAudit` with tenant); outbox `support.account_team.changed` |
| team | active | archived | `ArchiveAccountTeam` | No open lab tickets | — |
| member | — | active | `SetAccountTeamMember` | Staff member active with a grant covering the tenant (delivery lead, security contact) or practitioner at `standards_author`/`panel_lead` level in the project's field (research liaison, via 19 `GetLevel` and 14 `GetStaffing`); practitioner named only with consent | Previous holder of the slot (same project scope) → `ended`; outbox `support.account_team.changed` → 22 notifies lab admins (S-30 `lab_project` category) |
| member | active | active | `SetAwayPeriod`, `UpdateMemberHours` | Away needs an active deputy for the slot | — |
| member | active | ended | `EndAccountTeamMember`, slot replacement, `iam.staff_access.revoked`/`expired` for the tenant | — | Lab sees "Contact changing" for `support.account_team_change_notice_days` (3) if no successor |

### 3.6 Contact route (`support.contact_routes.status`)

```mermaid
stateDiagram-v2
  [*] --> active : sync_contact_routes
  active --> active : sync with new catalogue_version
  active --> retired : sync [route removed from code]
  retired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | active | `support.sync_contact_routes` (deploy job) | Clock definition exists and is active (deploy check) | Insert |
| active | active | sync | — | Columns updated; open tickets keep their pinned route |
| active | retired | sync | No page lists the route | Open tickets keep working; new tickets refused (`SUPPORT.ROUTE_RETIRED`) |

### 3.7 AI answer (`support.ai_answers.status`)

Set once at insert; there are no transitions (feedback columns are not status).

```mermaid
stateDiagram-v2
  [*] --> generated : DraftAiAnswer [sources found and checks pass]
  [*] --> no_confident_answer : DraftAiAnswer [no article above relevance threshold]
  [*] --> blocked : DraftAiAnswer [output check failed]
  [*] --> failed : DraftAiAnswer [provider error or timeout]
  generated --> [*]
  no_confident_answer --> [*]
  blocked --> [*]
  failed --> [*]
```

| From | To | Command | Guard | Side effects |
|---|---|---|---|---|
| — | generated | `DraftAiAnswer` | Feature flag `support.ai_answers` on; route `ai_answer_allowed`; daily limit; ≥ 1 source above `support.ai_min_source_score`; output passes the number, banned-word and PII checks | Row; E-53 shows "Answer drafted by AI" with sources; analytics `help.contact.ai_answer_view` |
| — | no_confident_answer | `DraftAiAnswer` | No source above threshold | Row; page says "We don't have a confident answer. A person will read your message." |
| — | blocked | `DraftAiAnswer` | A check failed (`block_reason`) | Row; nothing shown except the line above |
| — | failed | `DraftAiAnswer` | Provider 4xx/5xx/timeout (`support.ai_timeout_ms`, 8000) | Row; page says the assistant is unavailable; sending is unaffected |

### 3.8 Helpdesk conversation (`support.helpdesk_conversations.status`)

```mermaid
stateDiagram-v2
  [*] --> unmatched : bridge copy of a new support mailbox thread
  [*] --> linked : bridge copy [sender matches one account] / ticket opened
  unmatched --> linked : LogHelpdeskConversation staff / ticket opened or attached
  unmatched --> ignored : IgnoreHelpdeskConversation [spam auto-reply bounce]
  linked --> linked : later bridge copies / messages appended
  ignored --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | linked | `IngestHelpdeskMail` (system, from the bridge) | New `thread_key`; sender hash matches exactly one verified contact point (10 `FindUserByContactHash`*) or the thread is a reply to an existing linked conversation | Ticket opened on route `something_else` (practitioner or lab audience from the account) with `origin_channel = 'helpdesk_email'`; clock started at the email's `Date` header bounded by receipt time (never earlier than 15 minutes before receipt) |
| — | unmatched | `IngestHelpdeskMail` | Sender unknown (visitor) or ambiguous | Visitor ticket opened on `visitor_general` (`requester_email` stored, pii), so the clock starts on receipt; the conversation row stays `unmatched` until staff confirm identity, which only changes what account data may be discussed |
| unmatched | linked | `LogHelpdeskConversation` | Staff confirm the person (verified contact point) | Ticket requester set; event |
| unmatched | ignored | `IgnoreHelpdeskConversation` | Reason code | The visitor ticket resolves `spam` |
| linked | linked | `IngestHelpdeskMail` | Same `thread_key` | Message appended (requester or staff by direction); a staff copy (Auto Bcc) stops the clock like `ReplyToTicket` |

---
