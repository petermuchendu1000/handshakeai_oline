# 10 · Identity & Access

*Module 10 · Code IAM · Schema `iam` · Owner: founder (security) · Status: draft · Date: 8 October 2026*

| | |
|---|---|
| Depends on (upstream) | Supabase Auth (CF: users, sessions, MFA factors, OTP, OAuth, SAML SSO); lab identity providers through Supabase SSO (ACL); 26 Platform (SK: outbox, `RecordAudit`, `RegisterUpload`, `IssueSignedUrl`, idempotency keys, config parameters); 17 Pay (C/S, sync query `pay.GetPayOwed`); 18 Standing (PL `standing.status.changed`, query `standing.GetStandingStatus`, kernel `RecordDecision`); 13 Labs (PL `labs.lab_org.created`, queries for org and project scope); 11 Profile (PL `profile.practitioner.created`); 22 Communications (query `comms.PreviewTemplate` to render auth emails; event-driven notices); 25 Ops (PL `ops.protective_lock.applied`, `.reviewed`, `.released`, per `35` R-043); 17 Pay also PL `pay.payout_method.changed` (E-50 security event); 22 also PL `comms.message.bounced` (R-049) |
| Depended on by (downstream) | Every module (OHS: `GetActorContext`, `CheckPermission`, `RequireRecentMfa`, the RLS helpers in `app`); 11 (`iam.user.created`); every registered eraser (`iam.account_deletion.completed`, R-123); 18, 16, 19 (`GetReportingLine`, `ListDeclaredConflicts`, R-085); 24 (`FindUserByContactHash`, R-070); 17 (`iam.account_deletion.scheduled`); 18 (`ListEligibleStaff` for conflict-checked assignment); 19, 22, 24 (`iam.data_export.ready`), 25 (`iam.break_glass.invoked`), 26 (audit mirror to L-19) |
| Commitments enforced | C5 no account closed with pay owed (closure guard, X7) · C15 minimum PII, data export, deletion schedule · C16 least-privilege, time-bound, client-scoped staff access visible to the lab; MFA on client-data roles · C4 limited-access shell keeps Pay, Standing, Help and Data reachable under restriction (D-04) · C1 (supporting) re-authentication in place so no work or Work log time is lost (S-10) |
| Blueprint pages | Primary: S-01, S-02, S-03, S-04, S-05, S-10, E-09, E-49, E-50, E-51, L-17, L-21, A-29 · Contributes: every authenticated page (actor context), E-05 (phone step), E-15 (deletion-scheduled banner), L-03 (guest signer access), L-19 (staff-access slice), L-20 (MFA policy line), A-01 (grants expiring), D-66 candidates "Settings index" and "Limited-access shell" |
| Decisions referenced | D-04, D-08, D-12, D-13, D-14, D-19, D-21, D-23, D-29, D-49, D-52, D-66, D-73, D-82 |

## 1. Purpose

Identity & Access authenticates every human and machine that touches the platform, turns them into exactly one `ActorContext` per request (`00_conventions.md` §5.1), and answers one question for every other module: *may this actor do this, here, now?* It owns sign-in (email link and 6-digit code, Google, lab SSO), MFA and recovery codes, sessions and their revocation, contact points (verified emails and phones), lab memberships and roles, staff members and their time-bound, client- and field-scoped grants with request, approval, break-glass and quarterly review, lab API keys, account closure with the C5 pay-owed guard, and the E-49 data export.

It owns *access*, not professional identity: names, credentials and pseudonyms belong to 11 Profile. It never decides Standing: restrictions come from 18, and IAM only reflects them as the limited-access shell. It does not send messages itself: Communications (22) owns templates and delivery, and IAM renders the one time-critical message (the sign-in email) through a 22 query.

### 1.1 Responsibilities

- Passwordless sign-in through Supabase Auth: one "Continue" entry, link plus 6-digit code in the same email, Google OAuth, SAML/OIDC SSO for labs (paid trigger), passkeys in v1 (S-01–S-03, D-12).
- First-sign-in user creation (the account exists only once a link or code is verified, S-01 "no orphan accounts", D-13 default).
- Enumeration-safe responses and per-email, per-IP and per-account throttles with absolute retry times (S-01, S-02, S-04).
- MFA enrolment, challenge and single-use recovery codes; policy-driven required MFA per `35` R-080 (all staff roles; `lab_admin`, `lab_signer`, `lab_security_reviewer`, `lab_project_manager`, `lab_engineer`, `lab_researcher`, `lab_auditor`; `lab_guest` only when granted `content:read`; `lab_finance` nudged, not required; practitioners required on Restricted-tier engagements and for Referees, nudged otherwise; D-12 may widen, never narrow below this).
- Session contexts: one actor kind per host session, idle and absolute expiry per policy, immediate revocation, new-device detection, "Sign out everywhere else" (E-50, S-10).
- Contact points: verified emails and phones with separate message consents; phone is never an authentication factor (E-09, D-52).
- Lab memberships, invitations (including time-limited guest signers for L-03), built-in roles and their permission matrix, last-admin protection, SSO connections with domain verification and enforcement, org access policy (L-21).
- Staff members, access requests, two-person grants above "read", expiry, revocation, break-glass with 24 h post-hoc review, quarterly access reviews, and the client-visible slice of staff access (A-29, L-19 mirror).
- Lab API keys: scopes, project restriction, mandatory expiry, IP allowlist, one-time display, rotation, revocation, last use (L-17, v1).
- Account closure: blockers check (pay owed via `pay.GetPayOwed`, active engagements), cooling-off (D-23), cancellation, execution, the `iam.account_deletion.completed` fan-out to the code-declared **eraser registry** and erasure confirmation from per-module deletion receipts (E-51, `35` R-123).
- Data export: the 48-hour E-49 promise, assembled from the code-declared **exporter registry** (every module holding practitioner data, `35` R-125), 7-day link, recent step-up to download (`iam.RequireRecentMfa`, R-081).
- Auth throttles only (sign-in, OTP, MFA, recovery); every other rate limit is a 26 policy behind `RateLimitPort` and the kernel command `CheckRateLimit` (`35` R-088).
- The IAM reads behind the RLS helper functions in schema `app` (`app.actor_kind`, `app.has_lab_permission`, `app.staff_can`; the helpers are owned and migrated by 26 per `35` R-086) and the Supabase custom-access-token hook.

### 1.2 Out of scope

- Professional identity, legal name, pseudonyms, identity verification (IDV), work authorisation → 11 Profile.
- Restrictions, account reviews, appeals, Decision Records → 18 Standing (IAM calls the `RecordDecision` kernel and consumes `standing.status.changed`).
- Protective locks on suspected account takeover → 25 Ops (IAM reacts to `ops.protective_lock.applied` by revoking sessions).
- Templates, email delivery, bounces, notification preferences → 22 Communications.
- Outbound lab webhooks and their signing secrets (L-17 "Webhooks" section) → 22 Communications.
- Privacy requests other than export and deletion (correct, restrict, object; E-49 "Requests") → 24 Support.
- The audit log table, retention execution, deletion receipts, files and signed URLs → 26 Platform.
- Payout method changes and their 48 h hold (E-50 "Recent security events" lists them) → 17 Pay; IAM only displays them through the audit trail.

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|
| C5 Paid in Full | `ScheduleAccountDeletion` and `ExecuteAccountDeletion` call `pay.GetPayOwed` inside the command; any owed amount > 0 sets status `blocked`; a failed or timed-out query also blocks (fail closed, AP11). No other code path sets `status = 'executing'` | `iam.closure_blocked_while_pay_owed`, `iam.closure_fails_closed_when_pay_unknown`, `iam.execute_rechecks_pay_owed` | Proposed `LG-CLOSED-OWED` "accounts closed with pay outstanding" (target 0; playbook proof table) — to be defined in A-26 |
| C15 Your Data Stays Yours | Sign-up collects an email only; phone is optional unless a stated requirement exists and is never an auth factor; `RequestDataExport` starts a 48 h `due_at`; deletion runs after the cooling-off, checks `platform.IsUnderLegalHold`, writes a deletion receipt, and the closure reaches `closed` only when every registered eraser has a receipt (R-122, R-123); logs and events carry typed IDs only | `iam.signup_collects_email_only`, `iam.phone_not_auth_factor`, `iam.export_due_within_48h`, `iam.deletion_writes_receipt` | Internal: export on-time rate (A-26 candidate) |
| C16 Referee Standard (labs) | Every `access_grants` row has `expires_at` ≤ `starts_at + iam.staff_grant_max_days`; client and field scope required; grants above `read` need a second approver who differs from granter and grantee; staff RLS requires `aal2`; every grant, revoke, break-glass and PII reveal writes an audit row with `client_visibility = 'visible'` for the scoped tenants (L-19; `35` R-003) | `iam.grant_requires_expiry`, `iam.grant_above_read_requires_two_people`, `iam.staff_rls_requires_aal2`, `iam.grant_mirrors_to_client_audit` | — (L-19 justification coverage, target 100%) |
| C4 Good Standing (D-04) | The limited-access shell is a route allowlist evaluated from `users.status = 'limited'`; Pay, Standing, Help, Data and Delete routes are always on the allowlist and the list is a constant, not a flag | `iam.limited_shell_keeps_pay_and_standing` | — |
| C1 Whole-Time Pay (supporting, S-10) | Session expiry never clears server state; re-authentication returns to the same route with `next` preserved; the pre-expiry warning offers extension | `iam.reauth_preserves_next` | — |

## 2. Entities

### 2.1 Entity-relationship diagram

Users, sessions and contact points:

```mermaid
erDiagram
  USERS ||--o{ CONTACT_POINTS : "is reached at"
  CONTACT_POINTS ||--o{ CONTACT_POINT_CHALLENGES : "verified by"
  USERS ||--o{ SESSION_CONTEXTS : "signs in as"
  USERS ||--o{ MFA_RECOVERY_CODES : "recovers with"
  USERS ||--o{ ACCOUNT_CLOSURES : "requests"
  USERS ||--o{ DATA_EXPORT_REQUESTS : "requests"
  USERS {
    uuid id PK "equals auth users id"
    text status "active limited deletion_scheduled deleted"
    timestamptz access_limited_at "set while an account restriction applies"
    text_arr actor_kinds_held "practitioner lab_member staff"
    text signup_host "app labs ops"
    text locale "BCP 47"
    text time_zone "IANA"
    timestamptz first_signed_in_at
    timestamptz last_signed_in_at
    int lock_version
  }
  CONTACT_POINTS {
    uuid id PK
    uuid user_id FK
    text kind "email phone"
    text value_normalised "pii direct"
    char64 value_sha256 "keyed hash for lookup"
    text phone_channel "sms whatsapp"
    boolean is_primary
    text status "unverified verified removed erased"
    boolean is_bouncing "set from comms bounce"
    timestamptz verified_at
    timestamptz consent_security_messages_at
    timestamptz consent_alerts_at
  }
  CONTACT_POINT_CHALLENGES {
    uuid id PK
    uuid contact_point_id FK
    char64 code_sha256
    int attempt_count
    timestamptz expires_at
    timestamptz consumed_at
  }
  SESSION_CONTEXTS {
    uuid id PK
    uuid session_id UK "auth sessions id"
    uuid user_id FK
    text actor_kind "pending practitioner lab_member staff"
    text host "app labs ops"
    uuid lab_org_id FK "org in scope for lab sessions"
    text aal "aal1 aal2"
    timestamptz idle_expires_at
    timestamptz absolute_expires_at
    timestamptz revoked_at
    text revoked_reason
  }
  MFA_RECOVERY_CODES {
    uuid id PK
    uuid user_id FK
    uuid batch_id
    char64 code_sha256
    timestamptz used_at
    timestamptz superseded_at
  }
  ACCOUNT_CLOSURES {
    uuid id PK
    uuid user_id FK
    text status "blocked scheduled executing erasing closed cancelled"
    timestamptz cooling_off_ends_at
    jsonb blockers
    uuid deletion_receipt_id FK "platform deletion receipt"
  }
  DATA_EXPORT_REQUESTS {
    uuid id PK
    uuid user_id FK
    text status "requested preparing ready expired failed"
    timestamptz due_at
    uuid file_id FK "platform files"
    timestamptz link_expires_at
  }
```

Lab access (tenant-scoped):

```mermaid
erDiagram
  LAB_ORGS ||--|| LAB_ACCESS_POLICIES : "governed by"
  LAB_ORGS ||--o{ LAB_MEMBERSHIPS : "has"
  USERS ||--o{ LAB_MEMBERSHIPS : "holds"
  ROLES ||--o{ LAB_MEMBERSHIPS : "grants"
  LAB_MEMBERSHIPS ||--o{ LAB_MEMBERSHIP_PROJECTS : "limited to"
  PROJECTS ||--o{ LAB_MEMBERSHIP_PROJECTS : "scopes"
  LAB_MEMBERSHIPS ||--o| LAB_INVITATIONS : "created by"
  LAB_ORGS ||--o{ SSO_CONNECTIONS : "signs in through"
  SSO_CONNECTIONS ||--|{ SSO_CONNECTION_DOMAINS : "claims"
  LAB_ORGS ||--o{ API_KEYS : "issues"
  API_KEYS ||--o{ API_KEY_PROJECTS : "limited to"
  API_KEYS ||--o| API_KEYS : "rotated from"
  ROLES ||--|{ ROLE_PERMISSIONS : "bundles"
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : "included in"
  LAB_MEMBERSHIPS {
    uuid id PK
    uuid lab_org_id FK "tenant"
    uuid user_id FK "null while invited without account"
    uuid role_id FK
    text project_scope "all selected"
    text status "invited active suspended removed"
    timestamptz expires_at "guests only"
    int lock_version
  }
  LAB_INVITATIONS {
    uuid id PK
    uuid lab_org_id FK "tenant"
    uuid membership_id FK
    text email_normalised "pii direct"
    char64 token_sha256 UK
    text kind "member guest"
    text status "pending accepted revoked expired"
    timestamptz expires_at
  }
  SSO_CONNECTIONS {
    uuid id PK
    uuid lab_org_id FK "tenant"
    text protocol "saml oidc"
    text provider_ref "Supabase SSO provider id"
    text status "draft verifying active disabled"
    boolean is_enforced
  }
  SSO_CONNECTION_DOMAINS {
    uuid id PK
    uuid sso_connection_id FK
    text domain UK
    timestamptz verified_at
  }
  API_KEYS {
    uuid id PK
    uuid lab_org_id FK "tenant"
    text key_prefix UK
    char64 secret_sha256
    text_arr scopes
    timestamptz expires_at "required"
    text status "active revoked expired"
    uuid rotated_from_id FK
  }
  ROLES {
    uuid id PK
    text code UK
    text actor_kind "lab_member staff"
    boolean requires_mfa
    boolean is_two_person_grant
  }
  PERMISSIONS {
    uuid id PK
    text code UK "resource colon verb"
  }
```

Staff access (append-only grant history):

```mermaid
erDiagram
  USERS ||--o| STAFF_MEMBERS : "is"
  STAFF_MEMBERS ||--o{ ACCESS_REQUESTS : "requests"
  ACCESS_REQUESTS ||--o| ACCESS_GRANTS : "results in"
  STAFF_MEMBERS ||--o{ ACCESS_GRANTS : "receives"
  ROLES ||--o{ ACCESS_GRANTS : "grants"
  ACCESS_GRANTS ||--o| ACCESS_GRANT_REVOCATIONS : "ended by"
  ACCESS_GRANTS ||--o| ACCESS_GRANTS : "supersedes"
  ACCESS_REVIEWS ||--|{ ACCESS_REVIEW_ITEMS : "covers"
  ACCESS_GRANTS ||--o{ ACCESS_REVIEW_ITEMS : "reviewed in"
  USERS ||--o{ CONFLICT_DECLARATIONS : "declares"
  STAFF_MEMBERS {
    uuid id PK
    uuid user_id FK, UK
    text display_name "pii direct, shown to labs in L-19"
    text team
    boolean is_external
    text github_login UK "nullable"
    uuid_arr field_ids "profile fields"
    text status "active suspended offboarded"
  }
  ACCESS_REQUESTS {
    uuid id PK
    uuid requester_staff_member_id FK
    uuid role_id FK
    text client_scope "all listed"
    text field_scope "all listed"
    int requested_days
    text status "requested awaiting_second_approval approved denied withdrawn expired"
  }
  ACCESS_GRANTS {
    uuid id PK
    uuid staff_member_id FK
    uuid role_id FK
    text client_scope "all listed"
    uuid_arr client_lab_org_ids
    text field_scope "all listed"
    uuid_arr field_ids
    timestamptz starts_at
    timestamptz expires_at "required"
    boolean is_break_glass
    uuid granted_by_staff_member_id FK
    uuid second_approver_staff_member_id FK
    uuid decision_record_id FK
    timestamptz recorded_at
  }
  ACCESS_GRANT_REVOCATIONS {
    uuid id PK
    uuid access_grant_id FK, UK
    text kind "manual review_not_confirmed offboarding security_incident"
    uuid decision_record_id FK
    timestamptz recorded_at
  }
  ACCESS_REVIEWS {
    uuid id PK
    text period_label "2026-Q4"
    timestamptz due_at
    text status "open closed"
  }
  ACCESS_REVIEW_ITEMS {
    uuid id PK
    uuid access_review_id FK
    uuid access_grant_id FK
    uuid reviewer_staff_member_id FK
    text outcome "pending confirmed revoked lapsed"
  }
  CONFLICT_DECLARATIONS {
    uuid id PK
    uuid user_id FK "declarer"
    text subject_type "user practitioner lab_org"
    uuid subject_id
    text kind "personal financial employment other"
    timestamptz recorded_at
    timestamptz ended_at
  }
```

### 2.2 Tables

Typed prefixes added to the registry in `00_conventions.md` §3.2 by this module: `cpt` contact point, `ses` session context, `lmb` lab membership, `lmi` lab invitation (declared `inv`; `inv` is 13's invoice, `00` §3.2), `sso` SSO connection, `stf` staff member, `acq` access request, `grt` access grant, `acr` access review, `key` API key, `clo` account closure (declared `cls`; `cls` is 13's clause), `dex` data export request, `cfd` conflict declaration. (`usr` is already registered; registration in `00` §3.2 per `35` R-018.)

Common audit columns on mutable tables (`created_at`, `created_by`, `updated_at`, `updated_by`, `lock_version`) and on append-only tables (`recorded_at`, `recorded_by`) are listed once per table as "audit columns" and follow `00_conventions.md` §6.

Hash conventions in this module: every `*_sha256` over a secret or an identifier (codes, tokens, API secrets, contact values) is **HMAC-SHA-256 keyed with a server pepper** held in the secret store (`IAM_HASH_PEPPER`), so a database dump does not allow dictionary reversal of emails or 6-digit codes. API key secrets are 256-bit random, so plain SHA-256 would also be safe; the HMAC is used for uniformity.

#### iam.users

The access-side mirror of `auth.users`, one row per person who has completed a sign-in. Class: mutable aggregate. Scope: owner + staff. Retention: account lifetime; row kept after deletion with `status = 'deleted'` and no PII (ledgers keep consistent IDs, `00` §8.3).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK | Equals `auth.users.id`; no default; typed prefix `usr`. No FK into the provider-owned `auth` schema; the 1:1 link is created by `CompleteSignIn` and checked nightly by `iam.reconcile_auth_users` |
| status | text | no | check in (`active`,`limited`,`deletion_scheduled`,`deleted`) | Derived on every write: `deleted` if `deleted_at` set; else `deletion_scheduled` if an open closure is `scheduled` or `executing`; else `limited` if `access_limited_at` set; else `active` |
| access_limited_at | timestamptz | yes | | Set while 18 reports an account-scope restriction; kept independently of deletion state so cancelling a deletion restores `limited` correctly |
| actor_kinds_held | text[] | no | check (`actor_kinds_held <@ array['practitioner','lab_member','staff']`), default `'{}'` | Maintained from `profile.practitioner.created`, membership activation and staff-member creation |
| signup_host | text | no | check in (`app`,`labs`,`ops`) | Host of first sign-in; drives `iam.user.created` routing (11 creates a practitioner only for `app`) |
| locale | text | no | default `'en'` | BCP 47 |
| time_zone | text | no | default `'UTC'` | IANA; pii:indirect |
| first_signed_in_at | timestamptz | no | | |
| last_signed_in_at | timestamptz | no | | Throttled update (once per session) |
| mfa_enrolled_at | timestamptz | yes | | Mirror of first verified Supabase factor; null when no factor |
| protective_lock_id | uuid | yes | | Set on `ops.protective_lock.applied`, cleared on `ops.protective_lock.released` (`35` R-043); while set, `CompleteSignIn` refuses new `app` sessions |
| lock_recovery_requirements | jsonb | yes | | Set on `ops.protective_lock.reviewed` (e.g. `{mfa_reenrol: true, reverify_contact_points: true}`); checked by `CompleteSignIn` after release and cleared when met |
| deleted_at | timestamptz | yes | check (`(status = 'deleted') = (deleted_at is not null)`) | |
| audit columns | | | | |

Indexes: `ix_users__status` (partial, `status <> 'active'`). Triggers: `users__derive_status` (before update, recomputes `status` from the inputs above so no command can set it inconsistently).

#### iam.contact_points

Verified ways to reach a user. Class: mutable aggregate. Scope: owner + staff (masked). Retention: until removed or account deleted, then value erased.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `cpt` |
| user_id | uuid | no | FK `iam.users(id)` | |
| kind | text | no | check in (`email`,`phone`) | |
| value_normalised | text | yes | check (`char_length(value_normalised) <= 320`) | Lower-cased email or E.164 phone; **pii:direct**; null after erasure |
| value_sha256 | char(64) | no | | Keyed hash of `value_normalised`; survives erasure only until the retention job clears the row |
| phone_channel | text | yes | check in (`sms`,`whatsapp`); check (`kind = 'phone' or phone_channel is null`) | E-09 channel choice |
| is_primary | boolean | no | default false | One primary email per user |
| status | text | no | check in (`unverified`,`verified`,`removed`,`erased`) | |
| verified_at | timestamptz | yes | check (`status <> 'verified' or verified_at is not null`) | |
| verified_via | text | yes | check in (`magic_link`,`email_code`,`google_oauth`,`sso`,`sms_code`,`whatsapp_code`) | |
| consent_security_messages_at | timestamptz | yes | | E-09 consent 1 (required for recovery use); null = not given |
| consent_alerts_at | timestamptz | yes | | E-09 consent 2 (briefs and offers); 22 reads it via `GetContactPointConsents` |
| is_bouncing | boolean | no | default false | Set by `onMessageBounced` on `comms.message.bounced` (`35` R-049); cleared when the contact point is re-verified; E-50 shows "We can't reach this address" |
| bouncing_since | timestamptz | yes | check (`is_bouncing or bouncing_since is null`) | |
| removed_at | timestamptz | yes | | |
| audit columns | | | | |

Indexes: `uq_contact_points__kind_value_sha256` unique on (`kind`, `value_sha256`) where `status = 'verified'` (E-09 "number already linked to another account"); `uq_contact_points__primary_email` unique on (`user_id`) where `kind = 'email' and is_primary and status = 'verified'`; `ix_contact_points__user_id`. PII: `value_normalised` pii:direct; `value_sha256` pii:indirect.

