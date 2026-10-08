# 24 · Support

*Module 24 · Code SUP · Schema `support` · Owner: Support (founder at MVP, acting as `support_agent`; a named Practitioner Advocate per D-49; Data owner and Legal for privacy requests) · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | 23 Content & Benchmarks (**OHS**: `SearchHelpArticles`, `GetHelpArticle`, `ListDocuments`; article bodies and account-panel kinds) · 22 Communications (**PL**: `comms.inbound_reply.received` (ticket replies and the static `support@` route, `35` R-149), `comms.message.bounced`, `comms.message.failed`, `comms.webhook_endpoint.disabled` (`35` R-056); **OHS**: `GetInboundMessage`, `GetDeliverabilityStatus`) · 10 Identity & Access (**OHS**: actor, staff grants, `ListEligibleStaff`, `GetDeliveryAddress`, `FindUserByContactHash`, `GetReportingLine`, `ListDeclaredConflicts`; **PL**: `iam.data_export.ready`, `iam.account_deletion.completed`, `iam.lab_member.suspended`) · 18 Standing (**PL**: `standing.account_review.opened`; OHS `GetStandingCentre` summary for chips, `GetConflictRules`, `GetConflictExclusions` (`35` R-085)) · 17 Pay (**OHS**: `GetPayOverview`, `ListPayDisputes` for chips and pay-route guidance) · 20 Open Ledger (**OHS**: `GetLedgerFigure` for the support SLA figure) · 25 Ops (**OHS**: `GetCommitmentStatus` for gated copy; **PL**: `ops.signal.recorded`, `ops.welfare_request.opened` to close escalation loops) · 26 Platform (**SK**: SLA clocks, outbox, audit, files, config parameters, feature flags, idempotency, incidents, reference codes, `IsUnderLegalHold`, `RecordDeletionReceipt`; queries `PreviewDueAt`, `GetServiceStatus` (`35` R-137); RLS helper `app.is_advocate_for` (`35` R-086)) · Anthropic API, Cloudflare Turnstile (**ACL**); no third-party helpdesk (ADR-0021, `35` R-149) |
| Depended on by (downstream) | 18 Standing (**OHS**: `app.is_advocate_for` (RLS helper in schema `app`, owned and migrated by 26, reading this module's `advocate_current`; `35` R-085, R-086), `GetContactOptions` advocate card) · 22 Communications (catalogue types for `support.ticket.replied` and `.resolved`; facts query `GetTicketNotificationFacts`) · 20 Open Ledger (reporting view `support.rv_ticket_first_reply` → LG-SUPPORT-SLA) · 25 Ops / A-01 (reads support queues through queries, `platform.ListAtRiskClocks`, `ops.GetOpsHome`; `35` R-035) · 13 Labs (**OHS**: `ListTicketsLinkedTo` for E-25 "disputed" notices) · 14 Staffing (**OHS**: `ListTicketsLinkedTo` for E-17 "Ask a question") · 16 Quality (**PL**: lab tickets in category `quality` are the MVP intake for lab issues, 16 §4.11) · 10 IAM (`ResetMfaForUser` cites a `TK-` ref) · 23 Content (S-14, S-19, S-21 forms post to `OpenPublicTicket` / `OpenPrivacyRequest`) |
| Commitments enforced | **C8** AI assists, a person decides: AI answers are optional, labelled, sourced, never a gate in front of a person and never stop an SLA clock · **C4 / D-53** Standing items are never tickets: no command here changes Standing state; the Practitioner Advocate reads and helps but never decides · **C5** pay questions about specific lines are routed to a pay query with its own clock; support cannot hold, adjust or release pay · **C14** the safety and welfare route opens 25's welfare request immediately, bypassing AI and ticket queues · **C15** privacy requests carry statutory clocks; minimum data leaves the platform to the LLM; no third-party helpdesk holds support mail (ADR-0021) · **C16, C20, AP5, AP12** lab tickets are tenant-segregated and pseudonymous; no thread ever joins a lab user and a practitioner · **C9** no session replay, screenshots or automatic capture in any support surface · Support SLA honesty (Ops §0.4 `SLA-SUPPORT-HUMAN`, no C-ID): every awaiting-staff period runs a visible clock; breaches are escalated and explained, never hidden |
| Blueprint pages | Primary: E-52, E-53, E-54 (v1; MVP email thread), L-25 · Contributes: M-16 (signed-out contact and SLA), S-06 (broken-link report), S-07 (contact with reference pre-attached), E-39, E-41, E-43 (advocate card, "Talk to a person"), E-49 (privacy requests), E-25 (disagree with a notice), E-17 (ask about an offer), S-04 (lost MFA device route), S-14, S-19, S-21 (forms), A-01 (support queues via clocks) · Primary (provisional IDs, D-85, `35` R-158): **A-31** Ops support desk `ops./support`, **A-32** Ops privacy desk `ops./privacy-requests` |
| Decisions referenced | D-02, D-04, D-08, D-17, D-43, D-49, D-53, D-66, D-73, D-85 |

## 1. Purpose

Support makes sure that **a person can always be reached, with the response time stated before anyone writes in**, and that the answer comes from a person even when AI helps (E-53, C8). It owns tickets and their threads for practitioners, lab users and visitors; the contact routes that set each ticket's SLA clock, routing and context links; the in-app help centre page state (E-52), which assembles articles that 23 Content publishes with personalised "In your account" panels; lab account teams with named contacts, hours and deputies (L-25); the named Practitioner Advocate (D-49); and the intake and tracking of privacy requests with statutory clocks (E-49 "Requests", S-14).

Support does not decide anything about a practitioner. It never opens, decides or changes an account review, appeal, restriction, hold, pay query, challenge or level: those live in 18, 17 and 16 with their own clocks, and a ticket only **links** to them and **routes** the person there (D-53, E-54 Q-5.8). It does not own help content (23), message delivery (22), data export or account deletion (10), T&S cases and welfare requests (25), or lab issues about practitioners' work (16).

### 1.1 Responsibilities
- Tickets (`TK-…`): open from E-53, L-25, error states (S-07), public forms (M-16, S-19, S-21), email (`support@`, through 22's static inbound route, `35` R-149) and system triggers; thread messages; context links; status; assignment; resolution; 14-day reopen window; 1–5 rating (E-54).
- Contact routes: the topic catalogue (E-53 topic picker, L-25 categories and priorities) mapping each topic to an SLA clock definition, routing team, breach escalation role, context-link kinds, AI eligibility and redirects (pay query, Standing pages, welfare, privacy).
- SLA clocks for every awaiting-staff period, through 26's clock commands; overdue escalation to a named role (E-54 "Overdue, escalated to [role]"); the reporting view behind LG-SUPPORT-SLA.
- Labelled AI answers: the optional instant answer before sending (E-53) and staff reply drafts, both sourced from published help articles, stored with model, sources and feedback.
- Escalation hand-offs to the modules that decide: pay query (17), Standing pages and the Advocate (18), T&S signal and welfare (25), account recovery (10), lab issue (16), security incident, content fix (23); each recorded as an append-only escalation row and linked to the resulting object.
- E-52 page state: popular-for-you chips from the practitioner's state, category grid, candid questions, contextual drawer, incident strip, contact line with SLA; "In your account" panels resolved through owning modules' queries.
- Lab account teams (L-25): delivery lead, research liaison, security contact, account executive, deputies, working hours, preferred channel, booking link, the opt-in shared-channel acknowledgement.
- Practitioner Advocate assignments and the RLS helper `app.is_advocate_for` (owned and migrated by 26, `35` R-086), which 18 uses for read access and conflict exclusion.
- Privacy requests (`PV-…`): access, correct, restrict, object, erase; identity check; statutory clocks with extension; fulfilment through 10 and the owning modules; a Decision Record on every outcome.
- The built-in support desk (A-31) is the only staff inbox: there is no third-party helpdesk at MVP (ADR-0021, `35` R-149); inbound `support@` mail opens or threads tickets through `OpenTicketFromEmail` (§4.9).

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
| C4 Reasons and Review (D-53, D-49) | No support command writes to 18's tables or calls a Standing command; route `good_standing` links to the account review and assigns the Advocate; the Advocate's grant is read-only on Standing data and `app.is_advocate_for` feeds 18's `practitioner_advocate_for_subject` exclusion | `support.no_standing_write_path`, `support.advocate_is_excluded_from_deciding` | LG-APPEALS (indirect) |
| C5 Paid in Full, On Time | Route `pay` shows "Open a pay query" for statement lines (17 `SLA-DISPUTE`); support has no pay write permission; a ticket can never create, extend or release a hold | `support.no_pay_write_path`, `support.pay_route_offers_pay_query` | LG-ONTIME (indirect) |
| C14 Protected Assignments | Route `safety_welfare` is shown first-class on E-53, is never behind the AI answer, and submits 25's `OpenWelfareRequest` directly (its own `SLA-WELFARE` clock); no ticket SLA delays it | `support.welfare_route_bypasses_ai_and_queue` | 25 welfare acknowledgement metric |
| C15 Your Data Stays Yours | Privacy requests always start a statutory clock (`SLA-PRIVACY-RESPONSE`); an outcome needs a DR; only the question text and published articles go to the LLM, after a PII scrub, under no-training terms (D-43, ADR-0012); ticket bodies follow the retention schedule (D-08) and are erased on account deletion | `support.privacy_request_starts_statutory_clock`, `support.privacy_outcome_requires_dr`, `support.llm_payload_minimised`, `support.erase_on_account_deletion` | — |
| C16, C20 (AP5, AP12) | Lab tickets carry `lab_org_id` and composite-key children; staff need a grant covering the tenant; lab-facing queries render practitioners only as pseudonyms; no ticket has both a lab requester and a practitioner participant; a lab request about one practitioner's work is converted to a 16 lab issue routed through Referees | `support.lab_ticket_cross_tenant_denied`, `support.lab_ticket_never_exposes_identity`, `support.no_lab_practitioner_shared_thread` | — |
| C9 Output, not keystrokes | Support surfaces collect no replay, screenshots, console logs or device fingerprints; attachments are only files the person chooses; error context is the `ERR-` code and component name | `support.no_automatic_capture` | — |
| Support SLA (Ops §0.4, no C-ID; playbook "a human answers when you write in") | Every `open` or `reopened` ticket has exactly one running clock of its route's tier; breaches escalate to the route's role and need an explanation before the Ledger freeze; the E-53 SLA line renders from the clock parameter and the LG-SUPPORT-SLA figure, never a literal. LG-SUPPORT-SLA carries **no** commitment tag; the contrast line "a human answers when you write in" is a `copy_gate` that goes live only when A-27 signs the `SLA-SUPPORT-HUMAN` target and the metric is `live_internal` (`35` R-017) | `support.open_ticket_has_running_clock`, `support.breach_escalates`, `support.sla_copy_from_parameter` | LG-SUPPORT-SLA |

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
    DESK["A-31 Ops support desk"]
  end
  subgraph sup["24 Support"]
    T["tickets and threads"]
    R["contact routes and clocks"]
    A["AI answers"]
    X["escalations"]
    P["privacy requests"]
  end
  CNT["23 Content articles"]
  COM["22 Comms email, inbound and support@ route"]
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

Typed-ID prefixes added to `00_conventions.md` §3.2 by this module: `tkt` ticket (registered), `tkm` ticket message, `tkl` ticket link, `tke` ticket event, `tkr` ticket rating, `tes` ticket escalation, `crt` contact route, `aia` AI answer, `act` account team (`hdc` helpdesk conversation is withdrawn with the table, `35` R-149), `atm` account team member, `adv` advocate assignment, `pvr` privacy request (declared `prq`; `prq` is 23's press request, `00` §3.2), `pre` privacy request event. Human refs: `TK-<6 Crockford>` (registered) and **`PV-<6 Crockford>`** for privacy requests (new prefix, to register in `00` §3.3).

Storage: bucket `support-attachments` (canonical catalogue `35` R-093: owner 24, path scopes p/t/s, retention category `support_ticket_body`, not backed up), paths `p/<practitioner_id>/support/tickets/<ticket_id>/<file>` (practitioner tickets), `t/<lab_org_id>/support/tickets/<ticket_id>/<file>` (lab tickets), `s/support/tickets/<ticket_id>/<file>` (visitor and system tickets); registered through `platform.RegisterUpload`, structurally scanned (`clean` required) before the message references them; reads only through signed URLs issued after an RLS-checked query.

New staff permissions (registered in `iam.permissions`, `owner_module = 'support'`): `support:read_masked`, `support:read`, `support:write`, `support:reveal_pii`, `support:configure`, `advocacy:read`, `advocacy:write`, `privacy_requests:read`, `privacy_requests:write`, `privacy_requests:decide`, `account_teams:configure`. New lab permissions: `support_tickets:read`, `support_tickets:write`, `support_security:read`, `support_billing:read`, `account_team:configure` (§6.1 maps them to roles).

#### support.contact_routes

The topic catalogue (E-53 topic picker, L-25 categories, public and system routes). Declared in code (`support/routes.ts` in the `support` module package; paths are package paths per `33` §2.3, `35` R-145) and mirrored into this table by the two-phase release sync (validated in `platform.release_preflight` before the traffic switch, applied by `platform.release_sync` after it, `35` R-143), like 22's notification types, so RLS, A-01 and the desk can read it. Class: reference data (written only by the sync). Scope: authenticated read; `anon` read of `audience = 'visitor'` rows. Retention: life of system.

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

One thread per issue. Class: mutable aggregate (status through commands with `lock_version`; history in `ticket_events`). Scope: requester (own), lab members by tenant permission and `visibility`, staff by grant, the assigned Advocate. Retention: metadata `support_ticket_metadata` policy (provisional 36 months after resolution, `is_provisional = true` until D-08, `35` R-132), PII columns erased earlier on account deletion or by the body policy.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | typed prefix `tkt` |
| ref | text | no | UK `uq_tickets__ref`; check (`ref ~ '^TK-[0-9A-HJKMNP-TV-Z]{6}$'`) | Random, not sequential (`00` §3.3) |
| audience | text | no | check in (`practitioner`,`lab`,`visitor`,`system`) | `system` = opened by a consumer for staff follow-up |
| contact_route_id | uuid | no | FK `support.contact_routes(id)` | Pinned at open; re-routing is an event |
| origin_channel | text | no | check in (`in_app`,`public_form`,`support_email`,`system`) | `support_email` = opened from the static `support@` route (`35` R-149; replaces `helpdesk_email`) |
| origin_page_id | text | yes | check (`origin_page_id ~ '^[MEWLAS]-[0-9]{2}$'`) | E-53, L-25, S-07, M-16, S-19, S-21, E-25, E-17, S-04 |
| requester_user_id | uuid | yes | check (`audience in ('visitor','system') or requester_user_id is not null`) | `iam.users(id)` (validated through 10) |
| requester_practitioner_id | uuid | yes | | Set when the requester is a practitioner (drives `subject_practitioner_id` on events) |
| requester_email | text | yes | check (`audience = 'visitor' or requester_email is null`); check (`char_length(requester_email) <= 320`) | **pii:direct**; visitors only (no account), erasable |
| requester_email_sha256 | char(64) | yes | | For inbound support-mail matching and rate limits; kept after erasure |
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

The thread. Class: **insert-only erasable record**: no `UPDATE` grant for `writer_support`; trigger `ticket_messages__insert_only` rejects updates except by `app_retention` setting `body = null`, `redacted_at`, `redaction_receipt_id` (`00` §8.3, §8.4). Scope: requester and lab readers see `public` rows of visible tickets; staff see all rows in scope. Retention: body `support_ticket_body` policy (provisional 13 months after resolution, `35` R-132; D-08), then redacted; row metadata kept with the ticket.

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
| source | text | no | check in (`app`,`email_reply`,`support_email`,`system`) | `support_email` replaces `helpdesk_bridge` (`35` R-149) |
| inbound_message_id | uuid | yes | | 22's `comms.inbound_messages(id)` for email replies |
| email_message_key_sha256 | char(64) | yes | UK partial | `Message-ID` hash for inbound support-mail dedupe (renamed from `helpdesk_message_key_sha256`) |
| recorded_at | timestamptz | no | default now() | |
| recorded_by | uuid | yes | | |
| redacted_at | timestamptz | yes | | |
| redaction_receipt_id | uuid | yes | | `platform.deletion_receipts(id)` |

Indexes: `uq_ticket_messages__ticket_id__seq`; `uq_ticket_messages__email_message_key_sha256` (partial); `ix_ticket_messages__ticket_id__recorded_at`. PII: `body` pii:direct.

#### support.ticket_links

Context chips: the object the ticket is about (E-53 "linking the relevant statement or review automatically"; `03` §3.15). A link is a pointer only; details are always re-read through the owning module's query under the viewer's actor, so a link never widens access. Class: mutable aggregate (insert; soft removal by staff with `removed_at`). Scope: as the ticket; `is_requester_visible = false` links (for example a T&S signal) are staff-only. Retention: as the ticket.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | `tkl` |
| ticket_id | uuid | no | FK `support.tickets(id)` | |
| lab_org_id | uuid | yes | composite FK to the ticket when not null | |
| link_kind | text | no | check in (`statement`,`pay_line`,`pay_dispute`,`brief`,`submission`,`review`,`challenge`,`record_entry`,`reference_letter`,`application`,`qualification_attempt`,`offer`,`engagement`,`engagement_notice`,`ending_notice`,`account_review`,`appeal`,`decision_record`,`data_export`,`privacy_request`,`message`,`error_ref`,`incident`,`project`,`delivery_batch`,`lab_issue`,`invoice`,`webhook_endpoint`,`ts_signal`,`welfare_request`) | `engagement_notice` per 13 Q-11 and `35` R-161 (E-25 "I don't agree" opens a linked ticket that escalates to the Advocate); `offer` per 14 E-17 |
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

Labelled AI output: the requester's optional instant answer (E-53) and staff reply drafts. Never a decision (AP4, C8). Class: **erasable record** (insert, then a single update of feedback fields `was_helpful`, `sent_anyway`, `used_in_message_id` by `writer_support`; trigger enforces that only those columns change). Scope: the requester (own instant answers), staff with `support:read`. Retention: `support_ai_answer` policy (provisional 90 days if not attached to a ticket, `35` R-132; otherwise as the ticket body).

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

#### support.helpdesk_conversations (removed, `35` R-149)

Removed with the Help Scout bridge. There is no third-party helpdesk at MVP (ADR-0021): inbound `support@` mail arrives on 22's static route `support@in.pantheonsai.com` and `OpenTicketFromEmail` opens or threads a ticket directly, keyed by the hash of the root `Message-ID` (`comms.inbound_messages.thread_key`, deduped by `ticket_messages.email_message_key_sha256`). `HelpdeskPort`, `LogHelpdeskConversation`, `RecordHelpdeskReply`, `IgnoreHelpdeskConversation` and `support.helpdesk_bridge_probe` are removed. Live chat (v1, D-53) will use Chatwoot behind a new `ChatPort` (`02` row 10 runner-up).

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
| named_to_client_consent_id | uuid | yes | | 23 `content.consents(id)` of kind `named_to_client` (per client, revocable; added by 23 under `35` R-161) |
| is_deputy | boolean | no | default false | |
| deputy_for_member_id | uuid | yes | FK `support.account_team_members(id)`; check (`is_deputy = (deputy_for_member_id is not null)`) | |
| working_days | smallint[] | no | default `'{1,2,3,4,5}'`; check (`working_days <@ '{1,2,3,4,5,6,7}'`) | ISO weekdays |
| hours_start | time | no | default `'09:00'` | Local to `time_zone` |
| hours_end | time | no | default `'17:00'`; check (`hours_end > hours_start`) | |
| time_zone | text | no | | IANA |
| preferred_channel | text | no | default `'in_app'`; check in (`in_app`,`email`,`shared_channel`) | `shared_channel` only when the team's `shared_channel_kind <> 'none'` (domain rule) |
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

Projection of the current advocate per scope, rebuilt from `advocate_assignments` in the same transaction as each insert (and by `support.rebuild_advocate_current`). Class: projection. Scope: staff `advocacy:read`; read by `app.is_advocate_for`. Retention: rebuilt.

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

Data-subject requests (E-49 "Requests", S-14 rights form, `privacy@` mail logged by staff). Class: mutable aggregate (history in `privacy_request_events`). Scope: the requester (own), staff with `privacy_requests:read`. Retention: `privacy_request_record` policy (provisional 3 years after closure, as evidence of compliance, `35` R-132; D-08), description erased earlier on account deletion except the facts needed to prove the response.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | `pvr` |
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
| `app.is_advocate_for(practitioner_id uuid) returns boolean` (was `support.is_advocate_for`; lives in schema `app`, owned and migrated by 26 with the other RLS helpers, reads this module's `advocate_current`; `35` R-085, R-086) | `stable security definer`, `set search_path = ''` | True when `advocate_current` has a `scope_kind = 'practitioner'` row for the argument whose `advocate_staff_member_id` is the caller's staff member and the caller holds an active `practitioner_advocate` grant (`app.staff_can('advocacy:read')`). Used by 18's `account_reviews__select__advocate` policy and conflict rule `practitioner_advocate_for_subject` |
| `support.is_advocate_for_ticket(ticket_id uuid) returns boolean` | `stable security definer` | `app.is_advocate_for(t.requester_practitioner_id)` for the ticket's requester; false for lab and visitor tickets |
| `support.can_read_ticket(ticket_id uuid) returns boolean` | `stable security definer` | Shared predicate for child-table policies (§6.2), so messages, links and events never disagree with the ticket's visibility |
| `support.rv_ticket_first_reply` | view, `security_invoker = true`, select to `app_system` only | One row per ticket and clock round: `ticket_id`, `audience`, `route_key`, `lab_org_id`, `clock_round`, `clock_id`, `clock_code`, `opened_at`, `first_human_reply_at`, `due_at`, `outcome`, `breached_at`, `recorded_at`; built from `ticket_events` and 26's clock history (20 §2.4 rules 1–6). LG-SUPPORT-SLA reads `clock_round = 1` and audiences `practitioner`, `visitor`; the metric has no commitment tag (`35` R-017) |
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
| `lab_delivery`, `lab_quality`, `lab_standard`, `lab_security`, `lab_billing`, `lab_access`, `lab_other` | lab | L-25 | `SLA-SUPPORT-LAB-P1` … `-P4` by priority (`support.lab_p1_response_hours` 1 in working hours; out of hours L-25 renders `support.lab_p1_out_of_hours_target`, set at MVP to "next 8 hours, best effort", `35` R-163; `support.lab_p2_response_business_hours` 4, `…p3…` 8, `…p4…` 16) | delivery (security → security, billing → finance) · `delivery_lead` (`security_admin`, `finance_approver`) | `lab_quality` → `lab_issue_suggest` · no | `project`, `delivery_batch`, `lab_issue`, `invoice`, `webhook_endpoint`, `incident` |
| `system_rights_message_undelivered` | system | — | `SLA-SUPPORT-URGENT` | support · `support_agent` | none · no | `message`, `account_review`, `ending_notice` |
| `system_webhook_disabled` | system (lab tenant) | L-25 thread | `SLA-SUPPORT-LAB-P3` | delivery · `delivery_lead` | none · no | `webhook_endpoint` |

All targets are **parameters** (`00` §12.3) read with `getParameter(key, at)`; the values above are recommendations from E-53 ("1 business day", "4 business hours"), Ops §0.4 and L-25, pending Ops sign-off. Clock definitions `SLA-SUPPORT-URGENT`, `SLA-SUPPORT-LAB-P1…P4`, `SLA-PRIVACY-RESPONSE` and `SLA-PRIVACY-EXTENSION` are seeded by 26 from the canonical `31` §9.7 catalogue (`35` R-136; §11 Q-24-2 resolved); they carry no C-ID. Units: `business_hours` (calendar rule `contracting_entity`) for practitioner, visitor and lab P2–P4; `hours` for lab P1 (the 24×7 promise needs the responder-licence trigger, `35` R-150, R-163); `calendar_days` for privacy (statutory periods run in calendar time). None of the support clocks is pausable (`allowed_pause_reasons = '{}'`) except `SLA-PRIVACY-RESPONSE` with `identity_verification_pending`, which needs a `CLOCK/pause` DR (§4.10).

---
## 3. State machines

### 3.1 Ticket (`support.tickets.status`)

"Open" means the next move is ours; "Waiting on you" means it is the requester's (E-54). Every period in `open` or `reopened` has exactly one running clock of the ticket's tier (§3.4).

```mermaid
stateDiagram-v2
  [*] --> open : OpenTicket or OpenPublicTicket or OpenTicketFromEmail / clock round 1 started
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
| — | open | `OpenTicket` (practitioner, lab member), `OpenPublicTicket` (visitor), `OpenTicketFromEmail` (system, static `support@` route, `35` R-149), `OpenSystemTicket` (consumer) | Route active and visible to the audience; requester within `support.open_tickets_max_per_requester` (10) and rate limits; lab route has a priority; links resolvable by the requester; attachments scanned clean; route `redirect_kind` acknowledged (§4.2) | Insert ticket (`ref`), first message, links, `ticket_events.opened`; `platform.StartClock(sla_tier_clock_code, subject ticket)` → `current_clock_id`, `reply_due_at`, `clock_round = 1`; outbox `support.ticket.opened` (22 sends `support.ticket_acknowledged` with the ref and "Reply by" date, also shown on E-53's sent state; lab `p1` tickets page the account team through `staff.lab_p1_page` and `staff.lab_p1_security_page`, §4.6; integration round 2) |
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
| — | received | `OpenPrivacyRequest` (practitioner E-49; lab member; visitor S-14 with Turnstile; staff logging a `privacy@` email with `requester_kind`) | Type valid; for `access` and `erase` by a signed-in account holder, the page first offers the self-service path (10 `RequestDataExport`, E-51) and records the request only if the person still wants a tracked request (§4.10) | Insert; `regime` from 11's residence country (via `profile.GetProfile`) or the form; `StartClock('SLA-PRIVACY-RESPONSE')` target `support.privacy_response_days.<regime>`; companion ticket (route `privacy`) for the conversation; `privacy_request_events.received`; outbox `support.privacy_request.opened` (22 sends `support.privacy_request_received` with the due date; 10 does not subscribe, `35` R-049; E-49 "Requests" shows the due date) |
| received | in_progress | `StartPrivacyRequest` (staff `privacy_requests:write`) | `identity_status = 'verified_session'` | `started`; assignee set |
| received | verifying_identity | `RequestPrivacyIdentityCheck` | Visitor, agent, or a session below `aal2` | `identity_status = 'pending'`; 22 sends an email code to the address on the account (never to a new address for an account holder); optional clock pause `identity_verification_pending` with a `CLOCK/pause` DR only where the regime permits (parameter `support.privacy_pause_allowed.<regime>`) |
| verifying_identity | in_progress | `VerifyPrivacyRequester` | Code matched, IDV result reused (11), or agent authorisation document accepted | `identity_checked`; clock resumed if paused (`CLOCK/resume` DR) |
| in_progress | extended | `ExtendPrivacyRequest` | Before the first `due_at`; `extension_reason_code`; requester told the reason in the same command by a public staff message on the companion ticket (sent by 22 as `support.ticket_reply`) | DR `PRIVACY/extend`; first clock stopped `stop_reason = 'extended_with_notice'` (outcome `met`); `StartClock('SLA-PRIVACY-EXTENSION')` target `support.privacy_extension_days.<regime>` |
| in_progress, extended | fulfilled | `RecordPrivacyFulfilment` | Every part linked: `access` → 10 export `ready` (consumer of `iam.data_export.ready`); `erase` → 10 closure `completed` or a documented retention exception; every erasure step first calls `platform.IsUnderLegalHold(scope)` and held rows get a `held` receipt instead of being erased (`35` R-122); `correct` → owning module's correction reference; `restrict` / `object` → flag set by the owning module | DR `PRIVACY/fulfil` (snapshot of the response text); clock stopped `decided`; outbox `support.privacy_request.decided` |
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
| — | handed_off | `EscalateTicket` (staff) | Target allowed for the route (§4.5 table); the ticket is not resolved | New row; `ticket_events.escalated`; system message on the thread with the requester label (e.g. "We've routed this to Pay. Open your pay query from the link below so its 5-business-day clock starts"); outbox `support.ticket.escalated` (the target role sees it on the desk; 22's `staff.ticket_escalated` from v1) |
| handed_off | linked | `ops.signal.recorded`, `ops.welfare_request.opened`, `pay.dispute.opened`, `quality.lab_issue.raised` carrying `origin.ref = TK-…` (optional `origin {module, ref}` input on 25 `RecordSignal`, 17 `OpenPayDispute`, 16 `RaiseLabIssue`, 25 `OpenWelfareRequest`, echoed in their events, `35` R-162), or `LinkEscalationResult` (staff) until the echo ships | Result object exists and is in the ticket's tenant scope | New row with `result_ref`; ticket link added; ticket may be resolved with `routed` |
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
| team | — | active | `SetAccountTeam` (staff `account_teams:configure`), or on `labs.lab_org.created` | One per tenant | Insert; audit; requires a `delivery_lead` member before the first project starts (deploy check against 13's project phase, §10.1 I-12) |
| team | active | active | `SetSharedChannel` (lab admin, `account_team:configure`) | Lab admin acknowledges the warning that content discussed there leaves our platform (L-25 G2); `none` → `slack`/`teams` only by a lab admin | Columns set; audit mirrored to L-19 (26 `RecordAudit` with tenant); outbox `support.account_team.changed` |
| team | active | archived | `ArchiveAccountTeam` | No open lab tickets | — |
| member | — | active | `SetAccountTeamMember` | Staff member active with a grant covering the tenant (delivery lead, security contact) or practitioner at `standards_author`/`panel_lead` level in the project's field (research liaison, via 19 `GetLevel` and 14 `GetStaffing`); practitioner named only with consent | Previous holder of the slot (same project scope) → `ended`; outbox `support.account_team.changed` (L-25 and L-01 read the team through `GetLabSupport`; 22 and 13 struck per `35` R-032) |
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
| — | active | `support.sync_contact_routes` (two-phase release sync, `35` R-143) | Clock definition exists and is active (checked in `platform.release_preflight`) | Insert (applied by `platform.release_sync`) |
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

### 3.8 Helpdesk conversation (removed, `35` R-149)

No state machine: `support.helpdesk_conversations` is removed with the Help Scout bridge (ADR-0021). Inbound `support@` mail follows the ticket state machine (§3.1) from `OpenTicketFromEmail` (§4.9).

---
## 4. Key workflows

### 4.1 Help centre (E-52): one content source, personalised panels

```mermaid
sequenceDiagram
  autonumber
  participant P as Practitioner
  participant E52 as E-52 page Server Component
  participant SUP as SUP GetHelpHome
  participant CNT as CNT
  participant OWN as Owning modules 17 18 12 14
  participant PLT as PLT incidents
  P->>E52: open /help or the drawer on page X
  E52->>SUP: GetHelpHome pageId X
  SUP->>CNT: ListDocuments help categories, candid questions
  SUP->>OWN: chip rule queries under the practitioner actor
  Note over SUP,OWN: GetPayOverview next pay date, standing summary, application status, open offers
  SUP->>PLT: GetServiceStatus active incidents
  SUP-->>E52: chips, grid, candid list, incident strip, contact line with SLA
  P->>E52: search when am I paid
  E52->>CNT: SearchHelpArticles query
  CNT-->>E52: ranked articles with snippets
  P->>E52: open article
  E52->>CNT: GetHelpArticle slug
  E52->>OWN: resolve AccountPanel kinds, e.g. next_pay_date via 17
  E52-->>P: summary box, steps, In your account panel, Still stuck with SLA
```

1. `GetHelpHome` is a read-only composition. Chip rules live in code (`support/help-chips.ts` in the module package, `35` R-145), each `{ruleKey, query, condition, articleRoute}`: next pay date within `support.chip_pay_date_days` (3) → "When will I be paid?"; open account review → "How account reviews work"; open offer → "Questions about an offer"; application undecided → "What happens after I apply"; open pay query → "How pay queries work". At most `support.chip_max` (4) chips, ordered by rule priority.
2. Each owning query is called inside the same actor-bound read transaction; a failure degrades only that chip or panel (section variant of S-07, P7), never the page.
3. The contextual drawer passes the current page ID; 23's document frontmatter `context_page_ids` selects the articles (`35` R-161, §11 Q-24-8 resolved). Pages with no tagged article fall back to `SearchHelpArticles` with the page's registered keywords from `help-chips.ts`, and the drawer always shows "Contact a person".
4. The contact line reads `GetContactOptions` (§4.2), so every article and empty search shows the human SLA from the same parameter as E-53.
5. Incident strip: when `platform.GetServiceStatus` (26 public query, `35` R-137) returns an open incident affecting a component the practitioner uses, E-52 and E-53 show the S-12 strip with the last update time.
6. Feedback ("Was this helpful?") is 23's `RecordArticleFeedback`; Support only reads `GetContentHealth` for the desk.
7. Restricted practitioners (D-04): E-52, E-53 and E-54 are never inside a restriction scope (§10.1 I-9); the limited-access shell keeps "Help".

### 4.2 Contact a person (E-53): topic, redirects, optional AI, send

```mermaid
sequenceDiagram
  autonumber
  participant P as Practitioner
  participant E53 as E-53 page
  participant SUP as SUP
  participant OTS as OTS
  participant PLT as PLT clocks
  participant OB as Outbox
  participant COM as COM
  P->>E53: open /help/contact from article, error state or Standing page
  E53->>SUP: GetContactOptions
  SUP-->>E53: routes with reply-by preview per tier, advocate card, incident banner
  P->>E53: choose topic
  alt topic safety_welfare
    E53->>OTS: OpenWelfareRequest sourcePageId E-53
    OTS-->>P: acknowledged route with SLA-WELFARE date
  else topic pay or good_standing
    E53->>SUP: PreviewTicketContext route
    SUP-->>E53: context chips and redirect card, pay query or Standing pages
    P->>E53: keep writing to a person
  end
  opt person asks for an instant answer
    E53->>SUP: DraftAiAnswer requester_instant
    SUP-->>E53: labelled answer with sources, or no confident answer
  end
  P->>E53: Send to our team
  E53->>SUP: OpenTicket route, subject, body, links, files, aiAnswerId
  rect rgb(240,240,240)
    Note over SUP,OB: one transaction
    SUP->>SUP: insert ticket, message, links, event opened
    SUP->>PLT: StartClock tier code
    SUP->>OB: support.ticket.opened
  end
  Note over OB,COM: 22 sends support.ticket_acknowledged to the requester
  SUP-->>E53: sent state with TK ref, reply-by date and link to E-54
```

1. **Entry context.** Every entry point passes what it knows: S-07 passes `errorRefCode` and component; E-41/E-43 pass `accountReviewId`; E-30/E-32 pass `statementId`; E-17 passes `offerId`; E-25 passes `engagementNoticeId`. `PreviewTicketContext` resolves each into a chip **through the owning module's query as the practitioner**, so only objects they can see become links.
2. **Reply-by preview.** `GetContactOptions` returns, per route, the due instant that a clock started now would get (`platform.PreviewDueAt(clockCode, now)`, 26's pure business-calendar query, `35` R-137), rendered in the viewer's time zone: "Reply by Mon 09:00 your time" outside hours (E-53 states). It also returns the LG-SUPPORT-SLA figure (value, n, as-of) from 20, or "Not enough tickets yet to publish" below k.
3. **Redirect cards (fail open to a person).** `pay` shows "Is this about specific lines on a statement? Open a pay query: it has its own 5-business-day decision clock" (17 `SLA-DISPUTE`, parameter text from 17). `good_standing` with an open account review shows "Your review: respond or request a review on its page" (E-41/E-42) and the Advocate's name; the person may still send. The card never blocks sending (C8, P2).
4. **Safety and welfare** never creates a ticket: the page calls 25's `OpenWelfareRequest` (one Server Action, 25's command), which hides content and alerts the Welfare lead under `SLA-WELFARE` (C14).
5. **AI answer** (§4.3) is opt-in behind a collapsed control; sending is enabled whether or not it was opened. If the person found the answer useful and does not send, the AI answer row records `was_helpful = true`, `sent_anyway = false` (E-53 "share resolved by AI answer" metric).
6. **Send.** `OpenTicket` validates route, size (`support.message_max_chars`), attachments (≤ 5, scan `clean`), rate limits (KV per user + Postgres counter), and writes everything in one transaction with `StartClock`. If `aiAnswerId` is present and the person chose "include the AI answer in my message", the answer is copied into the thread as an `author_kind = 'ai'` message labelled "Answer drafted by AI", so staff see what the person already read.
7. **Failure paths.** Clock start fails (no active definition) → the transaction rolls back and the page shows S-07 with "Your message did not go through. Your text is still here" (forms keep values without JS). A dependency down for a chip → chip omitted. 22 down → ticket exists, and E-53's sent state already shows the ref and reply-by date (AP13).
8. **Visitors** (M-16 signed-out, S-19, S-21) use `OpenPublicTicket` with Turnstile, `support.visitor_tickets_per_email_per_day` (3) and an email reply route. Staff never disclose account data on a visitor ticket; if the person has an account they are asked to sign in and write from E-53 (§10.2).

### 4.3 Labelled AI answer (requester instant answer and staff draft)

```mermaid
sequenceDiagram
  autonumber
  participant U as Requester or staff
  participant SUP as SUP DraftAiAnswer
  participant CNT as CNT SearchHelpArticles
  participant LLM as Anthropic API via SupportAnswerModel port
  participant DB as support.ai_answers
  U->>SUP: question text, route, ticket id for staff drafts
  SUP->>SUP: flag, route allows AI, daily limit, scrub emails phones IDs
  SUP->>CNT: SearchHelpArticles scrubbed question, top k
  alt no source above threshold
    SUP->>DB: insert no_confident_answer
    SUP-->>U: no confident answer, a person will read it
  else sources found
    SUP->>LLM: system prompt, published article texts, scrubbed question
    LLM-->>SUP: answer citing source ids
    SUP->>SUP: checks numbers in sources, banned words, PII echo, citations valid
    alt checks pass
      SUP->>DB: insert generated with model and sources
      SUP-->>U: Answer drafted by AI with source links
    else check fails
      SUP->>DB: insert blocked with reason
      SUP-->>U: no confident answer line
    end
  end
```

1. **No external call inside a transaction** (`00` §10): the LLM call runs before the insert transaction; the result is inserted afterwards. A timeout (`support.ai_timeout_ms`) inserts `failed`.
2. **Minimum data out (C15, D-43, ADR-0012).** Sent: the scrubbed question and the text of published help articles (public content). Never sent: account data, chips, attachments, ticket history from other people, lab tickets (lab routes have `ai_answer_allowed = false`), Standing, welfare, privacy or security routes. Staff drafts send the requester's messages on that ticket only, scrubbed, and only on AI-eligible routes. The Anthropic account runs with the no-training terms confirmed (`02` §7 row 18).
3. **Grounding rules.** The prompt requires answers built only from the provided articles, citing their IDs; the post-check rejects any numeral (amount, day count, percentage) not present verbatim in a cited article (CLAUDE.md rule 5: no invented statistics), any banned lexicon word (A-30 list), any echoed email or phone, and citations to articles not supplied.
4. **Labels.** Requester view: "Answer drafted by AI. A person still gets your message if you send it" (E-53). Staff draft view: the draft is editable; sending sets `ai_assisted = true`, and the requester sees "Drafted with AI help, reviewed by Sam · Support" (A-30 rule that AI-written practitioner replies are labelled).
5. **Model.** `support.ai_answer_model` (default `claude-opus-5-5`, `02` row 29); the per-route model choice is the founder's after an eval. Spend alert at the `02` trigger (> $50/month); kill switch is the feature flag. Prompt caching applies to the stable system prompt.
6. **Never a decision.** An AI answer cannot resolve, route, prioritise, escalate or close a ticket, and its message cannot stop a clock (I-3).

### 4.4 Staff reply and the email thread (MVP E-54 by email, v1 in app)

```mermaid
sequenceDiagram
  autonumber
  participant S as Support agent
  participant DESK as A-31 Ops support desk
  participant SUP as SUP
  participant PLT as PLT clocks
  participant OB as Outbox
  participant COM as COM
  participant R as Requester
  S->>DESK: open next item from A-01 or the desk queue
  DESK->>SUP: GetTicket with masked requester, links resolved under staff actor
  S->>DESK: write reply, optional AI draft
  DESK->>SUP: ReplyToTicket public, awaitsRequester true
  rect rgb(240,240,240)
    Note over SUP,OB: one transaction
    SUP->>SUP: message seq n, stops_clock true, status waiting_on_requester
    SUP->>PLT: StopClock staff_replied
    SUP->>OB: support.ticket.replied
  end
  OB->>COM: Notify support.ticket_reply with reply route
  COM->>R: email reply-to r-token at in.pantheonsai.com and in-app notice
  R->>COM: email reply
  COM->>OB: comms.inbound_reply.received target ticket
  OB->>SUP: consumer
  SUP->>COM: GetInboundMessage
  SUP->>SUP: ReplyToTicket as requester, status open
  SUP->>PLT: StartClock next round
```

1. The desk queue (`GetSupportQueue`) lists tickets by team and scope, ordered by `reply_due_at`; A-01 shows the same items through queries over the clocks (`platform.ListAtRiskClocks`, `ops.GetOpsHome`; `35` R-035), and "Open next item" redirects to `ops./support/:ref` with an assign intent (`AssignTicket` runs there, 25 §4.11).
2. `GetTicket` masks requester PII by default; `RevealTicketRequester` needs `support:reveal_pii` and a purpose (`support_request`), writes `RecordAudit`, and is never available on lab tickets for practitioner identity (there is none on them).
3. Context links render through owning queries as the staff member, so a support agent without a tenant grant sees "Brief BR-7K2QMA · not in your access scope" rather than its content (C16, A-29).
4. At MVP E-54 is v1, so the email **is** the thread (E-54 note). The in-app notice links to E-54 once it ships; before then it links to E-53's sent state and the email carries the full reply.
5. Failure paths: inbound reply from another address → 22 rejects with one automatic reply (22 §10.2); inbound to an expired route → 22 rejects and points to E-53; inbound after the reopen window → a follow-up ticket (§3.1); requester email bounced → `requester_unreachable` banner and staff see the in-app channel only (§4.11).

### 4.5 Escalation to Standing, Pay, T&S and the other deciding modules

Support routes; the target module decides under its own clock. The table is the allowed-target matrix enforced by `EscalateTicket`.

| Situation in the ticket | Target (`target_kind`) | How the hand-off happens | Who decides, under which clock |
|---|---|---|---|
| Specific statement lines look wrong | `pay_query` | Staff send the deep link `E-32?lines=…&fromTicket=TK-…`; the practitioner opens the query (only they or `finance_preparer` may, 17 `OpenPayDispute`) | 17, `SLA-DISPUTE` (C5) |
| General pay question needing finance | `finance_review` | Reassign to team `finance` (`AssignTicket`) | Finance answers in the ticket; clock unchanged |
| About an open account review, appeal or ending | `standing_pages` and `standing_advocate` | Link the review; assign the Advocate; the Advocate may post information on the practitioner's behalf with their consent (18 `AddAppealInformation`, labelled) | 18, `SLA-APPEAL` (C4). The ticket never holds the decision (D-53) |
| A practitioner reports misconduct, impersonation, harassment or a confidentiality breach | `ts_signal` | Staff open 25's `RecordSignal` (support_agent may, 25 §5.1) prefilled from the ticket; staff-only link | 25 triage; any restriction later goes through 18 with notice (C4) |
| Harmful content or distress | `welfare_request` | Staff open 25's `OpenWelfareRequest` (or redirect the practitioner to E-56) | 25, `SLA-WELFARE` (C14) |
| Lost MFA device | `account_recovery` | Ticket ref passed to 10 `ResetMfaForUser` by `security_admin` after 11 IDV re-verification | 10 (DR `ACCESS/mfa_reset`) |
| Lab reports a problem with one practitioner's work, a clause or the Standard | `lab_issue` | Delivery lead records it with 16 `RaiseLabIssue` (MVP fallback until L-14, 16 §4.11 step 3); never a message to the practitioner (C20) | 16, routed through Referees |
| Lab P1 data exposure or suspected breach | `security_incident` | `security_admin` declares an incident (26 incident, 30 incident runbook); lab security contact paged | Security admin; L-20 incident status |
| Privacy right | `privacy_request` | `OpenPrivacyRequest` from the ticket (§4.10) | Data owner / Legal, statutory clock |
| Help article wrong or missing | `content_fix` | Content task (`content.review_due` style) to the article owner | 23 |
| Lab delivery question | `delivery_lead` | Reassign to the account team's delivery lead | Delivery lead in the ticket |

```mermaid
sequenceDiagram
  autonumber
  participant S as Support agent
  participant SUP as SUP
  participant OB as Outbox
  participant OTS as OTS RecordSignal
  participant P as Practitioner
  S->>SUP: EscalateTicket target ts_signal
  rect rgb(240,240,240)
    Note over SUP,OB: transaction 1 in 24
    SUP->>SUP: escalation handed_off, staff-only, system note internal
    SUP->>OB: support.ticket.escalated
  end
  S->>OTS: RecordSignal sourceKind support_ticket, origin ref TK
  OTS->>OB: ops.signal.recorded with origin ref
  OB->>SUP: consumer
  SUP->>SUP: escalation linked, staff-only link to the signal
  S->>SUP: ReplyToTicket public, thanks, we have passed this to the right team
  Note over P: the practitioner never sees the signal or case, only that it was passed on
```

1. Two commands, two transactions, as `00` §2.6 requires: 24 never calls 25's command. The Ops console form issues 25's command as its own Server Action.
2. If the target event does not echo the origin (until the optional `origin {module, ref}` input of `35` R-162 ships in 25, 17 and 16), staff attach the result with `LinkEscalationResult`.
3. A Standing-related ticket may stay open as a conversation; it is resolved with `routed` only after the person has the review page link and knows the Advocate.
4. Failure: the target command fails (for example `PAY` outside the dispute window) → the escalation stays `handed_off`; staff explain the alternative (an appeal on the statement where 17 allows it) and withdraw the escalation.

### 4.6 Lab support (L-25): named team, priorities, out-of-hours P1

```mermaid
sequenceDiagram
  autonumber
  participant L as Lab user
  participant L25 as L-25 page
  participant SUP as SUP
  participant PLT as PLT clocks
  participant OB as Outbox
  participant COM as COM
  participant ON as On-call staff and security contact
  L->>L25: open /support from a project
  L25->>SUP: GetLabSupport projectId
  SUP-->>L25: team cards with hours, deputy if away, threads, status, articles
  L->>L25: New request category security, priority P1, description
  L25->>SUP: OpenTicket lab_security p1
  rect rgb(240,240,240)
    Note over SUP,OB: one transaction
    SUP->>SUP: ticket visibility lab_security, tenant keys
    SUP->>PLT: StartClock SLA-SUPPORT-LAB-P1 hours 24x7
    SUP->>OB: support.ticket.opened priority p1
  end
  Note over OB,ON: 22 pages the delivery lead and security contact, staff.lab_p1_page
  ON->>SUP: desk queue shows the P1 at the top
  SUP-->>L25: sent state with TK ref and reply by time
```

1. `GetLabSupport` returns the account team (staff by name and role; a practitioner research liaison as "Referee, Cardiology · P-7Q2K" unless named with consent), each card's local hours and "available now" state, the response target for each priority (from parameters), preferred channel, booking link (Cal.com), the deputy when the member is away, the tenant's threads (visibility-filtered), inline service status for the tenant (`platform.GetServiceStatus(component?, lab_org_id?)`, `35` R-137) and lab help articles (23 `ListDocuments(audience = 'lab')` with lab categories `lab_delivery`, `lab_quality`, `lab_security`, `lab_billing`, `lab_access`, `35` R-161).
2. Priority definitions are shown on the form (P1 = data exposure or production stopped). Staff may change priority with a reason code (`SetTicketPriority`), recorded as an event and visible to the lab.
3. **Out of hours.** P2–P4 run business hours, so L-25 shows "next business hour" for those. For P1 out of hours L-25 renders the target from parameter `support.lab_p1_out_of_hours_target`, set at MVP to what one founder with email and push can meet ("next 8 hours, best effort"); a 24×7 one-hour promise needs the responder-licence trigger (`02` row 17, `35` R-150, R-163) and is never shown before it (L-25 copy, BP06).
4. **No practitioner in lab threads (C20, AP12).** If a lab request is about one practitioner ("P-7Q2K keeps misreading clause 4"), the delivery lead converts it with `EscalateTicket(lab_issue)` → 16 `RaiseLabIssue`; the lab sees "Routed to the Referee team"; the practitioner never sees the lab's wording (16 §4.11).
5. **Shared Slack or Teams channel** is opt-in per lab: a lab admin acknowledges the warning; staff may still not paste item content, practitioner identifiers or recipes there (account-team policy); the channel is only a convenience, and SLA clocks run only on tickets.
6. Failure: no active delivery lead for the project → L-25 shows the org-wide delivery lead or the account executive, and an A-01 configuration alert is raised (§7 `support.check_account_team_coverage`).

### 4.7 SLA breach and overdue escalation

```mermaid
sequenceDiagram
  autonumber
  participant PLT as PLT clock sweep
  participant OB as Outbox
  participant SUP as SUP breach consumer
  participant COM as COM
  participant OTS as OTS A-01 queries
  participant R as Requester
  PLT->>OB: platform.sla_clock.at_risk clock of ticket
  OB->>SUP: mark at risk on the desk queue
  PLT->>OB: platform.sla_clock.breached
  OTS->>PLT: ListAtRiskClocks shows breached, needs explanation
  OB->>SUP: consumer
  SUP->>SUP: is_overdue true, overdue_escalated_role from route, event overdue
  SUP->>OB: support.ticket.overdue
  Note over OB,COM: 22 sends support.ticket_overdue and staff.ticket_overdue
  R->>SUP: E-54 or email shows Overdue, escalated to Delivery lead
```

1. The breach consumer handles only clocks with `owner_module = 'support'` and `subject_type in ('ticket','privacy_request')`.
2. The requester sees the escalation honestly (E-54 "Overdue, escalated to [role]"); for practitioners at MVP an in-app notice says the same.
3. Every breached clock needs `platform.ExplainBreach` (reason code and a footnote without personal data) before the quarterly freeze; A-01 lists unexplained ones (25 §4.11). Explanations never change the outcome (`missed`).
4. Privacy request breach → `privacy_request_events.clock_breached`, an alert to `data_owner` and `legal_approver`, and the A-27 C15 health input.

### 4.8 Practitioner Advocate assignment

```mermaid
sequenceDiagram
  autonumber
  participant STD as STD
  participant OB as Outbox
  participant SUP as SUP advocate consumer
  participant IAM as IAM ListEligibleStaff
  participant COM as COM
  participant ADV as Practitioner Advocate
  STD->>OB: standing.account_review.opened practitioner, case origin
  OB->>SUP: consumer
  SUP->>SUP: current advocate for practitioner, else field rule, else default rule
  SUP->>STD: GetConflictExclusions for the case
  alt advocate excluded on this case
    SUP->>IAM: ListEligibleStaff role practitioner_advocate
    SUP->>SUP: assign a non-excluded advocate, reason conflict_detected
  else not excluded
    SUP->>SUP: ensure practitioner-scope assignment row exists
  end
  SUP->>OB: support.advocate.case_notified
  Note over OB,COM: 22 sends staff.advocate_case_opened, the desk advocacy tab lists the case
  ADV->>STD: reads E-41 data through account_reviews__select__advocate
```

1. Field and default rows are routing rules; a practitioner-scope row is written when a case opens, when the practitioner first writes on `good_standing`, or by `AssignAdvocate`. Only practitioner-scope rows grant read access (`app.is_advocate_for`, `35` R-086), so the Advocate reads exactly the people they help.
2. **Never the decider.** 18's conflict rule `practitioner_advocate_for_subject` excludes the current advocate from deciding the case; conversely 24 refuses to assign as advocate anyone 18 lists as excluded for having made or approved the original decision (`standing.GetConflictExclusions(caseType, caseId)`, 18's public query, `35` R-085; Advocate assignment fails closed without it). With one founder (K4, D-73) the founder cannot be both; until a second person exists the E-39 card shows the role with "Contact" routing to an external advocate account or, failing that, the pre-live copy gate (25 claimability) for the Advocate promise.
3. The practitioner is told their advocate's first name and role on E-39/E-41/E-43 (`GetContactOptions`), and sees the change there; 22 also sends the in-app `support.advocate_assigned` (v1, integration round 2).
4. Advocate leaves (`iam.staff_access.revoked`) → job `support.reassign_orphaned_advocates` writes `end` + `assign` rows within one business day and notifies affected practitioners.

### 4.9 Inbound `support@` email through the static route (replaces the Help Scout bridge)

**No third-party helpdesk at MVP** (ADR-0021, `35` R-149; §11 Q-24-1 and Q-24-7 resolved). `02` row 10 had chosen Help Scout Free, but third-party 2026 summaries say Free has no API or webhooks and caps at about 100 contacts a month, which forced a fragile forwarding-and-Auto-Bcc bridge. Instead the built-in desk (A-31) is the only staff inbox, Postgres is the only system of record, and staff replies go out through 22 with per-ticket reply tokens.

```mermaid
sequenceDiagram
  autonumber
  participant X as Sender
  participant ZO as Zoho alias support at pantheonsai.com
  participant RS as Resend inbound in.pantheonsai.com
  participant COM as COM ReceiveInboundEmail
  participant SUP as SUP OpenTicketFromEmail
  participant IAM as IAM FindUserByContactHash
  participant PLT as PLT clocks
  participant AG as Agent on A-31
  X->>ZO: email to support at pantheonsai.com
  ZO->>RS: forward to support at in.pantheonsai.com
  RS->>COM: inbound webhook, raw stored
  COM->>SUP: comms.inbound_reply.received target support_inbox
  SUP->>IAM: match sender hash to exactly one verified contact point
  SUP->>SUP: thread key from root Message-ID, open ticket or append to the thread
  SUP->>PLT: StartClock from the received time
  AG->>SUP: ReplyToTicket on the desk
  SUP->>COM: support.ticket.replied, reply sent with a per-ticket reply route
  COM->>X: reply email, further replies thread by token
```

1. **Address.** The public `support@pantheonsai.com` is a Zoho Mail alias forwarding to 22's static route `support@in.pantheonsai.com` (`target_type = support_inbox`, no sender allow-list, spam score threshold) **[verify Zoho Mail Free forwarding in the week-1 spike]**. Fallback: MX for `help.pantheonsai.com` points at Resend inbound and the published address becomes `support@help.pantheonsai.com`.
2. **Opening.** `OpenTicketFromEmail` keys the thread by the hash of the root `Message-ID` (`comms.inbound_messages.thread_key`; later mails in the same thread append messages, deduped by `ticket_messages.email_message_key_sha256`). The sender is matched with `iam.FindUserByContactHash`, which returns a user only for exactly one verified contact point: a match opens a practitioner or lab ticket on `something_else` (lab `lab_other` at `p3`); no match opens a visitor ticket on `visitor_general` with `requester_email` stored (pii). The clock starts at the received time.
3. **Replies.** Staff answer on the desk with `ReplyToTicket`; 22 sends the reply with a per-ticket reply route, so later replies arrive as `comms.inbound_reply.received` with `target_type = ticket` (§4.4).
4. **Quota.** Inbound support mail counts in 22's send budget (`35` R-150); at MVP volumes this is small, and the A-01 quota tile covers it.
5. **Data minimisation.** No helpdesk vendor holds support mail, so there is one fewer subprocessor (C15, S-18).
6. **Live chat** (v1, D-53) will use Chatwoot (Cloud Free or self-hosted) behind a new `ChatPort`; it is not built at MVP.

### 4.10 Privacy request (E-49, S-14)

```mermaid
sequenceDiagram
  autonumber
  participant P as Data subject
  participant E49 as E-49 or S-14
  participant SUP as SUP
  participant PLT as PLT clocks
  participant IAM as IAM
  participant OWN as Owning module
  participant DO as Data owner and Legal
  P->>E49: Requests, choose correct, restrict, object, access or erase
  alt access or erase by a signed-in account holder
    E49-->>P: self-service first, Download my data or Delete account
  end
  E49->>SUP: OpenPrivacyRequest type, regime, description
  SUP->>PLT: StartClock SLA-PRIVACY-RESPONSE calendar days
  SUP->>SUP: request received, companion ticket route privacy
  alt identity not verified by session
    SUP->>P: email code to the address on file
    P->>SUP: VerifyPrivacyRequester code
  end
  DO->>SUP: StartPrivacyRequest
  alt access
    DO->>IAM: data export prepared for the subject
    IAM-->>SUP: iam.data_export.ready
  else correct, restrict or object
    DO->>OWN: owning module correction or processing flag
    DO->>SUP: RecordPrivacyFulfilment refs
  end
  SUP->>SUP: DR PRIVACY fulfil or partial or refuse
  SUP->>PLT: StopClock decided
```

1. **Self-service first.** For a signed-in practitioner, E-49 already offers export within 48 hours (10) and deletion (E-51, 10). The privacy request is for everything else (correct, restrict, object), for people without an account, for lab users and for authorised agents. An account holder may still file a tracked `access` or `erase` request; staff then fulfil it through 10's commands and the request closes on 10's event.
2. **Regime and clock.** `regime` comes from 11's residence country (`profile.GetProfile`) or the form. The clock target is `support.privacy_response_days.<regime>` in calendar days (recommendation: GDPR and UK GDPR 30, CCPA/CPRA 45) with extensions `support.privacy_extension_days.<regime>` (60 and 45); these defaults are adopted behind their parameters and Legal may change them without a schema change (D-08, D-02; `35` R-166, §11 Q-24-11).
3. **Identity.** Signed-in with `aal2` → `verified_session`. Otherwise an email code to the address on the account (never to a new address), or reuse of the person's existing 11 IDV result; no new identity documents are collected for a privacy request.
4. **Correct** is fulfilled at the source: the data owner opens the owning module's own correction path (for example 11 profile edit by a verification officer, 19 record data correction) and records the reference; Support never edits another module's data.
5. **Outcome DR.** Every outcome is a Decision Record (`PRIVACY/fulfil`, `PRIVACY/partial`, `PRIVACY/refuse`, `PRIVACY/extend`) with the response text as the practitioner snapshot, because it decides a person's statutory right and must be re-explainable. Refusal and partial outcomes are two-person (data owner plus `legal_approver`) and state how to complain to the supervisory authority. The `PRIVACY` family is seeded in 18's `standing.reason_code_families` table (`35` R-112; §11 Q-24-10 resolved).
6. Failure paths: export fails in 10 (`iam.data_export` `failed`) → the request stays `in_progress`, the data owner is alerted, and the clock keeps running; identity not verified within `support.privacy_identity_days` (10) → refuse with reason `identity_not_verified` (DR), and the person can file again.

### 4.11 Account deletion, bounces and erasure

1. `iam.account_deletion.completed` → `support.on_account_deleted` (registered eraser, `35` R-123): it first calls `platform.IsUnderLegalHold(practitioner scope)`; held rows are not erased and get a `held` receipt plus a `platform.retention_deferrals` row (`35` R-122). For every other ticket of the user, `app_retention` redacts `ticket_messages.body`, `tickets.subject`, `requester_email`, rating comments and AI answer texts (deletion receipt per batch, 26), keeps metadata and hashes (Ledger counts stay consistent, `00` §8.3); ends practitioner-scope advocate assignments (`account_closed`); marks a linked `erase` privacy request fulfilled. It ends with `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, module = 'support', status in ('erased','scheduled','held'))`; 10's `iam.confirm_account_erasures` reports a missing receipt. The same legal-hold check runs in 24's privacy erasure path (§4.10) (`35` R-122).
2. `comms.message.bounced` (hard) for a requester → `requester_unreachable = true` on their open tickets, a system internal note, and the E-54/E-47 banner; staff reach the person in-app.
3. `comms.message.failed` for a `p1_rights` message (22 §3.2) → `OpenSystemTicket(system_rights_message_undelivered)` linking the message and its subject, so a person tries to reach the practitioner within `SLA-SUPPORT-URGENT` (C2/C4/C5 two-channel promise backstop).
4. `comms.webhook_endpoint.disabled` (22 disables a lab endpoint, `35` R-056) → `OpenSystemTicket(system_webhook_disabled)` on the tenant, visible in L-25 threads to `lab_engineer` and `lab_admin`.

### 4.12 Incident-time contact

1. When `platform.incident.updated` reports an open incident, `OpenTicket` tags new tickets whose route maps to an affected component (`pay` ↔ `pay_runs`, `pay_pages`; `briefs_workspace` ↔ `workspace`, `work_log`; lab routes ↔ `client_portal`, `deliveries_api`) with `incident_id`.
2. E-53 shows the S-12 banner "Many people are asking about the pay delay. Here's the latest", and contact is still allowed (E-53 states).
3. `BroadcastIncidentUpdate` (staff) posts one public reply to every open ticket tagged with the incident, each as an ordinary staff message (it stops each clock, so it must contain a real update; the desk shows the recipients count first). It is audited as one action.

---
## 5. Commands, queries, events

### 5.1 Commands

All commands are `support.<Name>`; every mutating command takes an `idempotencyKey` where marked "client key" (`00` §8.5). Errors use `SUPPORT.<REASON>` unless another module's code is named.

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `OpenTicket` | practitioner (aal2; aal1 only for routes with `allows_aal1_session`), lab member with `support_tickets:write` | `routeKey`, `subject`, `body`, `priority?` (lab), `projectId?`, `links[] {kind, id}`, `fileIds[]`, `errorRefCode?`, `originPageId`, `aiAnswerId?`, `includeAiAnswer` | Route active, audience matches, visible on `originPageId`; open tickets < `support.open_tickets_max_per_requester`; lab: priority required, project in tenant and in the member's project scope, link kinds allowed for labs; links resolvable by the requester; files `clean`; route `redirect_kind = welfare_request` is refused here (the page calls 25) | Ticket `open`, message(s), links, `opened` event, `StartClock` (round 1), `incident_id` tag; outbox `support.ticket.opened`; privacy route also calls `OpenPrivacyRequest` logic in the same transaction | `SUPPORT.ROUTE_NOT_AVAILABLE` (precondition), `SUPPORT.ROUTE_RETIRED`, `SUPPORT.PRIORITY_REQUIRED` (validation), `SUPPORT.LINK_NOT_VISIBLE` (not_found), `SUPPORT.LINK_KIND_FORBIDDEN_FOR_LAB` (precondition), `SUPPORT.ATTACHMENT_NOT_CLEAN`, `SUPPORT.TOO_MANY_OPEN_TICKETS` (rate_limited), `PLATFORM.PARAMETER_NOT_SET` | client key | E-53, L-25, S-07, E-17, E-25, S-04 |
| `OpenPublicTicket` | anonymous (Turnstile) | `routeKey` (visitor routes), `email`, `subject`, `body`, `originPageId` | Turnstile valid; per-email and per-IP-bucket limits (`support.visitor_tickets_per_email_per_day`); no attachments at MVP | Ticket `open` (`audience = visitor`, `requester_email`), clock, outbox `support.ticket.opened`; the page shows the ref and reply-by date, and 22 emails the same (`support.ticket_acknowledged`, integration round 2) | `SUPPORT.CAPTCHA_FAILED`, `SUPPORT.RATE_LIMITED` | Turnstile token | M-16, S-19, S-21, S-06 |
| `OpenSystemTicket` | system (consumers) | `routeKey` (`system_*`), `subjectKey`, `links[]`, `labOrgId?`, `practitionerId?`, `dedupeKey` | Route `audience = system`; no open ticket with the same `dedupeKey` | Ticket `open` with `origin_channel = system`, internal note with facts, clock; outbox `support.ticket.opened` | — | `dedupeKey` | Ops desk, L-25 threads |
| `ReplyToTicket` | requester (own); staff with `support:write` in scope (not the requester); Advocate on assigned practitioners' `good_standing` tickets | `ticketId`, `body`, `fileIds[]`, `awaitsRequester` (staff, default true), `aiAnswerId?` (staff draft), `source` | Ticket not `resolved` (a requester reply to `resolved` within the window reopens; after it, a follow-up ticket); staff: `lock_version` matches; AI draft belongs to this ticket | Message `seq + 1`; staff public reply: `stops_clock`, `StopClock`, status per §3.1, `first_human_reply_at`; requester reply when `waiting_on_requester`: `StartClock` new round; outbox `support.ticket.replied` | `SUPPORT.INVALID_STATE` (conflict), `SUPPORT.SELF_HANDLING` (forbidden), `CONFLICT` | client key; email replies keyed by `inbound_message_id` | E-54, L-25, Ops desk |
| `AddInternalNote` | staff in scope | `ticketId`, `body`, `fileIds[]` | — | Message `internal_note`; no clock change, no event to 22 | — | client key | Ops desk |
| `DraftAiAnswer` | requester (instant, before sending); staff (draft on a ticket) | `purpose`, `routeKey`, `questionText` or `ticketId` | Flag `support.ai_answers` on; route `ai_answer_allowed`; `support.ai_answer_daily_limit_per_user` (5) for requesters; LLM call made before the insert transaction | `ai_answers` row with status §3.7; analytics `support.ai_answer.generated` (no event to modules) | `SUPPORT.AI_DISABLED`, `SUPPORT.AI_NOT_ALLOWED_FOR_ROUTE` (precondition), `SUPPORT.AI_DAILY_LIMIT` (rate_limited), `SUPPORT.AI_UNAVAILABLE` (dependency, page continues) | question hash + user + day | E-53, Ops desk |
| `RecordAiAnswerFeedback` | requester (own answer) | `aiAnswerId`, `wasHelpful`, `sentAnyway?` | Own row; fields unset | Feedback columns set once | `SUPPORT.ALREADY_RECORDED` | natural | E-53 |
| `AssignTicket` | staff with `support:write` in scope (self-assign or lead assigns) | `ticketId`, `staffMemberId?`, `team?` | Assignee holds a grant covering the ticket (tenant for lab tickets); not the requester; for `good_standing`, the assignee is not excluded on a linked case (18) | `assignee_staff_id`, `assigned_team`; `assigned` event; outbox `support.ticket.assigned` (desk queue; 22's `staff.ticket_assigned` from v1) | `SUPPORT.ASSIGNEE_OUT_OF_SCOPE`, `SUPPORT.SELF_HANDLING`, `SUPPORT.ASSIGNEE_EXCLUDED` | state + assignee | Ops desk, A-01 redirect |
| `RerouteTicket` | staff with `support:write` | `ticketId`, `routeKey`, `reasonCode` | Target route same audience; ticket open | Route and team change; clock superseded and restarted from the round's original start (§3.4); `rerouted` event | `SUPPORT.ROUTE_AUDIENCE_MISMATCH` | state | Ops desk |
| `SetTicketPriority` | staff with `support:write` (tenant scope) | `ticketId`, `priority`, `reasonCode` (`impact_reassessed`, `requester_request`, `incident_linked`) | Lab ticket; open | Priority, tier clock code; clock superseded as above; `priority_changed` event visible to the lab | `SUPPORT.NOT_A_LAB_TICKET` | state | Ops desk, L-25 |
| `LinkTicketItem` / `UnlinkTicketItem` | requester before sending (chips); staff any time | `ticketId`, `kind`, `targetId` or `targetRef` | Resolvable through the owning query by the actor; lab kinds rule | Link row or `removed_at`; `linked` event | `SUPPORT.LINK_NOT_VISIBLE`, `SUPPORT.LINK_KIND_FORBIDDEN_FOR_LAB` | natural (unique) | E-53, Ops desk |
| `EscalateTicket` | staff with `support:write` | `ticketId`, `targetKind`, `note` (internal) | Target allowed for the route (§4.5); ticket not resolved; `ts_signal` and `welfare_request` only for practitioner tickets | Escalation row `handed_off`; `escalated` event; system message (public line for visible targets, internal note for `ts_signal`); outbox `support.ticket.escalated`. Not a DR: routing decides nothing about the person | `SUPPORT.ESCALATION_TARGET_NOT_ALLOWED` (precondition) | `ticketId` + `targetKind` while `handed_off` | Ops desk |
| `LinkEscalationResult` | staff; system (consumers of target events with `origin.ref`) | `escalationId` or `ticketRef`, `resultModule`, `resultId`, `resultRef` | Result visible to the actor; tenant matches | New escalation row `linked`; ticket link (staff-only for `ts_signal`) | `SUPPORT.LINK_NOT_VISIBLE` | `resultId` | Ops desk |
| `RecordEscalationDeclined` / `WithdrawEscalation` | requester (decline); staff (withdraw) | `escalationId`, `reasonCode?` | State `handed_off` | New row | `SUPPORT.INVALID_STATE` | state | E-54, Ops desk |
| `ResolveTicket` | staff with `support:write`; requester ("Mark as resolved") | `ticketId`, `resolutionCode` (staff) | §3.1 guard; `routed` needs a `linked` escalation | Status `resolved`, clock stopped with outcome by `due_at`, `reopen_until`; outbox `support.ticket.resolved` | `SUPPORT.INVALID_STATE`, `SUPPORT.RESOLUTION_NEEDS_REPLY` (precondition) | state | E-54, L-25, Ops desk |
| `ReopenTicket` | requester | `ticketId` | `now() < reopen_until` | `reopened`, clock round + 1; outbox `support.ticket.reopened` | `SUPPORT.REOPEN_WINDOW_CLOSED` (precondition; the page offers a follow-up ticket) | state | E-54 |
| `RateTicket` | requester | `ticketId`, `score`, `comment?` | Status `resolved`; no rating for this `resolution_no` | Rating row; `rated` event; outbox `support.ticket.rated` | `SUPPORT.ALREADY_RATED` | natural (unique) | E-54, email rating link |
| `RevealTicketRequester` | staff with `support:reveal_pii` | `ticketId`, `purposeCode` (`support_request`, `safety`, `legal_request`) | Practitioner or visitor ticket | Returns contact details; `RecordAudit` `reveal_pii` with purpose (no state change) | `SUPPORT.REVEAL_NOT_ALLOWED` | none | Ops desk |
| `BroadcastIncidentUpdate` | staff with `support:write` + `support:configure` | `incidentId`, `body`, `audiences[]` | Incident open or recently resolved; body ≥ 40 chars | One staff public message per tagged open ticket (each stops its clock), one audit entry | `SUPPORT.NO_TAGGED_TICKETS` | `incidentId` + body hash | Ops desk |
| `OpenTicketFromEmail` | system (consumer of `comms.inbound_reply.received` with `target_type = support_inbox`; replaces `IngestHelpdeskMail`, `LogHelpdeskConversation`, `RecordHelpdeskReply`, `IgnoreHelpdeskConversation`, `35` R-149) | `inboundMessageId` | Static route; `Message-ID` not seen (`email_message_key_sha256`); spam threshold passed in 22 | §4.9: sender matched with `iam.FindUserByContactHash`; ticket opened (`origin_channel = support_email`) or message appended by `thread_key`; `StartClock` from the received time; outbox `support.ticket.opened` | — (dead letter → desk "unprocessed support mail") | `Message-ID` hash | A-31 |
| `SetAccountTeam` / `ArchiveAccountTeam` | staff with `account_teams:configure` (tenant scope) | `labOrgId` | One per tenant; archive only without open lab tickets | Team row; audit (tenant-mirrored) | `SUPPORT.ACCOUNT_TEAM_EXISTS`, `SUPPORT.OPEN_TICKETS_BLOCK_ARCHIVE` | `labOrgId` | Ops (A-07 tab) |
| `SetAccountTeamMember` / `EndAccountTeamMember` / `SetAwayPeriod` / `UpdateMemberHours` | staff with `account_teams:configure` | `slot`, `projectId?`, `memberKind`, `staffMemberId` or `practitionerId`, hours, time zone, channel, `bookingUrl`, `isDeputy`, `deputyForMemberId`, away dates | §3.5 guards; practitioner named only with `named_to_client_consent_id`; away requires an active deputy | Rows; outbox `support.account_team.changed` | `SUPPORT.MEMBER_GRANT_MISSING`, `SUPPORT.PRACTITIONER_NAME_NEEDS_CONSENT`, `SUPPORT.DEPUTY_REQUIRED` | client key | Ops (A-07 tab), L-25 |
| `SetSharedChannel` | lab admin (`account_team:configure`) | `kind`, `label`, `acknowledged` | `acknowledged = true` for any kind other than `none` | Team columns; tenant audit; outbox `support.account_team.changed` | `SUPPORT.SHARED_CHANNEL_ACK_REQUIRED` (validation) | state | L-25 |
| `AssignAdvocate` / `EndAdvocateAssignment` / `SetAdvocateRule` | staff with `advocacy:write`; system (case-opened consumer) | `scopeKind`, `practitionerId?`, `fieldId?`, `advocateStaffMemberId`, `reasonCode` | Advocate holds an active `practitioner_advocate` grant; not excluded on any open case of the practitioner (18 `GetConflictExclusions`, `35` R-085; fails closed) | Append `assign`/`end` row; rebuild `advocate_current`; outbox `support.advocate.assigned`; audit. Not a DR (no change to the practitioner's access, money, record or terms) | `SUPPORT.ADVOCATE_GRANT_MISSING`, `SUPPORT.ADVOCATE_EXCLUDED` (precondition) | `scope_key` + advocate + effective day | Ops desk (advocacy tab), E-39 card |
| `OpenPrivacyRequest` | practitioner, lab member, visitor (Turnstile), staff logging `privacy@` mail | `requestType`, `regime?`, `description`, `dataCategories[]`, `requesterEmail?` (visitor), `requesterKind` | Type valid; visitor rate limit; self-service offered first for account holders' `access`/`erase` | Request `received` (`ref` `PV-…`), companion ticket, `StartClock('SLA-PRIVACY-RESPONSE')`, event; outbox `support.privacy_request.opened` | `SUPPORT.CAPTCHA_FAILED`, `SUPPORT.RATE_LIMITED`, `PLATFORM.PARAMETER_NOT_SET` (regime period) | client key | E-49, S-14 |
| `RequestPrivacyIdentityCheck` / `VerifyPrivacyRequester` | staff (`privacy_requests:write`); requester (code entry) | `privacyRequestId`, `method`, `code?`, `idvResultRef?` | §3.2 | `identity_status`; optional `CLOCK/pause` and `CLOCK/resume` DRs where allowed | `SUPPORT.PRIVACY_CODE_INVALID` (rate-limited) | state | E-49, Ops privacy desk |
| `StartPrivacyRequest` | staff `privacy_requests:write` | `privacyRequestId` | Identity verified | `in_progress`; assignee | `SUPPORT.PRIVACY_IDENTITY_UNVERIFIED` | state | Ops privacy desk |
| `ExtendPrivacyRequest` | staff `privacy_requests:decide` | `privacyRequestId`, `reasonCode`, `reasoning` | Before the first due; regime allows; requester notified in the same command (22 template) | `extended`; DR `PRIVACY/extend`; clocks per §3.2; outbox `support.privacy_request.extended` | `SUPPORT.PRIVACY_EXTENSION_TOO_LATE` (precondition) | state | Ops privacy desk |
| `RecordPrivacyFulfilment` | staff `privacy_requests:write`; system (consumers of `iam.data_export.ready`, `iam.account_deletion.completed`) | `privacyRequestId`, `refs[] {module, kind, id}`, `responseText` | Every part of the request linked; erasure parts checked with `platform.IsUnderLegalHold` (held rows recorded as `held`, `35` R-122) | `fulfilled`; DR `PRIVACY/fulfil` (snapshot = response text, template version); clock stopped; outbox `support.privacy_request.decided` | `SUPPORT.PRIVACY_FULFILMENT_INCOMPLETE` (precondition) | `privacyRequestId` | Ops privacy desk |
| `DecidePrivacyRequest` | `data_owner` or `legal_approver` with `privacy_requests:decide`; second approver from Legal | `privacyRequestId`, `outcome` (`partial`, `refuse`), `reasonCode`, `reasoning`, `responseText`, `secondApproverUserId` | Two-person (`ops.assertSeparationOfDuties` action `privacy.refuse`); reasoning ≥ min | `partially_fulfilled` or `refused`; DR `PRIVACY/partial` or `PRIVACY/refuse` with review route `supervisory_authority`; clock stopped; outbox `support.privacy_request.decided` | `OPS.SECOND_APPROVER_REQUIRED`, `STANDING.*` (from `RecordDecision`) | `privacyRequestId` | Ops privacy desk |
| `WithdrawPrivacyRequest` | requester | `privacyRequestId` | Not decided | `withdrawn`; clock stopped | `SUPPORT.INVALID_STATE` | state | E-49 |

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `GetHelpHome` | practitioner, applicant | Popular-for-you chips (rules §4.1), category grid with counts (23 `ListDocuments`), candid questions, incident strip, contact line (`GetContactOptions` summary) | Own state only; each chip query under the practitioner actor | E-52 |
| `GetHelpForPage` | practitioner (drawer) | Articles for a page ID (23 tags when available, keyword search otherwise), contact link with SLA | Public content plus own panels | Every app page's drawer (E §0.1) |
| `GetHelpArticleView` | practitioner | 23 `GetHelpArticle` + resolved `AccountPanel` values through owning queries + "Still stuck?" route with SLA | Panels own data only; public template drops panels (23 §4.5) | E-52 article |
| `GetContactOptions` | practitioner, lab member, anonymous (visitor routes); 18 `GetStandingCentre` / `GetAccountReview` (advocate card) | Routes for the audience and page with label, redirect card, AI eligibility, reply-by preview per tier (`platform.PreviewDueAt`, `35` R-137), the LG-SUPPORT-SLA figure (20, with n and as-of), the practitioner's current Advocate (first name, role, "Contact"), open incident banner | Advocate only for the viewing practitioner; visitor variant has no personal data | E-53, M-16, E-39, E-41, E-43, S-07 |
| `PreviewTicketContext` | requester | Chips for the entry context, each resolved through its owning query as the requester (statement lines, review, brief, offer, notice) | Only objects the requester can see | E-53 |
| `ListTickets` | requester (own); lab members (tenant, by visibility and project scope) | Reference · Topic · Subject · Status (Open / Waiting on you / Resolved) · Last update · Reply by (E-54 columns); cursor pagination | Own rows; lab RLS | E-54, L-25 threads |
| `GetTicket` | requester; lab readers; staff in scope; Advocate for assigned practitioners | Thread (public messages for requesters; internal notes for staff), staff as first name and role, context chips, escalation lines, SLA state ("Reply by Tue 15 Oct, 17:00 your time" or "Overdue, escalated to …"), rating state, reopen deadline | `support.can_read_ticket`; requester PII masked for staff unless revealed | E-54, L-25, Ops desk |
| `GetLabSupport` | lab members | Account team cards (with deputy substitution and "available now"), response target per priority, tenant threads, service status for the tenant, lab articles | Tenant; practitioners in the team shown by role and pseudonym unless named with consent | L-25 |
| `GetSupportQueue` | staff with `support:read_masked` | Tickets by team, status, assignee, `reply_due_at`, overdue flag; filters; counts for the desk; privacy requests for privacy staff | Staff scope (tenant tickets need a covering grant) | A-31 desk; A-01 counts come from queries over the clocks (`35` R-035) |
| `GetSupportHealth` | staff | First reply vs SLA per route (from `rv_ticket_first_reply`), AI answer deflection and helpfulness, ratings, reopen rate, top zero-result searches (23 `GetContentHealth`), unexplained breaches | Staff `support:read` | Ops desk dashboard |
| `GetTicketNotificationFacts` | 22 (facts and, for `requester` types, the recipient address for `support.ticket_reply`, `support.ticket_resolved`, `support.ticket_acknowledged`, `support.ticket_overdue` and the `staff.` ticket types; integration round 2) | Ref, topic label, reply-by date, last staff message excerpt rendered for email, staff first name and role, link to E-54 or E-53 sent state, reopen deadline | System actor; recipient must be the requester | S-24 emails for tickets |
| `ListTicketsLinkedTo` | 13 (`ListEngagementNotices`, E-25 "disputed"), 14 (offer question), 18 (open items context), staff | `{ticketRef, status, routeKey}` for given `(linkKind, targetIds[])`, no bodies | Same viewer rules as `GetTicket` (the practitioner sees their own) | E-25, E-17, E-39 |
| `GetAdvocate` | 18; staff | Current advocate for a practitioner (staff member ID, first name, role) and since when | System and staff `advocacy:read`; practitioners via `GetContactOptions` only | E-39, E-41 |
| `ListPrivacyRequests` / `GetPrivacyRequest` | requester (own); staff `privacy_requests:read` | Status, type, due date ("Response due by Fri 7 Nov 2026"), timeline, outcome and DR reference | Own rows; staff | E-49 "Requests", Ops privacy desk |
| `ExportPractitionerData` | 10 exporter registry | `support.ExportPractitionerData(practitioner_id)`, read-only, returning the `34` §9.4 parts: the practitioner's tickets (public messages), ratings, privacy requests, AI answers they asked for (`35` R-125) | System, for the subject only | E-49 export |

SQL function `app.is_advocate_for(practitioner_id)` (§2.2; schema `app`, owned and migrated by 26, `35` R-086) is the RLS-facing form of `GetAdvocate` used by 18.

### 5.3 Events published

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `support.ticket.opened` | 1 | `OpenTicket`, `OpenPublicTicket`, `OpenSystemTicket`, `OpenTicketFromEmail` | `ticket_id`, `ref`, `audience`, `route_key`, `priority?`, `lab_org_id?` (tenant), `requester_user_id?`, `links[] {kind, id}`, `clock_id`, `reply_due_at`, `origin_channel` | 22 (`support.ticket_acknowledged` to the requester; lab P1 → `staff.lab_p1_page`, `staff.lab_p1_security_page`; integration round 2), analytics (14 and 13 struck per `35` R-032: they read `ListTicketsLinkedTo`) |
| `support.ticket.replied` | 1 | Public message by staff or requester | `ticket_id`, `ref`, `message_id`, `author_kind`, `is_first_human_reply`, `status_after` | 22 (`support.ticket_reply` to the requester when `author_kind = staff`; assignee in-app notice when requester) |
| `support.ticket.assigned` | 1 | `AssignTicket` | `ticket_id`, `assignee_staff_id`, `team` | 22 (`staff.ticket_assigned`, v1), audit/analytics |
| `support.ticket.escalated` | 1 | `EscalateTicket` | `ticket_id`, `ref`, `target_kind`, `target_module`, `subject_practitioner_id?`, `tenant_id?` | 22 (`staff.ticket_escalated`, v1), analytics |
| `support.ticket.overdue` | 1 | Breach consumer | `ticket_id`, `ref`, `clock_id`, `escalated_role`, `tenant_id?` | 22 (`support.ticket_overdue` to the requester; `staff.ticket_overdue`, v1), analytics |
| `support.ticket.resolved` | 1 | `ResolveTicket`, auto-resolve | `ticket_id`, `ref`, `resolution_code`, `resolution_no`, `reopen_until` | 22 (`support.ticket_resolved` with rating ask and reopen window), analytics (13 struck: E-25 reads `ListTicketsLinkedTo`, `35` R-032) |
| `support.ticket.reopened` | 1 | `ReopenTicket` or reply in window | `ticket_id`, `ref`, `clock_id` | analytics (no 22 type: the assignee's in-app notice comes from `support.ticket.replied`) |
| `support.ticket.rated` | 1 | `RateTicket` | `ticket_id`, `score`, `resolution_no`, `route_key` | analytics only |
| `support.privacy_request.opened` | 1 | `OpenPrivacyRequest` | `privacy_request_id`, `ref`, `request_type`, `regime`, `subject_practitioner_id?`, `due_at` | 22 (`support.privacy_request_received`), analytics (10 struck, `35` R-049: staff fulfil through 10's commands; A-01 reads clocks through queries, `35` R-035) |
| `support.privacy_request.extended` | 1 | `ExtendPrivacyRequest` | `privacy_request_id`, `new_due_at`, `decision_record_id` | analytics (no 22 type: the notice is sent in the command through the companion ticket, `support.ticket_reply`) |
| `support.privacy_request.decided` | 1 | Fulfilment or decision | `privacy_request_id`, `outcome`, `decision_record_id` | 22 (`support.privacy_request_decided`), analytics (25 struck, `35` R-035: A-27 reads C15 health through queries) |
| `support.advocate.assigned` | 1 | Assignment row `assign` at practitioner scope | `practitioner_id`, `advocate_staff_member_id`, `reason_code` | 22 (`support.advocate_assigned`, v1), analytics (18 struck, `35` R-032: 18 reads `app.is_advocate_for` live) |
| `support.advocate.case_notified` | 1 | Case-opened consumer | `practitioner_id`, `advocate_staff_member_id`, `account_review_id` | 22 (`staff.advocate_case_opened`, v1), analytics |
| `support.account_team.changed` | 1 | Team or member change | `lab_org_id` (tenant), `slot`, `project_id?`, `change` | 22 (`lab.account_team_changed`, v1), analytics (13 struck, `35` R-032: L-01 and L-25 read `GetLabSupport`) |

All payloads are IDs and facts only (`pii: pseudonymous`); no subject lines, bodies or emails (`00` §9.1). The Consumers column is informational and regenerated from consumers' subscriber registries (`35` R-032); a consumer is listed only where its §5.4 has a handler.

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `comms.inbound_reply.received` (`target_type = ticket`) | 22 | `support.on_inbound_reply` | `GetInboundMessage`; `ReplyToTicket` as requester (reopen within the window, follow-up ticket after) | Retry; dead letter → desk "unprocessed reply" list |
| `comms.inbound_reply.received` (`target_type = support_inbox`) | 22 | `support.on_support_mail` | `OpenTicketFromEmail` (§4.9, `35` R-149) | Retry; dead letter → desk "unprocessed support mail" list |
| `comms.message.bounced` | 22 | `support.on_requester_bounced` | `requester_unreachable` on open tickets of that user; internal note; E-54/E-47 banner | Retry |
| `comms.message.failed` (priority `p1_rights`) | 22 | `support.on_rights_message_failed` | `OpenSystemTicket(system_rights_message_undelivered)` with the message and subject links | Retry; dedupe by message ID |
| `comms.webhook_endpoint.disabled` | 22 | `support.on_webhook_disabled` | `OpenSystemTicket(system_webhook_disabled)` on the tenant (`35` R-056) | Retry; dedupe by endpoint and day |
| `platform.sla_clock.at_risk` (support clocks; declarative filter `owner_module = 'support'` in `subscribers.ts`, `35` R-135) | 26 | `support.on_clock_at_risk` | Marks the ticket at risk on the desk queue (the staff in-app notice is 22's `staff.ticket_at_risk`, v1) | Retry |
| `platform.sla_clock.breached` (support clocks) | 26 | `support.on_clock_breached` | `is_overdue`, `overdue_escalated_role`, `overdue` event, outbox `support.ticket.overdue`; privacy requests → `clock_breached` event and alert | Retry; idempotent by clock ID |
| `platform.incident.updated` | 26 | `support.on_incident_updated` | Cache the active-incident component map for tagging; resolved → stop tagging | Retry |
| `iam.data_export.ready` | 10 | `support.on_data_export_ready` | `RecordPrivacyFulfilment` for an `access` request linked to that export | Retry |
| `iam.account_deletion.completed` | 10 | `support.on_account_deleted` (registered eraser) | `platform.IsUnderLegalHold` first; erasure §4.11; fulfil linked `erase` requests; end advocate assignments; `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, status)` | Retry; a missing receipt is reported by 10's `iam.confirm_account_erasures` after `iam.erasure_confirmation_alert_hours` and opens a C15 incident (`35` R-123) |
| `iam.lab_member.suspended` | 10 | `support.on_lab_member_suspended` | The member's open tickets stay with the tenant (visibility `lab_org` or the category's); requester-only tickets become `lab_org` so admins can follow up; internal note | Retry |
| `iam.staff_access.revoked`, `iam.staff_access.expired` | 10 | `support.on_staff_access_ended` | Unassign tickets outside the remaining scope; end account-team memberships for the tenant; schedule advocate reassignment | Retry |
| `standing.account_review.opened` | 18 | `support.on_account_review_opened` | Ensure a non-excluded practitioner-scope advocate (§4.8); outbox `support.advocate.case_notified` | Retry; failure raises an A-01 alert because E-41 promises a person to talk to |
| `ops.signal.recorded`, `ops.welfare_request.opened`, `pay.dispute.opened`, `quality.lab_issue.raised` (with `origin {module, ref}` = `support`, `TK-…`, `35` R-162) | 25, 17, 16 | `support.on_escalation_result` | `LinkEscalationResult` | Retry; without origin the event is ignored |
| `content.document.published`, `content.document.retired` | 23 | `support.on_help_content_changed` | Revalidate E-52 cache tags and chip targets; a chip pointing to a retired article falls back to its category | Retry |
| `labs.lab_org.created` | 13 | `support.on_lab_org_created` | `SetAccountTeam` (empty team; A-01 config alert until a delivery lead is set) | Retry |

---
## 6. Permissions and RLS policies

### 6.1 Role × action matrix

Permission → role mapping added by this module's migrations (`iam.role_permissions`):

| Permission | Roles |
|---|---|
| `support:read_masked` | every staff role (queue counts, routing), `external_auditor` (read-only sample) |
| `support:read`, `support:write` | `support_agent`, `delivery_lead`, `finance_preparer`, `finance_approver`, `security_admin`, `content_designer` (route `broken_link` only, domain rule). **Not** `practitioner_advocate`: the Advocate reads and replies only on tickets of assigned practitioners, through `advocacy:read` + `app.is_advocate_for` (a client scope of `all` with `support:read` would otherwise expose every practitioner ticket) |
| `support:reveal_pii` | `support_agent`, `security_admin` (purpose required, audited) |
| `support:configure` | `support_agent` through a two-person grant (routes are code; this covers `BroadcastIncidentUpdate`, rule settings) |
| `advocacy:read`, `advocacy:write` | `practitioner_advocate`: `advocacy:read` covers reading and replying on assigned practitioners' tickets (domain rule: routes `good_standing`, `something_else`, `pay`); `advocacy:write` covers advocate rules and reassignment |
| `privacy_requests:read`, `privacy_requests:write` | `data_owner`, `support_agent` (`read` + intake only) |
| `privacy_requests:decide` | `data_owner`, `legal_approver` |
| `account_teams:configure` | `delivery_lead`, `supply_ops` |
| Lab `support_tickets:read`, `support_tickets:write` | `lab_admin`, `lab_project_manager`, `lab_researcher`, `lab_engineer`, `lab_security_reviewer`, `lab_finance`, `lab_signer`, `lab_guest` (own projects); `lab_auditor` (v1) read only |
| Lab `support_security:read` | `lab_admin`, `lab_security_reviewer` |
| Lab `support_billing:read` | `lab_admin`, `lab_finance` |
| Lab `account_team:configure` | `lab_admin` (shared channel only) |

Grant-scope rule (10 §5, A-29): reading **lab** tickets is tenant content, so a grant carrying `support:read` must list client tenants to see lab tickets (`app.staff_can('support:read', lab_org_id)`); practitioner and visitor tickets have no tenant and are covered by a client scope of `all`.

Columns: **Prac** practitioner · **Anon** visitor · **LAdm** lab_admin · **LMem** other lab roles · **LSec** lab_security_reviewer / lab_finance (restricted categories) · **Sup** support_agent · **Adv** practitioner_advocate · **DL** delivery_lead · **Fin** finance_preparer / finance_approver · **Sec** security_admin · **DO** data_owner · **Leg** legal_approver · **Sys** system.

| Action | Prac | Anon | LAdm | LMem | LSec | Sup | Adv | DL | Fin | Sec | DO | Leg | Sys |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| OpenTicket | own | — | ✓ | ✓ | ✓ | — | — | — | — | — | — | — | — |
| OpenPublicTicket | — | ✓ | — | — | — | — | — | — | — | — | — | — | — |
| OpenSystemTicket | — | — | — | — | — | — | — | — | — | — | — | — | ✓ |
| ReplyToTicket | own | own (email) | tenant | tenant (visible) | tenant (visible) | scoped | assigned | scoped | scoped | scoped | privacy route | — | ✓ (email ingest) |
| AddInternalNote | — | — | — | — | — | scoped | assigned | scoped | scoped | scoped | privacy route | — | ✓ |
| DraftAiAnswer | own | — | — | — | — | scoped | — | — | scoped | — | — | — | — |
| AssignTicket / RerouteTicket | — | — | — | — | — | scoped | assigned | scoped | scoped | scoped | — | — | ✓ |
| SetTicketPriority | — | — | request | request | request | scoped | — | scoped | — | scoped | — | — | — |
| LinkTicketItem / Unlink | own (before send) | — | tenant | tenant | tenant | scoped | assigned | scoped | scoped | scoped | — | — | ✓ |
| EscalateTicket | — | — | — | — | — | scoped | assigned | scoped | scoped | scoped | — | — | — |
| LinkEscalationResult | — | — | — | — | — | scoped | assigned | scoped | scoped | scoped | — | — | ✓ |
| ResolveTicket | own | — | own | own | own | scoped | assigned | scoped | scoped | scoped | privacy route | — | ✓ (auto) |
| ReopenTicket / RateTicket | own | own (email link) | own | own | own | — | — | — | — | — | — | — | — |
| RevealTicketRequester | — | — | — | — | — | scoped | — | — | — | scoped | — | — | — |
| BroadcastIncidentUpdate | — | — | — | — | — | 2p grant | — | — | — | ✓ | — | — | — |
| OpenTicketFromEmail (replaces the helpdesk commands, `35` R-149) | — | — | — | — | — | — | — | — | — | — | — | — | ✓ |
| Set/ArchiveAccountTeam, member commands | — | — | — | — | — | — | — | tenant | — | — | — | — | ✓ (create) |
| SetSharedChannel | — | — | ✓ | — | — | — | — | — | — | — | — | — | — |
| AssignAdvocate / EndAdvocateAssignment / SetAdvocateRule | — | — | — | — | — | — | ✓ | — | — | — | — | — | ✓ |
| OpenPrivacyRequest | own | ✓ | own | own | own | log mail | — | — | — | — | ✓ | — | — |
| Verify / Start / RecordPrivacyFulfilment | code entry (own) | code entry (own) | — | — | — | intake | — | — | — | — | ✓ | — | ✓ (on 10 events) |
| ExtendPrivacyRequest | — | — | — | — | — | — | — | — | — | — | ✓ | ✓ | — |
| DecidePrivacyRequest | — | — | — | — | — | — | — | — | — | — | 2p | 2p | — |
| WithdrawPrivacyRequest | own | own | own | own | own | — | — | — | — | — | — | — | — |
| GetHelpHome / GetHelpForPage / GetHelpArticleView | own | public template | — | — | — | — | — | — | — | — | — | — | — |
| GetContactOptions | own | visitor routes | tenant | tenant | tenant | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | ✓ (18) |
| ListTickets / GetTicket | own | — | tenant | tenant (visible) | tenant (visible) | scoped, masked | assigned | scoped | scoped | scoped | privacy route | — | ✓ |
| GetLabSupport | — | — | ✓ | ✓ | ✓ | scoped | — | scoped | — | scoped | — | — | — |
| GetSupportQueue / GetSupportHealth | — | — | — | — | — | scoped | assigned | scoped | scoped | scoped | privacy | — | — |
| ListTicketsLinkedTo / GetAdvocate | own | — | — | — | — | ✓ | ✓ | ✓ | — | — | — | — | ✓ |
| ListPrivacyRequests / GetPrivacyRequest | own | — | own | own | own | intake | — | — | — | — | ✓ | ✓ | ✓ |

"tenant (visible)" = within the lab member's project scope and the ticket's `visibility` (`lab_security` needs `support_security:read`; `lab_finance` needs `support_billing:read`). "request" = labs choose a priority at open; changing it later is a staff action the lab can ask for in the thread.

### 6.2 RLS policies

Every table: `enable row level security; force row level security`. Writer policies `for insert to writer_support with check (true)` (and `for update to writer_support using (true)` on mutable tables) exist on every table and are omitted below except where unusual. `app_system` has `select using (true)` on all support tables. Append-only tables (`ticket_events`, `ticket_ratings`, `ticket_escalations`, `advocate_assignments`, `privacy_request_events`) have only insert grants and `platform.forbid_mutation()` triggers (ratings: `app_retention` may null `comment`). `ticket_messages` and `ai_answers` are insert-only for `writer_support` with the narrow update exceptions in §2.2.

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| contact_routes | `contact_routes__select__authenticated` | select | authenticated | `status = 'active'` |
| contact_routes | `contact_routes__select__anon` | select | anon | `status = 'active' and audience = 'visitor'` |
| tickets | `tickets__select__requester` | select | authenticated | `requester_user_id = (select app.uid())` |
| tickets | `tickets__select__lab` | select | authenticated | `lab_org_id is not null and (select app.has_lab_permission(lab_org_id, 'support_tickets:read')) and (visibility = 'lab_org' or (visibility = 'lab_security' and (select app.has_lab_permission(lab_org_id, 'support_security:read'))) or (visibility = 'lab_finance' and (select app.has_lab_permission(lab_org_id, 'support_billing:read'))) or requester_user_id = (select app.uid()))` plus project scope through `app.has_lab_permission(lab_org_id, 'support_tickets:read', project_id)` (project-scoped members and guests; replaces `app.lab_project_in_scope`, `35` R-086) |
| tickets | `tickets__select__staff` | select | authenticated | `(lab_org_id is null and (select app.staff_can('support:read_masked'))) or (lab_org_id is not null and (select app.staff_can('support:read_masked', lab_org_id)))` (masking is in the query layer; bodies need `support:read`, enforced on `ticket_messages`) |
| tickets | `tickets__select__advocate` | select | authenticated | `requester_practitioner_id is not null and (select app.staff_can('advocacy:read')) and (select app.is_advocate_for(requester_practitioner_id))` |
| tickets | `tickets__insert__self` | insert | authenticated | none: all inserts go through `writer_support` after domain checks (forms post to commands) |
| ticket_messages | `ticket_messages__select__participant` | select | authenticated | `visibility = 'public' and (select support.can_read_ticket(ticket_id))` |
| ticket_messages | `ticket_messages__select__staff` | select | authenticated | `(select support.can_read_ticket(ticket_id)) and ((lab_org_id is null and (select app.staff_can('support:read'))) or (lab_org_id is not null and (select app.staff_can('support:read', lab_org_id))) or ((select app.staff_can('advocacy:read')) and (select support.is_advocate_for_ticket(ticket_id))))` |
| ticket_messages | `ticket_messages__update__retention` | update | app_retention | `true` (trigger allows only `body`, `redacted_at`, `redaction_receipt_id`) |
| ticket_links | `ticket_links__select__participant` | select | authenticated | `removed_at is null and is_requester_visible and (select support.can_read_ticket(ticket_id))` |
| ticket_links | `ticket_links__select__staff` | select | authenticated | `(select support.can_read_ticket(ticket_id)) and (select app.staff_can('support:read', lab_org_id))` |
| ticket_events | `ticket_events__select__participant` | select | authenticated | `event_type in ('opened','status_changed','escalated','overdue','priority_changed') and (select support.can_read_ticket(ticket_id))` |
| ticket_events | `ticket_events__select__staff` | select | authenticated | `(select app.staff_can('support:read_masked', lab_org_id))` |
| ticket_ratings | `ticket_ratings__select__owner` | select | authenticated | `rated_by_user_id = (select app.uid())` |
| ticket_ratings | `ticket_ratings__select__staff` | select | authenticated | `(select app.staff_can('support:read'))` |
| ticket_escalations | `ticket_escalations__select__participant` | select | authenticated | `is_requester_visible and (select support.can_read_ticket(ticket_id))` |
| ticket_escalations | `ticket_escalations__select__staff` | select | authenticated | `(select app.staff_can('support:read', lab_org_id))` |
| ai_answers | `ai_answers__select__owner` | select | authenticated | `requester_user_id = (select app.uid()) and purpose = 'requester_instant'` |
| ai_answers | `ai_answers__select__staff` | select | authenticated | `(select app.staff_can('support:read'))` |
| ~~helpdesk_conversations~~ | — (table removed, `35` R-149) | — | — | — |
| account_teams, account_team_members | `<table>__select__lab` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'support_tickets:read'))` |
| account_teams, account_team_members | `<table>__select__staff` | select | authenticated | `(select app.staff_can('support:read_masked', lab_org_id))` |
| account_teams | `account_teams__update__lab_admin` | none | — | Lab admins change the shared channel only through `SetSharedChannel` (writer role) |
| advocate_assignments, advocate_current | `<table>__select__staff` | select | authenticated | `(select app.staff_can('advocacy:read'))` |
| privacy_requests | `privacy_requests__select__requester` | select | authenticated | `requester_user_id = (select app.uid())` |
| privacy_requests | `privacy_requests__select__staff` | select | authenticated | `(select app.staff_can('privacy_requests:read'))` |
| privacy_request_events | `privacy_request_events__select__requester` | select | authenticated | `event_type in ('received','identity_checked','started','extended','decided','withdrawn') and exists (select 1 from support.privacy_requests r where r.id = privacy_request_id and r.requester_user_id = (select app.uid()))` |
| privacy_request_events | `privacy_request_events__select__staff` | select | authenticated | `(select app.staff_can('privacy_requests:read'))` |
| storage `support-attachments` | `support_attachments__insert` | insert | authenticated | Path prefix check with the same helpers: `p/<practitioner_id>/support/…` owner or staff `support:read`; `t/<lab_org_id>/support/…` tenant `support_tickets:write` or staff tenant scope. No select policy: reads happen only through signed URLs issued after `GetTicket` passes RLS (`00` §4 as amended by `35` R-076) |

Helpers: `app.has_lab_permission`, `app.staff_can` and `app.is_advocate_for` live in schema `app`, are owned and migrated by 26, `stable`, `security definer`, `set search_path = ''` (`35` R-086). Policy sketch for the shared predicate:

```sql
create function support.can_read_ticket(p_ticket_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from support.tickets t
    where t.id = p_ticket_id
      and (
        t.requester_user_id = (select app.uid())
        or (t.lab_org_id is not null
            and (select app.has_lab_permission(t.lab_org_id, 'support_tickets:read'))
            and (t.visibility = 'lab_org'
                 or (t.visibility = 'lab_security' and (select app.has_lab_permission(t.lab_org_id, 'support_security:read')))
                 or (t.visibility = 'lab_finance'  and (select app.has_lab_permission(t.lab_org_id, 'support_billing:read')))))
        or (select app.staff_can('support:read_masked', t.lab_org_id))
        or (t.requester_practitioner_id is not null
            and (select app.staff_can('advocacy:read'))
            and (select app.is_advocate_for(t.requester_practitioner_id)))
      )
  );
$$;

create trigger ticket_events__append_only
  before update or delete on support.ticket_events
  for each row execute function platform.forbid_mutation();
```

CI tests (`33`): cross-tenant denial on every tenant table (`support.lab_ticket_cross_tenant_denied`); a lab member without `support_security:read` cannot read a `lab_security` ticket; a practitioner cannot read internal notes; an Advocate cannot read tickets of practitioners not assigned to them; append-only tables reject update and delete for every role.

---

## 7. Background jobs and schedules

Jobs are `platform.schedules` rows declared in `jobs.ts`, dispatched by 26's single cron, and call module commands as the `system` actor (`01` §8). Cron in UTC. No 24 job sends its own heartbeat: schedule health is covered by H3, the composite `platform.check_critical_schedules` (`35` R-138, ADR-0030).

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `support.sync_contact_routes` | Two-phase release sync (ADR-0032, `35` R-143): checked in `platform.release_preflight` before the traffic switch, applied in `platform.release_sync` after it | catalogue version | Preflight fails the deploy cleanly if a route's clock definition is missing (`support.routes_have_clock_definitions`); the apply step upserts `contact_routes`, and a failure there rolls the Worker back | Deploy blocked (preflight) or Worker rolled back (apply) |
| `support.auto_resolve_waiting` | `17 * * * *` (hourly) | ticket ID + resolution_no | Sends the "Waiting on you" reminder at `support.waiting_reminder_days`, then resolves `no_response` at `support.waiting_auto_resolve_days` | Retry next hour; counts in desk health |
| `support.reconcile_ticket_clocks` | `27 * * * *` (hourly) | ticket ID + clock round | Every `open`/`reopened` ticket with a tier code has a running clock and `reply_due_at` equals its `due_at`; repairs by `StartClock` from the round's start and raises an A-01 alert (I-1 drift is a bug, not normal) | Sentry alert; never silently stops a clock |
| `support.reassign_orphaned_advocates` | `10 6 * * *` | practitioner ID + day | Practitioner-scope assignments whose advocate lost the grant → `end` + `assign` a non-excluded advocate; notifies affected practitioners | A-01 alert when no eligible advocate exists (D-49, K4) |
| `support.check_account_team_coverage` | `20 6 * * *` | lab org + day | Every tenant with a project past scoping has an active delivery lead and security contact; away members have deputies | A-01 configuration alert |
| `support.privacy_due_digest` | `5 7 * * *` | day | Lists privacy requests due within `support.privacy_digest_days` (5) on the A-32 privacy desk for `data_owner` and `legal_approver` (no notification type: the digest is the A-32 page itself, integration round 2) | Retry |
| `support.ai_spend_check` | `50 23 * * *` | day | Sums `ai_answers` tokens × `support.ai_token_prices` (config) for the month; alerts at the `02` row 29 trigger ($50/month) and switches the `support.ai_answers` flag off at `support.ai_monthly_hard_cap` | Alert; flag change audited |
| `support.rebuild_advocate_current` | `30 3 * * 0` (weekly) | week | Rebuilds the projection from `advocate_assignments` and diffs it; a diff is an alert | Alert |
| Retention (26 executor) | Daily (platform) | policy + row | `support_ticket_body` (bodies, subjects, visitor emails, rating comments), `support_ai_answer`, `support_ticket_metadata`, `privacy_request_record` (all `is_provisional` until D-08, `35` R-132); deletion receipts per batch; legal holds checked with `platform.IsUnderLegalHold` (`35` R-122) | Receipt in `platform.deletion_receipts`; failures alert |

---

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| **No third-party helpdesk** (`support@` mail) | in (via 22) | none: 22's static route `support@in.pantheonsai.com` → `OpenTicketFromEmail`; public `support@pantheonsai.com` is a Zoho alias **[verify Zoho Mail Free forwarding]** | Inbound support mail; staff reply from the desk (A-31) through 22 | Zoho forwarding unavailable → fallback MX for `help.pantheonsai.com` on Resend inbound, published address `support@help.pantheonsai.com` (§4.9) | Row 10 amended by ADR-0021 (`35` R-149, R-156): Help Scout dropped, `HELPSCOUT_WEBHOOK_SECRET` removed. Live chat (v1, D-53) → Chatwoot (Cloud Free: 2 agents, 500 conversations/month, or self-hosted) behind `ChatPort` |
| **Anthropic API** | out | `SupportAnswerModel.answer({system, sources[], question}) → {text, citedSourceIds[]}` | Scrubbed question text and published article texts; nothing from accounts | Timeout or error → `failed` row, page continues; flag kill switch | Row 29: no free tier; ~$0.05 per answer (`02` §6.1); > $50/month → evals, caching, Batches not applicable (interactive); ADR-0012 before launch; D-43 no-training terms |
| **Cloudflare Turnstile** | in | `BotCheck.verify(token)` | Token from public forms (M-16, S-14, S-19, S-21) | Verification down → public forms show "Email support@ instead" (the static route opens a ticket with the same clock) | Row 14: free |
| **Cal.com** | out (link only) | none (stored `booking_url`) | Link to the member's event type | Link broken → card shows the member's email channel | Row 26: free for individuals; round-robin across staff → Teams $12/user/month |
| **Resend** (via 22) | in/out | 22's `Notify` and `ReceiveInboundEmail` | Replies with reply routes, inbound replies, inbound `support@` mail | 22's send budget defers non-rights mail; ticket state is unaffected | Row 9: 3,000/month, 100/day; inbound support mail counts in the budget (`35` R-150); support mail is `p2_transactional` |
| **Better Stack** | in | via 26 (`platform.incidents`, `platform.GetServiceStatus`) | Incident state for strips and tagging; no 24 heartbeat (covered by H3, `35` R-138) | Missing incident data → no strip, contact still works | Row 17: free 10 monitors (7 allocated, ADR-0030); a lab 24×7 P1 SLA → responder licence (`35` R-150, R-163) |
| **Shared Slack / Teams channel** (lab opt-in) | none (out of system) | none | Recorded flag, label and acknowledgement only | Not a channel of record; SLAs run only on tickets | Free plans; no integration built |
| 23 Content | in (sync) | `content.SearchHelpArticles`, `GetHelpArticle`, `ListDocuments`, `GetContentHealth` | Articles, categories, health | 23 down → E-52 shows the contact route and a "Help articles are unavailable since hh:mm" section state | — |
| 22 Communications | in/out (events, facts query) | `GetTicketNotificationFacts`; events §5.3/§5.4 | Ticket facts for emails; inbound replies; bounces | Retries; dead letters to the desk | — |
| 26 Platform | kernel | `StartClock`, `StopClock`, `ExplainBreach`, `PreviewDueAt`, `GetServiceStatus` (`35` R-137), `IsUnderLegalHold`, `RecordDeletionReceipt`, `RegisterUpload`, `IssueSignedUrl`, `RecordAudit`, `getParameter`, flags | Clocks, files, audit, parameters | Kernel failure rolls back the command (fail closed) | — |
| 18, 17, 25, 16, 10, 12, 14, 13 | in (sync queries) | `standing.GetConflictExclusions`, `standing.GetConflictRules` (`35` R-085), `standing.GetStandingCentre`, `pay.GetPayOverview`, `pay.ListPayDisputes`, `ops.GetCommitmentStatus`, `vetting.GetApplicationStatus`, `staffing.GetStaffing`, `labs.GetProject`, `iam.ListEligibleStaff`, `iam.FindUserByContactHash`, `iam.GetReportingLine`, `iam.ListDeclaredConflicts` (`35` R-070, R-085) | Chip, link and conflict facts | Section-level degradation; assignment fails closed if conflicts cannot be computed | — |
| 20 Open Ledger | in (sync) / out (reporting view) | `GetLedgerFigure('LG-SUPPORT-SLA')`; `support.rv_ticket_first_reply` | Support SLA figure | Unavailable → "Figure unavailable since hh:mm", target still shown from the parameter | — |

---

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| E-52 | Help centre (in app) | MVP | Primary (page state; 23 supplies articles) | `GetHelpHome`, `GetHelpForPage`, `GetHelpArticleView`; 23 `SearchHelpArticles` | 23 `RecordArticleFeedback` |
| E-53 | Contact a person | MVP | Primary | `GetContactOptions`, `PreviewTicketContext` | `OpenTicket`, `DraftAiAnswer`, `RecordAiAnswerFeedback`; 25 `OpenWelfareRequest` (safety route) |
| E-54 | Support tickets | v1 (MVP: email thread) | Primary | `ListTickets`, `GetTicket` | `ReplyToTicket`, `ResolveTicket`, `ReopenTicket`, `RateTicket`, `RecordEscalationDeclined` |
| L-25 | Support and account team | MVP | Primary (out-of-hours P1 copy renders `support.lab_p1_out_of_hours_target`, `35` R-163) | `GetLabSupport`, `ListTickets`, `GetTicket`, `GetContactOptions` | `OpenTicket`, `ReplyToTicket`, `ResolveTicket`, `SetSharedChannel` |
| M-16 | FAQ (practitioners) | MVP | Contributes (signed-out contact, SLA line) | `GetContactOptions` (visitor) | `OpenPublicTicket` |
| S-06 | 404 | MVP | Contributes ("Report this broken link") | — | `OpenPublicTicket(broken_link)` or `OpenTicket(broken_link)` |
| S-07 | 500 / something broke | MVP | Contributes ("Contact a person" with the reference pre-attached) | `GetContactOptions` | `OpenTicket(something_else, errorRefCode)` |
| S-04 | MFA challenge | MVP | Contributes ("Lost access to your device and codes?") | `GetContactOptions` | `OpenTicket(account_access)` with an `aal1` session |
| E-39 | Standing centre | MVP | Contributes (advocate card "Talk to a person") | `GetContactOptions` (called by 18) | → E-53 with `good_standing` |
| E-41, E-43 | Account review notice, outcome | MVP | Contributes (advocate and "Talk to a person") | `GetContactOptions` | → E-53 |
| E-49 | Settings: privacy and data | MVP | Contributes ("Requests") | `ListPrivacyRequests`, `GetPrivacyRequest` | `OpenPrivacyRequest`, `WithdrawPrivacyRequest`, `VerifyPrivacyRequester` |
| E-25 | Engagement changelog and notices | MVP | Contributes ("I don't agree" opens a ticket linked with `engagement_notice` that escalates to the Advocate, `35` R-161; disputed state) | `ListTicketsLinkedTo` (called by 13) | `OpenTicket(engagement_question)` with `engagement_notice` link |
| E-17 | Offer | MVP | Contributes ("Ask a question") | — | `OpenTicket(engagement_question)` with `offer` link |
| E-32 | Pay disputes | MVP | Contributes (entry to E-53; pay-query deep links from tickets) | — | — |
| S-14, S-19, S-21 | Privacy notice, accessibility, responsible disclosure | MVP / v1 / MVP | Contributes (forms) | `GetContactOptions` | `OpenPrivacyRequest`, `OpenPublicTicket(accessibility)`, `OpenPublicTicket(security_report)` |
| A-01 | Ops home | MVP | Contributes (support queues through queries, `35` R-035) | `platform.ListAtRiskClocks`, `ops.GetOpsHome` over support clocks | redirect to the desk with assign intent |
| A-07 | Project control room | MVP | Contributes (account team tab) | `GetLabSupport` (staff) | `SetAccountTeamMember`, `SetAwayPeriod` |
| A-31 (provisional, D-85; `35` R-158) | Ops support desk `ops./support`, `ops./support/:ref` | MVP | Primary | `GetSupportQueue`, `GetTicket`, `GetSupportHealth` | `AssignTicket`, `ReplyToTicket`, `AddInternalNote`, `DraftAiAnswer`, `EscalateTicket`, `LinkEscalationResult`, `ResolveTicket`, `RerouteTicket`, `SetTicketPriority`, `RevealTicketRequester`, `BroadcastIncidentUpdate`, advocate commands |
| A-32 (provisional, D-85; `35` R-158) | Ops privacy desk `ops./privacy-requests` | MVP | Primary | `ListPrivacyRequests`, `GetPrivacyRequest` | privacy commands |

---

## 10. Invariants and edge cases

### 10.1 Invariants

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| I-1 | Every ticket in `open` or `reopened` whose route has a clock has exactly one running clock, and `reply_due_at` equals its `due_at` | Domain (every transition), DB check on `current_clock_id`, 26 unique open clock per subject, job `reconcile_ticket_clocks` | `support.open_ticket_has_running_clock` |
| I-2 | Only a public message by a human staff member stops a support clock | DB check `ck_ticket_messages__clock_stopper`; domain | `support.ai_message_cannot_stop_clock` |
| I-3 | AI output never resolves, routes, prioritises, escalates or closes a ticket and is never required before sending | Domain (no command accepts an AI actor); E-53 form works with the AI section unopened | `support.ai_answer_never_blocks_send` |
| I-4 | An AI answer shown to anyone carries the AI label and its sources; numbers in it appear verbatim in a cited source | Domain output checks; component renders label from `author_kind`/`ai_assisted` | `support.ai_assisted_reply_labelled`, `support.ai_answer_unsourced_number_blocked` |
| I-5 | No support command writes Standing, Pay, Quality or Ops state; escalations are hand-offs | Module boundary lint (`00` §2); writer role `writer_support` has no grants outside `support` (plus kernel functions) | `support.no_standing_write_path`, `support.no_pay_write_path` |
| I-6 | Re-routing or re-prioritising never extends a round's deadline beyond what the original start allows for the new tier | Domain: new clock `started_at` = round start | `support.reroute_keeps_round_start` |
| I-7 | Resolving a ticket with a running clock records `missed` if `due_at` has passed | Domain + 26 outcome rule | `support.resolve_does_not_hide_miss` |
| I-8 | A lab ticket never contains or links practitioner identity, and no ticket has both a lab requester and a practitioner participant | DB checks (audience vs columns), link-kind rule, lab queries return pseudonyms only | `support.lab_ticket_never_exposes_identity`, `support.no_lab_practitioner_shared_thread` |
| I-9 | Help, contact and tickets stay reachable for restricted practitioners | 18 restriction scope catalogue excludes `help` routes (cross-check test with 18) | `support.help_reachable_when_restricted` |
| I-10 | The Practitioner Advocate never decides a case of a practitioner they advocate for, and is never someone excluded on that case | 18 exclusion rule via `is_advocate_for`; 24 `AssignAdvocate` guard | `support.advocate_is_excluded_from_deciding` |
| I-11 | Every privacy request has a statutory clock from receipt; every outcome has a DR; refusals are two-person | Domain + DB checks + SoD policy | `support.privacy_request_starts_statutory_clock`, `support.privacy_outcome_requires_dr` |
| I-12 | Every active tenant with a project past scoping has a delivery lead and a security contact on its account team | Job `check_account_team_coverage` | `support.account_team_coverage` |
| I-13 | The SLA line on E-53, M-16, L-25 and every article renders from the clock parameter and the Ledger figure, never a literal | Lint (no numeric literals in support copy), component contract | `support.sla_copy_from_parameter` |
| I-14 | Context links never widen access: link details render through the owning query under the viewer | Domain (no denormalised content in `ticket_links`) | `support.links_resolve_under_viewer` |
| I-15 | A practitioner research liaison is shown to the lab by role and pseudonym unless they consented to be named to that client | DB check on `lab_display_mode`; query contract | `support.liaison_pseudonymous_by_default` |
| I-16 | Visitor tickets never disclose account data | Desk shows a "visitor: public information only" banner; reply lint warns on account facts; staff guidance | `support.visitor_ticket_banner` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Practitioner picks "Good Standing" while an account review is open and writes their defence in the ticket | The redirect card links E-41/E-42; the ticket goes to the Advocate, who asks (with consent) to add it via `AddAppealInformation`, labelled; the ticket never feeds the decision directly | D-53, E-53, 18 |
| Practitioner asks about specific statement lines | Pay route suggests a pay query; if they send anyway, finance answers and, if lines are wrong, sends the E-32 deep link; support never holds or adjusts pay | C5, E-32 |
| Message mentions self-harm or distress on any route | Staff use `EscalateTicket(welfare_request)` immediately; the reply includes the welfare route and crisis resources from the help article; no AI draft on that ticket | C14, E-53 |
| Lab P1 at 03:00 on Sunday | L-25 shows the out-of-hours target from `support.lab_p1_out_of_hours_target` ("next 8 hours, best effort" at MVP); the P1 sits at the top of the desk queue; if not answered by that target, breach escalates to `security_admin`; a 24×7 one-hour promise needs the responder-licence trigger | L-25, `35` R-163 |
| Lab user names a practitioner pseudonym and asks to remove them | Converted to a 16 lab issue routed through Referees; the lab is told labs direct work, not people; any action on the practitioner goes through 18 with notice | C20, AP12, L-14 |
| Requester replies by email after the reopen window | New ticket with `follow_up_of_ticket_id`, same route and links | E-54 |
| Requester replies from a different address | 22 rejects (`sender_mismatch`) with one automatic reply pointing to the in-app thread | 22 §10.2 |
| Two tickets on the same issue | Staff resolve one as `duplicate`, linking the other; both clocks resolve by their own due dates | E-54 |
| Staff member is also a practitioner and opens a ticket | Their ticket is handled by someone else (`SUPPORT.SELF_HANDLING`); on the ops host they cannot see their own ticket in the desk | D-17, `00` §5.1 |
| Assignee loses tenant grant mid-ticket | Unassigned by the consumer; team queue keeps it; clock unchanged | A-29 |
| Ticket opened during a pay delay incident | Tagged with the incident; E-53 banner; `BroadcastIncidentUpdate` sends one real update; each clock stops on that reply | E-53, S-12 |
| AI provider down | Instant answer shows "The assistant is unavailable"; sending works; desk drafts unavailable | C8 |
| AI answer would quote a pay figure not in the article | Blocked (`unsourced_number`), "no confident answer" shown | CLAUDE.md rule 5 |
| Visitor writes with someone else's email | Reply goes only to that address; no account data is ever discussed on visitor tickets; the person is asked to sign in | I-16 |
| Account deleted while tickets are open | Tickets resolved `withdrawn`, bodies redacted, metadata kept; linked `erase` request fulfilled | E-51, `00` §8.3 |
| Privacy request from a lab user about their own lab-member data | Allowed (`requester_kind = lab_member`); fulfilled through 10 for account data; tenant content belongs to the lab's DPA and is answered by the data owner | C15, D-08 |
| Privacy `erase` while pay is owed | 10's closure is blocked (X7); the request is `partially_fulfilled` with reason `legal_obligation_to_retain` for pay and tax records, DR, and the remainder erased when 10 completes | X7, C5, D-08 |
| `support@` forwarding stops (Zoho alias) | Inbound mail stops reaching the static route; switch to the fallback MX on `help.pantheonsai.com` and publish `support@help.pantheonsai.com`; the E-53 in-app route is unaffected | §4.9, `35` R-149 |
| Same person emails `support@` from two verified addresses | `FindUserByContactHash` matches only an exact single verified contact point; otherwise a visitor ticket is opened and staff ask the person to sign in | §4.9, I-16 |
| No Practitioner Advocate other than the person who made the original decision | Assignment fails closed; A-01 alert; E-39 card shows the role with the pre-live variant until an eligible advocate exists | D-49, D-73, K4 |
| Practitioner research liaison leaves the panel or is restricted | Membership ended; lab sees "Contact changing" with the deputy or delivery lead | L-25 |
| Shared Slack channel requested by a lab member who is not an admin | Refused; only a lab admin can opt in and acknowledge the warning | L-25 open question |
| Question in a language other than English | Accepted; staff may reply in English; AI answer disabled for non-English text at v1 (English-only articles) | `00` §13, 23 |

---

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-24-1 | `02` row 10 says Help Scout Free gives "5 users, 1 inbox, 1 Docs site". Third-party 2026 pricing summaries say Free has **no API access**, likely no webhooks, and a ~100 contacts/month cap. Does Free support a forwarding copy and Auto Bcc? | `02` row 10, R12 | **Resolved by `35` R-149** (no third-party helpdesk at MVP, ADR-0021; references to "ADR-0016" for this switch now read ADR-0021, `35` R-156). Verify on the live pricing page and in the first spike. Keep Postgres as the system of record and the `email_bridge` adapter (§4.9). If neither copy path works on Free, drop Help Scout at MVP and point `support@` at the bridge address directly (staff answer in the ops desk), recording the change in `02` and ADR-0016 | No (in-app E-53 path is independent) |
| Q-24-2 | New clock definitions `SLA-SUPPORT-URGENT`, `SLA-SUPPORT-LAB-P1`…`P4`, `SLA-PRIVACY-RESPONSE`, `SLA-PRIVACY-EXTENSION` are not in the Ops §0.4 catalogue | Ops §0.4, A-27, 26 `sla_definitions` | **Resolved by `35` R-136** (seeded by 26 from the `31` §9.7 catalogue). Add them with `owner_module = 'support'`; values signed off in A-27 (urgent 4 business hours, standard 1 business day per E-53) | Yes (clocks must exist before E-53 ships) |
| Q-24-3 | E-53 "Reply by Mon 09:00 your time" needs a due preview without starting a clock | E-53, 26 | **Resolved by `35` R-137.** Add `platform.PreviewDueAt(clockCode, at)` (pure business-calendar computation) to 26's public queries | Yes |
| Q-24-4 | 20 tags LG-SUPPORT-SLA with **C21** (Open Door for Press); the support SLA has no commitment ID (Ops §0.4 "—"), and the playbook ties the contrast line "a human answers when you write in" to C16 with a staffed SLA | 20 §2.3, playbook §5, D-53 | **Resolved by `35` R-017** (no commitment tag; the contrast line is a copy gate on the `SLA-SUPPORT-HUMAN` target and a `live_internal` metric; C21's metric is `LG-PRESS-FORWARDED`). Remove C21 from LG-SUPPORT-SLA; leave the commitment column empty, or gate the contrast line on C16's claimability plus this metric; the metric covers practitioner and visitor first-reply rounds across `SLA-SUPPORT-HUMAN` and `SLA-SUPPORT-URGENT` | No |
| Q-24-5 | No blueprint page exists for the staff support desk or the privacy desk | D-66, A-01 | **Resolved by `35` R-158** (provisional **A-31** support desk and **A-32** privacy desk; D-85). Register two unnumbered candidates (`ops./support`, `ops./privacy-requests`) in the D-66 list, or let A-01 own them as tabs | No (desk can ship as an A-01 sub-route) |
| Q-24-6 | Escalation loops close automatically only if target events echo the origin ticket ref | 25 `RecordSignal`, 17 `OpenPayDispute`, 16 `RaiseLabIssue`, 25 `OpenWelfareRequest` | **Resolved by `35` R-162.** Add an optional `origin {module, ref}` input to those commands, echoed in their events; until then staff use `LinkEscalationResult` | No |
| Q-24-7 | 22's inbound routes support only `target_type = ticket` with per-message tokens; the Help Scout bridge needs a static address route | 22 §2.2 `reply_routes`, §4.8 | **Resolved by `35` R-149** (static route `support@in.pantheonsai.com`, `target_type = support_inbox`; no `helpdesk-bridge@` route). 22 adds a static route `helpdesk-bridge@in.pantheonsai.com` with `target_type = helpdesk_bridge` and an allow-list of sender domains (Help Scout, our mailbox), emitting `comms.inbound_reply.received` | No (manual fallback) |
| Q-24-8 | 23's documents have no page-context tags (help drawer), no "candid question" flag and practitioner-only `help_category` values; L-25 needs lab help articles | E-52, L-25, 23 §2.2 | **Resolved by `35` R-161.** 23 adds frontmatter `context_page_ids text[]`, `is_candid boolean` and lab categories (`lab_delivery`, `lab_quality`, `lab_security`, `lab_billing`, `lab_access`) for `audience = lab` | No (keyword fallback) |
| Q-24-9 | 24 needs the case's conflict-exclusion set before assigning an Advocate | 18 §4.3, D-49 | **Resolved by `35` R-085** (`standing.GetConflictExclusions(caseType, caseId)` and `GetConflictRules` are public 18 queries). 18 exposes `standing.GetConflictExclusions(caseType, caseId)` as a public query (it already computes it in `ComputeConflictExclusions`) | Yes (advocate assignment fails closed without it) |
| Q-24-10 | Privacy request outcomes are recorded as DRs, but 18's reason families have no `PRIVACY` | 18 `reason_codes.family`, C15 | **Resolved by `35` R-112** (`PRIVACY` seeded in `standing.reason_code_families`). Add family `PRIVACY` (actions `fulfil`, `partial`, `refuse`, `extend`; codes `legal_obligation_to_retain`, `manifestly_unfounded`, `identity_not_verified`, `third_party_rights`, `not_our_data`, `complexity`, `number_of_requests`) | Yes for privacy desk |
| Q-24-11 | Statutory periods, extension rules and which regime applies per person | D-08, D-02, S-14 | Default adopted per `35` R-166 (D-08, D-02). Legal sets `support.privacy_response_days.<regime>` and extension parameters; default regime from residence country with the contracting entity's law as fallback | Yes (Legal) |
| Q-24-12 | Retention for ticket bodies, metadata, AI answers and privacy records | D-08, E-49 | **Resolved by `35` R-132** (built as provisional policies; E-49 says "pending legal review" until D-08). Proposed: bodies 13 months after resolution, metadata 36 months, AI answers 90 days unattached, privacy records 3 years; shown on E-49 "What we hold" | Yes (E-49 values pending, D-08) |
| Q-24-13 | Do restricted practitioners keep Help and Contact? | D-04, E-39 | **Resolved by `35` R-110** (18's scope catalogue never covers Help, Contact, Pay, Standing or Data routes). Yes, always (I-9); 18's restriction scope catalogue must exclude help and support routes | No (recommended default) |
| Q-24-14 | Live chat at MVP? | D-53, Q-5.7 | No: asynchronous tickets with stated SLAs; chat in v1 on the same ticket model (a chat is a ticket with a faster tier) | No |
| Q-24-15 | Naming a practitioner research liaison to a lab needs a recorded consent type | L-25, C11, 23 `consents` | **Resolved by `35` R-161.** 23 adds consent kind `named_to_client` (per client, revocable); until then liaisons are shown as role, field and pseudonym | No |
| Q-24-16 | Who staffs the Practitioner Advocate role with one founder? | D-49, D-73, K4 | Default adopted per `35` R-166 (D-49, D-73); external contracted staff per `35` R-087. Contract an external advocate account (10 external staff) before claiming the Advocate on E-39; until then the card shows the pre-live copy gate and routes to the founder as `support_agent`, never on cases the founder decided | Yes for the C4 claim, not for E-53 |
| Q-24-17 | Should lab tickets ever use the AI draft? | C15, C16, D-43, lab DPAs | No at MVP (`ai_answer_allowed = false` on every lab route); revisit per lab with contract language | No |
| Q-24-18 | `03` §3.15 lists three consumed events and seven entities; this module consumes and owns more | `03` §3.15 | **Resolved by `35` R-024** (`03` is regenerated from module documents; `helpdesk_conversations` is dropped by R-149; `PV-` registered in `00` §3.3 by R-018). Update `03`: add `contact_routes`, `ticket_events`, `ticket_escalations`, `ai_answers`, `helpdesk_conversations`, `account_team_members`, `advocate_current`, `privacy_request_events`; add the consumed events of §5.4 and published events `support.ticket.assigned`, `.escalated`, `.overdue`, `.rated`, `support.privacy_request.extended`, `.decided`, `support.advocate.assigned`, `.case_notified`, `support.account_team.changed`; add `PV-` to `00` §3.3 | No |
| Q-24-19 | Sync queries and helpers this module calls that are not yet on the owners' public surfaces | 10, 26, 18 | **Resolved by `35` R-070, R-085, R-086, R-137** (`iam.FindUserByContactHash`, `platform.GetServiceStatus`, `platform.PreviewDueAt`, `standing.GetConflictExclusions` added; `app.lab_project_in_scope` replaced by `app.has_lab_permission(lab_org_id, permission, project_id)`). Add `iam.FindUserByContactHash` (bridge sender match, returns a user ID only for exactly one verified contact point), `app.lab_project_in_scope(lab_org_id, project_id)` (10 helper for project-scoped lab members), `platform.GetServiceStatus` (active incidents per component and tenant), `platform.PreviewDueAt` (Q-24-3), `standing.GetConflictExclusions` (Q-24-9) | Yes (`GetConflictExclusions`, `PreviewDueAt`); others no |
| Q-24-20 | After `35` R-032, 22's catalogue has types only for `support.ticket.replied` and `.resolved`. The E-53 acknowledgement (`support.ticket.opened`, including visitors' only email), lab P1 on-call paging, the overdue escalation notice, staff assignment and at-risk notices, the advocate's "a case exists" notice, the practitioner's "your Advocate is …" notice, privacy-request acknowledgement and outcome notices, and the account-team change notice to lab admins have no type, so they are page-only for now | E-53, E-54, L-25, E-39, E-49, S-25–S-30, C4, C15, `35` R-032, R-034 | **Resolved in integration round 2:** 22 adds `support.ticket_acknowledged` and `support.ticket_overdue` (`requester`), `staff.lab_p1_page` and `staff.lab_p1_security_page` (`p0`), `support.privacy_request_received` and `support.privacy_request_decided` (all MVP), and `staff.ticket_overdue`, `staff.ticket_assigned`, `staff.ticket_escalated`, `staff.ticket_at_risk`, `support.advocate_assigned`, `staff.advocate_case_opened`, `lab.account_team_changed` (v1) (`22` §2.2); `support.privacy_request.extended` and `.reopened` stay without a type (companion-ticket reply; assignee notice from `.replied`) | Yes for the visitor acknowledgement and lab P1 paging (MVP; now covered); others no |