#### iam.contact_point_challenges

One-time codes for phone verification (E-09). Email codes are issued by Supabase Auth and never stored here. Class: ephemeral. Scope: system only. Retention: hard-deleted 24 h after `expires_at`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| contact_point_id | uuid | no | FK `iam.contact_points(id)` | |
| channel | text | no | check in (`sms`,`whatsapp`) | |
| code_sha256 | char(64) | no | | Keyed hash of the 6-digit code |
| attempt_count | int | no | default 0, check (`attempt_count >= 0`) | Locked at `iam.otp_max_attempts` |
| expires_at | timestamptz | no | | `created_at + iam.phone_code_ttl_seconds` |
| consumed_at | timestamptz | yes | | |
| created_at | timestamptz | no | default `now()` | |

Indexes: `ix_contact_point_challenges__contact_point_id` (partial, `consumed_at is null`).

#### iam.session_contexts

Our view of each Supabase session: which actor kind it carries, its policy expiry and its revocation. Read by the custom-access-token hook and by `app.actor_kind()`. Class: mutable aggregate. Scope: owner + staff. Retention: 90 days after end (`iam.session_context_retention_days`).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `ses` |
| session_id | uuid | no | unique | `auth.sessions.id`, carried in the JWT `session_id` claim |
| user_id | uuid | no | FK `iam.users(id)` | |
| actor_kind | text | no | check in (`pending`,`practitioner`,`lab_member`,`staff`) | `pending` only between OTP verification and `CompleteSignIn` |
| host | text | no | check in (`app`,`labs`,`ops`) | One actor kind per host session (`00` §5.1) |
| lab_org_id | uuid | yes | FK `labs.lab_orgs(id)`; check (`actor_kind <> 'lab_member' or lab_org_id is not null`) | Org selected in the L-shell org switcher |
| auth_method | text | no | check in (`email_link`,`email_code`,`google_oauth`,`sso_saml`,`sso_oidc`) | |
| aal | text | no | check in (`aal1`,`aal2`) | Last observed assurance level |
| device_label | text | yes | check (`char_length(device_label) <= 80`) | Parsed browser and OS family, e.g. "Firefox on macOS"; never the raw user agent |
| device_sha256 | char(64) | yes | | Keyed hash of a first-party device cookie; used only for "new device" detection |
| ip_city_region | text | yes | | City-level location for E-50 ("Lisbon, PT"); **pii:indirect**; never the IP |
| is_new_device | boolean | no | default false | Drives the `iam.sign_in.new_device` security notice |
| last_seen_at | timestamptz | no | | Throttled to once per `iam.session_touch_seconds` |
| idle_expires_at | timestamptz | no | | `last_seen_at + idle policy` |
| absolute_expires_at | timestamptz | no | | `created_at + max session policy` (ops 8 h; practitioners per D-12; lab per org policy) |
| revoked_at | timestamptz | yes | | |
| revoked_reason | text | yes | check in (`signed_out`,`revoked_by_user`,`revoked_other_sessions`,`unrecognised_sign_in`,`membership_suspended`,`grant_revoked`,`protective_lock`,`account_deleted`,`policy_expired`,`security_admin`); check (`(revoked_at is null) = (revoked_reason is null)`) | |
| audit columns | | | | |

Indexes: `uq_session_contexts__session_id`; `ix_session_contexts__user_id__active` on (`user_id`) where `revoked_at is null`. Grants: `select` to `supabase_auth_admin` (custom-access-token hook) on (`session_id`, `actor_kind`, `lab_org_id`, `revoked_at`).

#### iam.mfa_recovery_codes

Ten single-use recovery codes per batch (S-04). Supabase MFA has no native recovery codes; see workflow 4.2. Class: mutable (use marks). Scope: system only. Retention: superseded batches hard-deleted after 30 days.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| user_id | uuid | no | FK `iam.users(id)` | |
| batch_id | uuid | no | | One batch active per user |
| code_sha256 | char(64) | no | | Keyed hash of the code |
| used_at | timestamptz | yes | | |
| superseded_at | timestamptz | yes | | Set when a new batch is generated |
| created_at | timestamptz | no | default `now()` | |

Indexes: `uq_mfa_recovery_codes__user_id__code_sha256`; `ix_mfa_recovery_codes__user_id__live` where `used_at is null and superseded_at is null`.

#### iam.auth_throttles

Exact per-key attempt counters for **auth throttles only** (sign-in, OTP, MFA, recovery, phone codes); every other rate limit in the product is a 26 policy behind `RateLimitPort` and the kernel command `platform.CheckRateLimit` (`35` R-088). Class: ephemeral. Scope: system only. Retention: purged hourly once `window_started_at + window` and `locked_until` have passed.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| throttle_key | text | no | unique | `<kind>:<hash>` e.g. `otp_request:email:<sha256>`, `otp_request:ip:<sha256>`, `mfa_verify:user:<id>`, `phone_code:cpt:<id>`, `recovery:user:<id>` |
| window_started_at | timestamptz | no | | |
| attempt_count | int | no | default 0 | |
| locked_until | timestamptz | yes | | Shown to the user as an absolute time (S-01 "try again at 14:32") |
| updated_at | timestamptz | no | | |

#### iam.sign_in_attempts

One row per "Continue" (S-01) so S-03 can resend without retyping and S-02 can notice a completion on another device. Class: ephemeral. Scope: system only. Retention: hard-deleted 24 h after `expires_at`. (Added; not listed in `03` §3.1.)

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| email_sha256 | char(64) | no | | Keyed hash; the address itself is never stored here |
| email_masked | text | no | | e.g. `a••••@example.org` for S-02/S-03 copy |
| browser_nonce_sha256 | char(64) | no | | Hash of an HttpOnly nonce cookie set on the requesting browser |
| next_path | text | yes | check (`next_path ~ '^/'`) | Same-origin path only (open-redirect guard) |
| status | text | no | check in (`sent`,`completed`,`completed_elsewhere`,`expired`) | `completed_elsewhere` when the link was used in a browser without the nonce; S-02 then asks for the 6-digit code ("Continue here?") instead of transferring the session (session-fixation guard) |
| expires_at | timestamptz | no | | `created_at + iam.otp_ttl_seconds` |
| completed_at | timestamptz | yes | | |
| created_at | timestamptz | no | default `now()` | |

#### iam.roles · iam.permissions · iam.role_permissions

The catalogue of roles and `<resource>:<verb>` permissions (`00` §5.5). Seeded by migration; built-in rows immutable except `status`. Class: reference data (versioned by migration). Scope: public to authenticated users (the L-21 roles matrix and A-29 matrix render from it).

`iam.roles`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| code | text | no | unique; check (`code ~ '^[a-z_]+$'`) | e.g. `lab_admin`, `finance_approver` |
| actor_kind | text | no | check in (`lab_member`,`staff`) | Practitioner capabilities come from level (19), not roles |
| name | text | no | | UI label (L-21, A-29) |
| description | text | no | | One line, plain language |
| requires_mfa | boolean | no | default false | Session must be `aal2` for this role's permissions to apply |
| is_two_person_grant | boolean | no | default false | Staff only: granting needs a second approver (any role with a verb above `read`/`read_masked`) |
| is_builtin | boolean | no | default true | Custom lab roles are v1 |
| lab_org_id | uuid | yes | FK `labs.lab_orgs(id)`; check (`is_builtin or lab_org_id is not null`) | v1 custom roles only |
| status | text | no | check in (`active`,`retired`) | |
| audit columns | | | | |

`iam.permissions`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| code | text | no | unique; check (`code ~ '^[a-z_]+:(read|read_masked|reveal_pii|write|decide|approve|export|configure)$'`) | |
| actor_kind | text | no | check in (`lab_member`,`staff`,`api_key`) | |
| owner_module | text | no | | Schema name of the module that enforces it |
| description | text | no | | |

`iam.role_permissions`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| role_id | uuid | no | FK `iam.roles(id)` | |
| permission_id | uuid | no | FK `iam.permissions(id)` | |
| created_at | timestamptz | no | default `now()` | |

Index: `uq_role_permissions__role_id__permission_id`.

Built-in lab role matrix (L-21; other modules may add permissions to these roles in their own migrations, listed in their docs):

| Permission | lab_admin | lab_project_manager | lab_researcher | lab_engineer | lab_security_reviewer | lab_finance | lab_signer | lab_guest | lab_auditor (v1) |
|---|---|---|---|---|---|---|---|---|---|
| `org:configure` (members, SSO, policy) | ✓ | — | — | — | — | — | — | — | — |
| `members:read` | ✓ | ✓ | — | — | ✓ | — | — | — | ✓ |
| `projects:read` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | scoped | scoped | ✓ |
| `projects:write` | ✓ | ✓ | — | — | — | — | — | — | — |
| `content:read` (items, verdict text) | ✓ | ✓ | ✓ | — | — | — | — | scoped | — |
| `standards:write` | ✓ | ✓ | ✓ | — | — | — | — | — | — |
| `deliveries:read` | ✓ | ✓ | ✓ | ✓ | — | — | — | — | — |
| `quality:read` | ✓ | ✓ | ✓ | ✓ | — | — | — | scoped | ✓ |
| `sow:approve` (sign) | ✓ | — | — | — | — | — | ✓ | scoped | — |
| `billing:read` | ✓ | — | — | — | — | ✓ | — | — | — |
| `audit:read` | ✓ | — | — | — | ✓ | — | — | — | ✓ |
| `audit:export` | ✓ | — | — | — | ✓ | — | — | — | ✓ |
| `security:read` (L-20) | ✓ | ✓ | — | ✓ | ✓ | — | — | — | ✓ |
| `api_keys:configure` | ✓ | — | — | ✓ | — | — | — | — | — |
| requires_mfa (`35` R-080) | yes | yes | yes | yes | yes | nudged (no) | yes | only when granted `content:read` | yes |

API key scopes are permissions with `actor_kind = 'api_key'`: `items:write`, `deliveries:read`, `quality:read`, `standards:read` (L-17).

`content:read` is the tenant-content code (items, verdict text, item-content files) for every actor kind: the lab roles above hold it, and staff `delivery_lead` and `qa_lead` hold it through client-scoped grants (`app.staff_can('content:read', lab_org_id)`, 15 §6, 16 §6; §4.5 `IAM.SCOPE_TOO_BROAD`). 23's staff read of the Content module's own records is the separate code `content_records:read` (DB integration fix `20261009000000`). Other modules add lab permissions in their own migrations: 16 `pilots:decide`, `lab_issues:write`, `practitioner_quality:read` (v1, unmapped at MVP) and `quality:read` for `lab_security_reviewer`; 21 `deliveries:export`, `deliveries:configure`, `deliveries:decide` and `deliveries:read` for `lab_security_reviewer`, `lab_finance` (metadata) and `lab_auditor` (`20261009000100`).

Staff permissions introduced by this module: `staff_access:read` (A-29 view), `staff_access:write` (request), `staff_access:approve` (grant, revoke, review), `staff_access:configure` (roles matrix, break-glass policy), `accounts:read_masked`, `accounts:reveal_pii` (contact points), `accounts:write` (support actions: resend invite, revoke sessions on request), `lab_members:read`. Roles mapping is in §6.1.

#### iam.lab_access_policies

Per-tenant sign-in policy (L-21 SSO and provisioning card). Class: mutable aggregate. Scope: tenant. Retention: tenant lifetime.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| lab_org_id | uuid | no | unique; FK `labs.lab_orgs(id)` | |
| allow_email_link | boolean | no | default true | Turned off automatically for non-guests when SSO is enforced |
| allow_google | boolean | no | default false | Off by default for labs (`35` R-084; D-12 owns the value) |
| mfa_required_all | boolean | no | default false | When true, every member role behaves as `requires_mfa` |
| session_max_hours | int | yes | check (`session_max_hours between 1 and 720`) | Null → `iam.lab_session_max_hours` |
| guest_max_days | int | yes | check (`guest_max_days between 1 and 90`) | Null → `iam.guest_membership_max_days` |
| audit columns | | | | |

#### iam.lab_memberships

A user's membership of a lab org with one role (L-21). Class: mutable aggregate. Scope: tenant. Retention: tenant lifetime; removed rows kept for audit.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `lmb` |
| lab_org_id | uuid | no | FK `labs.lab_orgs(id)` | Tenant |
| user_id | uuid | yes | FK `iam.users(id)`; check (`status = 'invited' or user_id is not null`) | Null only while an invitee has no account |
| role_id | uuid | no | FK `iam.roles(id)` | Must be a `lab_member` role |
| project_scope | text | no | check in (`all`,`selected`) | |
| status | text | no | check in (`invited`,`active`,`suspended`,`removed`) | `removed` extends 03 §3.1 (terminal, kept for audit) |
| invitation_id | uuid | yes | | Latest invitation for this membership |
| is_sso_managed | boolean | no | default false | Created by SSO just-in-time provisioning |
| expires_at | timestamptz | yes | | Required for `lab_guest` and guest signers |
| joined_at | timestamptz | yes | | |
| suspended_at | timestamptz | yes | | |
| removed_at | timestamptz | yes | | |
| audit columns | | | | |

Constraints: `uq_lab_memberships__lab_org_id__id` unique (`lab_org_id`, `id`) for composite children; `uq_lab_memberships__lab_org_id__user_id` unique (`lab_org_id`, `user_id`) where `status <> 'removed'`. Indexes: `ix_lab_memberships__user_id__active` where `status = 'active'` (actor resolution); `ix_lab_memberships__lab_org_id__status`. Trigger `lab_memberships__last_admin_guard` (before update): raises `IAM.LAST_ADMIN` if the change leaves the tenant with zero active `lab_admin` memberships.

#### iam.lab_membership_projects

Project restriction for `project_scope = 'selected'`. Class: mutable (insert/delete through commands only; deletes are allowed because the membership's history is in the audit log). Scope: tenant.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| lab_org_id | uuid | no | | Tenant |
| membership_id | uuid | no | FK (`lab_org_id`,`membership_id`) → `iam.lab_memberships(lab_org_id, id)` | |
| project_id | uuid | no | FK (`lab_org_id`,`project_id`) → `labs.projects(lab_org_id, id)` | Composite FK prevents cross-tenant scope |
| created_at | timestamptz | no | default `now()` | |

Index: `uq_lab_membership_projects__membership_id__project_id`.

#### iam.lab_invitations

Time-limited invitations, including guest signer links for L-03 (S-05 invite context). Class: mutable aggregate. Scope: tenant. Retention: 90 days after terminal state, then email erased.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `lmi` |
| lab_org_id | uuid | no | FK `labs.lab_orgs(id)` | Tenant |
| membership_id | uuid | no | FK (`lab_org_id`,`membership_id`) → `iam.lab_memberships(lab_org_id, id)` | |
| email_normalised | text | yes | | **pii:direct**; null after erasure |
| email_sha256 | char(64) | no | | Keyed hash; S-05 locks the email field to this address |
| kind | text | no | check in (`member`,`guest`) | |
| token_sha256 | char(64) | no | unique | Keyed hash of the 256-bit invitation token |
| status | text | no | check in (`pending`,`accepted`,`revoked`,`expired`) | |
| expires_at | timestamptz | no | | `created_at + iam.lab_invitation_ttl_days` |
| send_count | int | no | default 1 | Resend increments; capped by `iam.lab_invitation_max_sends` |
| last_sent_at | timestamptz | no | | |
| invited_by_user_id | uuid | yes | FK `iam.users(id)` | Null when created by the system for the first admin |
| accepted_by_user_id | uuid | yes | FK `iam.users(id)` | |
| accepted_at | timestamptz | yes | | |
| audit columns | | | | |

Indexes: `uq_lab_invitations__token_sha256`; `ix_lab_invitations__lab_org_id__status`; `ix_lab_invitations__email_sha256` where `status = 'pending'`.

#### iam.sso_connections · iam.sso_connection_domains

Per-tenant SAML or OIDC connection, mapped to a Supabase SSO provider (paid trigger, `02` row 6, OI-2). Class: mutable aggregate. Scope: tenant. Retention: tenant lifetime.

`iam.sso_connections`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `sso` |
| lab_org_id | uuid | no | FK `labs.lab_orgs(id)` | Tenant |
| protocol | text | no | check in (`saml`,`oidc`) | OIDC depends on provider support; SAML first |
| provider_ref | text | yes | unique | Supabase SSO provider ID; null in `draft` |
| idp_display_name | text | no | check (`char_length(idp_display_name) <= 80`) | Shown on the S-01 interstitial |
| status | text | no | check in (`draft`,`verifying`,`active`,`disabled`) | |
| is_enforced | boolean | no | default false; check (`not is_enforced or status = 'active'`) | |
| jit_role_id | uuid | yes | FK `iam.roles(id)` | Role for just-in-time members (default `lab_researcher` is **not** assumed; admin must choose) |
| scim_status | text | no | default `off`, check in (`off`,`active`) | SCIM is v1 (our own SCIM 2.0 endpoint) |
| last_error_code | text | yes | | IdP error shown with troubleshooting link (L-21 states) |
| audit columns | | | | |

`iam.sso_connection_domains`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| lab_org_id | uuid | no | | Tenant |
| sso_connection_id | uuid | no | FK `iam.sso_connections(id)` | |
| domain | text | no | unique; check (`domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'`) | One tenant per domain |
| verification_token | text | no | | Public DNS TXT value `pantheons-verify=<token>` |
| verified_at | timestamptz | yes | | Set by `VerifySsoDomain` after a DNS lookup |
| created_at | timestamptz | no | default `now()` | |

#### iam.staff_members

People acting for Pantheons AI, including contracted external reviewers and the auditor (K4, Q-8). Class: mutable aggregate. Scope: staff. Retention: employment or contract end + `iam.staff_record_retention_years`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `stf` |
| user_id | uuid | no | unique; FK `iam.users(id)` | |
| display_name | text | no | check (`char_length(display_name) <= 120`) | **pii:direct**; shown to labs in L-19 for staff access to their data (by design) |
| team | text | no | check in (`vetting`,`supply`,`delivery`,`qa`,`finance`,`trust_safety`,`welfare`,`appeals`,`data`,`comms`,`legal`,`security`,`support`,`advocacy`,`content`,`external`) | Used by "approver from a different team" rules (Ops §0.5) |
| is_external | boolean | no | default false | Independent reviewer, auditor or external contracted approver (`appeals_reviewer`, `finance_approver`, QA/Standards approver, Advocate) with scoped grants and MFA (`35` R-087) |
| github_login | text | yes | unique | GitHub account that approves MDX content pull requests; 23's content sync rejects approvers with no mapped staff member, so the DR has a staff actor (`35` R-089) |
| external_affiliation | text | yes | | e.g. "Contracted independent reviewer"; pii:indirect |
| field_ids | uuid[] | no | default `'{}'` | Field qualifications (references `profile.fields`; validated through `profile.GetTaxonomy`) |
| manager_staff_member_id | uuid | yes | FK `iam.staff_members(id)` | Quarterly review owner |
| status | text | no | check in (`active`,`suspended`,`offboarded`) | |
| started_on | date | no | | Civil date, UTC |
| ended_on | date | yes | | |
| audit columns | | | | |

Indexes: `uq_staff_members__user_id`; `uq_staff_members__github_login` (partial, `github_login is not null`); `ix_staff_members__status`.

#### iam.access_requests

A staff member's request for a role with scopes (A-29 Requests tab; "Request access to this project" from any ops page). Class: mutable aggregate. Scope: staff. Retention: 7 years (`iam.access_history_retention_years`, SOC 2 evidence, D-14).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `acq` |
| requester_staff_member_id | uuid | no | FK `iam.staff_members(id)` | |
| role_id | uuid | no | FK `iam.roles(id)` | Staff role |
| client_scope | text | no | check in (`all`,`listed`) | |
| client_lab_org_ids | uuid[] | no | default `'{}'`; check (`client_scope = 'all' or cardinality(client_lab_org_ids) > 0`) | |
| field_scope | text | no | check in (`all`,`listed`) | |
| field_ids | uuid[] | no | default `'{}'`; check (`field_scope = 'all' or cardinality(field_ids) > 0`) | |
| requested_days | int | no | check (`requested_days > 0`) | Capped in domain at `iam.staff_grant_max_days` |
| justification | text | no | check (`char_length(justification) between 10 and 1000`) | Staff-written; shown to the lab only as the reason code + ticket ref |
| justification_ref | text | yes | | Ticket or project reference (L-19 "ticket/justification ID") |
| status | text | no | check in (`requested`,`awaiting_second_approval`,`approved`,`denied`,`withdrawn`,`expired`) | |
| first_approver_staff_member_id | uuid | yes | FK `iam.staff_members(id)` | |
| second_approver_staff_member_id | uuid | yes | FK `iam.staff_members(id)` | |
| decided_at | timestamptz | yes | | |
| decision_note | text | yes | check (`char_length(decision_note) <= 1000`) | |
| access_grant_id | uuid | yes | | Set on approval |
| expires_at | timestamptz | no | | Request lapses after `iam.access_request_ttl_days` |
| audit columns | | | | |

Constraints: check (`first_approver_staff_member_id is distinct from requester_staff_member_id`); check (`second_approver_staff_member_id is distinct from first_approver_staff_member_id and second_approver_staff_member_id is distinct from requester_staff_member_id`). Index: `ix_access_requests__status` where `status in ('requested','awaiting_second_approval')`.

#### iam.access_grants

**Append-only.** Each row is one immutable grant of one role with scopes and expiry. Extension or change = a new row with `supersedes_grant_id`. Class: append-only ledger. Scope: staff; client-relevant rows are mirrored to the tenant's L-19 audit slice. Retention: 7 years.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `grt` |
| staff_member_id | uuid | no | FK `iam.staff_members(id)` | Grantee |
| role_id | uuid | no | FK `iam.roles(id)` | |
| client_scope | text | no | check in (`all`,`listed`) | |
| client_lab_org_ids | uuid[] | no | default `'{}'`; check as on requests | |
| field_scope | text | no | check in (`all`,`listed`) | |
| field_ids | uuid[] | no | default `'{}'`; check as on requests | |
| starts_at | timestamptz | no | | |
| expires_at | timestamptz | no | check (`expires_at > starts_at`) | **Required** (C16); domain caps at `iam.staff_grant_max_days`, break-glass at `iam.break_glass_max_hours` |
| is_break_glass | boolean | no | default false | |
| break_glass_reason_code | text | yes | check (`not is_break_glass or break_glass_reason_code is not null`) | From 18 reason codes, family `ACCESS` |
| incident_ref | text | yes | check (`not is_break_glass or incident_ref is not null`) | |
| access_request_id | uuid | yes | FK `iam.access_requests(id)` | |
| access_review_item_id | uuid | yes | FK `iam.access_review_items(id)` | Set when a review confirmation re-issues the grant |
| supersedes_grant_id | uuid | yes | FK `iam.access_grants(id)` | |
| granted_by_staff_member_id | uuid | yes | FK `iam.staff_members(id)`; check (`granted_by_staff_member_id is distinct from staff_member_id`) | Null only for the bootstrap grant (migration, DR recorded) |
| second_approver_staff_member_id | uuid | yes | FK `iam.staff_members(id)`; check (`second_approver_staff_member_id is distinct from granted_by_staff_member_id and second_approver_staff_member_id is distinct from staff_member_id`) | Required in domain when the role `is_two_person_grant` (break-glass: post-hoc review instead) |
| decision_record_id | uuid | no | | `standing.decision_records(id)`, action `ACCESS/grant` |
| recorded_at | timestamptz | no | default `now()` | |
| recorded_by | uuid | no | | User ID of the actor |

Indexes: `ix_access_grants__staff_member_id__expires_at`; `ix_access_grants__client_lab_org_ids` GIN; `ix_access_grants__expires_at`. Triggers: `access_grants__append_only` (`platform.forbid_mutation()`).

Derived state (used by `app.staff_can` and the A-29 People tab): `active` if `starts_at <= now() < expires_at`, no revocation row and no newer row supersedes it; else `revoked`, `superseded` or `expired`.

#### iam.access_grant_revocations

**Append-only.** Ends a grant before its expiry. Class: append-only ledger. Scope: staff (mirrored to L-19). Retention: 7 years.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| access_grant_id | uuid | no | unique; FK `iam.access_grants(id)` | |
| kind | text | no | check in (`manual`,`review_not_confirmed`,`offboarding`,`security_incident`) | |
| reason_code | text | no | | 18 reason code, family `ACCESS` |
| revoked_by_staff_member_id | uuid | yes | FK `iam.staff_members(id)` | Null for system lapses |
| decision_record_id | uuid | no | | DR action `ACCESS/revoke` |
| recorded_at | timestamptz | no | default `now()` | |
| recorded_by | uuid | yes | | |

Trigger: `access_grant_revocations__append_only`.

#### iam.access_reviews · iam.access_review_items

Quarterly access review (A-29 Reviews tab; 01 §3.1 "quarterly access review completed on time"). Class: mutable aggregate. Scope: staff. Retention: 7 years.

`iam.access_reviews`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `acr` |
| period_label | text | no | unique; check (`period_label ~ '^[0-9]{4}-Q[1-4]$'`) | |
| opened_at | timestamptz | no | | |
| due_at | timestamptz | no | | `opened_at + iam.access_review_window_days` |
| closed_at | timestamptz | yes | | |
| status | text | no | check in (`open`,`closed`) | |
| audit columns | | | | |

`iam.access_review_items`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| access_review_id | uuid | no | FK `iam.access_reviews(id)` | |
| access_grant_id | uuid | no | FK `iam.access_grants(id)` | |
| reviewer_staff_member_id | uuid | no | FK `iam.staff_members(id)`; check (`reviewer_staff_member_id` ≠ grantee, enforced in domain) | Grantee's manager, else a `security_admin` |
| outcome | text | no | check in (`pending`,`confirmed`,`revoked`,`lapsed`) | |
| decided_at | timestamptz | yes | | |
| replacement_grant_id | uuid | yes | FK `iam.access_grants(id)` | When confirmation extends expiry |
| note | text | yes | check (`char_length(note) <= 500`) | |
| audit columns | | | | |

Index: `uq_access_review_items__access_review_id__access_grant_id`.

#### iam.conflict_declarations

**Append-only.** A person's own declaration of a relationship that must exclude them from decisions (Ops §0.5): a staff member, Panel Lead or Referee declares a personal, financial or employment link with another user, a practitioner or a lab org. Ending a declaration is a new row with `ends_declaration_id`. Source of `iam.ListDeclaredConflicts`, which 18 (`ComputeConflictExclusions`), 16 and 19 call (`35` R-085, R-070). Class: append-only ledger. Scope: owner + staff with `staff_access:read`. Retention: `staff_record` (7 years after the declarer's staff record or account ends).

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `cfd` |
| user_id | uuid | no | FK `iam.users(id)` | Declarer |
| subject_type | text | no | check in (`user`,`practitioner`,`lab_org`) | |
| subject_id | uuid | no | | Plain `uuid`, validated through the owner's query at command time (`35` R-021) |
| kind | text | no | check in (`personal`,`financial`,`employment`,`other`) | |
| note | text | yes | check (`char_length(note) <= 500`) | **pii:indirect**; never shown to the subject |
| ends_declaration_id | uuid | yes | FK `iam.conflict_declarations(id)` | Set on the row that ends an earlier declaration |
| recorded_at | timestamptz | no | default `now()` | |
| recorded_by | uuid | no | | |

Indexes: `ix_conflict_declarations__user_id`; `ix_conflict_declarations__subject_type__subject_id`. Trigger: `conflict_declarations__append_only` (`platform.forbid_mutation()`).

#### iam.api_keys · iam.api_key_projects

Lab API credentials (L-17, v1; schema shipped at MVP so `ActorKind = 'api_key'` is real from day one). Class: mutable aggregate. Scope: tenant. Retention: 2 years after revocation or expiry (audit).

`iam.api_keys`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `key` |
| lab_org_id | uuid | no | FK `labs.lab_orgs(id)` | Tenant |
| name | text | no | check (`char_length(name) between 1 and 80`) | |
| key_prefix | text | no | unique; check (`key_prefix ~ '^pak_[0-9a-z]{8}$'`) | Shown in tables; the full key is `pak_<8>_<43 base64url>` and shown once |
| secret_sha256 | char(64) | no | | Keyed hash of the secret part |
| scopes | text[] | no | check (`scopes <@ array['items:write','deliveries:read','quality:read','standards:read'] and cardinality(scopes) > 0`) | |
| project_scope | text | no | check in (`all`,`selected`) | |
| ip_allowlist | cidr[] | yes | | Optional |
| expires_at | timestamptz | no | | **Required** (L-17); default `+ iam.api_key_default_days`, max `iam.api_key_max_days` |
| status | text | no | check in (`active`,`revoked`,`expired`) | |
| created_by_user_id | uuid | no | FK `iam.users(id)` | |
| rotated_from_id | uuid | yes | FK `iam.api_keys(id)` | |
| revoked_at | timestamptz | yes | | |
| revoked_by_user_id | uuid | yes | FK `iam.users(id)` | |
| revoke_reason | text | yes | check in (`user_revoked`,`rotated`,`member_removed`,`security_incident`) | |
| last_used_at | timestamptz | yes | | Throttled update (`iam.api_key_touch_seconds`) |
| last_used_ip_region | text | yes | | Country/region only |
| audit columns | | | | |

Constraints: `uq_api_keys__lab_org_id__id`. Indexes: `uq_api_keys__key_prefix`; `ix_api_keys__lab_org_id__status`; `ix_api_keys__expires_at` where `status = 'active'`.

`iam.api_key_projects`

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | |
| lab_org_id | uuid | no | | Tenant |
| api_key_id | uuid | no | FK (`lab_org_id`,`api_key_id`) → `iam.api_keys(lab_org_id, id)` | |
| project_id | uuid | no | FK (`lab_org_id`,`project_id`) → `labs.projects(lab_org_id, id)` | |
| created_at | timestamptz | no | default `now()` | |

#### iam.account_closures

Scheduled deletions with cooling-off and blockers (E-51). Class: mutable aggregate. Scope: owner + staff. Retention: kept after completion without PII (receipt reference only) for `iam.closure_record_retention_years`.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `clo` |
| user_id | uuid | no | FK `iam.users(id)` | |
| practitioner_id | uuid | yes | | Set when the user holds the practitioner actor kind |
| status | text | no | check in (`blocked`,`scheduled`,`executing`,`erasing`,`closed`,`cancelled`) | `erasing`: IAM has executed the deletion and the eraser fan-out is running; `closed`: every registered eraser has a deletion receipt (`35` R-123; replaces `completed`) |
| requested_at | timestamptz | no | | |
| cooling_off_ends_at | timestamptz | no | | `requested_at + C5/C15 parameter iam.deletion_cooling_off_days` (D-23) |
| blockers | jsonb | no | default `'[]'` | `[{kind: 'pay_owed', amount: {amount_minor, currency}, expected_on}, {kind: 'pay_held', amount, account_review_ref, review_by}, {kind: 'pay_unknown'}, {kind: 'active_engagement', count}]`; zod schema `ClosureBlockersV1` (`pay_held` per `35` R-114) |
| blockers_schema_version | int | no | default 1 | |
| last_checked_at | timestamptz | no | | Last `pay.GetPayOwed` and placement check |
| reason_choice | text | yes | check in (`not_enough_work`,`pay`,`found_other_work`,`privacy`,`experience`,`other`) | Optional (E-51 "never delays deletion") |
| reason_text | text | yes | check (`char_length(reason_text) <= 2000`) | **pii:indirect**; nulled at completion |
| executed_at | timestamptz | yes | | |
| erasing_at | timestamptz | yes | | Set by `CompleteAccountDeletion` |
| closed_at | timestamptz | yes | | Set by `iam.confirm_account_erasures` when every registered eraser has a receipt |
| erasure_alerted_at | timestamptz | yes | | Set when receipts are still missing after `iam.erasure_confirmation_alert_hours` |
| deletion_receipt_id | uuid | yes | | `platform.deletion_receipts(id)` of IAM's own receipt; its `ref` is shown on the signed-out confirmation page with the per-category receipts of every eraser (`platform.deletion_receipts` by `closure_id`) |
| cancelled_at | timestamptz | yes | | |
| cancelled_by | text | yes | check in (`user`,`staff`) | |
| audit columns | | | | |

Indexes: `uq_account_closures__user_id__open` unique (`user_id`) where `status in ('blocked','scheduled','executing')`; `ix_account_closures__status__cooling_off_ends_at`; `ix_account_closures__erasing` where `status = 'erasing'`.

#### iam.data_export_requests

E-49 "Download my data" requests. Class: mutable aggregate. Scope: owner + staff. Retention: 90 days after `link_expires_at`; the export file follows the `data_export` retention policy in 26.

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default `app.uuid_v7()` | `dex` |
| user_id | uuid | no | FK `iam.users(id)` | |
| practitioner_id | uuid | yes | | |
| status | text | no | check in (`requested`,`preparing`,`ready`,`expired`,`failed`) | |
| requested_at | timestamptz | no | | |
| due_at | timestamptz | no | | `requested_at + iam.data_export_due_hours` (48 h promise) |
| ready_at | timestamptz | yes | | |
| file_id | uuid | yes | | `platform.files(id)`, bucket `data-exports`, path `p/<practitioner_id>/iam/data_exports/<id>/export.zip` |
| file_sha256 | char(64) | yes | | Shown in the download sheet |
| link_expires_at | timestamptz | yes | | `ready_at + iam.data_export_link_days` (7 days) |
| download_count | int | no | default 0 | |
| last_downloaded_at | timestamptz | yes | | |
| attempt_count | int | no | default 0 | |
| failure_code | text | yes | | |
| audit columns | | | | |

Indexes: `uq_data_export_requests__user_id__open` unique (`user_id`) where `status in ('requested','preparing')`; `ix_data_export_requests__due_at` where `status in ('requested','preparing')`.

#### Helper functions installed by this module (schema `app`)

| Function | Reads | Behaviour |
|---|---|---|
| `app.actor_kind()` | JWT claim + `iam.session_contexts` | Returns the claim, **or `anonymous` when the session context is revoked or past `absolute_expires_at`**. This makes revocation immediate for Realtime private-channel authorisation as well as for server requests (browsers have no PostgREST access, `35` R-071; `00` §5.3 amended per R-075; §11 Q-10-3 resolved) |
| `app.has_lab_permission(lab_org_id, permission, project_id default null)` | memberships, roles, policies; for API keys `iam.api_keys` | Lab member: active membership in that org with a role granting the permission, project scope satisfied for `project_id` when given, else when a project is in context (`request.project_id` setting); replaces `app.lab_project_in_scope` (`35` R-086), not past `expires_at`, and `aal2` when the role or org policy requires MFA. API key: key active, unexpired, scope includes the permission |
| `app.staff_can(permission, lab_org_id, field_id)` | `iam.access_grants`, revocations, roles | Actor kind `staff`, session `aal2`, staff member `active`, an active grant whose role includes the permission and whose client and field scopes cover the arguments |
| `iam.custom_access_token_hook(event jsonb)` | `iam.session_contexts` | Supabase Auth hook: adds `actor_kind`, `practitioner_id` (via `app.practitioner_id_for_user`, reading 11's table, `35` R-086) and keeps `session_id`; never adds roles or grants (`00` §5.1) |
| `app.staff_member_id()` | `iam.staff_members` | Maps `app.uid()` to the active staff member |

All are `stable`, `security definer`, `set search_path = ''`, and are wrapped in `(select …)` inside policies. Per `35` R-086 every `app.*` helper is owned and migrated by 26 in one namespace with one test suite; this table specifies the IAM tables each one reads, and 10 owns those semantics.

## 3. State machines

### 3.1 users

```mermaid
stateDiagram-v2
  [*] --> active : CompleteSignIn [first verified link or code] / emit iam.user.created
  active --> limited : standing.status.changed [account-scope restriction] / set access_limited_at
  limited --> active : standing.status.changed [no account-scope restriction] / clear access_limited_at
  active --> deletion_scheduled : ScheduleAccountDeletion [no blockers]
  limited --> deletion_scheduled : ScheduleAccountDeletion [no blockers]
  deletion_scheduled --> active : CancelAccountDeletion [access_limited_at null]
  deletion_scheduled --> limited : CancelAccountDeletion [access_limited_at set]
  deletion_scheduled --> deleted : ExecuteAccountDeletion [pay owed is zero]
  deleted --> [*]
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|
| — | active | `CompleteSignIn` | OTP, OAuth or SSO assertion verified by Supabase Auth; no `iam.users` row yet | Insert `users`, primary `contact_points` (verified), `session_contexts`; emit `iam.user.created`; audit `login` |
| active | limited | `standing.status.changed` | `standing.GetStandingStatus` reports an active `account`-scope restriction | Set `access_limited_at`; audit; no DR here (the DR is 18's restriction DR) |
| limited | active | `standing.status.changed` | No active account-scope restriction | Clear `access_limited_at` |
| active, limited | deletion_scheduled | `ScheduleAccountDeletion` | Closure created in status `scheduled` (§3.11) | Derived by trigger from the closure |
| deletion_scheduled | active or limited | `CancelAccountDeletion` | Before `cooling_off_ends_at`, or while blocked | Derived; emit `iam.account_deletion.cancelled` |
| deletion_scheduled | deleted | `ExecuteAccountDeletion` | Closure `executing`, `pay.GetPayOwed = 0` re-checked in the same command, and `platform.IsUnderLegalHold(practitioner)` checked before erasing (held IAM rows are deferred with a `held` receipt, `35` R-122) | Erase contact values, revoke sessions, delete the Supabase user via `AuthAdminPort` (after commit), set `deleted_at`; DR `ACCOUNT/delete_on_request`; emit `iam.account_deletion.completed` (fan-out to the eraser registry begins, R-123) |

### 3.2 contact_points

```mermaid
stateDiagram-v2
  [*] --> unverified : AddContactPoint
  [*] --> verified : CompleteSignIn [email proven by link, code, OAuth or SSO]
  unverified --> verified : VerifyContactPoint [code matches, not expired, attempts under limit]
  unverified --> removed : RemoveContactPoint
  verified --> removed : RemoveContactPoint [not the last verified email]
  removed --> erased : retention job
  verified --> erased : ExecuteAccountDeletion
  erased --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | unverified | `AddContactPoint` (E-09 "Send code") | Value not verified on another account (`IAM.CONTACT_POINT_IN_USE` routes to E-53); phone not VoIP where detectable; throttle | Insert row and a `contact_point_challenges` row; send code through `SmsPort` (v1 provider, D-52) outside the transaction |
| unverified | verified | `VerifyContactPoint` | Code hash matches; `attempt_count < iam.otp_max_attempts`; not expired | Set `verified_at`, consents; emit `iam.contact_point.verified`; audit |
| verified | removed | `RemoveContactPoint` | Not the user's only verified email; not required by an active engagement's recovery rule | Audit; emit none (22 re-reads on next send) |
| any | erased | `ExecuteAccountDeletion` or retention | — | Null `value_normalised`; deletion receipt counted by the closure |

### 3.3 session_contexts

```mermaid
stateDiagram-v2
  [*] --> pending : OTP or OAuth verified by Supabase
  pending --> live : CompleteSignIn [actor kind allowed on host]
  live --> live : TouchSession [before idle and absolute expiry]
  live --> expired : GetActorContext [past idle or absolute expiry]
  live --> revoked : RevokeSession, RevokeOtherSessions, membership or grant change, protective lock
  pending --> revoked : CompleteSignIn [actor kind not allowed]
  expired --> [*]
  revoked --> [*]
```

States here are derived (`actor_kind = 'pending'`; `revoked_at`; expiry columns), not a `status` column, because the row is mostly written by the hook path. "live" means `actor_kind <> 'pending'`, `revoked_at is null` and both expiries in the future.

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| pending | live | `CompleteSignIn` | Host `ops`: active `staff_members` row and a **verified** Cloudflare Access JWT (`Cf-Access-Jwt-Assertion` signature against the team JWKS, audience, issuer, expiry) whose email is bound to that staff user (`35` R-082); host `labs`: at least one active membership or a pending invitation token; host `app`: any user | Set `actor_kind`, `lab_org_id`, expiries; force token refresh so claims carry the actor kind; new-device check; audit `login` (client-visible for lab sessions) |
| live | revoked | `RevokeSession`, `RevokeOtherSessions`, `ReportUnrecognisedSignIn`, `SuspendLabMember`, `RevokeStaffAccess` (when no grant remains), `ops.protective_lock.applied`, `ExecuteAccountDeletion`, ops middleware Access-JWT mismatch (R-082) | — | Set `revoked_at`, `revoked_reason`; call `AuthAdminPort.signOut(session)` after commit; audit |
| live | expired | `GetActorContext` | `now() >= idle_expires_at` or `>= absolute_expires_at` | Returns `unauthenticated`; the UI shows S-10 in place |

### 3.4 lab_memberships

```mermaid
stateDiagram-v2
  [*] --> invited : InviteLabMember
  [*] --> active : SSO just-in-time sign-in [domain verified, jit role set]
  invited --> active : AcceptLabInvitation [token valid, email matches]
  invited --> removed : RevokeLabInvitation or invitation expired
  active --> suspended : SuspendLabMember [not the last active admin]
  suspended --> active : ReinstateLabMember
  active --> active : ChangeLabMemberRole [not demoting the last admin]
  active --> removed : RemoveLabMember [not the last active admin]
  suspended --> removed : RemoveLabMember
  active --> suspended : guest expires_at passed
  removed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | invited | `InviteLabMember` | Actor has `org:configure`; role is a lab role; guest kind sets `expires_at ≤ now + guest_max_days` | Insert membership + invitation; emit `iam.lab_member.invited` (22 sends the invite); tenant audit |
| invited | active | `AcceptLabInvitation` | Invitation `pending`, unexpired, signed-in user's verified email hash equals `email_sha256` | Set `user_id`, `joined_at`; add `lab_member` to `actor_kinds_held`; emit `iam.lab_member.joined` |
| active | active | `ChangeLabMemberRole` | `org:configure`; last-admin trigger | Emit `iam.lab_member.role_changed`; revoke the member's live lab sessions if the new role requires MFA and the session is `aal1` |
| active | suspended | `SuspendLabMember` or guest expiry job | Last-admin trigger | Revoke member's lab sessions and the API keys they created only if the admin chooses; emit `iam.lab_member.suspended` |
| active, suspended | removed | `RemoveLabMember` | Last-admin trigger | Revoke sessions; emit `iam.lab_member.suspended` with `removed = true` (03 event reused; see §11) |

### 3.5 lab_invitations

```mermaid
stateDiagram-v2
  [*] --> pending : InviteLabMember
  pending --> pending : ResendLabInvitation [send_count under limit] / new token
  pending --> accepted : AcceptLabInvitation
  pending --> revoked : RevokeLabInvitation
  pending --> expired : iam.expire_invitations [now after expires_at]
  accepted --> [*]
  revoked --> [*]
  expired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| pending | pending | `ResendLabInvitation` | `send_count < iam.lab_invitation_max_sends` | New token (old token stops working), `expires_at` reset; emit `iam.lab_member.invited` with `resend = true` |
| pending | accepted | `AcceptLabInvitation` | See 3.4 | Membership `active` |
| pending | expired | job | `now() > expires_at` | Membership `removed`; S-05 renders the "ask the admin for a new invite" variant |

### 3.6 sso_connections

```mermaid
stateDiagram-v2
  [*] --> draft : ConfigureSso
  draft --> verifying : SubmitSsoConnection [metadata valid] / create Supabase SSO provider
  verifying --> active : VerifySsoDomain [every domain has DNS TXT match]
  active --> active : SetSsoEnforcement [test sign-in by an admin succeeded]
  active --> disabled : DisableSso [another admin sign-in method exists]
  disabled --> verifying : ConfigureSso
  disabled --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| draft | verifying | `SubmitSsoConnection` | Feature flag `iam.lab_sso` on (paid trigger, `02` row 6); metadata parses | `AuthAdminPort.createSsoProvider` (outside the transaction, result passed in); tenant audit |
| verifying | active | `VerifySsoDomain` | DNS TXT lookup returns the token for every domain | `verified_at`; emit `iam.sso_connection.changed` (added event) |
| active | active (enforced) | `SetSsoEnforcement` | At least one admin has signed in through this IdP in the last 24 h (lock-out guard) | `is_enforced = true`; `allow_email_link` off for non-guests; revoke non-SSO lab sessions of the tenant except guests |
| active | disabled | `DisableSso` | Not enforced, or enforcement lifted first | Provider disabled through `AuthAdminPort` |

### 3.7 access_requests

```mermaid
stateDiagram-v2
  [*] --> requested : RequestStaffAccess
  requested --> approved : GrantStaffAccess [role grants read only, approver not requester]
  requested --> awaiting_second_approval : GrantStaffAccess [role is two-person]
  awaiting_second_approval --> approved : ApproveStaffAccessSecond [second approver differs from both]
  requested --> denied : DenyStaffAccess
  awaiting_second_approval --> denied : DenyStaffAccess
  requested --> withdrawn : WithdrawStaffAccessRequest
  requested --> expired : iam.expire_access_requests
  awaiting_second_approval --> expired : iam.expire_access_requests
  approved --> [*]
  denied --> [*]
  withdrawn --> [*]
  expired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| requested | approved | `GrantStaffAccess` | Approver holds `staff_access:approve`, is not the requester, and is not in the requester's own grant scope as grantee; role not two-person | Insert `access_grants` row; DR `ACCESS/grant` (actor = approver); emit `iam.staff_access.granted`; audit mirrored to each listed tenant (`client_visibility = 'visible'`, R-003) |
| requested | awaiting_second_approval | `GrantStaffAccess` | Role `is_two_person_grant` | Record first approver; notify eligible second approvers (event `iam.access_request.submitted` re-emitted with stage) |
| awaiting_second_approval | approved | `ApproveStaffAccessSecond` | Second approver ≠ first approver ≠ requester; for `finance_approver`, `ts_lead`, `appeals_lead`, `security_admin` the second approver's `team` differs from the first's (Ops §0.5) | Grant row carries both approvers; DR with `second_approver_id` |
| requested, awaiting_second_approval | expired | job | `now() > expires_at` | Notify requester |

### 3.8 access_grants (derived lifecycle of an append-only row)

```mermaid
stateDiagram-v2
  [*] --> scheduled : GrantStaffAccess [starts_at in future]
  [*] --> active : GrantStaffAccess or InvokeBreakGlass
  scheduled --> active : clock reaches starts_at
  active --> expired : clock reaches expires_at / emit iam.staff_access.expired
  active --> revoked : RevokeStaffAccess or review lapse / insert revocation row
  active --> superseded : ConfirmAccessReviewItem or GrantStaffAccess with supersedes_grant_id
  expired --> [*]
  revoked --> [*]
  superseded --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | active | `InvokeBreakGlass` | Actor is `active` staff with `aal2`; reason code from family `ACCESS/break_glass`; incident ref; no second approver required up front | Grant ≤ `iam.break_glass_max_hours`; DR; emit `iam.break_glass.invoked` (25 opens the post-hoc review; client notified per contract via 22); start clock `SLA-BREAK-GLASS-REVIEW` (seeded by 26, `35` R-136) |
| active | revoked | `RevokeStaffAccess` | `staff_access:approve`, or the grantee themselves (self-relinquish) | Revocation row; DR `ACCESS/revoke`; emit `iam.staff_access.revoked`; revoke ops sessions if no active grant remains |
| active | expired | `iam.expire_grants` job (event only; access already ends at `expires_at` because `app.staff_can` reads the clock) | — | Emit `iam.staff_access.expired`; client-visible audit row |
| active | superseded | `ConfirmAccessReviewItem` | Reviewer ≠ grantee | New grant row with fresh `expires_at`; DR `ACCESS/confirm` |

### 3.9 access_review_items

```mermaid
stateDiagram-v2
  [*] --> pending : OpenQuarterlyAccessReview
  pending --> confirmed : ConfirmAccessReviewItem [reviewer is not grantee]
  pending --> revoked : RevokeAccessReviewItem
  pending --> lapsed : iam.lapse_unconfirmed_review_items [review due_at passed]
  confirmed --> [*]
  revoked --> [*]
  lapsed --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| pending | confirmed | `ConfirmAccessReviewItem` | Reviewer ≠ grantee | Superseding grant (3.8) |
| pending | revoked | `RevokeAccessReviewItem` | — | Revocation `kind = 'review_not_confirmed'`; DR |
| pending | lapsed | job | `now() > access_reviews.due_at` | Revocation `kind = 'review_not_confirmed'` by system; DR with actor `system`, job name (A-29 "unconfirmed grants expire") |

The parent `access_reviews` row goes `open` → `closed` when no item is `pending` (`CloseAccessReview`, system).

### 3.10 api_keys

```mermaid
stateDiagram-v2
  [*] --> active : CreateApiKey [expiry within max, scopes non-empty]
  active --> active : RotateApiKey / new key, old key expiry set to now plus overlap
  active --> revoked : RevokeApiKey
  active --> expired : iam.expire_api_keys [now after expires_at]
  revoked --> [*]
  expired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | active | `CreateApiKey` | `api_keys:configure`; flag `iam.lab_api` on (L-17 is v1); `expires_at ≤ now + iam.api_key_max_days` | Secret returned once in the command result, never stored or logged; emit `iam.api_key.created`; tenant audit |
| active | active | `RotateApiKey` | — | New row with `rotated_from_id`; old row `expires_at = min(expires_at, now + iam.api_key_rotation_overlap_hours)`; emit `iam.api_key.created` (`rotated_from` in payload) |
| active | revoked | `RevokeApiKey`, `RemoveLabMember` (creator's keys, if chosen), security incident | — | Emit `iam.api_key.revoked`; greyed row kept (L-17) |
| active | expired | job | `now() >= expires_at` | Emit `iam.api_key.revoked` with `reason = 'expired'`; 14-day warning notice earlier (L-17) |

### 3.11 account_closures

```mermaid
stateDiagram-v2
  [*] --> blocked : ScheduleAccountDeletion [pay owed above zero or unknown, or active engagement]
  [*] --> scheduled : ScheduleAccountDeletion [no blockers]
  blocked --> scheduled : pay.balance.settled or ReevaluateAccountClosure [no blockers]
  blocked --> cancelled : CancelAccountDeletion
  scheduled --> cancelled : CancelAccountDeletion [before cooling_off_ends_at]
  scheduled --> blocked : ReevaluateAccountClosure [new pay owed]
  scheduled --> executing : ExecuteAccountDeletion [cooling off ended, pay owed is zero]
  executing --> erasing : CompleteAccountDeletion [Supabase user deleted, IAM receipt written]
  executing --> blocked : ExecuteAccountDeletion [pay owed found at re-check]
  erasing --> closed : iam.confirm_account_erasures [every registered eraser has a receipt]
  closed --> [*]
  cancelled --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | blocked | `ScheduleAccountDeletion` | `pay.GetPayOwed` > 0 (everything not yet paid that could become payable: submitted, accepted and held lines, `35` R-114), **or the call fails** (AP11), or an active placement exists (`staffing.ListActivePlacements`, R-070) | Store blockers; emit `iam.account_deletion.scheduled` with `blocked = true` (17 learns a closure is pending; 14 excludes the person from matching, R-059); E-51 shows "We'll delete your account automatically once your last pay lands on [date]"; a held amount shows "Pay held aside while AR-… is open, review by <date>"; an active engagement shows a link to end it |
| — | scheduled | `ScheduleAccountDeletion` | No blockers; `iam.RequireRecentMfa` within `iam.step_up_max_age_seconds` (R-081); typed confirmation "delete" | `cooling_off_ends_at`; user status `deletion_scheduled`; emit `iam.account_deletion.scheduled`; banner on every page (E-51) |
| blocked | scheduled | `pay.balance.settled` / daily `ReevaluateAccountClosure` | All blockers cleared | If `cooling_off_ends_at` already passed, execution runs at the next hourly job |
| scheduled | executing | `ExecuteAccountDeletion` (system) | `now() >= cooling_off_ends_at`; `pay.GetPayOwed = 0` re-checked in the same command; `platform.IsUnderLegalHold(practitioner)` checked (R-122) | Revoke sessions; erase IAM PII not under hold; DR `ACCOUNT/delete_on_request`; emit `iam.account_deletion.completed` with `closure_id` ("IAM has executed the deletion; erasure fan-out begins", R-123); queue the after-commit `deleteUser` |
| executing | erasing | `CompleteAccountDeletion` (system) | Supabase user deleted; IAM's own receipt written via `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, module = 'iam', status)` | `deletion_receipt_id`, `erasing_at`; signed-out page shows the receipt ref and per-category receipts and scheduled dates as erasers report (D-08) |
| erasing | closed | `iam.confirm_account_erasures` (system, every 15 min) | Every module in the eraser registry has a receipt for `closure_id` with status `erased`, `scheduled` or `held` | `closed_at`; emit `iam.account_deletion.erasure_confirmed`. If any receipt is missing after `iam.erasure_confirmation_alert_hours` (24): alert `data_owner`, open a C15 incident (S-12, 26), set `erasure_alerted_at`; the closure stays `erasing` |
| executing | blocked | `ExecuteAccountDeletion` | Pay owed found at re-check | Rollback to blocked; alert finance |

### 3.12 data_export_requests

```mermaid
stateDiagram-v2
  [*] --> requested : RequestDataExport [no open request]
  requested --> preparing : DataExportWorkflow started
  preparing --> ready : every registered exporter returned, archive stored
  preparing --> failed : exporter failed after retries
  failed --> preparing : RetryDataExport
  ready --> expired : iam.expire_data_export_links [link_expires_at passed]
  ready --> ready : DownloadDataExport [recent re-auth]
  expired --> [*]
```

| From | To | Command or event | Guard | Side effects |
|---|---|---|---|---|
| — | requested | `RequestDataExport` | One open request per user; throttle `iam.data_export_min_interval_hours` | `due_at = now + 48 h`; emit `iam.data_export.requested` (added, starts the workflow); E-49 shows "Preparing, ready by [time]" |
| preparing | ready | Workflow step `FinaliseDataExport` | Every registered exporter returned | `platform.RegisterUpload` + `FinaliseUpload`; emit `iam.data_export.ready` (22 notifies; 24 closes any linked privacy request) |
| preparing | failed | Workflow | Exporter failed `iam.data_export_max_attempts` times | Ops alert; if `due_at` will be missed, the user sees the honest state and a support route (E-53) |
| ready | ready | `DownloadDataExport` | `iam.RequireRecentMfa` within `iam.step_up_max_age_seconds` (R-081); link unexpired | `platform.IssueSignedUrl` (TTL `platform.signed_url_ttl_seconds`); `download_count++`; audit `export` |

## 4. Key workflows

Participants: `B` browser, `WEB` the Next.js route or Server Action, `IAM` this module's commands, `SA` Supabase Auth, `COM` 22 Communications, `RS` Resend, `PAY` 17, `STD` 18, `PLT` 26 Platform, `OB` the outbox, `JOB` the jobs Worker (one Cron Trigger, Queues, Workflows; ADR-0020, which supersedes ADR-0003).

### 4.1 Sign in or sign up with one "Continue" (S-01, S-02, S-03)

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant WEB as "WEB /auth"
  participant IAM as IAM
  participant SA as "Supabase Auth"
  participant COM as "COM query"
  participant RS as Resend
  participant OB as Outbox
  B->>WEB: POST email + Turnstile token
  WEB->>IAM: RequestSignIn
  IAM->>IAM: throttles by email hash and IP hash
  alt locked
    IAM-->>B: 429 with absolute retry time
  else SSO enforced for domain
    IAM-->>B: interstitial then redirect to IdP
  else normal
    IAM->>IAM: insert sign_in_attempts row and nonce cookie
    IAM->>SA: signInWithOtp email, redirect to /auth/confirm
    SA->>WEB: Send Email Hook, signed
    WEB->>COM: PreviewTemplate auth.sign_in with link and code
    WEB->>RS: send from no-reply at mail subdomain
    IAM-->>B: S-02, identical copy for new and known emails
  end
  B->>WEB: click link or enter 6-digit code
  WEB->>SA: verifyOtp
  alt expired, used or invalid
    WEB-->>B: S-03 with reason and one-click resend
  else verified
    SA-->>WEB: session aal1, actor pending
    rect rgb(235,235,235)
      note over IAM,OB: one transaction
      WEB->>IAM: CompleteSignIn host and next
      IAM->>IAM: create users and contact point if first sign-in
      IAM->>IAM: write session_contexts with actor kind for host
      IAM->>OB: iam.user.created when first sign-in
      IAM->>IAM: RecordAudit login
    end
    WEB->>SA: refreshSession so claims carry actor kind
    alt MFA required or enrolled and not trusted
      WEB-->>B: S-04 challenge
    else
      WEB-->>B: redirect to next, else E-15, L-01 or E-01
    end
  end
```

1. `RequestSignIn` validates the email (zod), checks the Turnstile token, then throttles: `iam.otp_requests_per_email_per_10min` and `iam.otp_requests_per_ip_per_hour` in `iam.auth_throttles` (exact) backed by the Workers rate-limit binding (cheap edge guard). A lock returns `IAM.RATE_LIMITED` with `retry_at`, rendered as an absolute time (S-01, P5).
2. SSO discovery: the domain is looked up in `iam.sso_connection_domains`; if its connection is `active` and `is_enforced`, the response is the IdP interstitial ("Your organisation signs you in with …"). Guests invited by email bypass enforcement only through their invitation token.
3. An `iam.sign_in_attempts` row (ephemeral) records the email hash and a browser nonce cookie, so S-03 can resend without retyping and S-02 can notice completion on another device.
4. `SA.signInWithOtp` is called outside any database transaction. Supabase creates an unconfirmed `auth.users` row for a new address; **no `iam.users` row exists until verification** (S-01 "no orphan accounts"; D-13 default). `iam.prune_unconfirmed_auth_users` deletes unconfirmed provider rows after `iam.unconfirmed_auth_user_ttl_hours`.
5. Supabase's Send Email Hook calls `/api/webhooks/supabase-auth/send-email`. The handler verifies the hook signature, renders template `auth.sign_in` through `comms.PreviewTemplate` (a query, allowed in any direction, `03` §2.6) with both the link and the 6-digit code, and sends through the Resend adapter. It emits `iam.auth_email.sent` (added event, payload: template version, provider message ID, no token) so 22 records the message and later matches delivery webhooks. The hook body contains the OTP, so it is **not** stored in `platform.webhook_inbox` (exception to `00` §14 "raw body stored"; only a redacted envelope is kept).
6. Link lifetime is `iam.otp_ttl_seconds` (build default 900 s, `35` R-084; D-12 owns the value), configured in Supabase. Five wrong codes (`iam.otp_max_attempts`) invalidate the code; the user is routed to resend.
7. `CompleteSignIn` runs in one transaction: first sign-in creates `iam.users` (with `signup_host`) and a verified primary `contact_points` row; every sign-in writes `session_contexts` (actor kind decided by host), runs new-device detection (keyed hash of the first-party device cookie; on a new device for an existing user it emits `iam.sign_in.new_device`, which 22 turns into the "New sign-in" email), records an audit `login` row (client-visible when the actor is a lab member), and emits `iam.user.created` on first sign-in.
8. Host rules: `ops.` requires an active `staff_members` row and a Cloudflare Access JWT that the middleware **verifies** (ADR-0011, `35` R-082): the `Cf-Access-Jwt-Assertion` signature against the team's JWKS, audience, issuer and expiry, and the Access email bound to that staff user. Header presence alone is never authentication; a missing, invalid or mismatched assertion revokes the session and the user sees "This console is for Pantheons AI staff". At MVP Access uses a one-time PIN to an allowlisted address plus Supabase TOTP; hardware keys become required when the second staff member joins and an IdP (Google Workspace) replaces the PIN at the first hire (R-083). `labs.` requires an active membership or an invitation token in `next`. A user with no membership on `labs.` sees S-05's "ask your organisation admin" state.
9. Failure paths: Supabase `otp_expired` → S-03 `reason=expired`; already consumed → `reason=used` (or "You're already signed in" if a live session exists); malformed → `reason=invalid`. Google OAuth cancel → S-01 with a `notice` banner and `ERR-…` reference. Resend failure inside the hook → the hook returns an error, Supabase reports failure, S-01 shows `dependency` state with retry; the event is an ops alert because auth email is on the Resend 100/day free cap (`02` trap 5).

### 4.2 MFA enrolment, challenge and recovery (S-04, E-50)

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant WEB as "WEB /auth/mfa"
  participant IAM as IAM
  participant SA as "Supabase Auth"
  participant OB as Outbox
  B->>WEB: Turn on two-step sign-in
  WEB->>SA: mfa.enroll totp
  SA-->>B: QR and manual key
  B->>WEB: 6-digit code
  WEB->>SA: mfa.challengeAndVerify
  SA-->>WEB: session aal2
  rect rgb(235,235,235)
    note over IAM,OB: one transaction
    WEB->>IAM: EnrollMfaFactor confirm
    IAM->>IAM: generate 10 recovery codes, store hashes, supersede old batch
    IAM->>OB: iam.mfa_factor.enrolled
  end
  IAM-->>B: show all 10 codes once, gate Finish on stored checkbox
  note over B,SA: later sign-in
  B->>WEB: lost device, use a recovery code
  WEB->>IAM: UseRecoveryCode
  alt code valid and unused
    IAM->>IAM: mark used, throttle check
    IAM->>SA: admin delete factors for user, after commit
    IAM->>OB: iam.mfa_factor.removed reason recovery_code
    IAM-->>B: forced re-enrolment, S-04 setup
  else invalid
    IAM-->>B: inline error, lock after limit with stated time
  end
```

1. Methods at MVP: TOTP authenticator (Supabase MFA, free tier) plus recovery codes (`35` R-084). Passkeys and security keys are v1 (`01` §3.1; Supabase WebAuthn factor support or our own WebAuthn credential table, decided by ADR at the time). No SMS factor (D-12).
2. Supabase has no recovery codes, so IAM issues ten single-use codes (`mfa_recovery_codes`, keyed hashes). Using one deletes the user's factors through `AuthAdminPort` and forces immediate re-enrolment, which returns the session to `aal2`. For staff accounts, recovery-code use also emits a `security_admin` alert and the ops session stays blocked until re-enrolled.
3. Required MFA (`CheckMfaRequirement`, evaluated in `GetActorContext`), per `35` R-080: any staff session; lab roles with `requires_mfa` (§2.2 matrix: every role that can read tenant content; `lab_guest` only when granted `content:read`; `lab_finance` nudged) or org policy `mfa_required_all`; practitioners with an active placement on a `restricted` or `isolated` security-tier project (read through `staffing` and `labs` queries) and practitioners who are Referees (16 qualification). Other practitioners and `lab_finance` are nudged, not required. D-12 may widen this set, never narrow it. Requirement applies from the next sign-in and never mid-brief (S-04 forced-enrolment rule).
4. Wrong codes: `iam.mfa_max_attempts` (10) then lock for `iam.mfa_lock_minutes` (15) with the time stated. "Lost access to your device and codes?" opens an E-53 ticket in category `account_access` (24); a human re-verifies identity through 11's IDV before `security_admin` runs `ResetMfaForUser` (DR `ACCESS/mfa_reset`, because it changes a person's access).
5. Practitioners whose MFA is optional may tick "Remember this device for 30 days": the trusted-device cookie skips the challenge only where policy does not require `aal2` (never on `ops.` or for roles with `requires_mfa`).

### 4.3 Every request: resolving the actor (all authenticated pages)

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant MW as "Edge middleware"
  participant WEB as "Server Component or Action"
  participant IAM as IAM
  participant DB as Postgres
  B->>MW: request with session cookie for host
  MW->>MW: host routing, verify Access JWT on ops
  MW->>WEB: forward
  WEB->>IAM: GetActorContext from JWT
  IAM->>DB: one query: session_contexts, users, memberships or grants
  alt revoked, expired or actor kind mismatch for host
    IAM-->>WEB: unauthenticated
    WEB-->>B: S-05 or S-10 in place, next preserved
  else limited user on route outside allowlist
    WEB-->>B: limited-access shell with Pay, Standing, Help, Data
  else ok
    IAM-->>WEB: ActorContext
    WEB->>DB: db.withActor sets claims and role authenticated
    DB->>DB: RLS policies call app helpers once per statement
    WEB-->>B: server-rendered page
  end
```

1. JWT claims carry only `actor_kind`, `user_id`, `practitioner_id` and `session_id` (`00` §5.1). The custom-access-token hook reads `iam.session_contexts.actor_kind` by `session_id`; before `CompleteSignIn` it is `pending`, which no policy accepts.
2. `GetActorContext` re-reads memberships, roles and grants from tables on every request (no cache), so suspension and revocation are immediate. JWT lifetime is set short (`iam.jwt_ttl_seconds`, 600 s recommended) to bound the window for Realtime subscriptions; `app.actor_kind()` also returns `anonymous` for a revoked session, so Realtime private-channel authorisation stops at once. Browsers have no PostgREST access at all: the Data API exposes no schema and every read is a Server Component (`35` R-071, ADR-0016).
3. Session touch (`last_seen_at`, idle expiry) is written at most every `iam.session_touch_seconds` to keep writes low on the free database. Build defaults (parameters, `35` R-084; D-12 owns the values): practitioner idle 12 h sliding and 30 days absolute; lab sessions per org policy, default 12 h; ops 8 h absolute.
4. The limited-access shell allowlist is a constant in IAM's domain code: `/pay/*`, `/standing/*`, `/help/*`, `/support/*`, `/settings/privacy`, `/settings/security`, `/settings/delete`, `/notifications` (D-04, D-66). It cannot be edited by a flag or config parameter (invariant I-10-07).
5. Lab sessions: the org in scope is `session_contexts.lab_org_id`; switching org (L-shell org switcher) is `SelectLabOrg`, which checks membership and rewrites the context.

### 4.4 Lab member invitation, acceptance and SSO (L-21, S-05, L-03 guest signer)

```mermaid
flowchart TB
  A["Admin: Invite people on L-21"] --> B{"InviteLabMember<br/>org:configure, role, scope"}
  B -->|"guest signer"| C["membership invited<br/>expires_at set, role lab_signer"]
  B -->|"member"| D["membership invited"]
  C --> E["iam.lab_member.invited<br/>22 sends invite email"]
  D --> E
  E --> F["Invitee opens link<br/>S-05 with org and role in context tab, email locked"]
  F --> G{"Domain has enforced SSO<br/>and kind is member?"}
  G -->|"yes"| H["IdP sign-in through Supabase SSO"]
  G -->|"no"| I["Email link or code, S-01 and S-02"]
  H --> J{"AcceptLabInvitation<br/>token valid, email hash matches"}
  I --> J
  J -->|"ok"| K["membership active<br/>iam.lab_member.joined"]
  J -->|"expired"| L["S-03 variant: ask the admin for a new invite"]
  J -->|"signed in as another email"| M["S-05 switch-account state"]
  K --> N{"Role requires MFA and session aal1?"}
  N -->|"yes"| O["S-04 forced enrolment"]
  N -->|"no"| P["L-01 or the invited project"]
  O --> P
```

1. The first admin of a new tenant is invited by the system on `labs.lab_org.created`: IAM calls `labs.GetLabOrgSetup` (13 public query, `35` R-070, returning the signer or first-admin contact) and runs `InviteLabMember` as `system` with role `lab_admin`.
2. SSO just-in-time provisioning: a user arriving through an active connection whose email domain is verified gets an `active` membership with `jit_role_id` and `is_sso_managed = true`. If no `jit_role_id` is set, they see "Ask your admin to add you" and no membership is created.
3. `SetSsoEnforcement` requires a successful admin sign-in through the IdP in the last 24 h, so enforcement cannot lock the tenant out. Guests (`kind = guest`) keep email-link sign-in.
4. Last-admin protection is a database trigger as well as a domain check (`IAM.LAST_ADMIN`, L-21 state).
5. SCIM provisioning and custom roles are v1. SAML SSO requires Supabase Pro (50 SSO MAU included) and is switched on by flag `iam.lab_sso` when the first lab asks (OI-2, `02` row 6).

### 4.5 Staff access: request, two-person grant, break-glass, quarterly review (A-29)

```mermaid
sequenceDiagram
  autonumber
  participant R as "Requester staff"
  participant A1 as "First approver"
  participant A2 as "Second approver"
  participant IAM as IAM
  participant STD as "STD kernel"
  participant PLT as "PLT audit"
  participant OB as Outbox
  R->>IAM: RequestStaffAccess role, client scope, field scope, days, justification
  IAM->>OB: iam.access_request.submitted
  A1->>IAM: GrantStaffAccess
  alt role grants read or read_masked only
    rect rgb(235,235,235)
      note over IAM,OB: one transaction
      IAM->>IAM: insert access_grants with expires_at
      IAM->>STD: RecordDecision ACCESS/grant
      IAM->>PLT: RecordAudit visible per listed tenant
      IAM->>OB: iam.staff_access.granted
    end
  else role is two-person
    IAM->>IAM: request awaiting_second_approval
    A2->>IAM: ApproveStaffAccessSecond
    alt A2 equals A1 or requester
      IAM-->>A2: 412 IAM.SAME_APPROVER
    else ok
      IAM->>IAM: insert grant with both approvers
      IAM->>STD: RecordDecision with second_approver_id
      IAM->>PLT: RecordAudit visible per listed tenant
      IAM->>OB: iam.staff_access.granted
    end
  end
```

1. Default duration `iam.staff_grant_default_days` (90), maximum `iam.staff_grant_max_days` (90); requests above the maximum are rejected (`IAM.GRANT_TOO_LONG`). Every grant has an expiry; there is no "permanent" option (C16).
2. Grants with client scope `all` are allowed only for roles whose permissions are entirely `read_masked` (e.g. `support_agent` for routing) or for `security_admin`; any role with `content:read`, `reveal_pii` or `decide` on tenant data must list tenants (A-29 "per-client segregation"). Enforced in the domain as rule `IAM.SCOPE_TOO_BROAD`.
3. Client-visible audit: every grant, revocation, expiry, break-glass and (via 26) every PII reveal or tenant-data view writes a `platform.audit_log` row with `lab_org_id` set per tenant in scope and `client_visibility = 'visible'` (`35` R-003; 26's three-valued column), so the lab's L-19 shows "Delivery lead · project support" with the justification reference (D-82: labs also see the staff accounts on their tenant, read-only, through `ListStaffWithTenantAccess`).
4. Break-glass: `InvokeBreakGlass` grants immediately for at most `iam.break_glass_max_hours`, requires a reason code and incident reference, writes a DR with no second approver, emits `iam.break_glass.invoked` (25 creates the post-hoc review task; 22 notifies the affected tenants' security contacts "per contract"), and starts clock `SLA-BREAK-GLASS-REVIEW` (24 h; in the `31` §9.7 catalogue and 26's seed, `35` R-136).
5. Quarterly review: `iam.open_quarterly_access_review` (cron, first business day of each quarter) creates one `access_review_items` row per active grant, assigned to the grantee's manager or a `security_admin`. Unconfirmed items lapse at `due_at` and the grant is revoked by the system with a DR. 01 §3.1 target: review completed on time.
6. Offboarding: `OffboardStaffMember` revokes every active grant (`kind = offboarding`), revokes sessions and sets `status = offboarded`.
7. Bootstrap (K4): the founder's first `security_admin` grant is inserted by a migration with a DR recorded by `system` and `granted_by_staff_member_id = null`; this is the only grant without a human granter, and A-27 shows C16 as not claimable until a second `security_admin` exists to approve grants (two-person rule, Q-8).
8. External contracted approvers (`35` R-087): two-person controls (C3 releases, C4 appeals, C5 runs, holds and forfeiture, Ledger freeze, Advocate) cannot run with one founder, so contracted people get staff accounts with `is_external = true`, scoped time-bound grants and required MFA: one `appeals_reviewer`, one `finance_approver` (fractional bookkeeper), one QA/Standards approver, and the Advocate when C4 is claimed. `ops.signoff_min_distinct_people = 2`; A-27 keeps each affected commitment `not_claimable` until two eligible humans exist for every two-person rule it depends on (D-73).

### 4.6 Lab API key: create, authenticate, rotate (L-17, v1)

```mermaid
sequenceDiagram
  autonumber
  participant ENG as "Lab engineer"
  participant IAM as IAM
  participant API as "Route Handler /api/v1"
  participant DB as Postgres
  participant OB as Outbox
  ENG->>IAM: CreateApiKey name, scopes, projects, expiry, IP allowlist
  IAM->>IAM: generate prefix and 256-bit secret, store keyed hash
  IAM->>OB: iam.api_key.created
  IAM-->>ENG: full key shown once, confirm stored
  note over ENG,API: pipeline call
  ENG->>API: Authorization Bearer key, Idempotency-Key
  API->>IAM: AuthenticateApiKey prefix lookup
  alt unknown, revoked, expired, hash mismatch or IP not allowed
    IAM-->>API: 401 problem details, audit denied
  else ok
    IAM-->>API: ActorContext kind api_key, lab_org_id, scopes
    API->>DB: db.withActor sets claims, RLS uses has_lab_permission
    API->>IAM: TouchApiKey, throttled
  end
  ENG->>IAM: RotateApiKey
  IAM->>IAM: new key, old key expires after overlap
  IAM->>OB: iam.api_key.created with rotated_from
```

1. Comparison is constant-time on the keyed hash. Failed authentications write audit rows (`result = denied`) visible in L-19 and count toward `iam.api_auth_failures_per_key_per_hour`; above it the key is not revoked automatically (AP4: no automated adverse decision against the lab), but the lab admin is notified.
2. Keys inherit no user's role; their permissions are their scopes, narrowed to listed projects.
3. Fourteen days before expiry the L-17 banner and a notice to the creator appear (`iam.notify_expiring_api_keys`).

### 4.7 Account deletion with the C5 guard (E-51)

```mermaid
sequenceDiagram
  autonumber
  participant P as Practitioner
  participant IAM as IAM
  participant PAY as "PAY query"
  participant STD as "STD kernel"
  participant PLT as "PLT kernel"
  participant OB as Outbox
  participant MOD as "Registered erasers"
  participant JOB as "Jobs Worker"
  P->>IAM: ScheduleAccountDeletion, recent step-up, typed delete
  IAM->>PAY: GetPayOwed practitioner, submitted accepted and held
  alt query fails or times out
    IAM->>IAM: closure blocked, blocker pay_unknown
  else owed or held above zero
    IAM->>IAM: closure blocked, blocker pay_owed or pay_held with date
  else owed is zero and no active engagement
    IAM->>IAM: closure scheduled, cooling_off_ends_at
  end
  IAM->>OB: iam.account_deletion.scheduled
  note over PAY,OB: when the last pay lands
  PAY->>OB: pay.balance.settled
  OB->>IAM: consumer ReevaluateAccountClosure
  IAM->>IAM: blocked to scheduled
  JOB->>IAM: ExecuteAccountDeletion hourly, cooling off ended
  rect rgb(235,235,235)
    note over IAM,OB: one transaction
    IAM->>PAY: GetPayOwed re-check
    IAM->>PLT: IsUnderLegalHold practitioner scope
    IAM->>IAM: executing, revoke sessions, erase contact values not held
    IAM->>STD: RecordDecision ACCOUNT/delete_on_request
    IAM->>OB: iam.account_deletion.completed with closure_id
  end
  JOB->>IAM: CompleteAccountDeletion after AuthAdminPort deleteUser
  IAM->>PLT: RecordDeletionReceipt module iam, closure erasing
  IAM-->>P: signed-out page with deletion receipt ref
  OB->>MOD: one handler per registered eraser
  MOD->>PLT: IsUnderLegalHold, then RecordDeletionReceipt erased scheduled or held
  JOB->>IAM: iam.confirm_account_erasures every 15 min
  IAM->>PLT: read receipts for closure_id
  alt every registered eraser reported
    IAM->>OB: iam.account_deletion.erasure_confirmed, closure closed
  else missing after 24 h
    IAM->>PLT: alert data_owner, open C15 incident
  end
```

1. Blockers are facts, not opinions (`35` R-114): pay owed is everything not yet paid that could become payable (submitted, accepted and held lines from `pay.GetPayOwed`, with the expected pay date), unknown pay owed (fail closed), active engagements (count, with a link to end each one through 14's practitioner-request ending). An open account review **with a hold** blocks deletion until it is decided, because the held amount is pay owed; E-51 and the blocker list say "Pay held aside while AR-… is open, review by <date>". An open account review or appeal **without a hold** does not block: "Deleting won't close AR-1182. You can still receive its outcome by email" (E-51); 18 keeps the case and 22 keeps a suppression-safe address for that single outcome. Deletion never forfeits pay (C5).
2. Cooling-off is the parameter `iam.deletion_cooling_off_days` (D-23; 7 days placeholder). While scheduled, every page shows the banner with the date and "Cancel deletion".
3. Fan-out on `iam.account_deletion.completed` (`35` R-122, R-123): the event means "IAM has executed the deletion; erasure fan-out begins" and carries `closure_id`. 10 keeps a **code-declared eraser registry** beside its exporter registry: 11, 12, 13, 14, 15, 16, 17, 18, 19, 22, 23, 24, 25, 26 (13 added in integration round 2 for engagement-notice acknowledgements). Each eraser's handler first calls `platform.IsUnderLegalHold(scope)` (held rows are not erased: the handler writes a receipt with `status = 'held'` and a `platform.retention_deferrals` row, and 26's executor erases them when the hold is released), then erases or redacts its own tables and calls `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, module, status in ('erased','scheduled','held'), scheduled_for)`. Examples: 11 erases `practitioner_identities` and CV files, 19 applies the D-08 rule for issued letters ("valid at issue" with signer role only, R-132), 22 suppresses the address, 24 closes linked privacy requests, 25 erases welfare requests and protected consents (R-124), 17 keeps pay and tax records for the legal period under a pseudonymous ID (`00` §8.3). IAM's own erasure also checks `IsUnderLegalHold` first.
4. Lab members and staff are not deleted this way: lab admins remove members (membership `removed`); staff are offboarded. Their `iam.users` row is deleted only through this flow if they also ask.
5. Erasure confirmation: job `iam.confirm_account_erasures` (every 15 min) moves the closure from `erasing` to `closed` when every registered eraser has a receipt for the `closure_id`, and emits `iam.account_deletion.erasure_confirmed`. If any is missing after `iam.erasure_confirmation_alert_hours` (24) it alerts `data_owner` and opens a C15 incident. The signed-out receipt page lists per-category receipts and scheduled dates (D-08), so completion is a fact we can prove per module.

### 4.8 Data export within 48 hours (E-49)

```mermaid
sequenceDiagram
  autonumber
  participant P as Practitioner
  participant IAM as IAM
  participant OB as Outbox
  participant WF as "DataExportWorkflow"
  participant MOD as "Module exporters"
  participant PLT as Platform
  P->>IAM: RequestDataExport
  IAM->>OB: iam.data_export.requested, due_at 48 h
  OB->>WF: start workflow
  loop each registered exporter
    WF->>MOD: ExportPractitionerData query, JSON and PDFs
    MOD-->>WF: part, retried with backoff
  end
  WF->>PLT: RegisterUpload and FinaliseUpload zip
  WF->>IAM: MarkDataExportReady file_id, sha256
  IAM->>OB: iam.data_export.ready
  P->>IAM: DownloadDataExport, RequireRecentMfa within 600 s
  IAM->>PLT: IssueSignedUrl short TTL, RecordAudit export
  PLT-->>P: redirect to signed URL
```

1. Exporters are a code-declared registry (`35` R-125): every module holding practitioner data implements the read-only query `<schema>.ExportPractitionerData(practitioner_id)` returning the `34` §9.4 parts (JSON parts and file IDs): 11 profile and credentials, 12 applications and results (including screening transcripts, recordings still held as an encrypted part or a separate short-lived download, and AI assist summaries), 13 engagement-notice acknowledgements (integration round 2), 14 offers and placements, 15 briefs, submissions and Work log, 16 review record and challenges, 17 pay lines and statements, 18 Standing history, DRs about the practitioner and appeals, 19 Record, 22 messages, 23 consents and contributions, 24 tickets, 25 welfare and Protected records. IAM assembles the archive and contributes users, contact points, sessions and security events; 26 adds audit and consent rows. A registered exporter that fails blocks `ready` (the 48-hour promise depends on every part).
2. Lab content (item text) is not exported; submissions include the practitioner's own answers and clause citations only (C16 recipe protection). This is stated in the export's README file.
3. If the workflow will miss `due_at`, the user sees "Preparing, taking longer than promised; expected by …" and the miss is logged against the internal export metric. No silent extension.

### 4.9 Phone verification (E-09)

```mermaid
sequenceDiagram
  autonumber
  participant P as Applicant
  participant IAM as IAM
  participant SMS as "SMS or WhatsApp provider"
  participant OB as Outbox
  P->>IAM: AddContactPoint number, channel, two consents
  alt number verified on another account
    IAM-->>P: talk to a person, E-53
  else flag iam.phone_verification off
    IAM-->>P: step shown as not available yet
  else ok
    IAM->>IAM: challenge with keyed code hash, expiry
    IAM->>SMS: send code after commit
    P->>IAM: VerifyContactPoint code
    IAM->>IAM: attempts check, verified
    IAM->>OB: iam.contact_point.verified with consents
  end
```

1. Phone is optional unless a stated requirement exists (E-05 row shows "Required, with the reason"); it is never an authentication factor (D-52, D-12).
2. The SMS/WhatsApp provider is deferred (`02` row 34, pay-per-use). Until it is contracted, flag `iam.phone_verification` is off and no panel may mark the phone step as required (12 reads the flag when building checklists).

### 4.10 Session expired mid-brief (S-10)

```mermaid
sequenceDiagram
  autonumber
  participant WS as "Workspace page"
  participant IAM as IAM
  participant SA as "Supabase Auth"
  WS->>IAM: autosave or read returns unauthenticated
  WS->>WS: open S-10 modal, keep page and IndexedDB draft
  note over WS: Work log paused by 15 on lost session
  WS->>IAM: RequestSignIn email locked to current user
  IAM->>SA: signInWithOtp
  WS->>SA: verifyOtp code typed in the modal
  SA-->>WS: new session
  WS->>IAM: CompleteSignIn same host, same user required
  alt different user
    IAM-->>WS: confirm discard list, then sign in as someone else
  else same user
    IAM-->>WS: ActorContext, modal closes, autosave replays queue
  end
```

1. Pre-expiry warning: `GetSessionExpiry` lets the workspace show "You'll be asked to sign in again in about 5 minutes" (`iam.session_warning_minutes`) with "Stay signed in", which calls `ExtendSession` when the policy is sliding.
2. IAM never deletes drafts; the workspace's autosave queue (15) replays after re-auth.

### 4.11 Limited-access shell and protective lock

```mermaid
flowchart LR
  S1["standing.status.changed"] --> Q["IAM calls standing.GetStandingStatus"]
  Q -->|"account-scope restriction active"| L["SetAccessLimited<br/>users.access_limited_at"]
  Q -->|"none"| U["ClearAccessLimited"]
  L --> SH["Limited-access shell on next request<br/>Pay · Standing · Help · Data · Delete always reachable"]
  U --> FULL["Full app shell"]
  P1["ops.protective_lock.applied"] --> RV["RevokeAllSessions reason protective_lock"]
  RV --> RW["ops.protective_lock.reviewed<br/>record recovery requirements"]
  RW --> RE["ops.protective_lock.released<br/>sign-in allowed again"]
  RV --> NT["22 notifies within 1 h<br/>verified contact point only"]
```

1. IAM reflects Standing; it never decides it. The DR, notice and review route belong to 18 (C4).
2. A protective lock (A-21 exception, account takeover) revokes sessions and makes `CompleteSignIn` refuse a new `app` session for that user until `ops.protective_lock.released` (`35` R-043; canonical events `ops.protective_lock.applied`, `.reviewed`, `.released`). On `.reviewed` IAM records the recovery requirements the reviewer set (for example MFA re-enrolment or contact-point re-verification at the next sign-in). 22 sends the lock notice (type `ops.protective_lock_applied`, `p0_auth_security`, never to a contact point changed in the last 72 h) and 25 stops `SLA-LOCK-NOTIFY` on `comms.message.sent`. Pay keeps running because payouts are independent of sessions (S-04 "your pay keeps running"); 17 freezes payout methods changed within `pay.method_change_hold_hours`.

## 5. Commands, queries, events

### 5.1 Commands

All commands validate input with zod, run inside `db.withActor`, and write through `writer_iam`. "Audit" means `platform.RecordAudit`; "client-visible" means the audit row is mirrored to the tenant's L-19 slice. Consequential commands (staff permission changes, account deletion, MFA reset by staff) write a DR through `standing.RecordDecision`; the reason-code families `ACCESS` (grant, revoke, confirm, break_glass, mfa_reset, db_break_glass, key_destroyed) and `ACCOUNT` are seeded rows of 18's `standing.reason_code_families` (`35` R-112; §11 Q-10-1). "Recent step-up" below always means `iam.RequireRecentMfa(actor)` within `iam.step_up_max_age_seconds` (600; module parameters may only be shorter, `35` R-081).

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|
| `RequestSignIn` | anonymous | email, turnstileToken, next?, attemptId? (resend) | Turnstile valid; throttles; SSO discovery | `sign_in_attempts` row; `SA.signInWithOtp` after commit; enumeration-safe response | `IAM.RATE_LIMITED` (429), `IAM.SSO_REQUIRED` (redirect), `IAM.INVALID_EMAIL` | attemptId reuse = resend | S-01, S-02, S-03, S-05, S-10 |
| `CompleteSignIn` | anonymous (verified OTP, OAuth or SSO) | host, next, inviteToken? | Supabase session valid; host rules (4.1 step 8); protective lock absent | First sign-in: `users`, `contact_points`; `session_contexts`; audit `login`; `iam.user.created` (first), `iam.sign_in.new_device` (new device) | `IAM.HOST_NOT_ALLOWED` (403), `IAM.ACCOUNT_LOCKED` (412) | Supabase session id unique | S-01–S-05, S-10 |
| `SelectLabOrg` | lab_member | labOrgId | Active membership in org | Update `session_contexts.lab_org_id`; audit | `IAM.NOT_A_MEMBER` (404) | natural | L-shell |
| `EnrollMfaFactor` | any user | factorId (Supabase), confirm | Factor verified (session `aal2`) | New recovery batch (old superseded); `users.mfa_enrolled_at`; `iam.mfa_factor.enrolled`; audit | `IAM.MFA_NOT_VERIFIED` | factorId | S-04, E-50 |
| `RemoveMfaFactor` | any user | factorId | Recent step-up; not allowed when policy requires MFA and it is the last factor | `AuthAdminPort.deleteFactor`; `iam.mfa_factor.removed`; audit | `IAM.MFA_REQUIRED_BY_POLICY` (412), `IAM.REAUTH_REQUIRED` (401) | factorId | E-50 |
| `UseRecoveryCode` | anonymous (aal1 session) | code | Throttle `recovery:user`; code live | Mark used; delete factors via `AuthAdminPort`; force enrolment; `iam.mfa_factor.removed` (`reason = recovery_code`); staff: security alert | `IAM.CODE_INVALID`, `IAM.RATE_LIMITED` | code hash | S-04 |
| `RegenerateRecoveryCodes` | any user | — | `aal2`; recent step-up | New batch, old superseded; audit | `IAM.REAUTH_REQUIRED` | per request key | E-50 |
| `ResetMfaForUser` | security_admin | userId, ticketRef, reasonCode | Identity re-verified (11 IDV result referenced); actor ≠ subject | Delete factors; revoke sessions; DR `ACCESS/mfa_reset`; audit | `IAM.SELF_ACTION` (412) | ticketRef | E-53 follow-up |
| `RevokeSession` | owner; security_admin | sessionContextId | Own session or staff permission | `revoked_at`; `AuthAdminPort.signOut` after commit; audit | `IAM.NOT_FOUND` | natural | E-50 |
| `RevokeOtherSessions` | owner | — | — | Revoke all but current; audit | — | natural | E-50, S-10 |
| `ReportUnrecognisedSignIn` | owner | sessionContextId | Event is the user's own | Revoke **all** sessions incl. current; delete factors only on user confirmation; `iam.unrecognised_sign_in.reported` (25 may open a protective lock) | — | sessionContextId | E-50 |
| `ExtendSession` | any user | — | Policy is sliding; absolute expiry not exceeded | New `idle_expires_at` | `IAM.SESSION_NOT_EXTENDABLE` | natural | S-10 |
| `AddContactPoint` | practitioner | kind, value, channel, consents | Not verified elsewhere; flag `iam.phone_verification` for phones; throttle | Row `unverified` + challenge; send code after commit | `IAM.CONTACT_POINT_IN_USE` (409), `IAM.VOIP_NOT_ACCEPTED` (422), `IAM.RATE_LIMITED` | value hash | E-09 |
| `VerifyContactPoint` | practitioner | contactPointId, code | Attempts under limit; unexpired | `verified`; `iam.contact_point.verified`; audit | `IAM.CODE_INVALID`, `IAM.CODE_EXPIRED` | challenge id | E-09 |
| `RemoveContactPoint` | practitioner | contactPointId | Not the last verified email | `removed`; audit | `IAM.LAST_EMAIL` (412) | natural | E-50 |
| `InviteLabMember` | lab_admin; system (first admin) | email, roleCode, projectScope, projectIds, kind, expiresAt? | `org:configure`; lab role; guest expiry ≤ policy | Membership `invited` + invitation; `iam.lab_member.invited`; client audit | `IAM.ALREADY_MEMBER` (409), `IAM.GUEST_EXPIRY_REQUIRED` (422) | (lab_org_id, email hash) while pending | L-21, L-03 |
| `ResendLabInvitation` | lab_admin | invitationId | Under send cap | New token; `iam.lab_member.invited` (resend) | `IAM.SEND_LIMIT` (429) | per request key | L-21 |
| `RevokeLabInvitation` | lab_admin | invitationId | `pending` | `revoked`; membership `removed`; audit | `IAM.INVALID_STATE` (409) | natural | L-21 |
| `AcceptLabInvitation` | any user | token | Token valid; verified email hash matches | Membership `active`; `actor_kinds_held` += `lab_member`; `iam.lab_member.joined`; client audit | `IAM.INVITE_EXPIRED` (412), `IAM.INVITE_EMAIL_MISMATCH` (403) | token | S-05 |
| `ChangeLabMemberRole` | lab_admin | membershipId, roleCode, projectScope, projectIds | Last-admin guard; lock_version | Update; `iam.lab_member.role_changed`; client audit | `IAM.LAST_ADMIN` (412), `CONFLICT` | lock_version | L-21 |
| `SuspendLabMember` / `ReinstateLabMember` | lab_admin; system (guest expiry) | membershipId, reason? | Last-admin guard | Status change; revoke lab sessions; `iam.lab_member.suspended`; client audit | `IAM.LAST_ADMIN` | lock_version | L-21 |
| `RemoveLabMember` | lab_admin | membershipId, revokeKeys bool | Last-admin guard | `removed`; revoke sessions; optional `RevokeApiKey` for the member's keys; `iam.lab_member.suspended` (`removed = true`) | `IAM.LAST_ADMIN` | lock_version | L-21 |
| `SetLabAccessPolicy` | lab_admin | allowGoogle, mfaRequiredAll, sessionMaxHours, guestMaxDays | `org:configure`; MFA enforcement applies from next sign-in | Update; client audit | `VALIDATION` | lock_version | L-21 |
| `ConfigureSso` / `SubmitSsoConnection` | lab_admin | protocol, metadata URL or XML, domains, jitRoleCode | Flag `iam.lab_sso`; metadata valid; domain not claimed by another tenant | Draft row; provider created via `AuthAdminPort`; client audit | `IAM.SSO_NOT_AVAILABLE` (412), `IAM.DOMAIN_CLAIMED` (409), `IAM.METADATA_INVALID` (422) | connection id | L-21 |
| `VerifySsoDomain` | lab_admin; system (retry job) | domainId | DNS TXT matches (lookup before the transaction) | `verified_at`; connection `active` when all verified; `iam.sso_connection.changed` | `IAM.DNS_NOT_FOUND` (412) | domainId | L-21 |
| `SetSsoEnforcement` / `DisableSso` | lab_admin | connectionId, enforced | Admin SSO sign-in within 24 h | Update; revoke non-SSO non-guest sessions; `iam.sso_connection.changed` | `IAM.SSO_UNTESTED` (412) | lock_version | L-21 |
| `CreateApiKey` | lab_admin, lab_engineer | name, scopes, projectIds, expiresAt, ipAllowlist | `api_keys:configure`; flag `iam.lab_api`; expiry ≤ max | Row `active`; secret returned once; `iam.api_key.created`; client audit | `IAM.EXPIRY_REQUIRED`, `IAM.EXPIRY_TOO_LONG` (422) | Idempotency-Key | L-17 |
| `RotateApiKey` | lab_admin, lab_engineer | apiKeyId | `active` | New key; old key overlap expiry; `iam.api_key.created` | `IAM.INVALID_STATE` | Idempotency-Key | L-17 |
| `RevokeApiKey` | lab_admin, lab_engineer; security_admin (incident) | apiKeyId, reason | — | `revoked`; `iam.api_key.revoked`; client audit | — | natural | L-17 |
| `AuthenticateApiKey` | api caller | bearer key, ip | Prefix found; hash match; active; unexpired; IP allowed | Returns `ActorContext`; throttled `last_used_at`; denied attempts audited | `UNAUTHENTICATED` (401) | n/a (read-mostly) | `/api/v1/*` |
| `CreateStaffMember` | security_admin | userId, displayName, team, isExternal, fieldIds, managerId, githubLogin? | User exists; not already staff; `githubLogin` unique (R-089) | Row `active`; `actor_kinds_held` += `staff`; audit (no grant yet) | `IAM.ALREADY_STAFF` | userId | A-29 |
| `OffboardStaffMember` | security_admin | staffMemberId, endedOn | Actor ≠ subject | Revoke all grants (DR `ACCESS/revoke` each), revoke sessions, `offboarded` | `IAM.SELF_ACTION` | natural | A-29 |
| `RequestStaffAccess` | any staff | roleCode, clientScope, labOrgIds, fieldScope, fieldIds, days, justification, justificationRef | Days ≤ max; scope rule `IAM.SCOPE_TOO_BROAD` | Request `requested`; `iam.access_request.submitted` | `IAM.GRANT_TOO_LONG`, `IAM.SCOPE_TOO_BROAD` (422) | Idempotency-Key | A-29, any ops page |
| `WithdrawStaffAccessRequest` | requester | requestId | `requested` | `withdrawn` | `IAM.INVALID_STATE` | natural | A-29 |
| `GrantStaffAccess` | security_admin, manager with `staff_access:approve` | requestId, overrides (narrower only) | Approver ≠ requester; may narrow, never widen | Read-only role: grant + DR `ACCESS/grant` + `iam.staff_access.granted` + client audit; two-person role: `awaiting_second_approval` | `IAM.SELF_GRANT` (412), `IAM.WIDEN_NOT_ALLOWED` (422) | requestId | A-29 |
| `ApproveStaffAccessSecond` | `staff_access:approve`, different person (and team where required) | requestId | Differs from requester and first approver; conflict exclusions | Grant with `second_approver_staff_member_id`; DR `ACCESS/grant`; event; client audit | `IAM.SAME_APPROVER` (412) | requestId | A-29 |
| `DenyStaffAccess` | approver | requestId, note | `requested` or `awaiting_second_approval` | `denied`; audit | — | requestId | A-29 |
| `RevokeStaffAccess` | security_admin; grantee (self-relinquish) | grantId, reasonCode | Grant active | Revocation row; DR `ACCESS/revoke`; `iam.staff_access.revoked`; client audit; revoke ops sessions if no grant remains | `IAM.NOT_ACTIVE` | grantId | A-29 |
| `InvokeBreakGlass` | any active staff with aal2 | roleCode, labOrgIds, reasonCode, incidentRef, hours | Hours ≤ `iam.break_glass_max_hours`; role in `iam.break_glass_roles` | Grant `is_break_glass`; DR `ACCESS/break_glass`; `iam.break_glass.invoked`; clock `SLA-BREAK-GLASS-REVIEW` started via `platform.StartClock`; client audit | `IAM.BREAK_GLASS_NOT_ALLOWED` (412) | incidentRef + actor | A-29 |
| `OpenQuarterlyAccessReview` | system (cron) | periodLabel | No review for period | Review + items; `iam.access_review.opened` | — | periodLabel | A-29 |
| `ConfirmAccessReviewItem` / `RevokeAccessReviewItem` | reviewer | itemId, days? / reasonCode | Reviewer ≠ grantee; item `pending` | Superseding grant (DR `ACCESS/confirm`) or revocation (DR `ACCESS/revoke`); client audit | `IAM.SELF_ACTION`, `IAM.INVALID_STATE` | itemId | A-29 |
| `RequestDataExport` | practitioner (any user) | — | No open request; min interval | Request `requested`, `due_at`; `iam.data_export.requested` | `IAM.EXPORT_IN_PROGRESS` (409), `IAM.RATE_LIMITED` | open-request unique index | E-49, E-51 |
| `MarkDataExportReady` / `MarkDataExportFailed` | system (workflow) | requestId, fileId, sha256 / failureCode | `preparing` | `ready` + `iam.data_export.ready` / `failed` + alert | — | requestId + step key | E-49 |
| `DownloadDataExport` | owner | requestId | Recent step-up; `ready`; unexpired | Signed URL; `download_count`; audit `export` | `IAM.REAUTH_REQUIRED`, `IAM.LINK_EXPIRED` (410 as `precondition`) | n/a | E-49 |
| `ScheduleAccountDeletion` | owner | reasonChoice?, reasonText?, confirmText | Recent step-up; `confirmText = 'delete'`; sync `pay.GetPayOwed` (submitted, accepted and held, R-114); active placements check (`staffing.ListActivePlacements`) | Closure `blocked` or `scheduled`; `iam.account_deletion.scheduled` | `IAM.CONFIRMATION_MISMATCH` (422), `IAM.REAUTH_REQUIRED` | open-closure unique index | E-51 |
| `CancelAccountDeletion` | owner; support_agent on request | closureId | `blocked` or `scheduled` | `cancelled`; user status re-derived; `iam.account_deletion.cancelled` | `IAM.INVALID_STATE` | natural | E-51, every page banner |
| `ReevaluateAccountClosure` | system (event, daily job) | closureId | `blocked` or `scheduled` | Re-run blockers; may move `blocked` ↔ `scheduled` | — | closureId + day | E-51 |
| `ExecuteAccountDeletion` | system (hourly) | closureId | `scheduled`; cooling-off ended; `GetPayOwed = 0`; `platform.IsUnderLegalHold(practitioner)` read (R-122) | `executing`; revoke sessions; erase IAM PII not under hold (held rows deferred with a `held` receipt); DR `ACCOUNT/delete_on_request`; `iam.account_deletion.completed` with `closure_id` (R-123) | `IAM.CLOSURE_BLOCKED_PAY_OWED` (412, moves back to `blocked`) | closureId | — |
| `CompleteAccountDeletion` | system | closureId | Supabase user deleted (after-commit step succeeded) | `erasing`; `users.deleted_at`; `platform.RecordDeletionReceipt(kind = 'account_deletion', closure_id, module = 'iam', status)` | — | closureId | E-51 confirmation |
| `ConfirmAccountErasures` | system (job `iam.confirm_account_erasures`) | — | Closures in `erasing` | Per closure: every module in the eraser registry has a receipt → `closed`, `iam.account_deletion.erasure_confirmed`; missing after `iam.erasure_confirmation_alert_hours` → alert `data_owner`, C15 incident through 26, `erasure_alerted_at` (`35` R-123) | — | closureId + run | E-51 receipt page |
| `SetAccessLimited` | system (event) | userId or practitionerId, limited, sourceEventId | From `standing.status.changed`, after re-reading `standing.GetStandingStatus` | Set or clear `access_limited_at` (`limited: false` is the clear; one command, because the two are the same write and a stale "limited" is a C4 harm either way); audit | — | consumer receipt | limited-access shell |
| `DeclareConflict` / `EndConflictDeclaration` | staff; practitioner acting as Panel Lead or Referee | subjectType, subjectId, kind, note? / declarationId | Subject exists (owner query); declarer is the actor | Append `conflict_declarations` row; audit (R-085) | `VALIDATION`, `IAM.NOT_FOUND` | Idempotency-Key | A-29, E-45 |
| `MarkContactPointBouncing` | system (event) | contactPointId, sourceEventId | From `comms.message.bounced` | `is_bouncing = true`, `bouncing_since`; audit (R-049) | — | consumer receipt | E-50 |
| `RecordProtectiveLockRequirements` | system (event) | userId, lockId, requirements | From `ops.protective_lock.reviewed` | Stores the recovery requirements checked by `CompleteSignIn` after release (R-043) | — | consumer receipt | S-01, S-04 |
| `RecordAuthEmailSent` *(added in build, 37)* | system `iam.send_auth_email` (Send Email Hook, after the provider accepted the email) | userId?, attemptId, templateVersionId, providerMessageId | — | `iam.auth_email.sent` (template version and provider message id, never the code; 22 records the p0 message and counts the send budget, `35` R-165) | — | attemptId | S-01, S-02 |
| `RecordActorKindHeld` *(added in build, 37)* | system (event) | userId, actorKind | From `profile.practitioner.created` (§5.4), membership activation, staff-member creation | `users.actor_kinds_held` += kind; no change when already held | — | natural (set membership) | — |
| `ExpireGrants` (job) *(added in build, 37)* | system `iam.expire_grants` | batchSize | Grants past `expires_at` with no `iam.staff_access.expired` event yet | Per grant: `iam.staff_access.expired`; audit `permission_change` per tenant in scope, client-visible (C16, I-10-15) | — | the expired event per grant | A-29 |
| `ExpireLabInvitations` (job) *(added in build, 37)* | system `iam.expire_invitations` | batchSize | Invitations past `expires_at` still `pending` | Invitation `expired`; the pending membership `removed`; S-05 then says "ask the admin" (§3.5) | — | natural | L-21, S-05 |
| `ExpireGuestMemberships` (job) *(added in build, 37)* | system `iam.expire_guest_memberships` | batchSize | Guest memberships past `expires_at` still `active` | Membership `suspended`; lab sessions revoked; client-visible audit `guest_expired` (a guest's access always ends, L-03) | — | natural | L-21, L-03 |
| `ExpireApiKeys` (job) *(added in build, 37)* | system `iam.expire_api_keys` | batchSize | Keys past `expires_at` still `active` | Status `expired`; `iam.api_key.revoked` with `reason = 'expired'`; client-visible audit (I-10-12: keys always expire) | — | natural | L-17 |
| `CountContactCodeAttempt` *(added in build, 37)* | practitioner | contactPointId | Own contact point; a live challenge exists | `contact_point_challenges.attempt_count` += 1. Separate from `VerifyContactPoint` because a refused command rolls its own transaction back (37 §2) and an uncounted attempt would make the five-try limit unenforceable | — | natural | E-09 |
| `ProvisionLabOrgAccess` *(added in build, 37)* | system (event) | labOrgId | From `labs.lab_org.created` (§5.4) | Default `lab_access_policies` row for the tenant (email link on, Google off per `35` R-084); reports whether `labs.GetLabOrgSetup` could name the first admin to invite | — | consumer receipt | L-21 |
| `ApplyProtectiveLock` *(added in build, 37)* | system (event) | userId or practitionerId, lockId | From `ops.protective_lock.applied` (§5.4, `35` R-043) | `users.protective_lock_id`; revoke every session (`protective_lock`); audit | — | consumer receipt | S-01 |
| `ReleaseProtectiveLock` *(added in build, 37)* | system (event) | userId or practitionerId, lockId? | From `ops.protective_lock.released` (§5.4, `35` R-043) | Clear `users.protective_lock_id`; sign-in allowed again subject to `lock_recovery_requirements`; audit | — | consumer receipt | S-01 |
| `RecordSecurityEvent` *(added in build, 37)* | system (event) | userId or practitionerId, kind, occurredAt? | From `pay.payout_method.changed` (§5.4, `35` R-049) | Audit row on the user object with the change name only, never account details (E-50 "Recent security events") | — | consumer receipt | E-50 |
| `ReevaluateAccountClosures` (job) *(added in build, 37)* | system `iam.reevaluate_account_closures` | batchSize | Every `blocked` or `scheduled` closure | Per closure: re-run the blockers (`pay.GetPayOwed`, `staffing.ListActivePlacements`); may move `blocked` ↔ `scheduled`. The daily backstop behind `pay.balance.settled` and `staffing.placement.ended` | — | closure id + day | E-51 |
| `ExecuteAccountDeletions` (job) *(added in build, 37)* | system `iam.execute_account_deletions` | batchSize | Closures `scheduled` past `cooling_off_ends_at` | Per closure: the `ExecuteAccountDeletion` guard and effects; `CLOSURE_BLOCKED_PAY_OWED` is a normal outcome and returns the closure to `blocked` (C5) | — | closure id | — |
| `ExpireAccessRequests` (job) *(added in build, 37)* | system `iam.expire_access_requests` | batchSize | `requested` or `awaiting_second_approval` past `expires_at` | Status `expired`; the requester is notified | — | request id | A-29 |
| `LapseUnconfirmedReviewItems` (job) *(added in build, 37)* | system `iam.lapse_unconfirmed_review_items` | batchSize | `pending` items past the review's `due_at` | Items `lapsed`; each grant revoked (`review_not_confirmed`) with DR `ACCESS/revoke` by the job; closes the review when nothing is pending (A-29 "unconfirmed grants expire") | — | item id | A-29 |
| `StartDataExport` *(added in build, 37)* | system (`DataExportWorkflow` step 1) | requestId | Request `requested` or `failed` | Status `preparing`; `attempt_count` += 1 | — | requestId + attempt | E-49 |
| `ExpireDataExportLinks` (job) *(added in build, 37)* | system `iam.expire_data_export_links` | batchSize | `ready` past `link_expires_at` | Status `expired`; the file itself follows 26's `data_export` retention policy | — | request id | E-49 |
| `PurgeEphemeral` (job) *(added in build, 37)* | system `iam.purge_ephemeral` | batchSize | — | Hard-deletes expired `auth_throttles` and `sign_in_attempts`, consumed or expired `contact_point_challenges`, superseded `mfa_recovery_codes` and ended `session_contexts` past `iam.session_context_retention_days` (C15: a code hash has no reason to exist after it stops working) | — | table + hour | — |

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|
| `GetActorContext` | every request, every job | `ActorContext` (`00` §5.1) plus `mfaRequired`, `limited`, `sessionExpiresAt` | Own session only | all |
| `CheckPermission` | every module's `authorize` | boolean + missing requirement (e.g. `aal2`, project scope) | Evaluates the same rules as the RLS helpers | all |
| `GetSignInStatus` | S-02 poll | `sent`, `completed_elsewhere`, `expired` for the nonce cookie's attempt | Nonce cookie must match | S-02 |
| `GetGatedRouteContext` | S-05 | Context-tab text key from the route registry; invite org, role, locked email mask | Public; never personal data beyond the invite's own mask | S-05 |
| `GetSessionExpiry` | workspace, long forms | `idleExpiresAt`, `absoluteExpiresAt`, `extendable` | Own | S-10 |
| `ListSessions` | owner | Device label, city, last active, current flag | Own; staff `accounts:read_masked` | E-50 |
| `GetMfaStatus` | owner | Factors (type, created), recovery codes remaining, requirement and its reason | Own | S-04, E-50 |
| `GetSecurityEvents` | owner; support | Last 50 security events (sign-ins, new devices, MFA changes, export requests, pay-method changes recorded by 17) via `platform.GetAuditTrail(object = user)` | Own; staff masked | E-50 |
| `GetPrivacyOverview` | owner | Composite: retention schedule rows (`platform.ListRetentionPolicies` filtered to practitioner categories), deletion receipts about the user (`platform.ListDeletionReceipts`), export status, sharing settings link | Own | E-49 |
| `GetDataExportStatus` | owner | Status, `due_at`, `link_expires_at`, last export date | Own | E-49 |
| `GetAccountClosureStatus` | owner; every page banner | Status, blockers with amounts and dates, cooling-off end, receipt ref | Own; staff `accounts:read_masked` | E-51, all pages (banner) |
| `ListLabMembers` | lab_admin, members:read | Members with role, project scope, last active, status; invitations | Tenant `members:read` | L-21 |
| `GetLabAccessSettings` | lab_admin | Policy, SSO connections, domains and verification state, roles matrix | Tenant `org:configure` (read also for `security:read`) | L-21, L-20 |
| `ListStaffWithTenantAccess` | lab_admin, lab_security_reviewer | Staff display names, role, grant start and expiry, break-glass flag, for grants covering the tenant | Tenant `audit:read` or `members:read` (D-82) | L-21, L-19 |
| `ListApiKeys` | lab_admin, lab_engineer | Keys without secrets: prefix, scopes, projects, created by, last used and region, expiry, status | Tenant `api_keys:configure` | L-17 |
| `ListStaffGrants` | staff with `staff_access:read` | People, roles, scopes, last access, expiry, derived state | Staff only | A-29 |
| `ListAccessRequests` | approvers | Pending requests with requester, scope, justification | `staff_access:approve` | A-29 |
| `GetAccessReview` | reviewers, security_admin | Items assigned, progress, due date | Reviewer's items; `security_admin` all | A-29 |
| `ListTenantsWithoutAdmin` *(added in build, 37)* | system | Tenants with a provisioned policy but no active member and no live invitation — nobody can get in | System only | — |
| `GetRecoveryStatus` *(added in build, 19)* | staff (`accounts:read`), system | What the reviewer required after a protective lock and what 10 can confirm is done; the payout confirmation is 17's, so it answers `null` and stays outstanding (fail closed) | Staff only | A-21 |
| `GetRolesMatrix` | lab users, staff | Roles × permissions with scope notes | Lab roles to lab members; staff roles to staff | L-21, A-29 |
| `ListEligibleStaff` | 18 (`AssignAppealReviewer`), 16, 12 | Staff holding a permission in a client and field scope, active, aal2-capable | System and staff callers | A-24, A-14 |
| `GetContactPointConsents` | 22 | Channel availability and consent timestamps per user | System (22) only | E-48, S-29 |
| `GetDeliveryAddress` | 22 | The verified primary email or phone for one message | System (22) only; each call audited at `pii:direct` read | S-24–S-30 |
| `ExportPractitionerData` | `DataExportWorkflow` | IAM part of the export (`34` §9.4) | System | E-49 |
| `RequireRecentMfa(actor, maxAgeSeconds?)` | every module's step-up checks (21 restricted downloads, 26 audit export, 10's own sensitive commands) | ok, or `IAM.REAUTH_REQUIRED` with the step-up route; `maxAgeSeconds` may only be shorter than `iam.step_up_max_age_seconds` (600) (`35` R-081) | Own session | E-49, E-50, E-51, L-17, L-19, L-23 |
| `FindUserByContactHash(kind, value_sha256)` | 24 (`OpenTicketFromEmail` sender match) | A user id only when exactly one **verified** contact point matches; otherwise null (`35` R-070) | System only; audited | A-31 |
| `GetReportingLine(staff_member_id)` | 18 (`ComputeConflictExclusions`), 16, 19 | Manager chain of a staff member from `staff_members.manager_staff_member_id` (`35` R-085) | System and staff callers | A-24, A-12 |
| `ListDeclaredConflicts(user_id or subject)` | 18, 16, 19 | Active `conflict_declarations` for a declarer or about a subject (kinds only; no note text to other modules) (`35` R-085) | System and staff callers | A-24, A-12, E-45 |
| `ListContactPoints` *(added in build, 37)* | owner | Own contact points, masked, with status, bouncing flag and the two E-09 consents; whether phone verification is available (flag `iam.phone_verification`) | Own | E-09, E-50 |
| `ListOwnConflictDeclarations` *(added in build, 37)* | declarer | The actor's own declarations with their own note and whether each is still in force | Own (only the declarer ever sees the note) | A-29, E-45 |
| `ListStaffWithRole(role, field_id?)` *(added in build, 37)* | 19 | Staff holding a role, optionally narrowed to a field qualification; the same eligibility rules as `ListEligibleStaff` | System and staff callers | A-12 |
| `GetContactEmailHash(user_id)` *(added in build, 37)* | 12 | The keyed hash of the verified primary email, so an application intent recorded before the account existed can be matched to it; never the address | System only | E-01 |

### 5.3 Events published

Events marked *added* were not in `03` §3.1; `31` §3 is now the canonical registry (`35` R-031) and lists them all. **Consumers columns follow `35` R-032 to R-035:** the consumer's §5.4 (in code its `subscribers.ts`) is normative and this column is informational, regenerated from the subscriber registries; links with no handler in the consumer were struck; handlers the consumer runs were added. "22" means a notification type in 22's catalogue lists the event in `trigger_events` or `resolve_on_events` (22 is catalogue-driven, R-034; deploy check `comms.catalogue_complete` fails if a notice documented here has no type); staff alerts are `staff.` types. 25 is not a subscriber for A-01 tiles (queries, R-035).

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|
| `iam.user.created` | 1 | First verified sign-in | `user_id`, `signup_host`, `locale` | 11 (create practitioner when `signup_host = app`), 14; `is_urgent = true` so the after-commit relay nudge delivers it within seconds (`35` R-069) |
| `iam.mfa_factor.enrolled` | 1 | Factor verified | `user_id`, `factor_type` | 14, 22 (`security.mfa_changed`, integration round 2) |
| `iam.mfa_factor.removed` | 1 | Factor removed, recovery code used, staff reset | `user_id`, `reason` (`user`, `recovery_code`, `staff_reset`) | 22 (`security.mfa_changed` to all verified contact points, integration round 2), 25 (`RecordSignal`, R-048) |
| `iam.lab_member.invited` | 1 | Invitation created or resent | `lab_org_id`, `membership_id`, `invitation_id`, `role_code`, `kind`, `resend` | 22 (invite email; reads the address through `GetDeliveryAddress`) |
| `iam.lab_member.joined` | 1 | Invitation accepted or JIT | `lab_org_id`, `membership_id`, `user_id`, `role_code` | 22 (`lab.security_event`, S-30.7 admin notice, integration round 2) |
| `iam.lab_member.role_changed` | 1 | Role or scope changed | `lab_org_id`, `membership_id`, `from_role_code`, `to_role_code`, `project_scope` | 22 (`lab.security_event`) |
| `iam.lab_member.suspended` | 1 | Suspended, guest expired or removed | `lab_org_id`, `membership_id`, `removed` | 22 (`lab.security_event`), 24 |
| `iam.api_key.created` | 1 | Key created or rotated | `lab_org_id`, `api_key_id`, `scopes`, `expires_at`, `rotated_from_id` (null for a key that was created rather than rotated) | 22 (`lab.security_event` admin notice, integration round 2) |
| `iam.api_key.revoked` | 1 | Revoked or expired | `lab_org_id`, `api_key_id`, `reason` | 22 (`lab.security_event`, integration round 2) |
| `iam.staff_access.granted` | 1 | Grant inserted | `grant_id`, `staff_member_id`, `role_code`, `client_scope`, `client_lab_org_ids`, `field_scope`, `field_ids`, `expires_at`, `is_break_glass` | 22 (`staff.access_changed` grantee notice, integration round 2), 25 (A-27 two-person coverage) |
| `iam.staff_access.revoked` | 1 | Revocation inserted | `grant_id`, `staff_member_id`, `kind` | 18, 22 (`staff.access_changed`), 24, 25 |
| `iam.staff_access.expired` | 1 | Grant passed `expires_at` | `grant_id`, `staff_member_id` | 18, 22 (`staff.access_changed`), 24, 25 |
| `iam.break_glass.invoked` | 1 | Break-glass grant | `grant_id`, `staff_member_id`, `client_lab_org_ids`, `incident_ref`, `clock_id` | 22 (`lab.break_glass_access` to client security contacts, integration round 2), 25 (post-hoc review) |
| `iam.contact_point.verified` | 1 | Email or phone verified | `user_id`, `contact_point_id`, `kind`, `channel`, `consent_security_messages`, `consent_alerts` | 12 (checklist step) |
| `iam.data_export.requested` *added* | 1 | Export requested | `request_id`, `user_id`, `due_at` | own (`DataExportWorkflow`) |
| `iam.data_export.ready` | 1 | Archive stored | `request_id`, `user_id`, `link_expires_at` | 22 (notice), 24 (closes linked privacy request) |
| `iam.account_deletion.scheduled` | 1 | Closure created | `closure_id`, `user_id`, `practitioner_id` (null for an account with no practitioner record), `blocked`, `cooling_off_ends_at` | 14 (`is_deletion_pending`, excluded from matching, `35` R-059), 17 (closure guard context), 22 (confirmation email) |
| `iam.account_deletion.cancelled` | 1 | Closure cancelled | `closure_id`, `user_id` | 14 (clear `is_deletion_pending`, R-059), 17, 22 |
| `iam.account_deletion.completed` | 1 | IAM has executed the deletion; erasure fan-out begins (`35` R-123) | `closure_id`, `user_id`, `practitioner_id` (null for an account with no practitioner record) | Generated from the eraser registry (R-124): 11, 12, 14, 15, 16, 17, 18, 19, 22, 23, 24, 25, 26 |
| `iam.account_deletion.erasure_confirmed` *added* | 1 | Every registered eraser has a deletion receipt for the closure | `closure_id`, `receipt_count`, `held_count`, `scheduled_count` | a/a only (A-27 C15 evidence reads closures through queries) |
| `iam.auth_email.sent` *added* | 1 | Sign-in email handed to Resend | `user_id` (null for new addresses), `template_version_id`, `provider_message_id`, `attempt_id` | 22 (message log and delivery matching; `35` R-165) |
| `iam.sign_in.new_device` *added* | 1 | Sign-in from an unseen device | `user_id`, `session_context_id`, `device_label`, `city_region` | 22 ("New sign-in" email, E-50 entry point; `35` R-044) |
| `iam.unrecognised_sign_in.reported` *added* | 1 | User answers "No, this wasn't me" | `user_id`, `session_context_id` | 22 (`security.unrecognised_sign_in`, integration round 2), 25 (`RecordSignal`, may apply a protective lock, R-048) |
| `iam.access_request.submitted` *added* | 1 | Staff request created or reaches second stage | `request_id`, `role_code`, `stage` | 22 (`staff.access_request` approver notice, integration round 2) |
| `iam.access_review.opened` *added* | 1 | Quarterly review opened | `review_id`, `period_label`, `due_at` | 22 (`staff.access_review_opened` reviewer notice, integration round 2) |
| `iam.sso_connection.changed` *added* | 1 | SSO connection activated, enforced or disabled | `lab_org_id`, `sso_connection_id`, `status`, `is_enforced` | 22 (`lab.security_event` admin notice, integration round 2), 26 (`RefreshTenantSecurityProfile`, `35` R-022) |

Struck per R-032 (no handler in the consumer): 22 from `iam.user.created` and `iam.contact_point.verified` (22 re-reads consents at send time); 13 from `iam.lab_member.joined` and `.suspended`; 21 from `iam.api_key.revoked` (authentication already refuses a revoked key); 24 from `iam.staff_access.granted`; 25 from `iam.mfa_factor.enrolled` and `iam.access_review.opened` (A-01 and A-27 read through queries, R-035).

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|
| `labs.lab_org.created` | 13 | `onLabOrgCreated` | `lab_access_policies` default row; `InviteLabMember` for the first admin (system) using `labs.GetLabOrgSetup` | Retry with backoff; dead-letter alerts supply ops (no admin = no portal access) |
| `standing.status.changed` | 18 | `onStandingStatusChanged` | `standing.GetStandingStatus` → `SetAccessLimited` or `ClearAccessLimited` | Retry; on dead letter the user keeps the previous shell and an ops alert fires (a stale "limited" is a C4 harm) |
| `pay.balance.settled` | 17 | `onPayBalanceSettled` | `ReevaluateAccountClosure` for a `blocked` closure | Retry; the daily re-evaluation job is the backstop |
| `profile.practitioner.created` *added* | 11 | `onPractitionerCreated` | Add `practitioner` to `users.actor_kinds_held` | Retry; idempotent |
| `staffing.placement.ended` *added* | 14 | `onPlacementEnded` | `ReevaluateAccountClosure` when an `active_engagement` blocker exists | Retry; daily job backstop |
| `ops.protective_lock.applied` *added* | 25 | `onProtectiveLockApplied` | Set `users.protective_lock_id`; revoke all sessions (`protective_lock`); refuse new `app` sessions while locked | Retry immediately (high-priority, `is_urgent`); dead letter pages the founder |
| `ops.protective_lock.reviewed` *added* | 25 | `onProtectiveLockReviewed` | `RecordProtectiveLockRequirements`: store the recovery requirements the reviewer set (`35` R-043) | Retry; until it succeeds the lock stays applied (fail closed) |
| `ops.protective_lock.released` *added* | 25 | `onProtectiveLockReleased` | Clear `users.protective_lock_id`; sign-in allowed again, subject to `lock_recovery_requirements` (`35` R-043; replaces the assumed `ops.protective_lock.lifted`) | Retry; dead letter alerts `ts_lead` (a person kept out after release is a harm) |
| `pay.payout_method.changed` *added* | 17 | `onPayoutMethodChanged` | Record an E-50 security event (audit row on the user object, `action = payout_method_changed`, no account details) (`35` R-049) | Retry; idempotent on event id |
| `comms.message.bounced` *added* | 22 | `onMessageBounced` | `MarkContactPointBouncing`: `contact_points.is_bouncing = true` (`35` R-049) | Retry; idempotent |
| `iam.data_export.requested` | 10 (self) | `DataExportWorkflow.start` | Starts the workflow | Workflow retries per step |

Not consumed (struck per `35` R-049): `support.privacy_request.opened` (staff fulfil privacy requests through 10's commands) and `content.legal_document.published` / `.effective` (legal acknowledgement prompts are v1).

## 6. Permissions and RLS policies

### 6.1 Role × action matrix

Columns: `prac` practitioner; `l_adm` lab_admin; `l_eng` lab_engineer; `l_sec` lab_security_reviewer; `l_oth` other lab roles; `sup` support_agent; `sec` security_admin; `mgr` staff manager holding `staff_access:approve`; `stf` any active staff; `system`.

| Action | prac | l_adm | l_eng | l_sec | l_oth | sup | sec | mgr | stf | system |
|---|---|---|---|---|---|---|---|---|---|---|
| RequestSignIn, CompleteSignIn | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| Enroll/RemoveMfaFactor, RegenerateRecoveryCodes, RevokeSession, ListSessions, GetSecurityEvents | own | own | own | own | own | own | own | own | own | — |
| ResetMfaForUser | — | — | — | — | — | — | ✓ | — | — | — |
| Add/Verify/RemoveContactPoint | own | own | own | own | own | — | — | — | — | — |
| InviteLabMember, ChangeLabMemberRole, Suspend/Reinstate/RemoveLabMember, SetLabAccessPolicy, SSO commands | — | ✓ | — | — | — | — | — | — | — | first admin invite only |
| ListLabMembers | — | ✓ | — | ✓ | PM only | scoped (masked) | scoped | — | — | — |
| ListStaffWithTenantAccess | — | ✓ | — | ✓ | — | — | ✓ | — | — | — |
| Create/Rotate/RevokeApiKey, ListApiKeys | — | ✓ | ✓ | — | — | — | revoke (incident) | — | — | expire |
| CreateStaffMember, OffboardStaffMember | — | — | — | — | — | — | ✓ | — | — | — |
| RequestStaffAccess, WithdrawStaffAccessRequest | — | — | — | — | — | own | own | own | own | — |
| GrantStaffAccess | — | — | — | — | — | — | ✓ (not own) | ✓ (not own) | — | — |
| ApproveStaffAccessSecond | — | — | — | — | — | — | 2p | 2p | — | — |
| RevokeStaffAccess | — | — | — | — | — | own (relinquish) | ✓ | ✓ | own (relinquish) | lapse |
| InvokeBreakGlass | — | — | — | — | — | — | ✓ | — | listed roles | — |
| Confirm/RevokeAccessReviewItem | — | — | — | — | — | — | ✓ (not own) | ✓ (not own) | — | lapse |
| ListStaffGrants, GetRolesMatrix (staff) | — | — | — | — | — | — | ✓ | ✓ | own grants | ✓ |
| RequestDataExport, DownloadDataExport | own | own | own | own | own | — | — | — | — | — |
| Schedule/CancelAccountDeletion | own | own | own | own | own | cancel on request | — | — | — | — |
| Execute/CompleteAccountDeletion, ReevaluateAccountClosure, ConfirmAccountErasures | — | — | — | — | — | — | — | — | — | ✓ |
| GetAccountClosureStatus | own | own | own | own | own | masked | masked | — | — | ✓ |
| ListEligibleStaff, GetDeliveryAddress, GetContactPointConsents, FindUserByContactHash | — | — | — | — | — | — | — | — | — | ✓ |
| GetReportingLine, ListDeclaredConflicts | — | — | — | — | — | — | ✓ | ✓ | — | ✓ |
| DeclareConflict, EndConflictDeclaration | own (Panel Lead, Referee) | — | — | — | — | own | own | own | own | — |

Staff role → IAM permission mapping: `security_admin` holds `staff_access:approve`, `staff_access:configure`, `accounts:reveal_pii`, `accounts:write`; `support_agent` holds `accounts:read_masked`, `accounts:write` (cancel deletion on request, resend invitation), `lab_members:read` (scoped); every staff role holds `staff_access:write` and `staff_access:read` for their own grants. A manager receives `staff_access:approve` through a grant like any other permission (time-bound).

### 6.2 RLS policies

Every table: `enable row level security` and `force row level security`. These policies apply to server queries only: `db.withActor` sets role and claims, and browsers never query tables because the Data API exposes no schema (`35` R-071). Writer policies (`for insert/update to writer_iam`) exist on every mutable table and are omitted below except where unusual; append-only tables have only insert grants and the `platform.forbid_mutation()` trigger. `app_system` has `select using (true)` on all IAM tables (jobs).

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|
| iam.users | users__select__owner | select | authenticated | `id = (select app.uid())` |
| iam.users | users__select__staff | select | authenticated | `(select app.staff_can('accounts:read_masked'))` (columns masked by the query layer) |
| iam.users | users__update__owner_prefs | update | authenticated | `id = (select app.uid())` with check limited by column grant to (`locale`, `time_zone`) |
| iam.contact_points | contact_points__select__owner | select | authenticated | `user_id = (select app.uid())` |
| iam.contact_points | contact_points__select__staff | select | authenticated | `(select app.staff_can('accounts:reveal_pii'))` — reading `value_normalised` goes through `RevealPii` (26 audit) |
| iam.contact_point_challenges | contact_point_challenges__select__none | select | authenticated | `false` (system only) |
| iam.session_contexts | session_contexts__select__owner | select | authenticated | `user_id = (select app.uid())` |
| iam.session_contexts | session_contexts__select__auth_hook | select | supabase_auth_admin | `true` (column grant: `session_id`, `actor_kind`, `lab_org_id`, `revoked_at`) |
| iam.session_contexts | session_contexts__select__staff | select | authenticated | `(select app.staff_can('accounts:read_masked'))` |
| iam.mfa_recovery_codes | mfa_recovery_codes__select__none | select | authenticated | `false` |
| iam.auth_throttles, iam.sign_in_attempts | `<table>__select__none` | select | authenticated, anon | `false` |
| iam.roles, iam.permissions, iam.role_permissions | `<table>__select__authenticated` | select | authenticated | `status = 'active'` (roles); `true` (others); built-in rows written only by migration (login role `migrator`, `35` R-073) |
| iam.lab_access_policies | lab_access_policies__select__tenant | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'members:read')) or (select app.has_lab_permission(lab_org_id, 'security:read'))` |
| iam.lab_memberships | lab_memberships__select__self | select | authenticated | `user_id = (select app.uid())` |
| iam.lab_memberships | lab_memberships__select__tenant | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'members:read'))` |
| iam.lab_memberships | lab_memberships__select__staff | select | authenticated | `(select app.staff_can('lab_members:read', lab_org_id))` |
| iam.lab_membership_projects | lab_membership_projects__select__tenant | select | authenticated | same as memberships via `lab_org_id` |
| iam.lab_invitations | lab_invitations__select__tenant | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'org:configure'))` |
| iam.sso_connections, iam.sso_connection_domains | `<table>__select__tenant` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'org:configure')) or (select app.has_lab_permission(lab_org_id, 'security:read'))` |
| iam.sso_connection_domains | sso_connection_domains__select__discovery | select | app_system | `true` (S-01 discovery runs as system inside `RequestSignIn`) |
| iam.api_keys, iam.api_key_projects | `<table>__select__tenant` | select | authenticated | `(select app.has_lab_permission(lab_org_id, 'api_keys:configure'))`; `secret_sha256` has no column grant to `authenticated` |
| iam.api_keys | api_keys__select__staff | select | authenticated | `(select app.staff_can('lab_members:read', lab_org_id))` |
| iam.staff_members | staff_members__select__staff | select | authenticated | `(select app.actor_kind()) = 'staff'` (staff directory is visible to staff) |
| iam.staff_members | staff_members__select__tenant_view | select | authenticated | `exists (active grant covering a tenant where app.has_lab_permission(tenant, 'audit:read'))` — exposes only `display_name`, `team`, `is_external` through the `ListStaffWithTenantAccess` view (D-82) |
| iam.access_requests | access_requests__select__own | select | authenticated | `requester_staff_member_id = app.staff_member_id()` |
| iam.access_requests | access_requests__select__approver | select | authenticated | `(select app.staff_can('staff_access:approve'))` |
| iam.access_grants, iam.access_grant_revocations | `<table>__select__own` / `__select__approver` | select | authenticated | own `staff_member_id`, or `staff_access:read` |
| iam.access_grants | access_grants__insert__writer | insert | writer_iam | `true`; no update/delete policy; trigger `access_grants__append_only` |
| iam.access_reviews, iam.access_review_items | `<table>__select__reviewer` | select | authenticated | `reviewer_staff_member_id = app.staff_member_id() or app.staff_can('staff_access:approve')` |
| iam.account_closures | account_closures__select__owner | select | authenticated | `user_id = (select app.uid())` |
| iam.account_closures | account_closures__select__staff | select | authenticated | `(select app.staff_can('accounts:read_masked'))` |
| iam.data_export_requests | data_export_requests__select__owner | select | authenticated | `user_id = (select app.uid())` |
| iam.conflict_declarations | conflict_declarations__select__owner | select | authenticated | `user_id = (select app.uid())` |
| iam.conflict_declarations | conflict_declarations__select__staff | select | authenticated | `(select app.staff_can('staff_access:read'))` |
| iam.conflict_declarations | conflict_declarations__insert__writer | insert | writer_iam | `true`; no update/delete policy; trigger `conflict_declarations__append_only` |

Cross-tenant denial tests exist for every tenant table (`lab_memberships`, `lab_membership_projects`, `lab_invitations`, `lab_access_policies`, `sso_connections`, `sso_connection_domains`, `api_keys`, `api_key_projects`). A helper `app.staff_member_id()` (stable, security definer) maps `app.uid()` to the active staff member.

## 7. Background jobs and schedules

All jobs run as actor `system` through IAM commands (`01` §8 schedule path), are `platform.schedules` rows declared in `jobs.ts` and dispatched by 26's single minute dispatcher (`26_platform.md` §4.4, ADR-0020, `35` R-140). Cron expressions are UTC; daily jobs use jittered minutes. Workflow classes are the PascalCase of the starting job name (`DataExportWorkflow` is kept as the alias of `iam.data_export`); the queue `iam-after-commit` is declared once by 26 with its own DLQ, and each IAM consumer's `maxAttempts` is at most 10 (`platform.consumer_max_attempts`, `35` R-134).

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|
| `iam.expire_grants` | `*/5 * * * *` | grant id | Emits `iam.staff_access.expired` and the client-visible audit row for grants past `expires_at` (access already ended because helpers read the clock) | Retry; alert if lag > 30 min |
| `iam.notify_expiring_grants` | `43 7 * * *` | grant id + threshold | Notices to grantee and manager 14 and 3 days before expiry (via event `iam.staff_access.granted`'s sibling notification in 22) | Retry next day |
| `iam.open_quarterly_access_review` | `52 8 1 1,4,7,10 *` | `period_label` | `OpenQuarterlyAccessReview` | Alert `security_admin` on failure; review must open the same day |
| `iam.lapse_unconfirmed_review_items` | `11 6 * * *` | item id | Lapses `pending` items after `due_at` and revokes grants with DR | Retry; failures alert, the grant is still bounded by its own expiry |
| `iam.expire_access_requests` | `7 * * * *` | request id | `requested`/`awaiting_second_approval` past `expires_at` → `expired` | Retry |
| `iam.invite_pending_first_admins` | `19 * * * *` | lab org id | Invites the first `lab_admin` of any tenant nobody can reach, from `labs.GetLabOrgSetup`; a flow, because minting an invitation token needs `random`, `hasher` and `email`, which a command environment does not have. A tenant with no admin registered yet is a normal state and is looked at again next hour | Retry; a tenant still unreachable after 24 h raises a support task |
| `iam.expire_invitations` | `9 * * * *` | invitation id | `pending` past `expires_at` → `expired`; membership `removed` | Retry |
| `iam.expire_guest_memberships` | `13 * * * *` | membership id | Guests past `expires_at` → `suspended`; sessions revoked | Retry; alert if a guest stays active > 1 h past expiry |
| `iam.expire_api_keys` | `*/5 * * * *` | api key id | `active` past `expires_at` → `expired`; `iam.api_key.revoked` | Retry; authentication already refuses expired keys |
| `iam.notify_expiring_api_keys` | `31 7 * * *` | key id + threshold | 14-day notice to creator and admins (L-17 banner reads the date directly) | Retry |
| `iam.reevaluate_account_closures` | `21 5 * * *` and on `pay.balance.settled`, `staffing.placement.ended` | closure id + day | `ReevaluateAccountClosure` | Retry; a closure stuck in `blocked` > 60 days raises a support task |
| `iam.execute_account_deletions` | `25 * * * *` | closure id | `ExecuteAccountDeletion` for `scheduled` closures past cooling-off | `CLOSURE_BLOCKED_PAY_OWED` is a normal outcome (back to `blocked`); other failures alert |
| `iam.complete_account_deletions` | queue `iam-after-commit` | closure id | `AuthAdminPort.deleteUser`, then `CompleteAccountDeletion` | Exponential retry, at most 10 attempts spread over 24 h (R-134); dead letter pages the founder (account half-deleted is a C15 incident) |
| `iam.confirm_account_erasures` | `*/15 * * * *` | closure id + run | `ConfirmAccountErasures`: `erasing` → `closed` when every registered eraser has a receipt; emits `iam.account_deletion.erasure_confirmed` (`35` R-123) | Missing receipts after `iam.erasure_confirmation_alert_hours` (24) alert `data_owner` and open a C15 incident; covered by heartbeat H3 as commitment-critical |
| `iam.after_commit_auth_calls` | queue `iam-after-commit` | outbox event id | `signOut(session)`, `deleteFactor`, SSO provider changes requested by committed commands | Retry; until it succeeds, `app.actor_kind()` already treats revoked sessions as anonymous |
| `iam.data_export` (`DataExportWorkflow`) | event `iam.data_export.requested` | request id + exporter step key | Calls every registered exporter (R-125), zips, registers file, `MarkDataExportReady` | Per-step retry; `MarkDataExportFailed` after `iam.data_export_max_attempts`; alert |
| `iam.watch_data_export_due` | `*/15 * * * *` | request id | Alerts ops 6 h before `due_at` for any request not `ready` | — |
| `iam.expire_data_export_links` | `35 * * * *` | request id | `ready` past `link_expires_at` → `expired` (file deletion is 26's retention policy `data_export`) | Retry |
| `iam.verify_sso_domains` | `41 * * * *` | domain id + hour | Re-checks DNS for domains in `verifying`, up to 72 h | Stops after 72 h with an admin notice |
| `iam.prune_unconfirmed_auth_users` | `17 3 * * *` | auth user id | Deletes Supabase users unconfirmed for > `iam.unconfirmed_auth_user_ttl_hours` (S-01 no orphan accounts) | Retry next day |
| `iam.reconcile_auth_users` | `27 3 * * *` | date | Reports confirmed `auth.users` without `iam.users`, and the reverse; never auto-deletes | Ops alert on any mismatch |
| `iam.purge_ephemeral` | `47 * * * *` | table + hour | Hard-deletes expired `auth_throttles`, `sign_in_attempts`, `contact_point_challenges`, superseded recovery codes, ended `session_contexts` older than retention | Retry |
| `iam.mfa_policy_audit` | `37 6 1 * *` | month | Lists staff, required-MFA lab roles, Referees and Restricted-tier practitioners without a factor (01 §3.1 monthly check; R-080) | Report to `security_admin`; feeds A-27 C16 evidence |

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|
| Supabase Auth (OTP, Google OAuth, TOTP MFA) | out and in | `AuthPort` (client SDK on the server) | Email OTP request and verification, OAuth, MFA enrol and verify, sessions | Provider down → S-07 with the `dependency` state on S-01; existing sessions keep working until JWT expiry | Free: 50,000 MAU, basic MFA, auth hooks; built-in SMTP is 2/hour so the Send Email Hook is mandatory (`02` trap 4). Pro at first pay run (row 5/6) |
| Supabase Auth admin API | out | `AuthAdminPort` | `deleteUser`, `mfa.deleteFactor`, `signOut`, SSO provider CRUD; called only from after-commit jobs and the Send Email Hook handler; every call writes `RecordAudit` | Retries from the after-commit queue; revocation is already effective through `app.actor_kind()` | Per-purpose Supabase secret key `SUPABASE_AUTH_ADMIN_KEY`, loaded only inside this adapter; never used for PostgREST, RPC, SQL or Realtime; the legacy `service_role` JWT is disabled when per-purpose keys exist **[verify at project creation]**, otherwise one key is loaded by both ports (10's `AuthAdminPort`, 26's `StorageAdminPort`) only. CI import fence fails if the key name or the admin client constructor appears outside the two adapters (`35` R-072, ADR-0016; Q-10-2 resolved) |
| Supabase custom access token hook | in | `iam.custom_access_token_hook` (SQL function) | `session_id` → `actor_kind`, `practitioner_id` | Hook error blocks token issuance: fail closed, S-07 | Included on Free |
| Supabase Send Email Hook | in | `/api/webhooks/supabase-auth/send-email` | Link, OTP, email (transient, not stored) | Error returned to Supabase; S-01 shows retry | Included on Free |
| Supabase SAML SSO | out and in | `AuthAdminPort` + Supabase SSO flow | IdP metadata, assertions mapped to memberships (ACL) | IdP error shown with its message (L-21) | Pro only, 50 SSO MAU included then $0.015/MAU (`02` row 6, OI-2); flag `iam.lab_sso` |
| Resend (sign-in email only; other mail goes through 22) | out | `EmailPort` (shared adapter, owned by 22's infra) | Rendered sign-in email | Send failure → hook error, user retries; alert | 3,000/month and **100/day** on Free (`02` row 9, trap 5): sign-in emails count. Trigger: Resend Pro when daily sends > 80 (already in `02`) |
| Cloudflare Turnstile | in | `BotCheckPort` | Token verification on S-01 and E-09 | Verification API down → allow with stricter throttle (logged) | Free, unlimited (`02` row 14) |
| Cloudflare Workers rate-limit binding + KV | internal | `RateLimitPort` (26's port, `35` R-088) | Per-IP and per-email auth counters at the edge | Eventual consistency; Postgres `auth_throttles` is authoritative for auth throttles; all other limits are 26 policies through `CheckRateLimit` | Included in Workers Paid (`02` row 13) |
| Cloudflare request geolocation (`request.cf`) | in | `GeoPort` | Country and city for `ip_city_region`; the IP itself is never stored | Missing → "Unknown location" | Free |
| Cloudflare Access (ops host) | in | Edge middleware JWT verification | `Cf-Access-Jwt-Assertion` for `ops.` and previews, verified against the team JWKS (signature, audience, issuer, expiry) and bound to the staff user's email (`35` R-082); MVP login is a one-time PIN to an allowlisted address plus Supabase TOTP (R-083) | Missing, invalid or mismatched assertion → session revoked on `ops.` | Free up to 50 users [3P] (`02` row 4); ADR-0011. Hardware keys when the second staff member joins; IdP (Google Workspace) at the first hire |
| DNS over HTTPS (Cloudflare 1.1.1.1) | out | `DnsPort` | TXT lookups for SSO domain verification | Retry hourly for 72 h | Free |
| SMS / WhatsApp provider (v1) | out | `SmsPort` | Phone verification codes | Flag off until contracted; E-09 step hidden or optional | Pay-per-use, chosen by ADR (`02` row 34, D-52) |
| 17 Pay | sync query | `pay.GetPayOwed` | Owed amount, currency, expected pay date | Error or timeout → closure `blocked` (fail closed, C5) | — |
| 18 Standing | sync query + kernel | `standing.GetStandingStatus`, `standing.RecordDecision` | Account-scope restriction flag; DRs for `ACCESS/*`, `ACCOUNT/*` | Kernel failure aborts the command | — |
| 13 Labs | sync query | `labs.GetLabOrgSetup` (13 §5.2, `35` R-070), `labs.ListProjects` | First admin contact; project list for scope pickers | Retry on event; L-21 shows projects unavailable | — |
| 14 Staffing | sync query | `staffing.ListActivePlacements` (14 §5.2, `35` R-070) | Active placement count for closure blockers and MFA tier rule | Error → blocker `engagements_unknown` (fail closed) | — |
| 22 Communications | sync query | `comms.PreviewTemplate` | Rendered sign-in email | Template missing → fallback plain template compiled into the app, logged | — |
| 26 Platform | kernel | `RecordAudit`, `RegisterUpload`, `FinaliseUpload`, `IssueSignedUrl`, `StartClock`, `RecordDeletionReceipt`, `IsUnderLegalHold`, `CheckRateLimit`, `getParameter` | Audit rows, export files, signed URLs, break-glass clock, receipts, legal-hold checks before erasure (R-122), parameters | Kernel failure aborts the command | — |

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|
| S-01 | Sign in / sign up | MVP | Primary | `GetGatedRouteContext` (context tab) | `RequestSignIn`, `CompleteSignIn` (OAuth/SSO return) |
| S-02 | Magic link / code sent | MVP | Primary | `GetSignInStatus` | `RequestSignIn` (resend), `CompleteSignIn` (code) |
| S-03 | Link expired or used | MVP | Primary | `GetSignInStatus` (reason, masked address) | `RequestSignIn` (resend via `attemptId`) |
| S-04 | MFA setup and challenge | MVP | Primary | `GetMfaStatus` | `EnrollMfaFactor`, `UseRecoveryCode`, `RegenerateRecoveryCodes` |
| S-05 | Gated route with context | MVP | Primary | `GetGatedRouteContext` | `RequestSignIn`, `AcceptLabInvitation` |
| S-10 | Session expired mid-brief | MVP | Primary (state preservation is 15's) | `GetSessionExpiry` | `RequestSignIn`, `CompleteSignIn`, `ExtendSession` |
| E-09 | Phone verification | MVP (behind `iam.phone_verification` until an SMS provider is contracted) | Primary | `GetMfaStatus` (none), contact point state | `AddContactPoint`, `VerifyContactPoint` |
| E-49 | Settings: privacy and data | MVP | Primary (requests → 24) | `GetPrivacyOverview`, `GetDataExportStatus` | `RequestDataExport`, `DownloadDataExport`; `support.OpenPrivacyRequest` for correct/restrict/object |
| E-50 | Settings: security | MVP | Primary | `ListSessions`, `GetMfaStatus`, `GetSecurityEvents` | `EnrollMfaFactor`, `RemoveMfaFactor`, `RegenerateRecoveryCodes`, `RevokeSession`, `RevokeOtherSessions`, `ReportUnrecognisedSignIn`, `RemoveContactPoint` |
| E-51 | Delete account | MVP | Primary | `GetAccountClosureStatus` | `ScheduleAccountDeletion`, `CancelAccountDeletion` |
| L-17 | API keys and integrations | v1 | Primary (webhooks section → 22, bucket connections → 21) | `ListApiKeys` | `CreateApiKey`, `RotateApiKey`, `RevokeApiKey` |
| L-21 | Access control (users, roles, SSO) | MVP | Primary | `ListLabMembers`, `GetLabAccessSettings`, `GetRolesMatrix`, `ListStaffWithTenantAccess` | `InviteLabMember`, `ResendLabInvitation`, `RevokeLabInvitation`, `ChangeLabMemberRole`, `SuspendLabMember`, `ReinstateLabMember`, `RemoveLabMember`, `SetLabAccessPolicy`, SSO commands |
| A-29 | Staff access and audit | MVP | Primary (Access log tab reads 26's `GetAuditLog`) | `ListStaffGrants`, `ListAccessRequests`, `GetAccessReview`, `GetRolesMatrix`, `platform.GetAuditLog` | `RequestStaffAccess`, `GrantStaffAccess`, `ApproveStaffAccessSecond`, `DenyStaffAccess`, `RevokeStaffAccess`, `InvokeBreakGlass`, `ConfirmAccessReviewItem`, `RevokeAccessReviewItem`, `CreateStaffMember`, `OffboardStaffMember`, `ResetMfaForUser` |
| E-05 | Application status (phone step row) | MVP | Contributes | contact point state via `GetMfaStatus`/consents | — |
| E-15 and all app pages | Home and shell | MVP | Contributes (deletion banner, limited shell) | `GetActorContext`, `GetAccountClosureStatus` | `CancelAccountDeletion` |
| L-03 | SOW and approval | MVP | Contributes (guest signer membership) | — | `InviteLabMember` (kind guest) |
| L-19 | Audit log | MVP | Contributes (grant, revoke, break-glass and login rows) | `ListStaffWithTenantAccess` | — |
| L-20 | Security and data handling | MVP | Contributes (MFA and SSO policy line) | `GetLabAccessSettings` | — |
| A-01 | Ops home | MVP | Contributes (grants expiring, access requests waiting) | `ListAccessRequests` counts | — |
| D-66 "Settings index" | Settings index | MVP candidate | Primary | `GetMfaStatus`, `GetAccountClosureStatus` | — |
| D-66 "Limited-access shell" | Limited-access shell | MVP candidate | Primary (shell), 18 (content) | `GetActorContext` | — |

## 10. Invariants and edge cases

### 10.1 Invariants

Test IDs use the canonical `<owner>.<segments>` form (`iam.…`; ADR-0027, `35` R-146); the registry normalises the legacy `iam_` spelling with a warning.

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|
| I-10-01 | No account reaches `executing` or `deleted` while `pay.GetPayOwed` is above zero or unknown (C5, X7) | Domain (`ScheduleAccountDeletion`, `ExecuteAccountDeletion` re-check), state machine | `iam.closure_blocked_while_pay_owed`, `iam.closure_fails_closed_when_pay_unknown`, `iam.execute_rechecks_pay_owed` |
| I-10-02 | Every staff grant has an expiry no later than `starts_at + iam.staff_grant_max_days` (break-glass: `iam.break_glass_max_hours`) | DB not null + check; domain cap | `iam.grant_requires_expiry`, `iam.grant_capped_at_max_days` |
| I-10-03 | Granting a two-person role needs two distinct approvers, neither of whom is the grantee | DB checks on `access_grants`; domain | `iam.grant_above_read_requires_two_people`, `iam.no_self_grant` |
| I-10-04 | Grants and revocations are never updated or deleted | Append-only trigger, insert-only grants | `iam.access_grants_append_only` |
| I-10-05 | Staff permissions apply only to `aal2` sessions on the `ops.` host with an active staff member | `app.staff_can` | `iam.staff_rls_requires_aal2` |
| I-10-06 | Revocation is immediate for server requests and Realtime (`35` R-071; browsers have no PostgREST access) | `GetActorContext` + `app.actor_kind()` | `iam.revoked_session_reads_nothing` |
| I-10-07 | Under an account-scope restriction, Pay, Standing, Help, Data and Delete routes stay reachable (C4, D-04) | Constant allowlist in domain; no flag reads | `iam.limited_shell_keeps_pay_and_standing` |
| I-10-08 | A tenant always has at least one active `lab_admin` | Trigger `lab_memberships__last_admin_guard` + domain | `iam.last_admin_cannot_be_removed` |
| I-10-09 | Sign-in responses do not reveal whether an email has an account | Identical S-02 rendering and timing padding | `iam.sign_in_enumeration_safe` |
| I-10-10 | No `iam.users` row exists without a verified sign-in | `CompleteSignIn` is the only insert path | `iam.user_created_only_after_verification` |
| I-10-11 | Phone numbers are never accepted as an authentication factor (D-12, D-52) | No phone OTP sign-in path; Supabase phone auth disabled | `iam.phone_not_auth_factor` |
| I-10-12 | API keys always expire and never carry a scope outside the four L-17 scopes | DB check + not null | `iam.api_key_requires_expiry_and_scopes` |
| I-10-13 | API key secrets, OTPs, recovery codes and invitation tokens are stored only as keyed hashes and never logged or emitted | Domain + log scrubber + event schema lint | `iam.secrets_never_persisted_in_clear` |
| I-10-14 | A lab membership cannot reference a project of another tenant | Composite FK | `iam.membership_project_cross_tenant_denied` |
| I-10-15 | Every grant, revocation, expiry and break-glass covering a tenant appears in that tenant's L-19 slice (C16) | `RecordAudit` in the same transaction | `iam.grant_mirrors_to_client_audit` |
| I-10-16 | The data export is due within 48 h of request and the user always sees the honest state | `due_at`, watcher job | `iam.export_due_within_48h` |
| I-10-17 | Enforcing SSO cannot lock a tenant out | `SetSsoEnforcement` guard | `iam.sso_enforcement_requires_tested_admin` |
| I-10-18 | An account closure reaches `closed` only when every module in the eraser registry has a deletion receipt for it; IAM never erases a row under legal hold (`35` R-122, R-123) | `ConfirmAccountErasures`, `IsUnderLegalHold` in `ExecuteAccountDeletion` | `iam.closure_closed_only_with_all_receipts`, `iam.deletion_respects_legal_hold` |
| I-10-19 | No `ops.` session exists without a verified Cloudflare Access JWT bound to the staff user (`35` R-082) | Ops middleware | `iam.ops_requires_verified_access_jwt` |

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|
| Corporate mail scanner pre-clicks the magic link | Link is consumed in a browser without the nonce → attempt `completed_elsewhere`; the user enters the 6-digit code on S-02 instead; no session is transferred to the scanner's browser beyond Supabase's own session, which is revoked when the user completes with the code | S-02, S-01 Q1 |
| Same email used for a practitioner and a lab member | One `iam.users` row, two host sessions with different actor kinds; conflict checks exclude the person from decisions about their own work | `00` §5.1, D-17 |
| Lab user signs in on `app.` | Allowed as a practitioner only if they have or create a practitioner profile; never sees lab data on `app.` | `00` §5.1 |
| Invitation opened while signed in as another account | S-05 "You're signed in as a••@x.org. This link is for b••@y.org" → switch account | S-05 |
| Admin demotes themselves as the last admin | `IAM.LAST_ADMIN`; UI explains and offers to promote someone first | L-21 |
| SSO IdP outage for an enforced tenant | Members cannot sign in; guests can; lab admin may ask support for a time-boxed email-link exception, recorded as a client-visible audit row | L-21 |
| Practitioner restricted at account scope while deletion is scheduled | Status stays `deletion_scheduled`; `access_limited_at` is set; cancelling returns to `limited` | D-04, E-51 |
| Pay owed in two currencies | Blocker lists each amount; deletion waits for all | E-51, C5 |
| `pay.GetPayOwed` times out | Closure `blocked` with `pay_unknown`; E-51 says "We couldn't confirm your pay yet. We'll check again and delete once everything is paid"; daily re-evaluation | AP11 |
| Practitioner has an open account review when deleting | Without a hold: not a blocker; E-51 states the review continues and the outcome is emailed. With a hold: blocker "Pay held aside while AR-… is open, review by <date>" until the review is decided (`35` R-114) | E-51 |
| An eraser module fails to write its receipt | Closure stays `erasing`; after 24 h `data_owner` is alerted and a C15 incident opens; the receipt page shows that category as pending | `35` R-123 |
| A legal hold covers the practitioner at deletion | IAM and every eraser defer held rows with a `held` receipt; the receipt page says which categories are held, not why | `35` R-122 |
| Payout method changed shortly before a protective lock | 17 freezes the method (`FreezeRecentPayoutMethods`); E-50 lists the change as a security event | `35` R-043, R-049 |
| Practitioner loses device and recovery codes | E-53 ticket `account_access`; IDV re-verification (11); `ResetMfaForUser` by `security_admin`; pay keeps running | S-04, E-50 |
| Last recovery code used | After re-enrolment, banner "You have no recovery codes left. Create new ones" | S-04 |
| Staff member is also a practitioner (Panel Lead) | Separate host sessions; `ListEligibleStaff` excludes the person for cases about themselves (18 conflict exclusions) | D-17, Ops §0.5 |
| Break-glass used by the only security admin | Allowed; post-hoc review clock starts; A-27 shows C16 two-person control "not met" until an external contracted reviewer exists (`35` R-087) | K4, Q-8 |
| Guest signer link forwarded to someone else | Acceptance requires a verified email whose hash matches the invitation; otherwise `IAM.INVITE_EMAIL_MISMATCH` | L-03, S-05 |
| API key used from an address outside the allowlist | 401; audit `denied` visible in L-19; no automatic revocation | L-17 |
| A user requests a second export while one is preparing | `IAM.EXPORT_IN_PROGRESS`; E-49 shows the existing "ready by" time | E-49 |
| Account deleted, then the person signs up again with the same email | New `iam.users` row (new ID); the old pseudonymous ledgers stay with the old ID; no automatic re-link | `00` §8.3 |
| Unconfirmed `auth.users` row exists for an email that later signs in | Supabase confirms the same provider user; `CompleteSignIn` creates `iam.users` then | S-01 |
| Ops session idle for 15 minutes | UI idle lock blurs PII (A §0.1); session itself expires at 8 h absolute | A §0.1 |

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-10-1 | Reason-code families `ACCESS` (grant, revoke, confirm, break_glass, mfa_reset) and `ACCOUNT` (delete_on_request) are needed for IAM's DRs but are not in Ops §0.6 | A-29, `00` §12.1, 18 | Add both families to 18's versioned taxonomy; practitioner labels only for `ACCOUNT`. **Resolved by `35` R-112** (seeded rows of `standing.reason_code_families`; `ACCESS` also gains `db_break_glass`, `key_destroyed`) | Yes |
| Q-10-2 | Supabase Auth admin endpoints (delete user, delete factor, sign out, SSO providers) need the service-role key, but `00` §5.2 says `service_role` is never used by request or job code paths | `00` §5.2, A-29 | Amend `00`: the service-role key may be used only inside `AuthAdminPort`, only against Auth admin endpoints (never PostgREST or SQL), only from after-commit jobs and the hook handler, each call audited. **Resolved by `35` R-072** (ADR-0016): per-purpose key `SUPABASE_AUTH_ADMIN_KEY` inside `AuthAdminPort` only; CI import fence (§8) | Yes |
| Q-10-3 | `app.actor_kind()` returning `anonymous` for revoked sessions changes a helper defined in `00` §5.3 | `00` §5.3 | Amend `00` §5.3 with this behaviour (ADR). **Resolved by `35` R-075** (ADR-0016) | Yes |
| Q-10-4 | Entities and events added here (`session_contexts`, `sign_in_attempts`, `mfa_recovery_codes`, `auth_throttles`, `lab_access_policies`, `permissions`, `sso_connection_domains`, `lab_membership_projects`, `api_key_projects`, `access_grant_revocations`, `access_review_items`; seven added events; membership status `removed`) | `03` §3.1 | Add to `03` §3.1 and the merged catalogue in `31`. **Resolved by `35` R-024 and R-031** (module document is authoritative; `03` and `31` §3 regenerated) | No |
| Q-10-5 | When is the account created on E-01 (at submit, or after link confirmation)? | D-13, E-01, S-01 | After confirmation (this design); E-01 holds the form in a signed, short-lived draft until then. Default adopted per `35` R-166 (D-13 may change it) | Yes (D-13) |
| Q-10-6 | Session lengths, link lifetime, MFA requirement for practitioners | D-12, S-01–S-04, S-10 | Parameters: `iam.otp_ttl_seconds` = 900; practitioner idle 12 h sliding, absolute 30 days; lab per org policy, default 12 h; ops 8 h absolute; MFA required for staff, lab Admin/Signer/Security/content roles, Restricted-tier practitioners. **Resolved by `35` R-080 and R-084** as build defaults (MFA set widened to every content-reading lab role and Referees; no device draft cache on Restricted tier, 15); default adopted per R-166, D-12 owns the values | Yes (D-12) |
| Q-10-7 | Cooling-off length before deletion | D-23, E-51 | `iam.deletion_cooling_off_days` = 7 (placeholder). Default adopted per `35` R-166 (D-23) | No |
| Q-10-8 | The sign-in email is sent by IAM's hook handler (rendered by a 22 query) rather than by 22, because the Send Email Hook is synchronous. Is that acceptable to 22's "every message goes through us"? | `03` §3.13, S-24 | Yes: 22 owns the template version and the delivery record (`iam.auth_email.sent`); the shared `EmailPort` adapter is 22's. **Resolved by `35` R-165** (accepted as proposed) | No |
| Q-10-9 | Auth emails count against Resend's 100/day free cap | `02` trap 5, row 9 | Add "sign-in emails > 50/day for 3 days" as an explicit Resend Pro trigger in `02`. **Resolved by `35` R-150** | No |
| Q-10-10 | New clocks `SLA-BREAK-GLASS-REVIEW` (24 h) and an E-49 export clock are not in the Ops §0.4 catalogue | A-29, E-49, `00` §12.2 | Add `SLA-BREAK-GLASS-REVIEW` to the catalogue (internal, no practitioner display); keep the export as `due_at` plus watcher unless Legal wants a statutory clock (24 owns statutory ones). **Resolved by `35` R-136** (`SLA-BREAK-GLASS-REVIEW` seeded by 26) | No |
| Q-10-11 | Ops console access: blueprint asks for SSO-only, hardware keys, device posture; MVP uses Cloudflare Access + Supabase TOTP | A §0.1, OI-3, ADR-0011 | Accept for MVP; hardware keys required when the second staff member joins. **Resolved by `35` R-083**: Cloudflare Access one-time PIN to an allowlisted address plus Supabase TOTP; hardware keys when the second staff member joins; an IdP (Google Workspace) at the first hire; the Access JWT is verified, not just present (R-082) | No |
| Q-10-12 | Passkeys appear first in S-01/S-04 but are v1 in `01` §3.1 | S-01, S-04, D-12 | Ship TOTP + recovery codes at MVP; passkeys in v1 with an ADR on Supabase WebAuthn support vs our own credential table. **Resolved by `35` R-084** | No |
| Q-10-13 | Do labs see Pantheons AI staff accounts on their tenant in L-21? | D-82, L-21 | Yes, read-only (`ListStaffWithTenantAccess`) | No |
| Q-10-14 | Does an active engagement block deletion, or does deletion itself act as a practitioner-request ending? | E-51, C2 | Block, with a link to end the engagement (14 issues the practitioner-request ending with its own terms); revisit after first deletions. **Resolved by `35` R-114** | No |
| Q-10-15 | Google sign-in for lab users | S-01 Q3, L-21 | Off by default; per-org toggle `allow_google`. **Resolved by `35` R-084** | No |
| Q-10-16 | Is phone ever required at MVP, and which SMS/WhatsApp vendor? | D-52, E-09, `02` row 34 | Not required at MVP; flag off until a vendor ADR | No |
| Q-10-17 | Queries assumed from other modules: `labs.GetLabOrgSetup` (13), `staffing.ListActivePlacements` (14), `ops.protective_lock.lifted` event (25), `app.practitioner_id_for_user` helper (11) | 13, 14, 25, 11 | Confirm names in those module docs. **Resolved by `35` R-070** (`labs.GetLabOrgSetup`, `staffing.ListActivePlacements` are public queries), **R-043** (the events are `ops.protective_lock.reviewed` and `.released`; `.lifted` does not exist) and **R-086** (`app.practitioner_id_for_user` is an `app` helper owned by 26) | No |
| Q-10-18 | What counts as "pay owed" for the closure guard: accepted lines only, or submitted lines too? | D-26, C5, E-51 | Everything not yet paid that could become payable (submitted + accepted + held), so deletion never forfeits pay. **Resolved by `35` R-114**; default adopted per R-166 (D-26 confirms) | Yes (D-26) |
| Q-10-19 | Should `iam.users` creation for practitioners make 11 create the practitioner synchronously (E-01/E-02 need it at once) instead of through `iam.user.created`? | `03` §3.2, E-01 | Keep the event (no cross-module command), and have the relay "nudge" deliver latency-sensitive events within seconds (`26_platform.md` §4.1); E-01 tolerates a short "setting up" state. **Resolved by `35` R-069** (`iam.user.created` is `is_urgent`) | No |
