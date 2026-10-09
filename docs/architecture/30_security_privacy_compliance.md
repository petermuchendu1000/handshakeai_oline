# 30 · Security, privacy and compliance

*Cross-cutting · Owner: founder (security, `security_admin`) with Legal (`legal_approver`) and the data owner (`data_owner`) · Status: draft · Date: 8 October 2026 · Reads with: `00_conventions.md` §§4, 5, 8, 14; `01_system_overview.md` §3.1–§3.3; `02_stack_and_services.md`; `10_identity_access.md`; `26_platform.md`*

| | |
|---|---|
| Applies to | Every module (`10`–`26`), every migration, every vendor, every pull request |
| Commitments enforced or supported | C9 Output, Not Keystrokes · C15 Your Data Stays Yours · C16 The Referee Standard (segregation, least privilege, primary-source checks, SOC 2 target) · C4/C5 (separation of duties, append-only evidence) · C6 (tamper-evident publication) · C11 (verifiable Record) |
| Blueprint pages | Primary controls behind: S-01–S-05, S-10, S-14, S-16–S-18, S-21, E-06, E-09, E-49–E-51, L-15, L-17, L-19–L-21, A-29, M-11, M-32 |
| Decisions referenced | D-02, D-04, D-06, D-07, D-08, D-09, D-12, D-14, D-18, D-19, D-20, D-22, D-23, D-35, D-43, D-51, D-52, D-54, D-72, D-76, D-82 |
| ADRs referenced | ADR-0001–ADR-0005; ADR-0007 (buckets), ADR-0008 (analytics, PostHog EU), ADR-0010 (secrets), ADR-0011 (ops access), ADR-0016 to ADR-0019 (this document's topics, written 8 Oct 2026 per `35` R-156), ADR-0021 (built-in support desk), ADR-0025 (identity minimisation), ADR-0028 (backups), ADR-0029 (feature flags), ADR-0031 (secrets delivery); reserved ADR-0012 (LLM), ADR-0013 (anchoring) |

This document says how the platform protects people, labs and money: who can get in and how (§4), how one lab is kept from another (§5), where secrets and keys live (§6), what personal data exists and how it is handled (§7), how privacy law shapes the design (§8), how the no-spyware principle lines up with worker-monitoring law (§9), what a SOC 2 auditor would find and where (§10), which vendors see which data (§11), what happens when something goes wrong (§12), and the checklist every pull request passes (§13).

It does not redefine anything a module owns. Entity, command, event and parameter names are the module documents' names; where this document needs something new it is marked **proposed** and listed in §16. Where module documents disagree on a security or privacy point, §15 records the conflict and a proposed resolution.

**Integration status (8 Oct 2026).** Every §15 conflict and most §16 questions are settled by `35_integration_resolutions.md`; each row says which R-id resolved it, and proposals this document made that `35` adopted are now marked adopted. Every **[verify]** item below is on the single week-1 spike checklist recorded in ADR-0001 (`35` R-157); each outcome is written back here.

**Legal statements are not legal advice.** Statutory periods, applicability tests and transfer mechanisms below are the architecture's working assumptions so the system can be built to them. Each is marked **[Legal]** where Legal must confirm before copy states it (D-08, D-14, D-43).

Contents: 1 Scope and status · 2 Security objectives · 3 Threat model · 4 Authentication and authorisation · 5 Tenant isolation · 6 Secrets and key management · 7 Data classification and PII inventory · 8 Privacy by design · 9 Worker-monitoring law and the no-spyware principle · 10 SOC 2 readiness map · 11 Vendors and sub-processors · 12 Incident response · 13 Security checklist for every PR · 14 Parameters · 15 Cross-module conflicts · 16 Open questions and proposed additions.

---

## 1. Scope and status

### 1.1 What is in scope

| Plane | Contents | Primary owner |
|---|---|---|
| Data plane | Supabase Postgres (all module schemas, RLS, roles), Supabase Storage, Supabase Auth, Supabase Realtime, Cloudflare R2 (backups, exports, public assets) | 26 Platform, 10 IAM |
| Application plane | `pantheons-web` and `pantheons-jobs` Workers, Queues, Workflows, KV, Hyperdrive, the Next.js app on five hosts | All modules |
| Edge plane | Cloudflare DNS, CDN, TLS, WAF custom rules, Turnstile, rate-limit binding, Zero Trust Access | Founder (security) |
| Control plane | GitHub (code, Actions, branch protection), Doppler (secrets), Cloudflare and Supabase dashboards, vendor consoles | Founder (security) |
| People plane | Staff, contracted external reviewers, the external auditor (C6 year two), lab admins administering their own tenant | 10 IAM, Ops |
| Vendor plane | Every sub-processor in §11 | Ops procurement (D-43) |

### 1.2 Status at MVP

Honest status, mirrored by the Commitment Register (A-27, module 25) and the L-20 page. Nothing here may be stated publicly as live until A-27 says so (CLAUDE.md, playbook lexicon).

| Item | Status at MVP | Copy rule |
|---|---|---|
| SOC 2 | Readiness only (§10). No audit firm, no report | M-32 and L-20 say "SOC 2: not started" or "readiness in progress" exactly as A-27 records (D-14) |
| Two-person controls | Built and enforced; claimable only when two eligible humans exist per control (`01` K4, OI-1) | C4/C5/C16 two-person language renders the pre-live variant until A-27 marks it met |
| Penetration test | None at MVP; `platform.security_assessments` row `planned` | L-20 shows "planned", never a date we have not booked |
| Malware scanning | Structural checks only (`structural_v1`, `26` §4.3) | Never claim "antivirus scanned" |
| Breach-notice window | Parameters `C15.breach_notice_hours` and `C16.lab_breach_notice_hours` adopted (`35` R-131, ADR-0019); values are decision-register row **D-84** | Copy renders the parameter, never a literal |

---

## 2. Security objectives

Each objective traces to a `CLAUDE.md` principle, an architecture principle in `01` §2 or a commitment, and names the section that implements it.

| # | Objective | Source | Implemented in |
|---|---|---|---|
| SO1 | Labs see practitioners pseudonymously by default; no lab-facing read model or API returns a direct identifier, country of residence or per-person time | CLAUDE.md 4; AP5; C15, C20; X10 | §5, §7.3 |
| SO2 | One lab's data is never readable by another lab, by a practitioner without an active brief, or by staff without a scoped, time-bound grant | AP5; C16 | §4.6, §5 |
| SO3 | Pay, Standing and staff decisions are append-only and tamper-evident | CLAUDE.md 2; AP2, AP3 | §3.4, §6.6, `18` chain |
| SO4 | No worker spyware: no screen, webcam, audio, keystroke or pointer capture; Work log counts focused time on an open brief only | CLAUDE.md 3; AP6; C9 | §9 |
| SO5 | Minimum personal data; sensitive identifiers encrypted at the application layer; payout and bank details never stored | C15; `00` §14 | §6.3, §7 |
| SO6 | Every staff access to tenant data or PII is purposeful, logged, and visible to the affected lab | C16; A-29; L-19 | §4.8, `26` §4.6 |
| SO7 | No automated adverse decision; models and rules produce signals, a named human decides | AP4; C4, C8 | §8.8, §9 |
| SO8 | A compromise of one secret, one vendor or one Worker is contained, detected and recoverable within the RPO/RTO in `01` §3.4 | AP11; `01` §3.1, §3.4 | §3, §6, §12 |
| SO9 | Security posture is evidenced continuously so a SOC 2 readiness review needs no scramble | C16; D-14 | §10 |
| SO10 | People are told about breaches affecting them within a published window | C15, C16; `01` §3.1 | §12.5 |

---

## 3. Threat model

### 3.1 Assets

| Asset | Why it matters | Classification (`00` §14) | Where it lives |
|---|---|---|---|
| Lab item content, Standards, verdicts, deliveries | Client IP and model recipes; segregation is the C16 promise | `tenant:confidential` | `work.items`, `work.submission_payloads`, `quality.*` verdict text, buckets `item-content`, `deliveries` |
| Practitioner identity and contact data | Direct identifiers; pseudonymity depends on keeping them out of lab views | `pii:direct` | `profile.practitioner_identities`, `iam.contact_points`, `iam.staff_members.display_name` |
| Sensitive personal data | ID verification results, tax forms, credential numbers, screening recordings and transcripts, welfare requests, background checks (v1) | `pii:sensitive` | §7.2 |
| Money paths | Payout destinations (provider tokens), pay runs, adjustments | `pii:indirect` + integrity-critical | `pay.*`, Stripe, Wise |
| Decision Records and evidence | Prove C4/C5/C8/C10; tampering destroys trust | integrity-critical | `standing.decision_records`, `standing.evidence_items`, chain anchors |
| Open Ledger publications | Public numbers (C6); forgery is reputational | `public` + integrity-critical | `ledger.*`, signed artefacts |
| Practice Record verify codes | Third parties rely on them (C11) | `public` + integrity-critical | `record.verify_codes`, `platform.signing_keys` (purpose `record`, `35` R-079) |
| Credentials and keys | Unlock everything above | secret | §6.1 |
| Audit log | Proof of who saw what (C16, L-19) | `tenant:confidential` | `platform.audit_log` |

### 3.2 Threat actors

| Actor | Motivation | Capability assumed |
|---|---|---|
| Opportunistic attacker | Credential stuffing, scraping, spam, crypto mining | Botnets, public exploits |
| Fraudulent applicant or practitioner | Get admitted without credentials, share or sell an account, substitute AI output for judgment, redirect someone else's pay | Valid account, forged documents, scripts |
| Competing lab or curious lab user | Learn another lab's projects, Standards or rates; identify practitioners | Valid lab account in their own tenant, API key |
| Malicious or careless insider | Staff member or contractor misusing access, or making mistakes under time pressure | Scoped grants, ops console |
| Compromised vendor or dependency | Supply-chain injection, vendor breach | Code execution in the Worker (npm), vendor data access |
| Account takeover of a privileged person | Phished founder, lab admin or staff | Stolen session or factor |
| Nation-state or sanctioned party | Access to frontier-lab training data | Persistent, well-resourced; out of scope to defeat, in scope to detect and limit |

### 3.3 Trust boundaries

```mermaid
flowchart LR
  subgraph Z0["Z0 Internet · untrusted"]
    BRW["Browsers<br/>visitors · practitioners · lab users"]
    STB["Staff and external reviewer browsers"]
    LABP["Lab pipelines with API keys"]
    PROV["Provider webhooks<br/>Stripe · Wise · Didit · Resend<br/>Documenso · Cal.com · Better Stack"]
    VER["Record verifiers"]
  end
  subgraph Z1["Z1 Cloudflare edge"]
    EDGE["CDN · TLS · WAF custom rules<br/>Turnstile · rate-limit binding"]
    ACC["Zero Trust Access<br/>ops. host and previews"]
  end
  subgraph Z2["Z2 Application runtime · Workers"]
    WEB["pantheons-web<br/>middleware · pages · Server Actions<br/>/api/v1 · /api/webhooks · /api/jobs"]
    JOBS["pantheons-jobs<br/>cron · queue consumers · Workflows"]
    WSEC["Workers secrets<br/>pushed from Doppler at deploy"]
  end
  subgraph Z3["Z3 Data plane · Supabase"]
    PG[("Postgres<br/>RLS · writer roles · ledgers")]
    AUTH["Supabase Auth"]
    STO[("Storage<br/>private buckets")]
    RT["Realtime<br/>private broadcast channels"]
  end
  subgraph Z4["Z4 Off-platform copies · R2"]
    R2[("Encrypted backups<br/>exports · public assets")]
  end
  subgraph Z5["Z5 Sub-processors"]
    SAAS["Resend · Didit · Stripe · Wise · Anthropic<br/>PostHog EU · Sentry · Better Stack"]
  end
  subgraph Z6["Z6 Lab-owned systems"]
    LABX["Lab buckets · webhook receivers · SIEM"]
  end
  subgraph Z7["Z7 Control plane"]
    CP["GitHub · Actions · Doppler<br/>Cloudflare and Supabase dashboards"]
    GHA["GitHub Actions backup.yml<br/>runner, 03:17 UTC"]
  end

  BRW -->|"TB1 HTTPS"| EDGE
  VER -->|"TB1 HTTPS, rate-limited"| EDGE
  LABP -->|"TB1 HTTPS, API key"| EDGE
  PROV -->|"TB1 HTTPS, provider signature"| EDGE
  STB -->|"TB2 HTTPS, Access identity"| ACC
  ACC --> EDGE
  EDGE -->|"TB3 host routing"| WEB
  WEB -->|"TB4 actor-bound SQL via Hyperdrive"| PG
  WEB -->|"TB5 user JWT or AuthAdminPort"| AUTH
  WEB -->|"TB5 StorageAdminPort, signed URLs"| STO
  BRW -.->|"TB6 user JWT, signals only"| RT
  BRW -.->|"TB6 signed URL, direct object PUT and GET"| STO
  JOBS -->|"TB7 service binding plus job token"| WEB
  JOBS -->|"TB4 relay and dispatcher SQL"| PG
  GHA -->|"TB8 backup_reader dump"| PG
  GHA -->|"TB8 age-encrypted dumps and object copies"| R2
  WEB -->|"TB9 minimum data per DPA"| SAAS
  SAAS -->|"TB1 webhooks"| EDGE
  JOBS -->|"TB10 lab credentials, lab keys"| LABX
  CP -->|"TB11 deploy, migrate, wrangler secret bulk"| WEB
  CP -->|"TB11 migrations"| PG
  WSEC -.-> WEB
  WSEC -.-> JOBS
```

| Boundary | Crossing | Control at the boundary |
|---|---|---|
| TB1 | Public request enters the edge | TLS 1.2+ only, HSTS with preload on all hosts, WAF custom rules (§3.5), Turnstile on unauthenticated writes (S-01, E-09, M-19, S-14), edge rate limits, `workers.dev` and preview aliases disabled for production |
| TB2 | Staff reach `ops.` | Cloudflare Access application with an allowlist of staff and external-reviewer emails and a one-time PIN or IdP login; Access JWT validated again in middleware (§4.7) |
| TB3 | Edge hands the request to the Worker | Host routing picks one shell; each host has its own session cookie (`__Host-` prefix, no `Domain` attribute, `Secure`, `HttpOnly`, `SameSite=Lax`); `ops.` refuses any session whose `session_contexts.host` is not `ops` |
| TB4 | Worker opens a Postgres transaction | `db.withActor` sets JWT claims and `role authenticated`; writes switch to `writer_<schema>` only after domain authorisation; login role cannot bypass RLS (§4.5) |
| TB5 | Worker calls Supabase Auth or Storage | User-JWT calls for user operations; admin operations only through `AuthAdminPort` and `StorageAdminPort` (§4.6) |
| TB6 | Browser talks to Supabase directly | Only two paths: Realtime private channels (signals, authorised by `realtime.messages` policies) and Storage signed URLs. The Data API exposes **no** schema (§4.6, conflict C-2) |
| TB7 | Jobs Worker calls the web Worker | Cloudflare service binding (no public hop) plus HMAC job token (`JOB_TOKEN_SECRET`, `26` §4.4); `/api/jobs/*` blocked on every public hostname by a WAF rule (§3.5). CI reaches a short allowlist of job endpoints (`content.preflight`, `ops.list_enforcement_tests`, `ops.record_enforcement_tests`, `platform.release_preflight`, `platform.release_sync`, `platform.deploy_guard`, `platform.record_restore_drill`) with a separate `CI_JOB_TOKEN_SECRET`, never `pay.*`, `standing.*` or retention jobs (`35` R-090); `backup.yml` reaches only `platform.issue_backup_urls`, with `BACKUP_JOB_TOKEN_SECRET` (§4.6 item 3, integration round 2) |
| TB8 | Backups leave Supabase | GitHub Actions `backup.yml` (03:17 UTC and before every production migration) runs `pg_dump -Fc` of the whole database plus a role dump as login role `backup_reader`, copies the seven non-rebuildable buckets per object, encrypts with `age` to two recipients (the founder's offline identity and a drill key in Doppler `backup`) and writes to R2 `pantheons-backups/` with a 30-day bucket lock **[verify]**; after every deletion receipt a deletion-replay line is mirrored to R2 so erased data is re-erased on any restore (`35` R-130, ADR-0028) |
| TB9 | Data leaves for a sub-processor | Minimum fields per vendor (§11), DPA in place before production use (D-43), no-training terms where content is sent (ADR-0012) |
| TB10 | Deliveries leave for lab systems | Per-destination credentials envelope-encrypted, lab-owned keys for Restricted tier, signed manifests (`21`) |
| TB11 | Code, schema or secrets change production | Workflows enforce their own gates because GitHub Free private repositories lack protected branches, environment secrets and reviewers **[verify]**: founder-dispatched production deploys, required checks verified inside the workflow, deploy guard; Doppler as the only secret source, delivered by a Doppler service token per workflow and `wrangler secret bulk` at deploy (zero config syncs); dashboards behind MFA with hardware keys (§4.9; `35` R-151, ADR-0031, ADR-0032) |

### 3.4 STRIDE per container

Containers are those of `01` §7.1, plus the edge, control plane, backups and browser storage. Each row names the threat, the control and where it lives. "Residual" is what remains after the control and is tracked in §3.6.

#### 3.4.1 Edge (CDN, DNS, TLS, Access)

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | DNS hijack or registrar takeover redirects hosts | Cloudflare Registrar lock, account MFA with hardware key, DNSSEC on the zone | §4.9; `02` R7 |
| T | TLS downgrade or mixed content | HSTS preload, TLS 1.2 minimum, `upgrade-insecure-requests` in CSP | §3.5 |
| R | Edge changes without trace | Cloudflare audit log exported monthly to the evidence folder (free retention is short) | §10 CC8 |
| I | Authenticated pages cached at the edge and served to another user | Authenticated responses carry `Cache-Control: private, no-store`; cache rules bypass any request with a session cookie; ISR only on marketing routes | §5.2 row "Cache" |
| D | Volumetric or application-layer DDoS | Cloudflare unmetered DDoS; rate-limit binding on auth, verify-code and API routes | `02` row 2, 13 |
| E | Ops host reachable without Access (alternate hostname, `workers.dev`, preview alias) | `workers.dev` disabled; preview URLs behind Access; middleware rejects `ops` shell unless host is `ops.pantheonsai.com` **and** a valid Access JWT is present | §4.7 |

#### 3.4.2 Marketing site (`pantheonsai.com`, public Record and verify pages)

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | Phishing look-alike pages; forged verify results | Verify page shows the signature check against `/r/keys.json`; M-09 explains how to verify independently | `19` §4.11 |
| T | Stored XSS through CMS content | MDX in the repository, reviewed by PR; no runtime HTML from users; strict CSP with nonces | `23`; §3.5 |
| R | Unattributed content change | Every page change is a Git commit; legal documents versioned with DR (`23`) | `23` |
| I | Hand-typed figures leak internal numbers | All figures through `GetLedgerFigure` with suppression (C6, X11) | `20` |
| D | Verify-code enumeration (45-bit space) or scraping | `record.verify_lookup` rate-limit policy; uniform responses for revoked or unknown codes | `26` §2.2 `rate_limit_counters` |
| E | n/a (no privileged function on this host) | Marketing host has no session-bearing routes except sign-in redirects | `01` §7.2 |

#### 3.4.3 Practitioner app and Workspace (`app.`)

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | Account takeover by phishing or credential reuse | Passwordless (no password to reuse), enumeration-safe sign-in, throttles, new-device notices, TOTP MFA nudged and required on Restricted-tier work; protective lock on confirmed takeover | `10` §4.1–§4.2; `25` protective locks |
| S | Session fixation via pre-clicked magic links | Browser nonce on `sign_in_attempts`; link used elsewhere requires the 6-digit code | `10` §2.2 `sign_in_attempts` |
| T | Tampering with Work log events to claim time | Server records the authoritative intervals; client sends only the closed event list; overlap detection is a signal, never a decision | `15` §4.5; `25` `overlapping_focus_intervals` |
| T | CSRF on Server Actions | Next.js Server Actions check `Origin` against the host; `SameSite=Lax` cookies; Route Handlers that mutate require the same origin check or a bearer credential | §13 checklist |
| R | Practitioner denies submitting or signing | Submissions append-only; typed signatures are DRs over the exact text hash (C19) | `15`, `17` tax forms, `14` agreements |
| I | Draft answers left on a shared device | IndexedDB drafts AES-GCM with a non-extractable key bound to the session, deleted on sign-out; disabled on Restricted tier | `15` §4.3 |
| I | Other practitioners' items visible | `app.has_active_brief_on(item_id)`; signed URLs only after the RLS read | `00` §5.3; `26` §4.3 |
| D | Autosave floods | Per-brief lease, debounced saves, rate-limit policy per user | `15` §4.2 |
| E | Restricted (limited-access) user reaches blocked routes | Constant route allowlist in IAM domain code | `10` I-10-07 |

#### 3.4.4 Lab portal and lab API (`labs.`, `/api/v1`)

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | Stolen API key | Keyed hash at rest, mandatory expiry, optional IP allowlist, scopes, 14-day expiry notices, denied attempts visible in L-19 | `10` §4.6 |
| S | Invitation link forwarded to a stranger | Acceptance requires a verified email matching the invitation hash | `10` §4.4 |
| T | IDOR: editing another tenant's object by ID | Composite tenant foreign keys, RLS on every tenant table, cross-tenant `404` (not `403`) | §5 |
| R | Lab disputes who changed a Standard or approved a SOW | Versioned documents immutable after first non-draft status; DRs; tenant audit log | `13`; `26` §4.6 |
| I | Practitioner identity inferred from small aggregates | `suppressSmallN(n, 5)`; no time columns per person (D-07); pseudonyms per tenant | `00` §4; `16` read-model tests |
| I | Bulk export exfiltration by an insider at the lab | `audit:export` and `deliveries:read` limited to roles; exports audited and visible to the lab's security reviewer; Restricted tier needs MFA recency and lab keys | `21` §3.3; `26` §4.6 |
| D | API abuse | `api.requests_per_key` policy in `platform.rate_limit_counters` | `26` §2.2 |
| E | Lab role escalation (engineer makes self admin) | `org:configure` only for `lab_admin`; last-admin trigger; role changes audited and client-visible | `10` §2.2 |

#### 3.4.5 Ops console (`ops.`)

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | Phished staff credentials | Two independent gates: Access identity plus Supabase session at `aal2`; hardware keys from the second staff member (Q-10-11) | §4.7 |
| T | Staff edits a ledger row "to fix it" | No `UPDATE`/`DELETE` grants or policies on ledgers; `platform.forbid_mutation()` trigger; corrections are new rows | `00` §8.2 |
| R | Staff denies a decision | Every consequential command writes a DR with actor and second approver in the same transaction; daily chain anchoring | `18` |
| I | PII read without need | PII masked by default; `RevealPii` with purpose code; client-relevant reveals mirrored to L-19 | `00` §14; `26` §4.6 |
| D | Mass actions by mistake | Preview sheet and DR on every consequential action; two-person controls on high-impact actions; change proposals for critical config | `26` §4.8 |
| E | Self-granting access or approving own case | DB checks on `access_grants` (granter ≠ grantee, second approver distinct); conflict exclusions on every decision | `10` I-10-03; `18` |

#### 3.4.6 API layer: webhooks and job callbacks

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | Forged provider webhook (fake "payout paid") | Signature verified over raw bytes before parsing; invalid signatures stored without payload and alerted | `26` §4.2 |
| S | Forged job call to `/api/jobs` | Service binding only, WAF block on public hosts, HMAC token over job name, run ID and expiry | §3.3 TB7 |
| T | Replayed webhook | `provider_event_id` dedupe; consumer receipts; natural keys in ACLs | `26` §4.2 |
| R | Provider disputes what it sent | Raw body kept append-only for the provider's retention category | `26` §2.2 `webhook_inbox` |
| I | Sensitive provider payloads (Didit) stored raw | Ingest-time allowlist in `platform.ReceiveWebhook` for `pii:sensitive` providers: only session ref, status, event ID and check outcomes are stored (`35` R-092, ADR-0025; conflict C-12 resolved) | `26` §4.2 |
| D | Webhook floods delay domain events | Separate `webhooks` queue; 200 within 2 s; dedupe | `26` §4.2 |
| E | Job route reached as a user | `/api/jobs` resolves actor `system` only from a valid token; never from a session | `26` §4.4 |

#### 3.4.7 Domain modules (in-process)

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | Module code acts as the wrong actor | One `ActorContext` per request; `authorize` on every command definition; actor kind on DRs | `00` §5.1, §10 |
| T | Cross-module write bypassing the owner | Per-module writer roles; module-boundary lint; kernel functions are the only cross-schema writes | `00` §2; `03` §2.6 |
| R | Consequential change without DR | `consequential: true` forces `recordDecision`; contract test per command | `00` §12.1 |
| I | PII in events, logs or error details | Event `pii` field restricted to `none`/`pseudonymous`; log scrubber; `AppError.details` never PII | `00` §9.1, §11, §14 |
| D | Unbounded queries | Pagination maximum 200; statement timeout per role | `00` §10; §4.5 |
| E | Automated adverse decision slips in | Actor-kind check on DRs for C4/C8/C10 actions (X6) | `03` §7 |

#### 3.4.8 PostgreSQL

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | Leaked connection string used from elsewhere | Login role password only in Doppler/Hyperdrive; Supabase network restrictions to Cloudflare egress where available **[verify]**; SSL required | §4.5 |
| T | Ledger tampering by a privileged role | Append-only triggers on every ledger; DR hash chain with external anchors; nightly reconciliation jobs | `00` §8.2; `18` |
| R | Superuser change leaves no trace | `pgaudit` on DDL and role changes **[verify availability; week-1 spike, ADR-0001]**; migrations only from CI as `migrator`; dashboard SQL use is database break-glass with DR `ACCESS/db_break_glass` and an S-12 internal incident (§4.9, `35` R-074) | §4.9 |
| I | RLS gap exposes rows | RLS enabled and forced on every table; CI linter; cross-tenant denial test per tenant table; `security_barrier` views for masked reads | `00` §5.4; §5.3 |
| I | `security definer` function abused | `set search_path = ''`; functions owned by non-login owner roles; `revoke execute ... from public`; no definer function in an exposed schema | §4.4 |
| D | Free-tier pause or quota exhaustion | Pro before money is owed (ADR-0002); quotas alert at 70% | `02` row 5 |
| E | Login role escalates to `service_role` or `postgres` | `app_server` is not a member of either; `noinherit`, `nobypassrls`; cannot create roles or objects; only `db.withActor` may `set local role` (lint) (`35` R-073) | §4.5 |

#### 3.4.9 Supabase Auth

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | OTP brute force | Per-email, per-IP and per-account throttles; 6-digit code TTL `iam.otp_ttl_seconds` | `10` §2.2 |
| T | Custom access token hook manipulated | Hook reads only `session_contexts`; never adds roles; fails closed | `10` §2.2 helpers |
| R | Auth events lost (Free keeps 1 hour) | IAM writes its own `login`/`logout` audit rows | `26` `audit_log` |
| I | Email enumeration | Identical responses and timing padding | `10` I-10-09 |
| D | Auth email quota exhaustion (Resend 100/day) | Send budget alerts; Resend Pro trigger | `10` Q-10-9 |
| E | Stale JWT keeps privileges after revocation | Short JWT TTL (600 s); `app.actor_kind()` returns `anonymous` for revoked sessions | `10` §4.3 |

#### 3.4.10 Supabase Storage

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | Upload to another owner's path | Platform builds every path; insert policy matches a `pending_upload` row for the caller | `26` §4.3, §6.2 |
| T | Malicious file (macro, PDF script, archive bomb) | `structural_v1` scan, quarantine prefix; images re-encoded when public | `26` §4.3 |
| R | Download denial | Every signed URL issuance is an audit row | `26` §4.3 step 6 |
| I | Object listing or direct read | No select policy for `anon`/`authenticated` on private buckets; signed URLs only, TTL 60 s for tenant content | `26` §6.2 |
| I | Sensitive objects readable by anyone holding the service key or a provider breach | Application-layer encryption for `pii:sensitive` buckets (§6.3) | §6.3, conflict C-7 |
| D | Storage quota exhaustion | Per-bucket size limits; abandoned uploads expire | `26` §4.3 |
| E | Signed URL replay after access removed | Short TTL; URLs never emailed; re-issued per click | `26` §4.3 |

#### 3.4.11 Supabase Realtime

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | Subscribing to another user's channel | Private channels only; `realtime.messages` policies check the topic against `app.uid()`, `app.practitioner_id()` or `app.has_lab_permission` | §4.6 |
| T | Spoofed broadcast from a browser | Browsers have no insert policy on `realtime.messages`; broadcasts originate in Postgres (`realtime.send()` inside the writer transaction, delivered on commit) **[verify in week-1 spike; fallback: server broadcast with the acting user's JWT, never an admin key]** (`35` R-075) | §4.6 |
| R | n/a | Realtime carries signals only; the page re-reads the truth | `00` §10 |
| I | Facts leaked in signal payloads | Payload is `{kind, id}` only; no names, amounts or text | `22` §2.2 notes |
| D | Connection storms | Supabase quota; client backoff | `02` row 5 |
| E | Revoked user keeps a socket | Short JWT TTL ends the channel at refresh; `app.actor_kind()` denies revoked sessions | `10` §4.3 |

#### 3.4.12 Jobs Worker, Queues and Workflows

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | Message injected into a queue | Queues are bindings, not public; consumers re-load the event from Postgres by ID | `26` §4.1 |
| T | Payload tampering in transit | Queue messages carry IDs only | `26` §8 |
| R | Run without record | Every run is a `platform.job_runs` row; heartbeats for critical jobs | `26` §4.4 |
| I | Secrets in Workflow state | Workflow steps pass IDs; secrets read from bindings at each step | §6.1 |
| D | Double pay run on retry | Slot-keyed `job_runs` uniqueness; idempotent steps | `26` §4.4; `17` |
| E | `app_retention` misuse | Only the retention executor and owning `erase_function`s run as `app_retention`; every run writes a deletion receipt | `26` §4.7 |

#### 3.4.13 R2 backups and exports

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | Attacker writes a poisoned backup | Only the `backup.yml` workflow holds the R2 write token (via its Doppler service token); restores verify dump checksum, the DR chain, the pay journal and the frozen Ledger | §12.7; `33` RB-06 |
| T | Backup altered | R2 bucket lock for 30 days **[verify; week-1 spike, ADR-0001]**; SHA-256 recorded per dump | `35` R-130, ADR-0028 |
| R | n/a | Workflow logs; heartbeat H4 sent only after verification; drill results via `platform.record_restore_drill` | `33` |
| I | Backup theft | `age` encryption to two recipients: the founder's offline identity and a drill key in Doppler `backup` (whose readers can already read the live database); application-encrypted columns stay ciphertext because KEKs are escrowed only to the offline identity | §6.6 |
| I | Erased data returns after a restore | Deletion replay log (`pantheons-backups/deletion-replay/`, 400 days) replayed as `app_retention` before a restored database reopens; a drill without replay fails | `35` R-130; `34` §5.2 |
| D | Backups deleted | 30 daily + 12 monthly copies; bucket lock; the workflow token cannot delete locked objects | `02` R2 |
| E | n/a | — | — |

#### 3.4.14 Control plane (GitHub, Actions, Doppler, dashboards)

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | Founder account phished | Hardware-key MFA on GitHub, Cloudflare, Supabase, Doppler, Stripe, registrar; recovery codes offline | §4.9 |
| T | Malicious dependency or Action | Lockfile pinned; Dependabot; third-party Actions pinned by commit SHA; `npm` install scripts disabled in CI except an allowlist; SBOM per release (included in the L-20 security pack, `35` R-147) | §13 |
| R | Untracked production change | `main` is production; required PR checks verified inside the deploy workflow; founder-dispatched production deploys; deploy guard; Doppler activity log (`35` R-151, ADR-0032) | `02` §5 |
| I | Secret committed | gitleaks in CI on every push and PR (GitHub secret scanning is not available on free private repositories **[verify]**, `35` R-151) | `33` |
| D | CI minutes exhausted blocks a security fix | Docs-only path filters; emergency manual deploy runbook | `02` §5 |
| E | CI token over-privileged | `GITHUB_TOKEN` read-only by default; each workflow gets its own Doppler service token scoped to the configs it needs; no GitHub environment secrets (`35` R-151, ADR-0031) | §6.1 |

#### 3.4.15 Browser device storage

| STRIDE | Threat | Control | Where |
|---|---|---|---|
| S | Another account on the same browser reads drafts | Device key bound to the auth session ID; switching account deletes it | `15` §4.3 |
| T | Tampered local outbox replays edits | Server applies `base_rev` checks; conflicts shown, never silent | `15` §4.2 |
| R | n/a | — | — |
| I | Lab content cached on disk | `allow_device_cache = false` on Restricted tier; no service-worker caching of item content | `15` §2.2 |
| D | n/a | — | — |
| E | Third-party script reads DOM | CSP blocks third-party scripts on `app.`, `labs.`, `ops.`; analytics proxied and schema-checked | §3.5 |

### 3.5 Baseline web hardening (all hosts)

| Control | Setting |
|---|---|
| Content Security Policy | `default-src 'self'`; scripts by per-request nonce with `strict-dynamic`; `connect-src` limited to our hosts, the Supabase project URL (Realtime and Storage) and the PostHog reverse proxy path on our domain; `frame-src` only the Didit hosted flow on E-06 and Cal.com on M-43; `frame-ancestors 'none'`; `form-action 'self'`; `report-to` endpoint counting violations. The workspace (`/w/*`) allows no third-party origin at all |
| Other headers | `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`; `X-Content-Type-Options: nosniff`; `Referrer-Policy: strict-origin-when-cross-origin` (`no-referrer` on `/r/s/*` share links); `Permissions-Policy` denying camera, microphone, geolocation, clipboard-read, display-capture on every route (E-06 and E-13 open vendor flows in their own origin) |
| Cookies | `__Host-` prefix, `Secure`, `HttpOnly`, `SameSite=Lax`, path `/`, host-only; no cookie shared across `app.`, `labs.`, `ops.` |
| Redirects | `next` parameters must be same-origin paths (`^/`), as `iam.sign_in_attempts.next_path` already enforces |
| WAF custom rules (Free plan) | Block `/api/jobs/*` on public hostnames; block `/api/webhooks/*` methods other than POST; challenge on unusual countries only for `ops.` (Access already gates it) |
| Outbound requests (SSRF) | Lab webhook URLs and bucket endpoints are resolved at send time and refused if the address is private, loopback, link-local or a cloud metadata range; redirects not followed (`22` webhook endpoints, `21` destinations) |
| Uploads | Size and MIME allowlists per bucket; sniffed type must match; never served inline from our origin except re-encoded images |
| Errors | `refCode` only; no stack traces or SQL in responses (`00` §11) |

### 3.6 Business abuse cases

| Abuse case | Signal or control | Decision path |
|---|---|---|
| Account sharing or resale | IDV once per person (11), new-device notices, `auth.concurrent_sessions` input, payout destination fingerprint equality | Signal to 25 → T&S case → human decision through 18 (AP4) |
| AI substitution of judgment | Output-level similarity and authenticity signals from the allowlist (`16` §4.10); no keystroke capture | Signal → investigation → account review (C4) |
| Credential forgery | Primary-source registry checks; cross-account `number_hmac` duplicate signal | Two-person forgery referral (11) |
| Payout redirection after takeover | 48 h hold on changed destinations; security notice on change; protective lock | `17` §4; `25` A-21 |
| Lab scraping pseudonyms to re-identify | Per-tenant pseudonyms, no country or time, small-n suppression | §5 |
| Insider exporting a tenant's data | Scoped grants with expiry; exports audited and visible to the lab; break-glass reviewed within 24 h | `10` §4.5 |
| Ledger figure manipulation | One definition per figure; quarterly freeze hash and Ed25519 signature | `20` |
| Verify-code forgery | Ed25519 signatures with published keys | `19` |

### 3.7 Residual risks

| # | Risk | Why it remains | Mitigation now | Trigger to revisit |
|---|---|---|---|---|
| RR1 | Code execution in the web Worker (dependency compromise) reaches all data the login role can assume, including `app_system` | One deployable by design (AP9, K1) | Supply-chain controls (§13), small dependency set, SBOM, staged rollout with `wrangler rollback` | First lab requiring segregated compute, or v2 extraction |
| RR2 | Admin keys in the web Worker bypass Storage and Auth policies if stolen | Supabase admin operations need them (§4.6) | Data API exposes no schema; one key per port (`SUPABASE_AUTH_ADMIN_KEY`, `SUPABASE_STORAGE_ADMIN_KEY`), loaded only in `AuthAdminPort` and `StorageAdminPort`; CI import fence; rotation runbook (`35` R-072, ADR-0016) | Per-purpose secret keys confirmed at project creation **[verify; week-1 spike]** |
| RR3 | Single human holds `security_admin` and `data_owner` | Team of one (K4) | Two-person rules still enforced; A-27 shows C16 two-person "not met"; external reviewer contracted | Second staff member |
| RR4 | No signature-based antivirus | No free option in Workers | Structural scan, quarantine, small trusted uploader set | First lab requirement or S-21 attachments (`26` Q-26-5) |
| RR5 | Free-tier log retention (Supabase 1 day, Access 24 h, Workers 3–7 days) is too short for forensics | Zero budget | Security-relevant facts written to `platform.audit_log`, not logs; monthly evidence export | SOC 2 audit window starts (§10.3) |
| RR6 | All data in one EU region (Supabase `eu-west-1`) for practitioners and labs everywhere; US-based sub-processors still receive some personal data | One region (`02` §3.1, ADR-0015) | Transfer mechanisms in DPAs (§8.4) | Per-tenant region pinning trigger (`00` §4) |

---
## 4. Authentication and authorisation, end to end

`10_identity_access.md` owns the mechanics; this section states the system-wide rules and how the layers combine.

### 4.1 Identities

| Actor kind (`00` §5.1) | Authenticates with | Identity record | Host | Notes |
|---|---|---|---|---|
| `anonymous` | nothing | none | marketing, verify pages, sign-in | Turnstile on writes; rate limits |
| `practitioner` | Supabase Auth: email link or 6-digit code, Google OAuth; TOTP MFA (passkeys v1) | `iam.users` + `profile.practitioners` | `app.` | Global, not tenant-scoped |
| `lab_member` | Email link or code; Google only if `lab_access_policies.allow_google`; SAML SSO behind flag `iam.lab_sso` (paid trigger) | `iam.users` + `iam.lab_memberships` | `labs.` | One tenant per session (`session_contexts.lab_org_id`) |
| `staff` | Cloudflare Access identity **and** Supabase Auth session at `aal2` | `iam.users` + `iam.staff_members` + `iam.access_grants` | `ops.` | Includes external reviewers and the auditor (`is_external`) |
| `api_key` | `Authorization: Bearer pak_…` | `iam.api_keys` | `/api/v1` (v1) | Scopes only; inherits no user role |
| `system` | HMAC job token via service binding; provider signature for webhooks | named job | `/api/jobs`, `/api/webhooks` | Never from a browser session |

Phone numbers are never an authentication factor (D-12, D-52, `10` I-10-11). There are no passwords.

### 4.2 Session and MFA policy

All values are parameters (`00` §12.3); defaults are `10` Q-10-6 pending D-12.

| Host | Idle expiry | Absolute expiry | MFA | Step-up (recent MFA) required for |
|---|---|---|---|---|
| `app.` | 12 h sliding | 30 days | Nudged; required from the next sign-in when the practitioner holds an active placement on a `restricted` project; "remember this device" allowed only where not required | Data export download (E-49), account deletion (E-51), MFA removal; payout method change (E-33, **proposed** for `17`, in addition to its 48 h hold) |
| `labs.` | Org policy, default 12 h | Org policy (`session_max_hours`) | Required for roles with `requires_mfa` and when `mfa_required_all`; see §4.11 | Destination configuration and Restricted downloads (`21`), audit export (`26` §4.6), API key creation, SSO enforcement, member role changes |
| `ops.` | 15 min UI idle lock (PII blurred) | 8 h | Always (`app.staff_can` requires `aal2`) | Every `reveal_pii`, every two-person approval, break-glass, `ApproveChange` |

Step-up recency is one parameter, `iam.step_up_max_age_seconds` (default 600; adopted per `35` R-081), read through the IAM query `iam.RequireRecentMfa`; modules may set a shorter value but never a longer one (conflict C-9 resolved).

### 4.3 Authorisation layers

Every request passes the same ordered layers. A request must clear every layer; no layer trusts an earlier one.

```mermaid
flowchart TB
  R["Request"] --> L0["L0 Edge<br/>TLS, WAF rules, rate limits, Turnstile"]
  L0 --> L1{"L1 Access gate<br/>ops. and previews only"}
  L1 -->|"no valid Access JWT"| DENY1["403 at edge"]
  L1 -->|"ok or not ops."| L2["L2 Middleware<br/>host to shell, cookie for host"]
  L2 --> L3{"L3 GetActorContext<br/>session context, host match, status"}
  L3 -->|"revoked, expired, wrong host"| DENY2["401 S-05 or S-10"]
  L3 -->|"limited user, route not allowlisted"| SHELL["Limited-access shell"]
  L3 --> L4{"L4 Command authorize<br/>role, permission, scope, aal2, conflict exclusions"}
  L4 -->|"fails"| DENY3["403 or 404 cross-tenant"]
  L4 --> L5{"L5 Domain guards<br/>state machine, commitments, two-person"}
  L5 -->|"fails"| PRE["412 checklist"]
  L5 --> L6["L6 db.withActor<br/>claims set, role authenticated"]
  L6 --> L7{"L7 RLS policies<br/>app helpers per statement"}
  L7 --> L8["L8 Writer role for writes<br/>grants per schema, append-only triggers"]
  L8 --> L9["L9 DB constraints<br/>composite tenant FKs, checks, uniqueness"]
  L9 --> AUD["Audit row and DR in the same transaction"]
```

| Layer | Fails closed when | Owner | Test family |
|---|---|---|---|
| L1 | Access JWT absent, expired, wrong audience or bad signature | Edge config + middleware | `sec.ops_requires_access_jwt` |
| L3 | Session revoked, past absolute expiry, actor kind not allowed on host, user `deleted` | 10 | `iam.revoked_session_reads_nothing` |
| L4 | Any permission check or grant scope fails; required MFA missing | 10 + owning module | per-command contract tests |
| L5 | A commitment guard or precondition fails | Owning module | commitment control tests (A-27) |
| L7 | No policy matches | Owning module | RLS linter, cross-tenant denial tests |
| L8 | Writer role lacks the grant; append-only trigger | Owning module | `<table>_append_only` tests |
| L9 | Constraint violation | Owning module | migration tests |

Domain authorisation (L4) and RLS (L7) are deliberately redundant: a bug in one is caught by the other. A query that returns rows the command layer did not expect is a test failure, not a feature.

### 4.4 Row-level security standards

These extend `00` §5.3–§5.4 and apply to every migration.

1. `enable row level security` **and** `force row level security` on every table, including reference data and projections. CI fails otherwise (`00` §5.4).
2. At least one `select` policy per table; a table nobody should read from a session gets an explicit `using (false)` policy so the intent is visible.
3. Helper calls are wrapped in `(select …)` so Postgres evaluates them once per statement (`00` §5.3).
4. Sensitive columns are protected by **column grants**, not only by views: `revoke select (col) on t from authenticated` for ciphertext, keyed hashes, secret material and provider references (examples: `profile.credentials.number_ciphertext`, `iam.api_keys.secret_sha256`, `comms.webhook_endpoints.secret_ciphertext`, `delivery.delivery_destinations.credential_ciphertext`).
5. Masked staff reads use access views created `with (security_invoker = true, security_barrier = true)` and named `<name>_v` (for example `profile.identities_masked_v`, `pay.payout_methods_masked_v`; `35` R-007); full values only through a `security definer` reveal function that calls `platform.record_audit` with a `purpose_code` (`00` §14).
6. `security definer` hygiene: `set search_path = ''`; fully qualified names; owned by a non-login owner role (`platform_owner`, `<schema>_owner`), never by `postgres`; `revoke execute … from public` then grant to the intended roles; argument validation at the top; never placed in a schema the Data API exposes.
7. Policies never trust a client-supplied tenant: the tenant comes from the row (`lab_org_id`) and the membership tables, never from a request parameter. `request.project_id` (used by `app.has_lab_permission` for project-scoped members, `13` Q-4) is set by the server after it has loaded the project under RLS.
8. Views that span tenants are `security_invoker = true` or `security_barrier` with the tenant predicate inside; reporting views (`rv_*`) are granted to `app_system` and the Ledger computation role only. **Documented exception (integration round 2):** a lab-facing read model over tables labs cannot read may be a definer view (`security_invoker = false, security_barrier = true`) only under the five conditions in `00` §6 "Lab-scoped definer view": explicit lab-scoping predicate with `app.has_lab_permission`, a dedicated non-login owner `<schema>_lab_reader` with `select` and a policy on exactly the base tables it reads, `select` granted to `authenticated` only, an entry in the CI allowlist `views.definer_allowlist`, and a pgTAP cross-tenant and missing-permission denial test plus the no-practitioner-identifier contract test. Today the allowlist has one entry, `work.lab_submission_v` (`15` §6.2).
9. Every tenant table has a cross-tenant denial test (§5.3); every append-only table has an update-and-delete-as-every-role test (`00` §8.2).

### 4.5 Database roles and the login roles

`00` §5.2 lists the non-login roles. The server needs login roles to connect through Hyperdrive; none was named in the module documents, so this document fixed them and `35` R-073 adopted them (ADR-0016; conflict C-15 resolved), adding `backup_reader` for the backup workflow (R-130).

```mermaid
flowchart LR
  subgraph login["Login roles · password in Doppler, SSL required"]
    AS["app_server<br/>noinherit, nobypassrls<br/>web and jobs Workers"]
    MIG["migrator<br/>CI migration step only"]
    BR["backup_reader<br/>BYPASSRLS, select only"]
  end
  subgraph nonlogin["Non-login roles · 00 §5.2"]
    AUTHN["authenticated"]
    ANON["anon"]
    WR["writer_iam · writer_profile · … · writer_platform"]
    SYS["app_system"]
    RET["app_retention"]
    OWN["platform_owner and schema owner roles<br/>own tables and definer functions"]
  end
  SR["service_role<br/>bypasses RLS"]
  PGS["postgres<br/>Supabase superuser"]
  AS -->|"set local role"| AUTHN
  AS -->|"set local role"| ANON
  AS -->|"set local role, after domain authorisation"| WR
  AS -->|"set local role, actor system only"| SYS
  AS -->|"set local role, retention executor only"| RET
  MIG -->|"member"| OWN
  PGS -.->|"dashboard break-glass only"| OWN
  SR -.->|"never from SQL connections"| AUTHN
```

| Role | Login | May become | Never | Statement timeout |
|---|---|---|---|---|
| `app_server` | yes (Hyperdrive) | `authenticated`, `anon`, `writer_<schema>`, `app_system`, `app_retention` via `set local role` inside a transaction | owner roles, `service_role`, `postgres`; no `CREATE` on any schema; not a table owner | 15 s (`authenticated`), 120 s (`app_system`, `app_retention`) |
| `migrator` | yes (CI migration step only) | owner roles | used by any Worker; password stored anywhere but Doppler `prd`/`preview`, read by the CI migration step through its service token (`35` R-073, R-151) | none during migration |
| `backup_reader` | yes (`backup.yml` workflow only) | — (`LOGIN`, `BYPASSRLS`, `select` on all schemas; no write grant) | used by any Worker or migration; password anywhere but Doppler `backup` **[verify `BYPASSRLS` on Supabase; fallback: the `postgres` password in Doppler `backup` only]** (`35` R-073, R-130) | none (dump) |
| `platform_owner`, `<schema>_owner` | no | — | login | — |
| `service_role` | API key only | bypasses RLS through Supabase APIs | used over a SQL connection by application code | — |
| `postgres` | Supabase dashboard | everything | used by application code or CI | — |

The `db.withActor` wrapper (`00` §5.2) is the only code that issues `set local role`; a lint rule forbids the string anywhere else. `app_system` and `app_retention` are reachable only from code paths whose `ActorContext.kind = 'system'` (job token verified) — a unit test asserts that a session-bound request cannot reach them. This narrows but does not remove RR1: code execution in the Worker could still assume these roles.

### 4.6 Service-role key, Supabase API keys and the browser surface

`00` §5.2 said `service_role` is never used by request or job code paths. Two Supabase admin APIs cannot be used without admin rights: Auth admin (`10` Q-10-2) and Storage signed-URL issuance and object administration (`26` §4.3: private buckets have no select policy for `authenticated`, so `IssueSignedUrl` and `RegisterUpload` must call Storage with admin rights). This section's narrow, testable rule is adopted by `35` R-071, R-072 and R-075 (ADR-0016; conflicts C-1 and C-2 resolved).

| Use | Port (only place the key is loaded) | Operations allowed | Called from | Audit |
|---|---|---|---|---|
| Auth admin | `AuthAdminPort` (10) | `deleteUser`, `mfa.deleteFactor`, `signOut`, SSO provider CRUD | After-commit queue `iam-after-commit`, Send Email Hook handler | `RecordAudit` per call, action `permission_change` or `delete` |
| Storage admin | `StorageAdminPort` (26, implements `ObjectStore`; adopted per `35` R-072) | `createSignedUploadUrl`, `createSignedUrl`, `HEAD`, stream for hash and scan, move to `quarantine/`, delete | `RegisterUpload`, `FinaliseUpload`, `ScanFile`, `IssueSignedUrl`, `DeleteFileObject` | Already audited by 26 (`download`, `upload`, `delete`) |
| Never | — | PostgREST queries, RPC calls, SQL, Realtime broadcast | — | — |

Technical guards:

1. **The Data API exposes no schema.** Supabase API settings list no exposed schemas (or only an empty `api` schema with no objects), so even the service-role key cannot read module tables over HTTP. This also settles that browsers never query Postgres directly (conflict C-2): reads are Server Components (`00` §10).
2. **Separate secret keys per port.** Use Supabase's per-purpose secret API keys (`sb_secret_…`) **[verify at project creation; week-1 spike]**, one for `AuthAdminPort` and one for `StorageAdminPort`, each a separate Doppler secret (`SUPABASE_AUTH_ADMIN_KEY`, `SUPABASE_STORAGE_ADMIN_KEY`), so one can be rotated without the other. The legacy JWT-based `service_role` key is disabled once the new keys are in place; if per-purpose keys are not available, one admin key is loaded by both ports only. Never used for PostgREST, RPC, SQL or Realtime; every call writes `RecordAudit` (`35` R-072).
3. **Import fence.** A lint rule fails CI if either secret name, or the Supabase admin client constructor, appears outside the two port adapters.
   **No third holder for backups** (integration round 2; supersedes `33` §17 R-19's proposed Storage S3 key). Supabase Storage S3 access keys cannot be scoped read-only, so `backup.yml` holds no Storage credential. It lists object IDs from `platform.files` as `backup_reader` and asks the web Worker for short-lived signed download URLs (`POST /api/jobs/platform.issue_backup_urls`, TTL 900 s, ≤ 500 files per call, only the seven backed-up buckets of `35` R-130), which `StorageAdminPort` issues and 26 audits as `download` with actor `ci:backup`. The call is authorised by `BACKUP_JOB_TOKEN_SECRET`, held only in Doppler `backup` (whose readers can already read the database through `backup_reader`) and accepted for no other endpoint; it is rotated with the `backup_reader` password (quarterly) and whenever Doppler `backup` access changes. The admin keys therefore stay inside the two ports (`35` R-072).
4. **Browser keys.** Browsers receive only the publishable (`anon`) key, used for Realtime private channels and for uploads with a signed upload token. RLS on `storage.objects` and `realtime.messages` is written as if that key were public, because it is.
5. **Realtime authorisation.** All channels are private. `realtime.messages` select policies admit a topic only when it names the caller: `user:<app.uid()>`, `practitioner:<app.practitioner_id()>`, `brief:<id>` with `app.has_active_brief_on`, `lab:<lab_org_id>` with `app.has_lab_permission(lab_org_id, 'projects:read')`. Broadcasts are sent from Postgres with `realtime.send()` inside the writer transaction (delivered on commit), so no server key is needed for Realtime **[verify in the week-1 spike; fallback: server broadcast with the acting user's JWT, never an admin key]** (`35` R-075, ADR-0016; Q-30-2).

### 4.7 Ops console access: Cloudflare Access plus Supabase MFA

ADR-0011 (written 8 Oct 2026, `35` R-080 to R-084). Two independent identity checks guard `ops.`: Cloudflare Access proves the person is on the staff allowlist; Supabase Auth with `aal2` proves the account and second factor; IAM then requires an active, scoped grant for every action.

```mermaid
sequenceDiagram
  autonumber
  participant B as "Staff browser"
  participant CFA as "Cloudflare Access"
  participant MW as "Edge middleware"
  participant WEB as "Ops shell"
  participant SA as "Supabase Auth"
  participant IAM as IAM
  participant PLT as "PLT audit"
  B->>CFA: GET ops.pantheonsai.com
  alt no Access session
    CFA-->>B: Access login, one-time PIN to allowlisted email
    B->>CFA: PIN or IdP login
  end
  CFA->>MW: request with Cf-Access-Jwt-Assertion
  MW->>MW: verify JWT signature with team certs, aud, iss, exp, email
  alt invalid or missing
    MW-->>B: 403, no app code runs
  end
  MW->>WEB: forward, Access email in request context
  WEB->>IAM: GetActorContext ops session cookie
  alt no session or aal1
    WEB-->>B: S-01 then S-04 TOTP challenge
    B->>SA: email code and TOTP
    SA-->>WEB: session aal2
    WEB->>IAM: CompleteSignIn host ops
  end
  IAM->>IAM: Access email equals staff user primary email, staff_members active
  alt mismatch
    IAM-->>B: 403, audit login denied
  else ok
    IAM->>PLT: RecordAudit login staff
    IAM-->>WEB: ActorContext staff, grants read per request
  end
```

| Setting | Value |
|---|---|
| Access application | Self-hosted app for `ops.pantheonsai.com` and the preview hostnames; policy "Include: emails in group `staff`"; session duration 8 h to match the ops absolute expiry |
| Access identity | One-time PIN to the allowlisted email at MVP (free); Google Workspace or another IdP when the first hire joins (`02` row 11, OI-3) |
| Middleware check | Verify `Cf-Access-Jwt-Assertion` against `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs` (cached in KV), `aud` equal to the application tag, `exp` in the future; the header's mere presence is not enough (tightens `10` §8 row "Cloudflare Access") |
| Identity binding | The Access email must equal the staff user's verified primary email (`iam.contact_points`); otherwise refused and audited |
| Second factor | TOTP at MVP; WebAuthn hardware keys required for every staff account once a second staff member exists (Q-10-11); recovery-code use on a staff account alerts `security_admin` and keeps the ops session blocked until re-enrolment (`10` §4.2) |
| Device posture | Not available on the free plan in a way we can rely on **[3P]**; recorded as a gap against A §0.1 |
| Offboarding | `OffboardStaffMember` revokes grants and sessions; the Access group membership is removed in the same runbook step; the monthly `iam.mfa_policy_audit` report also lists Access users with no active staff member |

### 4.8 Staff access lifecycle and separation of duties

Mechanics are in `10` §4.5 and `26` §4.6. System-wide rules:

| Rule | Mechanism |
|---|---|
| No standing privilege | Every grant has `expires_at` ≤ 90 days; break-glass ≤ `iam.break_glass_max_hours` |
| Least privilege by client and field | `client_scope = all` only for read-masked roles and `security_admin` (`IAM.SCOPE_TOO_BROAD`) |
| Purposeful PII access | `reveal_pii` permissions + purpose code + audit row; client-relevant reveals mirrored to L-19 |
| Visible to the lab | `ListStaffWithTenantAccess` (D-82) and `client_visibility = 'visible'` audit rows |
| Quarterly review | `iam.open_quarterly_access_review`; unconfirmed items lapse and revoke |
| Two-person actions | Recorded on the DR (`second_approver_id`), checked distinct and conflict-free (`00` §5.5) |

Separation-of-duties matrix (who may not combine roles on one case). At launch one person may hold several roles; conflict checks still apply per case (`01` §5.1), and A-27 shows each two-person control as "not met" until two eligible humans exist.

| Control | First person | Second person must be | Source |
|---|---|---|---|
| Staff grant above read | `security_admin` or manager | another `security_admin` or manager, not the grantee | `10` I-10-03 |
| Pay run approval | `finance_preparer` | `finance_approver`, different person | `17`; Ops §0.5 |
| Restriction | `ts_investigator` or `ts_lead` | different approver; reviewer later must be uninvolved (C4) | `18` X5 |
| Fraud finding (C5 exception) | `ts_lead` | `finance_approver` or `appeals_lead` | `25` |
| Retention policy publish | `legal_approver` | `data_owner` | `26` retention_policies |
| Critical config or schedule change | proposer | approver ≠ proposer | `26` change_proposals |
| Privacy refusal or partial | `data_owner` | `legal_approver` | `24` §3.2 |
| Signing-key compromise | `security_admin` | `legal_approver` | `26` `platform.MarkSigningKeyCompromised` (`35` R-079) |
| Accept security risk | `security_admin` | `legal_approver` | `26` `AcceptSecurityRisk` |
| Restricted delivery destination | lab configurer | different `lab_security_reviewer` | `21` |

### 4.9 Control-plane and vendor-console access

The dashboards are more powerful than any application role, so they get their own rules.

| Account | Who | Factor | Logging | Rule |
|---|---|---|---|---|
| GitHub org | Founder; Claude acts through the founder's sessions and tokens | Hardware key (WebAuthn) | GitHub audit log | No direct pushes to `main` by convention; gates enforced inside the workflows (founder-dispatched production deploys, required checks verified in-workflow, deploy guard), because protected branches and environment reviewers are not available on free private repositories **[verify]**; Actions pinned by SHA. Trigger: a second human with write access, or a lab asking for branch-protection evidence → GitHub Pro or Team (`35` R-151) |
| Cloudflare account | Founder | Hardware key | Cloudflare audit log | Registrar lock; API tokens scoped per use (deploy, R2 write, DNS read) |
| Supabase org | Founder | TOTP or hardware key | Supabase audit (Pro: longer retention) | Dashboard SQL editor is **database break-glass** (below) |
| Doppler | Founder | Hardware key or TOTP | Doppler activity log (3 days on Free) | `prd` config readable only by the founder and per-workflow service tokens; zero config syncs (`35` R-151, ADR-0031) |
| Stripe, Wise | Founder; later `finance_approver` | Hardware key or TOTP | Vendor logs | Payout approval in vendor UI only through the pay-run runbook (`33`) |
| Didit, Resend, PostHog, Sentry, Better Stack, Zoho, Cal.com, Documenso, Anthropic | Founder | TOTP minimum | Vendor logs | Accounts recorded in the S-18 list as they are created (`02` §7) |

**Database break-glass.** Using the Supabase SQL editor (superuser) against production is allowed only to restore service or data when the application path cannot (for example a failed migration). Procedure: open an incident (§12), record intent in `platform.incidents`, run statements from a reviewed script, never `update` or `delete` a ledger table (the triggers fire for `postgres` too; disabling a trigger is itself a SEV-1 event), then record a DR with action `ACCESS/db_break_glass` (seeded in 18's `ACCESS` family, `35` R-112) within 24 h and open an S-12 internal incident. This is distinct from application break-glass (10's `InvokeBreakGlass`, a time-boxed grant), which is the only application break-glass path (`35` R-074; conflict C-3 resolved).

### 4.10 Machine identities

| Credential | Direction | Format and storage | Verification | Rotation |
|---|---|---|---|---|
| Lab API key | in | `pak_<8>_<43>`; keyed HMAC at rest (`IAM_HASH_PEPPER`) | Constant-time compare; scope and project checks; optional IP allowlist | Mandatory expiry; overlap on `RotateApiKey` |
| Provider webhooks | in | Provider secrets in Doppler | Signature over raw body before parsing (`26` §4.2) | On vendor rotation or compromise |
| Job token | jobs → web | HMAC-SHA-256 over job name, run ID, expiry; `JOB_TOKEN_SECRET` | Expiry ≤ 5 min; run ID must exist in `job_runs` | Quarterly or on compromise |
| Lab webhook signing | out | Per-endpoint secret, envelope-encrypted (`22` `webhook_endpoints`) | Lab verifies `webhook-signature` | `comms.webhook_secret_overlap_hours` overlap |
| Lab bucket credentials | out | Role ARN with external ID (preferred) or envelope-encrypted HMAC/SAS secret (`21`) | Destination verification write | Lab-driven; re-verify on change |
| Supabase admin keys | out | Doppler; §4.6 | — | §6.7 |
| Backup URL token | `backup.yml` → web Worker | HMAC token, `BACKUP_JOB_TOKEN_SECRET` in Doppler `backup` only; accepted only for `platform.issue_backup_urls` (§4.6, integration round 2) | Expiry ≤ 5 min; job name must match | With the `backup_reader` password, quarterly, and on any Doppler `backup` access change |

### 4.11 MFA requirement matrix

Consolidates `01` §3.1, `10` §2.2 and D-12; the last column is the rule adopted by `35` R-080 (conflict C-8 resolved; D-12 may widen it, never narrow it). Referees also require MFA.

| Role or actor | `01` §3.1 | `10` role matrix | D-12 recommendation | Proposed rule |
|---|---|---|---|---|
| All staff, external reviewers | Required | Required (`aal2` in `app.staff_can`) | Required | Required |
| `lab_admin`, `lab_signer`, `lab_security_reviewer` | Required | Required | Required | Required |
| `lab_researcher` (content) | — | Required | Required | Required |
| `lab_auditor` (v1) | — | Required | Required | Required |
| `lab_engineer` | — | Not required | Required | **Required** (holds `api_keys:configure` and `deliveries:read`; `21` already needs MFA recency for destinations) |
| `lab_project_manager` | — | Not required | Required | **Required** (holds `content:read`, `projects:write`, `standards:write`) |
| `lab_finance` | — | Not required | Required | Nudged; required when org policy says so |
| `lab_guest` | — | Not required | Required | Not required (time-boxed, single project); required if granted `content:read` |
| Practitioner on a `restricted` project | Required | Required | Required | Required |
| Practitioner who is a Referee | — | — | — | Required (`35` R-080) |
| Other practitioners | Nudged | Nudged | Nudged | Nudged |

---
## 5. Tenant isolation between labs

The tenant is the lab organisation (`00` §4). Practitioners are global and meet a tenant only through offers, placements and briefs; staff meet a tenant only through scoped grants.

### 5.1 Isolation layers

```mermaid
flowchart TB
  subgraph A["Lab A tenant"]
    A1["labs, work, quality, delivery rows<br/>lab_org_id = A"]
    A2["Storage t/A/…"]
    A3["Pseudonyms P-xxxx scoped to A"]
  end
  subgraph B["Lab B tenant"]
    B1["rows with lab_org_id = B"]
    B2["Storage t/B/…"]
    B3["Pseudonyms scoped to B"]
  end
  LM["Lab member of A<br/>session lab_org_id = A"] -->|"has_lab_permission A"| A1
  LM -->|"signed URL after RLS read"| A2
  LM -.->|"RLS returns no rows, API 404"| B1
  PR["Practitioner"] -->|"has_active_brief_on item"| A1
  PR -->|"has_active_brief_on item"| B1
  ST["Staff"] -->|"staff_can permission, A in client scope"| A1
  ST -.->|"no grant for B"| B1
  ST -->|"every tenant read"| L19["L-19 audit slice of the tenant"]
```

### 5.2 Controls by channel

| Channel | Isolation control | Where | Test |
|---|---|---|---|
| Tables | `lab_org_id not null` on client-segregated rows; `unique (lab_org_id, id)` on parents; composite foreign keys on children; tenant RLS policies | `00` §4 | Cross-tenant denial test per table |
| Project scope inside a tenant | `iam.lab_membership_projects` + project-scoped `app.has_lab_permission` overload | `10`, `13` Q-4 | `iam.membership_project_cross_tenant_denied` |
| Storage | Path prefix `t/<lab_org_id>/…` built by Platform; check constraint `ck_files__prefix_matches_scope`; no direct object read policy; signed URLs after an RLS-checked owner read | `26` §4.3 | `platform.storage_prefix_matches_tenant`, `platform.signed_url_requires_rls_read` |
| Pseudonyms | Per-tenant random codes; lab queries resolve codes through `profile.lab_pseudonyms`, which never returns `practitioner_id` | `11` §4.9 | Lab read-model contract tests (X10) |
| Aggregates | `suppressSmallN(n, 5)` on lab views; 30 on the public Ledger | `00` §4 | Suppression tests |
| Search | `search_documents.visibility = 'tenant'` rows carry `lab_org_id` and `required_permission` | `26` §6.2 | `search_documents` cross-tenant test |
| Events and outbox | `tenant_id` on every tenant event; payloads hold IDs only; consumers re-query under their own rules | `00` §9.1 | Event schema lint |
| Outbound webhooks | Endpoint belongs to one tenant; delivery filter on `tenant_id` and the endpoint's `project_ids` | `22` | Webhook routing test (one tenant's event never reaches another's endpoint) |
| Deliveries | Destination per tenant/project; credentials per destination; manifests signed per batch | `21` | `delivery` cross-tenant tests |
| Audit | `v_audit_log_tenant` filters `client_visibility = 'visible'` and `lab_org_id`; practitioner rows only as rollups | `26` §4.6 | `audit_log` cross-tenant test |
| Cache | Authenticated routes are dynamic: no Next.js data cache, `unstable_cache` or ISR on any route under `app.`, `labs.`, `ops.` or `/api/v1`; any cache key must include the actor and tenant; the OpenNext incremental cache in R2 holds only marketing routes | §3.5 | Build-time check listing cached routes; fails on a cached authenticated route |
| KV and Queues | Keys and messages hold IDs and version stamps only, never tenant content | `26` §8 | Code review checklist §13 |
| LLM prompts | No lab content is sent to the LLM at MVP; lab support routes have `ai_answer_allowed = false` (`24` Q-24-17); a future feature that sends lab content needs the lab's written consent and an ADR | ADR-0012 | Route config test |
| Logs and errors | Typed IDs only; Sentry request bodies scrubbed | `00` §14 | Log scrubber unit test |
| Staff | Grants list tenants for any role with `content:read`, `reveal_pii` or `decide` on tenant data | `10` §4.5 | `iam.grant_scope_too_broad` |
| API keys | One tenant per key; project list optional; scopes are a closed set | `10` | `iam.api_key_requires_expiry_and_scopes` |
| Practitioners across tenants | Access only through an active brief or Referee assignment on that item; a practitioner's own submission history lists items by brief ref, never other tenants' content | `00` §5.3 | `wrk` RLS tests |

### 5.3 Tenant isolation test suite

Runs in CI on every PR that touches a migration or a query (`33`), against a seeded database with two tenants (`lab_a`, `lab_b`), two practitioners placed on one each, one practitioner placed on both, and staff with grants on `lab_a` only.

| Test | Asserts |
|---|---|
| `sec_cross_tenant_select_<schema>_<table>` (generated for every table with `lab_org_id`) | A `lab_a` member reading with `role authenticated` sees zero `lab_b` rows |
| `sec_cross_tenant_write_<schema>_<table>` | Writer commands invoked with a `lab_a` actor and a `lab_b` ID fail with `NOT_FOUND` |
| `sec.cross_tenant_storage_prefix` | Signed URL issuance for a `t/<lab_b>/…` file refused for `lab_a` actors and for staff without `lab_b` scope |
| `sec.cross_tenant_api_404` | Every `/api/v1` route returns 404 (not 403) for another tenant's typed ID |
| `sec.practitioner_without_brief_denied` | A practitioner with no active brief on an item cannot read its content, verdicts or files |
| `sec.staff_out_of_scope_denied` | Staff with a `lab_a` grant cannot read `lab_b` content, even with `content:read` |
| `sec.lab_read_models_pseudonymous` | Every lab-facing query result contains no column in the direct-identifier list (name, email, phone, country of residence, `practitioner_id`, `user_id`) and no per-person duration (X10) |
| `sec.pseudonym_not_correlatable` | The same practitioner has different codes in `lab_a` and `lab_b` |
| `sec.no_cached_authenticated_routes` | The build manifest has no ISR or cached route under an authenticated host |
| `sec.webhook_tenant_routing` | An event with `tenant_id = lab_a` is never queued for a `lab_b` endpoint |

A migration that adds a table with `lab_org_id` and no generated test fails the RLS linter.

### 5.4 Allowed cross-tenant flows

| Flow | Why it is allowed | Guard |
|---|---|---|
| Open Ledger aggregates across tenants | Public method (C6) | Suppression n < 30; reporting views carry no tenant identifiers in public outputs |
| A practitioner's Practice Record entries for several labs | Practitioner owns their record (C11) | Client name only per the engagement's `client_name_disclosure` and approved descriptions (`19`) |
| Qualification sets owned by the platform | Not tenant data (`03` Q-3) | Client-provided sets carry `lab_org_id` and never feed another lab |
| Staff with `security_admin` client scope `all` | Incident response | Every tenant read is a `visible` audit row in that tenant's L-19 |

---
## 6. Secrets and key management

### 6.1 Principles

1. **One source of truth.** Doppler (`02` row 19, ADR-0010) holds every secret in configs `dev`, `preview`, `prd` and `backup`. Secrets reach CI through a Doppler service token per workflow and reach the Workers (`pantheons-web`, `pantheons-jobs`) through `wrangler secret bulk` at deploy; no Doppler config syncs and no GitHub environment secrets are used (`35` R-151, ADR-0031). Nothing secret is committed, pasted into a workflow file, logged, emitted in an event, or bundled for the browser (`00` §14). `NEXT_PUBLIC_` variables are reviewed as public.
2. **Separation by purpose.** One secret per purpose (HMAC peppers, KEKs, signing keys, provider keys), so a rotation or compromise touches one thing.
3. **Versioned names.** Keys that protect stored data or signatures carry a version or key reference in the name (`_V1`, `_<key_ref>`); ciphertext and signatures record which version produced them.
4. **Least exposure.** Workers read secrets from bindings at call time; secrets never enter Workflow state, queue messages or KV.
5. **Loss vs compromise.** Signing keys are not backed up (loss means rotate; old signatures still verify with the published public key). Data-encryption KEKs and the backup identity **are** escrowed offline, because losing them loses data.

### 6.2 Secret inventory

| Secret (Doppler name) | Purpose | Read by | Rotation | On compromise |
|---|---|---|---|---|
| Hyperdrive config for `app_server` | Postgres login (§4.5) | web, jobs (binding) | 180 days | Rotate password, update Hyperdrive, review `pgaudit` and audit log |
| `MIGRATOR_DATABASE_URL` | Migrations (login role `migrator`) | Doppler `prd`/`preview`, read only by the CI migration step's service token (`35` R-073, R-151) | 180 days | Rotate; diff schema against migrations |
| `BACKUP_READER_DATABASE_URL` | Backup dumps (login role `backup_reader`) | Doppler `backup`, read only by `backup.yml` (`35` R-073, R-130) | 180 days | Rotate; review dump history |
| `BACKUP_AGE_DRILL_IDENTITY` | Second `age` recipient for unattended monthly restore drills | Doppler `backup` (`35` R-130) | Yearly | Rotate; re-encrypt retained backups to the new drill recipient |
| `SUPABASE_AUTH_ADMIN_KEY` | `AuthAdminPort` (§4.6; adopted `35` R-072) | web, jobs | 180 days | Revoke key in Supabase, issue new; review Auth admin audit |
| `SUPABASE_STORAGE_ADMIN_KEY` | `StorageAdminPort` (§4.6; adopted `35` R-072) | web, jobs | 180 days | Revoke; review Storage access; treat private objects as exposed (§12) |
| `IAM_HASH_PEPPER` | Keyed hashes of contact values, codes, tokens, API key secrets (`10` §2.2) | web, jobs | Never rotated in place (would break lookups); a new version is added and dual-written only if compromised | Add `_V2`, rehash on next use, force API key rotation |
| `PROFILE_HASH_PEPPER` (**proposed name** for `11`'s "secret pepper") | `credentials.number_hmac` duplicate detection | web, jobs | As above | As above |
| `STAFFING_HASH_PEPPER` (**proposed name** for `14`'s "secret pepper") | Waitlist and referral `email_hmac` | web, jobs | As above | As above |
| `ANALYTICS_ID_PEPPER` | `distinct_sha256` for analytics (`26` §4.11) | web, jobs | Yearly (breaks cross-year linkage, intended) | Rotate; delete PostHog persons |
| `JOB_TOKEN_SECRET` | Job callbacks (`26` §4.4) | web, jobs | 90 days, 10-minute overlap | Rotate immediately; audit `job_runs` for unknown run IDs |
| `CI_JOB_TOKEN_SECRET` | CI calls to the allow-listed job endpoints only (§3.3 TB7; never `pay.*`, `standing.*` or retention jobs) | web (verify), CI workflows | 90 days | Rotate; a CI compromise cannot move money (`35` R-090) |
| `KEK_PII_V<n>` (adopted, `35` R-077, ADR-0017) | Wraps DEKs for `pii:sensitive` columns: `profile.practitioner_identities.date_of_birth_ciphertext`, `profile.credentials.number_ciphertext`, `labs` billing `tax_id_ciphertext`, `ops` `provider_reference_enc` | web, jobs | Yearly; re-wrap job (§6.3) | New version, re-wrap all, destroy old; assess exposure |
| `KEK_SECRETS_V<n>` (adopted, `35` R-077) | Wraps DEKs for third-party credentials: `delivery.delivery_destinations.credential_ciphertext`, `comms.webhook_endpoints.secret_ciphertext`, `record` share-link `token_ciphertext`, `comms` push keys (v1) | web, jobs | Yearly | New version, re-wrap; ask labs to rotate bucket credentials and webhook secrets |
| `FILES_AGE_IDENTITY_V<n>` (adopted, `35` R-078) | Decrypts application-encrypted objects in `pii:sensitive` buckets (§6.4) | web (decrypting download route), jobs | Yearly; new uploads use the new recipient, old objects re-encrypted by job | Re-encrypt all objects; assess exposure |
| `RECORD_SIGNING_KEY_<key_ref>` | Ed25519 for verify codes, letters, Record PDFs (`19`); registry row in `platform.signing_keys` with `purpose = record` | web, jobs | Yearly or on staff change | `platform.MarkSigningKeyCompromised` (two-person); 19 runs `record.resign_codes` |
| `ARTIFACT_SIGNING_KEY_<key_ref>` (renamed from `ARTIFACT_SIGNING_KEY`; adopted `35` R-079, ADR-0018) | Ed25519 for Ledger artefacts, delivery manifests, audit exports, deletion certificates (`20`, `21`, `26`) | jobs | Yearly | Mark compromised in the key registry; re-sign current artefacts; notify labs (§6.5) |
| Backup `age` recipients (public) / founder identity (offline) | Encrypt nightly dumps, Storage object copies and outbox archives to two recipients (founder offline identity and the drill key above) | `backup.yml` (recipients only) | Offline identity never online; recipients rotated yearly | Re-encrypt retained backups with new recipients (`35` R-130) |
| `STRIPE_SECRET_KEY` (restricted key), `STRIPE_WEBHOOK_SECRET` | Payouts, invoicing (`17`, `13`) | web, jobs | 180 days (restricted key) | Roll in Stripe; review payouts and payee changes |
| `WISE_API_TOKEN`; Wise webhook public key (public) | Gap payout rail | jobs | 180 days | Revoke; review transfers |
| `DIDIT_API_KEY`, `DIDIT_WEBHOOK_SECRET` | Identity verification (`11`) | web, jobs | 180 days | Rotate; ask Didit for access logs |
| `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` | Email out and in (`22`) | web, jobs | 180 days | Rotate; check sending logs for spoofed mail |
| `DOCUMENSO_*`, `CALCOM_WEBHOOK_SECRET`, `BETTERSTACK_*` | Provider integrations (`HELPSCOUT_WEBHOOK_SECRET` removed: no third-party helpdesk at MVP, `35` R-149) | web, jobs | 180 days | Rotate |
| `ANTHROPIC_API_KEY` | LLM assist (ADR-0012) | jobs | 180 days; spend limit set in console | Rotate; review usage |
| `TURNSTILE_SECRET_KEY` | Bot checks | web | Yearly | Rotate |
| `AWS_DELIVERY_ACCESS_KEY_ID`, `AWS_DELIVERY_SECRET_ACCESS_KEY` (v1, `35` R-154) | Our principal that calls STS `AssumeRole` into lab roles with an external ID (`21`) | jobs | 90 days; the IAM user may only call `sts:AssumeRole` | Deactivate key; notify affected labs |
| `CLOUDFLARE_API_TOKEN` (deploy), `SENTRY_AUTH_TOKEN`, `R2_BACKUP_WRITE_TOKEN` | CI deploys, release tagging, backups | Doppler, read by each workflow through its own Doppler service token (the only secret stored in GitHub per workflow, `35` R-151) | 180 days | Rotate; review deploy history |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (v1) | Screening rooms (`12`) | web | 180 days | Rotate |

Public values that are not secrets but are pinned: Supabase publishable key, Sentry DSN, PostHog project key, Turnstile site key, Wise webhook public key, the backup `age` recipient, all Ed25519 public keys.

### 6.3 Application-layer envelope encryption (columns)

`00` §14 requires envelope encryption for sensitive values; module docs referred to a "module KEK" (`21`) and a "KMS key reference" (`22`). There is no KMS in the stack (`02`), so the design below provides the same property with Doppler-held KEKs. Adopted by `35` R-077 (ADR-0017; conflict C-6 resolved): `22`'s `secret_key_id` and `21`'s `credential_key_id` both hold the KEK id. Paid-upgrade trigger (recorded in `02`): a lab contract or SOC 2 control that requires HSM-backed keys → AWS KMS behind the same `KeyWrapPort` **[verify per-key monthly fee]**.

```mermaid
flowchart LR
  V["Plaintext value<br/>e.g. licence number"] --> E["encryptField<br/>WebCrypto AES-256-GCM"]
  DEK["Fresh 256-bit DEK per value"] --> E
  AAD["AAD = schema.table.column plus row id"] --> E
  E --> CT["ciphertext and tag"]
  DEK --> W["AES-KW wrap"]
  KEK["KEK_PII_Vn or KEK_SECRETS_Vn<br/>Workers secret from Doppler"] --> W
  W --> WD["wrapped DEK"]
  CT --> ENV["bytea envelope v1<br/>version · kek id · wrapped DEK · IV · ciphertext and tag"]
  WD --> ENV
  ENV --> COL[("*_ciphertext column<br/>select revoked from authenticated")]
```

| Rule | Detail |
|---|---|
| Algorithm | AES-256-GCM (WebCrypto in the Worker), 96-bit random IV, per-value DEK wrapped with AES-KW under the KEK |
| Binding | AAD is `<schema>.<table>.<column>:<row id>`, so a ciphertext copied into another row or column fails to decrypt |
| Envelope | `bytea`: format byte `0x01`, KEK id (e.g. `kek_pii_v1`), wrapped DEK, IV, ciphertext with tag. `comms.webhook_endpoints.secret_key_id` stores the KEK id (it is not a cloud KMS reference) |
| Where it runs | Encryption runs in the command handler and needs no network call (the KEK is a local Worker binding), so it does not break the "no external calls inside a transaction" rule (`00` §10); decryption happens only in the module's reveal path or the job that needs the plaintext |
| Registry | A code registry `encryptedFields.ts` (26 library, `35` R-077) lists every encrypted column with its KEK family; CI fails if a column named `*_ciphertext` or `*_enc` is not registered, or a registered column lacks a column-grant revoke |
| Search and dedupe | Never on ciphertext; use a keyed hash column (`number_hmac`) with its own pepper |
| Rotation | Add `KEK_*_V(n+1)`; new writes use it; `platform.rewrap_ciphertexts` job (26) unwraps and re-wraps DEKs (data is not re-encrypted), batch by registry entry, writing a `job_runs` row; when no envelope references the old id, the old KEK is disabled in Doppler, kept 30 days, then destroyed with a DR `ACCESS/key_destroyed` |
| Escrow | Each KEK version is exported once, encrypted to the offline backup `age` identity, and stored with the backup identity's escrow (two physical locations) |

### 6.4 Application-layer encryption of sensitive objects

Supabase Storage encrypts at rest on the provider side, but anyone holding the storage admin key, or a provider-side breach, could read objects in plaintext. Objects in `pii:sensitive` buckets are therefore encrypted by us with `age` (X25519) to recipient `FILES_AGE_IDENTITY_V<n>` before they are stored; no signed URL to ciphertext is ever issued to a browser (adopted by `35` R-078; conflict C-7 resolved):

| Bucket | Contents | Encryption | Read path |
|---|---|---|---|
| `tax-forms` | Signed W-8BEN PDFs (foreign TIN, address, date of birth) (`17`) | `age` (X25519) to `FILES_AGE_IDENTITY_V<n>` recipient; the server renders and encrypts the PDF, so no plaintext is uploaded | `pay.RevealPayoutDetail` and the practitioner's own E-33 download stream-decrypt through `/api/files/<fil_id>` after the RLS read and audit; no signed URL to the ciphertext is ever issued to a browser |
| `screening` (v1) | Screening transcripts and recordings (`12`) | LiveKit egress writes to a staging prefix; `vetting` job encrypts with `age`, verifies the hash, deletes the staging object within minutes | `RevealScreeningRecording` streams through the decrypting route |
| `evidence` | Registry captures, credential documents, T&S evidence | Provider at rest; app-layer encryption for objects tagged `pii:sensitive` by the registering module | Signed URL (short TTL) for non-sensitive, decrypting route for sensitive |

The decrypting route is a Route Handler in 26 (`platform.StreamDecryptedFile`, `35` R-078) that streams in 64 KiB chunks (Workers memory limit) and writes the same `download` audit row as `IssueSignedUrl`. No identity-document images are stored at all: bucket `identity-documents` is removed; manual reviews use a second Didit session in a document-only or assisted flow, or an unrecorded live video check (`35` R-091, ADR-0025; conflict C-4 resolved). Only if the D-43 review shows Didit cannot run a document-only flow does the fallback apply: an `age`-encrypted, officer-only bucket deleted `C15.manual_idv_document_retention_days` after the decision, recorded as an amendment to ADR-0005.

### 6.5 Signing keys (Ed25519)

**One registry, two purposes** (adopted by `35` R-079, ADR-0018; conflict C-5 resolved). Table `platform.signing_keys` (26): `key_ref`, `purpose` in (`record`, `artifact`), `public_key`, `fingerprint_sha256`, `status` in (`active`, `retired`, `compromised`), `activated_at`, `retired_at`, `compromised_at`, DR ids; a partial unique index allows one `active` key per purpose. 19 drops `record.signing_keys`; 20 and 21 store `signing_key_ref` (a foreign key into the kernel table, allowed by `35` R-021). One port `ArtifactSigner.sign(purpose, canonicalPayload)` returns `{key_ref, signature}`. Purposes stay separate so a compromise is contained (Record verification is a long-lived public promise; artefact keys sign operational outputs):

| Purpose | Private key | Published at | Signs | Rotation |
|---|---|---|---|---|
| `record` | `RECORD_SIGNING_KEY_<key_ref>` | `/.well-known/pantheons-signing-keys.json` with `purpose = record`, **and** `/r/keys.json`, a permanent filtered alias (stable URL printed on PDFs) | Verify-code canonical payloads, reference letters, Record PDF snapshots | `platform.RotateSigningKey('record')` yearly or on staff change |
| `artifact` | `ARTIFACT_SIGNING_KEY_<key_ref>` | `/.well-known/pantheons-signing-keys.json` with `purpose = artifact`, and L-20 | Ledger CSV/JSON/PDF and `SHA256SUMS` (`20`), delivery `MANIFEST.json` (`21`), audit exports and deletion certificates (`26`) | `platform.RotateSigningKey('artifact')` yearly |

```mermaid
stateDiagram-v2
  [*] --> active : RotateSigningKey purpose [probe sign and verify passes]
  active --> retired : RotateSigningKey for the next key of the purpose
  active --> compromised : MarkSigningKeyCompromised [two-person, DR]
  retired --> compromised : MarkSigningKeyCompromised [two-person, DR]
  retired --> [*]
  compromised --> [*]
```

1. **Generation.** An audited script on the founder's machine generates the key pair in memory, pushes the private key to Doppler with the CLI, prints the public key and fingerprint, and never writes the private key to disk. The public key is inserted through `platform.RotateSigningKey(purpose)`, which signs and verifies a probe with the new secret before activating (`PLATFORM.KEY_PROBE_FAILED` otherwise) and emits `platform.signing_key.rotated`.
2. **One active key per purpose** (partial unique index on `platform.signing_keys`). Retired keys stay published forever so old signatures verify.
3. **Compromise.** Two-person `platform.MarkSigningKeyCompromised(key_ref)` (`security_admin` + `legal_approver`, DR) emits `platform.signing_key.compromised`. Purpose `record`: 19 consumes it and runs `record.resign_codes`. Purpose `artifact`: 21 re-signs deliveries still inside retention (event handler) and RB-14 starts 20's job `ledger.resign_artifacts`, which re-signs the current quarter's Ledger artefacts and unexpired project Ledger exports (a command call, because 20 never subscribes, `35` R-033; integration round 2); a notice is published on L-20 and M-20 and tenants' security contacts are notified; the key publication shows the compromise date. One runbook (`33` RB-14).
4. **Verification aids.** Every signed artefact carries `key_ref` and fingerprint; M-09 and L-20 link to the published keys and a one-line verification command.

### 6.6 Encryption of exports and copies

| Output | Contents | At rest | In transit to the recipient | Integrity | Lifetime |
|---|---|---|---|---|---|
| Practitioner data export (E-49) | The practitioner's own data, PII | `data-exports` bucket, `p/` prefix, provider at-rest encryption | Signed URL, TTL 60 s, issued only after step-up (§4.2) | `file_sha256` shown in the download sheet | Link 7 days; object by retention policy `data_export` |
| Lab audit export (L-19) | Tenant audit rows, staff display names | `audit-exports`, tenant prefix | Signed URL after `audit:export` + step-up | Ed25519 artefact signature | 30 days (`audit_export`) |
| Delivery batches (`21`) | Verdicts with pseudonyms | Standard: provider at rest; Restricted: `age` to lab recipient keys or lab-owned SSE-KMS (mandatory, DLV-5) | Signed URL (TTL 300 s, 120 s Restricted) or PUT to lab bucket over TLS with checksum | Signed manifest, per-file SHA-256 | Per SOW retention, then deletion certificate |
| Open Ledger artefacts (`20`) | Public aggregates | R2 `ledger-exports` | Public | Ed25519 + `SHA256SUMS` | Permanent |
| Deletion certificates (`26`) | Receipt facts, no PII | `certificates`, tenant prefix | Signed URL | Ed25519 | Permanent (receipt) |
| Security pack (L-20) | Diligence documents and the release SBOM (`35` R-147) | Generated on demand | Signed URL, audited | — | 7 days |
| Nightly database dumps | Whole database (`pg_dump -Fc`) plus a role dump, taken by GitHub Actions `backup.yml` at 03:17 UTC as `backup_reader` and before every production migration (`db/predeploy/<sha>/`, 30 days) | R2 `pantheons-backups/`, `age`-encrypted to two recipients (founder offline identity, drill key in Doppler `backup`), 30-day bucket lock **[verify]** | Never downloaded except for restores and drills (monthly unattended into a CI-local Supabase stack, quarterly by the founder) | SHA-256 per dump; heartbeat H4 after verification | 30 daily + 12 monthly (`35` R-130, ADR-0028) |
| Storage object copies | Per-object copies of the non-rebuildable buckets `evidence`, `statements`, `tax-forms`, `record-documents`, `certificates`, `diligence`, `cv-documents`; objects whose `platform.files.deleted_at` is set are removed from the copy in the same run | R2 `pantheons-backups/`, `age` as above (sensitive objects stay `age`-encrypted to `FILES_AGE_IDENTITY_V<n>` inside) | Restore only | SHA-256 per object | As the dumps (`35` R-130) |
| Deletion replay log | One JSON line per committed deletion receipt (receipt id, target, erase function, pseudonymous ids or object keys, `executed_at`), written by `platform.mirror_deletion_receipt` | R2 `pantheons-backups/deletion-replay/YYYY/MM/DD/` | Replayed as `app_retention` before any restored database or drill reopens; a drill without replay fails | — | 400 days (category `deletion_replay`) |
| Outbox archive (> 400 days, `00` §9.2) | Pseudonymous event payloads | R2, JSON lines, `age`-encrypted to the backup recipient (**proposed**) | — | SHA-256 per file | Per retention category `outbox_event` |

### 6.7 Transport and at-rest baseline

| Path | Protection |
|---|---|
| Browser ↔ edge | TLS 1.2+ with HSTS preload; Cloudflare universal certificates |
| Edge ↔ Worker | Cloudflare internal |
| Worker ↔ Postgres | Hyperdrive with `sslmode=require` and certificate verification **[verify in spike]** |
| Worker ↔ Supabase APIs, providers, lab endpoints | HTTPS only; lab webhook URLs must be `https://` (`22`) |
| Postgres, Storage at rest | Provider encryption (AES-256 per Supabase documentation **[verify at D-43]**) plus §6.3/§6.4 for sensitive data |
| R2 at rest | Provider encryption plus `age` for backups and archives |
| Device | IndexedDB drafts AES-GCM with a non-extractable session-bound key; none on Restricted tier (`15`) |

---
## 7. Data classification and PII inventory

### 7.1 Classification levels and handling rules

`00` §14 defines column tags; `26` `platform.files.classification` uses an enum with underscores and adds `internal`. This table is the single mapping (conflict C-13): column tag → file classification → handling.

| Level | Column tag (`00` §14) | File classification (`26`) | Examples | Storage | In events, logs, analytics | To LLM | In exports | Staff access |
|---|---|---|---|---|---|---|---|---|
| Public | `public` | `public` | Published Ledger figures, legal documents, public Record pages | Anywhere | Allowed | Allowed | n/a | Anyone |
| Internal (tag adopted, `35` R-023) | `internal` | `internal` | Config parameters, job runs, rule definitions | Postgres | IDs allowed | Allowed if no PII | Staff only | Role-based |
| Tenant confidential | `tenant:confidential` | `tenant_confidential` | Item content, Standards, verdict text, deliveries, lab audit rows | Tenant-prefixed, RLS tenant policies | IDs only | **No** at MVP (§5.2) | Lab's own exports only | Grant listing the tenant; audited and visible in L-19 |
| Personal, indirect | `pii:indirect` | `pii_indirect` (added to 26's enum, `35` R-023) | Time zone, coarse region, display hints, original file names, free text that may mention a person | Owner or staff RLS | Typed IDs and pseudonyms only | Only after the scrubber (`24` §4.3) | Practitioner export | Masked by default |
| Personal, direct | `pii:direct` | `pii_direct` | Names, emails, phones, postal address, CV content, message bodies | Erasable tables or companion tables (`00` §8.4) | Never | Only where a feature states it and the DPA allows (CV parse, `11`) | Practitioner export | Masked; `RevealPii` with purpose |
| Personal, sensitive | `pii:sensitive` | `pii_sensitive` | ID verification results, date of birth, credential and tax numbers, tax forms, screening recordings and transcripts, welfare data, Protected opt-ins, background checks | Allow-listed tables only (CI); application-layer encryption (§6.3, §6.4) | Never | Never, except screening transcripts to the AI-assist summary job when flag `vetting.ai_assist` is on (`12`) — a DPIA item (§8.6) | Practitioner export (own data) | Reveal with purpose, two-person where the module says so |
| Secret | (not stored as data) | — | Keys, peppers, tokens | Doppler only; hashes or ciphertext in the database | Never | Never | Never | Founder via Doppler |

CI rules (`33`): a column in a table holding personal data must carry one tag (`00` §14); `pii:sensitive` columns are allowed only in tables on the allow-list below (`11` `profile.c15_no_biometric_storage` generalised); a new allow-list entry needs a DPIA reference (§8.6).

### 7.2 Sensitive data allow-list

| Data | Table or bucket | Owner | Protection | Retention category (D-08, provisional) |
|---|---|---|---|---|
| Identity verification result (status, document country and type, checks passed, name match) | `profile.identity_verifications` | 11 | Normalised fields only; **no images, selfies or liveness video** (ADR-0005, PRF-3); vendor data deleted on `vendor_data_delete_on` | `biometric_result`; vendor side `C15.idv_vendor_retention_days` |
| Didit webhook envelope | `platform.webhook_inbox` (`provider = 'didit'`) | 26 | Ingest-time allowlist: only session ref, status, event ID and check outcomes are stored (`35` R-092) | `webhook_payload_didit` (short, D-08) |
| Date of birth (only if a vendor or contract needs it) | `profile.practitioner_identities.date_of_birth_ciphertext` | 11 | Envelope encryption, `KEK_PII` | `account_pii` |
| Licence and registration numbers | `profile.credentials.number_ciphertext` + `number_hmac` | 11 | Envelope encryption; HMAC for duplicates | `credential_evidence` |
| Lab tax ID | `labs` billing `tax_id_ciphertext` | 13 | Envelope encryption | `contract_records` |
| W-8BEN (TIN, address, date of birth) | bucket `tax-forms` | 17 | `age` object encryption (§6.4); no TIN columns (`pay.c15.no_bank_or_tin_columns`) | `pay_tax_records` (statutory) |
| W-9 / US TIN, bank details | Stripe (provider) | 17 | Never in our database; provider tokens only | Provider |
| Screening transcript and recording (v1) | bucket `screening`; `vetting.screening_conversations` | 12 | `age` object encryption; recording only through `RevealScreeningRecording`; deleted on `recording_delete_on` | `screening_recording` (`C15.screening_recording_retention_days`) |
| Background check result (v1) | `profile.background_checks` | 11 | Result and dates only; report stays with the provider | `credential_evidence` |
| Protected Assignment opt-ins | `ops.protected_consents` | 25 | Practitioner and Welfare lead only | `welfare` |
| Welfare and counselling requests | `ops.welfare_requests.message_text`, `ops.counselling_referrals.provider_reference_enc` | 25 | Erasable text; provider reference encrypted; nothing about counselling content stored | `welfare` |
| T&S report text | `ops.ts_signals.report_text`, `ops.case_texts` | 25 | Erasable; reporter masked | `ts_signal`, `ts_case` |

### 7.3 PII inventory by data category

"Subjects": P practitioner or applicant, L lab user, S staff, V visitor, T third party named in content. Lawful bases are proposed working assumptions **[Legal]** under GDPR Art. 6 (and Art. 9 or 10 where marked); CCPA purposes follow the same rows.

| Category | Main locations | Subjects | Purpose | Proposed lawful basis | Visible to labs? | Erasure on account deletion |
|---|---|---|---|---|---|---|
| Account and contact | `iam.users`, `iam.contact_points`, `iam.session_contexts` | P, L, S | Sign-in, security, notices | Contract; legitimate interest (security) | No | Contact values erased; `iam.users` row kept with `status = deleted` and no PII (`10` §4.7) |
| Practitioner identity | `profile.practitioner_identities`, `profile.practitioners` (handle, professional name) | P | Contracting, pay, Referee display | Contract | No (pseudonym only) | Erased (`11` §4.8) |
| CV and experience | `profile.cv_documents`, `cv-documents`, `experience_entries`, `education_entries` | P, T (referees named in CVs) | Vetting and matching | Contract (pre-contract steps) | No | Erased |
| Credentials | `profile.credentials`, `credential_verifications`, `evidence` | P | Primary-source checks (C16) | Contract; legitimate interest (client assurance) | Aggregated pool counts only | Numbers and documents erased; verification results kept pseudonymously (`11` §4.8) |
| Identity verification | `profile.identity_verifications`, Didit | P | Prevent impersonation and account sharing | Contract plus Art. 9(2)(a) explicit consent for biometric processing **[Legal]** | No | Vendor deletion; our result kept pseudonymously for the account's ledgers |
| Work authorisation and residence | `profile.work_authorisations` | P | Eligibility, tax, sanctions (D-02) | Legal obligation; contract | No (never country, X10) | Kept for the contract-records period |
| Applications, qualifications, screening | `vetting.*`, `screening` | P | Admission (C8) | Contract (pre-contract); legitimate interest | Never (C15, D-19) | Per D-08: evidence on non-admitted applicants deleted on schedule |
| Work and submissions | `work.briefs`, `work.submissions`, `work.submission_payloads`, `work.work_log_events` | P | Delivering work; paying for time (C1) | Contract | Pseudonymous verdicts; never per-person time (D-07) | Payloads keep pseudonymous ID in delivered data; Work log kept as pay evidence |
| Quality and reviews | `quality.*` | P | Peer review (C10) | Contract; legitimate interest | Pseudonymous, aggregated by default (D-19) | Text companions erased; outcomes kept pseudonymously |
| Pay and tax | `pay.*`, `tax-forms`, Stripe, Wise | P | Paying; tax reporting | Contract; legal obligation | No | Kept for the statutory period under the pseudonymous ID (`00` §8.3) |
| Standing and appeals | `standing.*` | P, S | C4 due process | Contract; legitimate interest; legal claims | No | Texts erased by `app_retention`; hashes and chain kept (`00` §8.4) |
| Practice Record | `record.*`, public pages | P | Portable work history (C11) | Contract; consent for public visibility | Only what the practitioner shares | Entries hidden; issued letters verify as "issued [date], valid at issue" (D-08) |
| Communications | `comms.messages`, `comms.inbound_messages`, Resend | P, L, V | Notices, replies | Contract; legitimate interest | No | Bodies erased; suppression hashes kept (`22`) |
| Support and privacy requests | `support.tickets`, `support.ticket_messages`, `support.privacy_requests` (built-in desk; inbound mail through Resend, no third-party helpdesk, `35` R-149) | P, L, V | Help; statutory rights | Contract; legal obligation | Lab tickets only to that lab | Bodies redacted (`24` §4.11); privacy records kept as compliance evidence |
| Trust and safety, welfare | `ops.*` | P, T | Integrity, safety (C14) | Legitimate interest; Art. 9(2)(a) explicit consent for welfare data where it reveals health **[Legal]** | No | Texts erased per category |
| Staff | `iam.staff_members`, `iam.access_*` | S | Access control, SOC 2 evidence | Contract; legitimate interest | Display name and team for staff with access to their tenant (D-82) | Kept `iam.staff_record_retention_years` |
| Lab users and leads | `iam.lab_memberships`, `labs.leads`, `labs.sow_signature_texts`, `content.document_requests`, `content.press_requests` | L, V | Account, contracts, sales | Contract; legitimate interest | Own tenant | Erasable companions; contract records kept |
| Lab-supplied content containing personal data | `work.items`, `item-content`, deliveries | T | Performing the lab's project | We act as **processor** under the lab's DPA | Lab owns it | Deleted at SOW retention end with certificate (C16); `personal_data` problem reports route to `security` (`15`) |
| Audit and security events | `platform.audit_log`, `iam.sign_in_attempts`, `ops.protective_locks` | P, L, S | Security, accountability | Legitimate interest; legal obligation | Lab's own slice | Kept `platform.audit_retention_years`; no names stored (resolved at read time) |
| Analytics | `platform.analytics_consents`, `analytics_events`, PostHog EU Cloud | P, L, V | Product improvement | Consent (app); legitimate interest for cookieless marketing measurement (D-22) **[Legal]** | No | PostHog person deleted by distinct hash (`26` §4.11) |

### 7.4 Personal data flows to vendors

```mermaid
flowchart LR
  subgraph us["Pantheons AI · Supabase eu-west-1 and Cloudflare"]
    PRF["11 Profile"]
    VET["12 Vetting"]
    PAY["17 Pay"]
    COM["22 Comms"]
    SUP["24 Support"]
    PLT["26 Platform"]
  end
  DID["Didit<br/>document, selfie, liveness"]
  ANT["Anthropic<br/>CV text, scrubbed questions,<br/>evidence bundles for staff summaries"]
  STR["Stripe<br/>payee identity, bank, TIN"]
  WIS["Wise<br/>payee name, bank"]
  RES["Resend<br/>email address, message body,<br/>inbound support mail"]
  PH["PostHog EU Cloud<br/>keyed IDs, event names"]
  SEN["Sentry<br/>scrubbed errors, typed IDs"]
  LK["LiveKit v1<br/>screening audio and video"]
  PRF -->|"session ref only"| DID
  DID -->|"normalised result"| PRF
  PRF -->|"CV document"| ANT
  VET -->|"evidence bundle, no contact data"| ANT
  SUP -->|"scrubbed question"| ANT
  PAY -->|"onboarding link"| STR
  PAY -->|"recipient details"| WIS
  COM --> RES
  RES -->|"support@ inbound route"| SUP
  PLT --> PH
  PLT --> SEN
  VET --> LK
```

---
## 8. Privacy by design

### 8.1 Our role per data set

| Data set | Our role | Counterparty role | Contract |
|---|---|---|---|
| Practitioner, applicant, visitor and staff data | Controller | Sub-processors (§11) process for us | Privacy notices S-14 (and the practitioner-specific notice), practitioner agreement S-15 |
| Lab user account data (names, emails, sessions, audit) | Controller | — | Client terms S-16 |
| Lab-supplied item content and anything personal inside it | Processor | Lab is controller | DPA S-16 (`content.legal_documents` key `dpa`); example uploads refused until accepted (`13` `LABS.DPA_REQUIRED`) |
| Delivered datasets (pseudonymous verdicts) | Processor for the lab's project; controller for the practitioner's pseudonym mapping | Lab | SOW and DPA; pseudonym mapping never delivered |
| Google OAuth sign-in | Controller of what we receive | Google is an independent controller | Google's terms; we receive email and name only |
| Stripe Connect payee onboarding | Joint or independent controllers for KYC data **[Legal]** | Stripe | Stripe Connect agreement |

### 8.2 Regimes and what the system does

| Regime | Applies when **[Legal]** | Key requirement | System implementation |
|---|---|---|---|
| EU GDPR | Practitioners or lab users in the EEA (Art. 3(2): offering services, monitoring behaviour) | Lawful basis, transparency, rights within one month (+2), DPIAs, records of processing, breach notice to the authority within 72 h, Art. 22 limits, transfer mechanisms, EU representative (Art. 27) if no EU establishment | §7.3 bases; S-14 rendered from `retention_policies`; `support.privacy_requests` with `SLA-PRIVACY-RESPONSE`; DPIA register §8.6; ROPA generated from §7.3 and `retention_policies` (§8.5); §12 breach flow; AP4; §8.4; representative is a D-02 item |
| UK GDPR and DPA 2018 | UK residents | As GDPR; ICO; UK representative if no UK establishment; IDTA or UK addendum for transfers | Same flows; `regime = uk_gdpr` drives clock parameters (`24`) |
| CCPA as amended by CPRA | Once thresholds are met (annual revenue threshold, or 100,000 consumers or households, or half of revenue from selling or sharing) — likely not at MVP, built to anyway | Notice at collection, right to know, delete, correct, limit use of sensitive personal information, opt out of sale or sharing, no retaliation; covers contractor and B2B data since 2023 | No sale or sharing for cross-context behavioural advertising (no ad trackers, `01` §3.3), so no opt-out link is needed but Global Privacy Control is honoured as an analytics opt-out; sensitive PI used only for the purposes listed in §7.2; `regime = ccpa_cpra` 45-day clock |
| Other US state privacy laws (Virginia, Colorado, Connecticut, Texas, others) | Thresholds per state | Similar rights; some exempt B2B or employment data | Same request flow; regime `other` with the strictest default clock |
| Biometric laws: Illinois BIPA, Texas CUBI, Washington | Practitioners resident there and face geometry processed by Didit on our behalf | Written release before collection, published retention and destruction schedule, no sale | E-06 consent step with the BIPA-style written release and the published `C15.idv_vendor_retention_days`; vendor deletion job `profile.purge_vendor_identity_data` |
| EU Platform Work Directive (Directive (EU) 2024/2831) | Transposition due 2 December 2026; likely applies to us as a digital labour platform for practitioners in the EU, including the self-employed for its data-protection chapter | Limits on automated monitoring and decision systems, information to workers, human oversight and review, DPIA | §9.2 |
| EU AI Act | AI systems used for recruitment, selection, task allocation, monitoring or evaluation of workers are high-risk (Annex III point 4); the Annex III obligations' start date was subject to an EU proposal to defer it — confirm the current date | Risk management, human oversight, logging, transparency, deployer duties | AI-assisted screening (D-76) and AI summaries (`12`) stay off for EU applicants until Legal confirms the duty set; labelled output; humans decide (AP4) |

### 8.3 Privacy-by-default settings

| Setting | Default | Source |
|---|---|---|
| Sign-up data | Email only; phone optional and never an auth factor | `10` `iam.signup_collects_email_only`, D-52 |
| Lab visibility of practitioners | Pseudonym only; no name, country, photo or per-person time | X10, D-07, D-19 |
| Public Practice Record | Off until the practitioner turns it on; per-entry visibility (`19`) | C11, D-18 |
| Product analytics in the app and workspace | Off until consent; workspace limited to lifecycle events | `26` §4.11, D-22 |
| Marketing measurement | Cookieless Cloudflare Web Analytics | D-22 |
| Notifications beyond rights-like messages | Opt-in per channel (`22` preferences) | `22` |
| Device draft cache | On for Standard tier, off for Restricted | `15` |
| Session replay, autocapture, IP capture | Off everywhere | `02` row 16, `26` §4.11 |
| AI assist on support and vetting | Behind flags; never on lab routes | `24`, `12` |

### 8.4 International transfers

The Supabase project runs in `eu-west-1` (AWS Ireland; ADR-0015, `docs/working_agreement.md`), so personal data held in Supabase stays in the EU. Transfers to the US remain wherever a sub-processor processes data there (§11 column "Transfer"). Working position **[Legal]**:

1. The contracting entity is a UK limited company (ADR-0015) and primary data stays in eu-west-1. Transfers from the EU to the UK rely on the EU adequacy decision for the UK; onward transfers to processors outside the UK/EEA use the UK IDTA or the EU SCCs with the UK addendum, as listed per processor on S-18.
2. Each sub-processor's DPA must provide SCCs and the UK addendum, or EU-US Data Privacy Framework certification (§11 column "Transfer").
3. A transfer impact assessment is kept with the DPIA register (§8.6).
4. Per-tenant region pinning for labs is a v1+ upgrade trigger (`00` §4) and is recorded in `platform.tenant_security_profiles.data_region`.

### 8.5 Transparency and records of processing

- **One source for notices.** E-49 "What we hold", S-14 and L-20 retention tables render from published `platform.retention_policies` (purpose, who can see, retention, legal basis) so the notice cannot drift from the executor (`26` §4.7). Provisional values display "pending legal review" until D-08 closes.
- **Records of processing (Art. 30).** Generated quarterly by a staff report (**proposed** `platform.GetProcessingRecord`) that joins `retention_policies`, the encrypted-field registry, the vendor list in `content` (S-18) and §7.3; exported to the evidence folder.
- **Monitoring policy.** M-11 publishes the Work log policy (`content` key `work_log_policy`) and the signal-input catalogue summary (`25`), so practitioners know exactly what is collected (§9).

### 8.6 DPIA triggers and register

A DPIA is required before the feature ships to production when any trigger applies (GDPR Art. 35 and the EDPB criteria: two or more criteria usually means a DPIA). The DPIA is a document in the evidence folder with an ID (`DPIA-NN`) referenced from the feature flag's description and from the `pii:sensitive` allow-list entry.

| Trigger | Examples here |
|---|---|
| Biometric data to identify a person | E-06 identity verification |
| Evaluation or scoring of people | Qualifications, admission score bands, Referee reviews, levels |
| Automated or AI-assisted processing that informs decisions about people | AI summaries (A-03), AI-assisted screening (D-76), T&S rules |
| Systematic monitoring | Work log, authenticity signals, sign-in risk signals |
| Sensitive or highly personal data | Welfare requests, Protected opt-ins, background checks, criminal-record checks (Art. 10) |
| Vulnerable or dependent people | Practitioners economically dependent on the platform (EDPB treats workers as such) |
| Innovative technology | LLM processing of CVs and evidence |
| Large-scale or cross-border | EEA/UK data processed in the US |
| Platform work | Any automated monitoring or decision system covered by the Platform Work Directive (§9.2) |

| ID | Processing | Triggers met | Status | Blocks |
|---|---|---|---|---|
| DPIA-01 | Identity verification with Didit (E-06) | Biometric, cross-border, dependent | To do | E-06 go-live (with D-43) |
| DPIA-02 | Vetting: qualifications, score bands, admission (E-12, E-14, A-03) | Scoring, dependent, decisions | To do | MVP admissions |
| DPIA-03 | Work log and authenticity signals (W-01, `16` §4.10, `25` rules) | Monitoring, dependent, platform work | To do | MVP workspace |
| DPIA-04 | LLM processing: CV import, staff summaries, support answers (ADR-0012) | Innovative, scoring support | To do | E-02, A-03 AI assist, E-53 AI answers |
| DPIA-05 | Screening conversations, recordings, AI-assisted format (E-13, v1, D-76) | Biometric-adjacent media, scoring, AI | v1 | E-13 |
| DPIA-06 | Protected Assignments and welfare (E-56, A-23, v1) | Sensitive, vulnerable | v1 | C14 features |
| DPIA-07 | Background checks (E-10, v1) | Criminal data, cross-border | v1 | E-10 |
| DPIA-08 | Transfers of EEA/UK data to the US (TIA) | Cross-border | To do | First EEA/UK practitioner |

### 8.7 Data subject rights

Self-service first (E-49, E-51), tracked request for everything else (`24` §4.10), statutory clocks always (`SLA-PRIVACY-RESPONSE`, `SLA-PRIVACY-EXTENSION`).

```mermaid
flowchart TB
  START["Person exercises a right<br/>E-49, S-14, privacy@"] --> WHO{"Signed-in account holder<br/>asking for access or erasure?"}
  WHO -->|"yes"| SELF["Offer self-service<br/>RequestDataExport 48 h or ScheduleAccountDeletion"]
  SELF --> STILL{"Still wants a tracked request?"}
  STILL -->|"no"| DONE1["Handled by 10<br/>export ready or deletion receipt"]
  STILL -->|"yes"| OPEN
  WHO -->|"no"| OPEN["OpenPrivacyRequest<br/>StartClock SLA-PRIVACY-RESPONSE"]
  OPEN --> ID{"Identity verified?<br/>aal2 session, email code, IDV reuse"}
  ID -->|"no reply in support.privacy_identity_days"| REF["DecidePrivacyRequest refuse<br/>identity_not_verified, DR"]
  ID -->|"yes"| TYPE{"Request type"}
  TYPE -->|"access"| ACC["10 export plus categories<br/>not in self-service"]
  TYPE -->|"erase"| ERA["10 closure, C5 guard<br/>retention exceptions listed"]
  TYPE -->|"correct"| COR["Owning module correction path"]
  TYPE -->|"restrict or object"| RES["Owning module processing flag"]
  ACC --> OUT["RecordPrivacyFulfilment or<br/>DecidePrivacyRequest, DR, two-person if partial or refused"]
  ERA --> OUT
  COR --> OUT
  RES --> OUT
  OUT --> STOP["StopClock decided<br/>response states how to complain"]
```

| Right | GDPR / UK GDPR | CCPA/CPRA | Mechanism | Owner | Notes |
|---|---|---|---|---|---|
| Information | Art. 13–14 | Notice at collection | S-14, E-49 categories, M-11, S-18 | 23, 26 | Rendered from the same sources as the executor |
| Access and portability | Art. 15, 20 | Right to know | `RequestDataExport` (JSON + PDFs, machine-readable) | 10 with every module's `ExportPractitionerData` | Must include screening transcript and recording if held, and AI summaries (conflict C-11) |
| Rectification | Art. 16 | Right to correct | Owning module's correction path, referenced from the request | 11, 19, others | Legal-name changes reviewed by a person (`11`) |
| Erasure | Art. 17 | Right to delete | `ScheduleAccountDeletion` → fan-out on `iam.account_deletion.completed` | 10 + all | Exceptions: pay and tax records (legal obligation), DR hashes, legal holds (`26`); issued letters verify as "valid at issue" (D-08) |
| Restriction | Art. 18 | Limit use of sensitive PI | Processing flag in the owning module; legal hold if the data is disputed | Owning module, 26 | — |
| Objection | Art. 21 | Opt out of profiling (some states) | Owning module flag; T&S rules respect it only where the basis is legitimate interest and no overriding ground exists **[Legal]** | 25, 26 | Integrity signals may continue under a documented balancing test |
| Not subject to solely automated decisions | Art. 22 | ADMT rules (where adopted) | AP4: no adverse decision without a named human | All deciding modules | §8.8 |
| Withdraw consent | Art. 7(3) | — | Analytics consent, public Record, Protected opt-in, notifications | 26, 19, 25, 22 | Withdrawal as easy as giving |
| Complain | Art. 77 | — | Every refusal or partial DR states the supervisory authority and how | 24 | — |

Erasure inside append-only data follows `00` §8.4: append-only rows hold hashes; erasable companion tables (`standing.decision_record_texts`, `vetting.vetting_texts`, `quality` texts, `pay_dispute_message_texts`, `record.record_texts`, `work.submission_payloads`, `support.ticket_messages` bodies) are deleted or redacted by `app_retention` with a deletion receipt, and hash chains stay verifiable.

### 8.8 Automated decision-making and profiling

| System | What it does | Human in the loop | Transparency |
|---|---|---|---|
| T&S rules (`25`) | Produce signals only | A named staff member opens a case; restrictions go through 18 with two people | M-11 lists allowed inputs; account review states reasons and evidence (C4) |
| Authenticity signals (`16`) | Signals from the allowlist | Investigation and human finding | Same |
| AI summaries for vetting (`12`) and support drafts (`24`) | Labelled drafts with citations | Reviewer decides; `outcome_hint` hidden by column grant | Labelled "AI-assisted" wherever shown |
| Matching and Best match (`14`) | Ranks eligible practitioners for offers | Published method (E-16, M-06); offers can be declined without penalty; parity monitoring (`staffing.offer_parity.flagged`) | E-16 "How Best match works" |
| Credential expiry (`11`) | Date-based `expired` | Fact, not judgment; one-step update by the practitioner (`11` Q-5) | Notice states the source date |
| Protective lock on account takeover (`25`, A-21) | The AP4 exception: access paused on the practitioner's own report or a staff-confirmed takeover; rules can only raise `takeover_suspected` signals | Staff confirmation; review by a different person within `SLA-LOCK-REVIEW` | Notice within `SLA-LOCK-NOTIFY`; never changes Standing |

---
## 9. Worker-monitoring law and the no-spyware principle

CLAUDE.md principle 3 and C9 are stricter than most monitoring law. This section shows the collection boundary, the laws it must satisfy, and the mechanisms that keep the boundary from eroding.

### 9.1 The collection boundary

| Collected (for pay, C1) | Never collected for routine work (C9) |
|---|---|
| Brief open, focus and blur of the brief tab, explicit pause, idle hold (an input event happened, never what or where), submit, time added with an optional note (`15` §4.5, ten closed `work_log_events` types) | Screen recording or screenshots |
| Server timestamps of autosaves (content stored as the answer, not as a process trace) | Webcam, microphone, audio |
| Sign-in time, coarse region, user-agent family, MFA factor (account security, `25` `auth.sign_in_events`) | Keystrokes, keystroke timing, pointer movement, clipboard content |
| Output-level comparisons between submissions (`16` §4.10) | Other tabs, installed apps, canvas fingerprinting, precise location |
| Paste-event **count** only if D-06 keeps it, disclosed on M-11 first (flag `work.paste_event_logging`, off) | Any data while no brief is open, except account-security events |

Time that counts is focused time on an open brief, closed at the last input instant on idle hold (`15` §4.5), with practitioner-added time for offline work and automatic credit for our outages (D-35).

### 9.2 Legal alignment map

| Law or guidance **[Legal]** | Relevant requirement | How the design meets it | Action or gap |
|---|---|---|---|
| EU Platform Work Directive 2024/2831 (transposition due 2 Dec 2026) | No processing of emotional or psychological state, private conversations, data while not working, predictions about exercising fundamental rights, inferences of special-category data, or biometric identification against a database; information on automated monitoring and decision systems; human oversight; human review and explanation of significant decisions; DPIA | Work log collects nothing outside an open brief; no content or behavioural capture; IDV is one-to-one document-to-selfie verification; AP4 and C4 give human review with written reasons; M-11 and the signal catalogue disclose every input; DPIA-03 | Confirm Didit duplicate detection uses document data only, never one-to-many face search for EU practitioners (`25` `duplicate_identity_document`); add a per-practitioner "systems that affect you" view to M-11/E-49 listing active rules by input (v1); confirm which articles apply to self-employed practitioners |
| GDPR Art. 5, 6, 35, 88 and national employee-monitoring rules | Proportionality, transparency, DPIA; Art. 88 national rules if practitioners are employees (EOR under D-02) | Minimum collection; published policy; DPIA-03 | If D-02 introduces employment via an EOR, re-check national rules (works councils, CNIL, BDSG) before that country launches |
| UK ICO guidance on monitoring workers (2023) | Necessity and proportionality, transparency, DPIA, no covert monitoring | Same; no covert collection exists | — |
| EU AI Act, Annex III point 4 | High-risk obligations for AI used in selection, task allocation, monitoring or evaluation | AI only drafts labelled summaries; matching is a published, deterministic tier ordering with no learned weights (`14` §4.5.4); AI-assisted screening off (D-76) | Keep AI assist off for EU applicants until the obligations and dates are confirmed; log every AI output with sources (`12`, `24`) |
| US state electronic-monitoring notice laws (New York Civil Rights Law §52-c, Connecticut, Delaware) | Written notice and acknowledgement of electronic monitoring of employees | Practitioners are contractors at MVP (D-02); every listing and offer already carries the engagement's monitoring policy (`13` L9, `14` I-9) | Add an explicit acknowledgement of the M-11 policy version at offer acceptance (**proposed** for `14`); confirm whether an EOR model triggers these laws |
| CCPA/CPRA (contractor data) | Notice at collection covering monitoring data | S-14 and M-11 | — |
| Illinois Artificial Intelligence Video Interview Act | Notice, explanation and consent before AI analysis of video interviews; deletion on request | AI-assisted screening is off (D-76); live-person screening recordings are never analysed by AI | Gate D-76 on this for Illinois applicants |
| NYC Local Law 144 and the Colorado AI Act | Bias audits and notices for automated employment decision tools; duties for high-risk AI in consequential decisions | AI output is labelled advice to a human reviewer, not a decision (AP4) | Legal to confirm whether staff AI summaries count as "substantially assisting"; if so, bias audit before enabling for those applicants |
| Biometric laws (BIPA and others) | Consent and retention schedule | §8.2 | — |
| C9 client-required proctoring | Disclosed before applying, scoped, switched off afterwards | `labs.engagements.monitoring_policy`, flag `labs.proctored_engagements` (off, D-72); the Work module has no capture capability (`15` Q-11) | Any proctoring would be a separate module with an ADR and its own DPIA |

### 9.3 Mechanisms that keep the boundary

| Mechanism | What it stops | Where | Test |
|---|---|---|---|
| Closed event-type list for `work_log_events` and `work_process_events`; schema CI column whitelist | Adding content or keystroke columns | `15` I12 | `work.c9_no_content_columns`, `work.c9_event_schema_matches_policy` |
| `ops.signal_input_catalogue` with `forbidden` inputs seeded by name; trigger on `ts_rules.inputs` | A rule reading a forbidden input, or a `disclosure_required` input not on M-11 | `25` | `ops.c9.rule_inputs_allowed_only` |
| Authenticity signal allowlist | Quality signals drifting into behaviour capture | `16` | `quality.c9.signal_sources_allowlist` |
| `TrackEvent` registered schemas reject keystroke, pointer, timing-per-keystroke, clipboard and form-value properties | Analytics creep | `26` §4.11 | `platform.analytics_rejects_unregistered_properties` |
| PostHog replay, autocapture and IP capture off; Sentry replay off and DOM input breadcrumbs disabled on `/w/*` | Vendor defaults capturing interaction | `02` rows 15–16 | `platform.no_replay_config`; **proposed** `sec.sentry_no_input_breadcrumbs` |
| `Permissions-Policy` denies camera, microphone, display-capture, clipboard-read on our origins | Any script requesting capture | §3.5 | `sec.permissions_policy_header` |
| CSP: no third-party script on `/w/*` | Injected trackers | §3.5 | `sec.workspace_csp_no_third_party` |
| Quarterly C9 check in A-27 | Configuration drift at vendors | `02` R11 | A-27 enforcement test result |

---
## 10. SOC 2 readiness map

C16 says "security programme targeting SOC 2 Type II"; D-14 decides attestations at launch. Copy must match A-27 (for example "SOC 2: not started" or "readiness in progress"). This map shows where each Trust Services Criteria control already lives in the design so readiness is a matter of evidence, policies and time.

### 10.1 Scope recommendation

| Item | Recommendation | Trigger |
|---|---|---|
| Criteria | Security (common criteria) + Confidentiality + Availability; Processing Integrity later for pay and Ledger; Privacy criteria not in the first report (GDPR work in §8 covers the substance) | First lab that requires a report (`02` row 32) |
| Path | Readiness (self-assessed against this map) → Type I → Type II with a 3–6 month window | Founder decision with auditor quote (ADR) |
| Tooling | Comp AI open source self-hosted for policies and control tracking; evidence folder in a private repository with monthly exports | `02` row 32 |
| Blocking gaps for Type II | Log retention ≥ the audit window (RR5); two people for two-person controls (K4); staff background checks and security training records; device management for staff laptops | Before the window opens |

### 10.2 Control map

Status: **Built** = designed in a module doc and testable at MVP · **Partial** = designed but evidence or a second person missing · **Gap** = needs work, with the action.

| TSC | Control | Where implemented | Evidence | Status |
|---|---|---|---|---|
| CC1.1–1.5 | Integrity, ethics, accountability, competence | Practitioner and staff codes; separation of duties (§4.8); external reviewer contract (K4) | Signed staff and contractor agreements; A-27 two-person status | Partial (one person) |
| CC2.1 | Information for internal control | Architecture docs, ADRs, this document | Git history | Built |
| CC2.2 | Internal communication of responsibilities | Role catalogue (`00` §5.5), A-29 roles matrix | `iam.roles` export | Built |
| CC2.3 | External communication | S-13–S-21, L-20, M-32, S-12 status page, security.txt (S-21) | Published versions in `content.legal_document_versions` | Built |
| CC3.1–3.4 | Risk assessment, fraud risk, change in risk | Threat model §3, abuse cases §3.6, residual risks §3.7; `platform.security_findings` | Quarterly review record | Partial (process to run quarterly) |
| CC4.1–4.2 | Monitoring of controls, deficiency handling | Commitment Register enforcement tests and control probes (`25` `ops.enforcement_test_results`, `ops.control_probe`); `security_findings` with due dates by severity | Test results history; findings register | Built |
| CC5.1–5.3 | Control activities, technology controls, policies | Domain guards, RLS, append-only triggers, CI checks | CI runs, migration tests | Built (policies to write, §10.4) |
| CC6.1 | Logical access: identification, authentication, encryption at rest | §4, §6; `iam.*`; envelope encryption registry | Auth config, encrypted-field registry, key inventory | Built |
| CC6.2 | Provisioning and deprovisioning | `RequestStaffAccess`, `GrantStaffAccess`, `OffboardStaffMember`; lab member invitations and removal | `iam.access_grants`, `access_grant_revocations`, DRs | Built |
| CC6.3 | Least privilege, role changes, segregation | Scoped, time-bound grants; two-person grants; `IAM.SCOPE_TOO_BROAD` | Grants export; quarterly review | Built |
| CC6.4 | Physical access | Inherited from Cloudflare and Supabase (their SOC 2 reports) | Vendor reports in the evidence folder | Partial (collect reports) |
| CC6.5 | Disposal of data and assets | Retention executor and deletion receipts (`26` §4.7); vendor deletion jobs (`11`) | `platform.deletion_receipts` | Built |
| CC6.6 | Protection against external threats at boundaries | Edge controls §3.5, Access gate §4.7, webhook signatures | WAF rule export, Access policy export | Built |
| CC6.7 | Transmission and movement of data | TLS everywhere; signed URLs; encrypted deliveries and backups (§6.6) | Config and manifest samples | Built |
| CC6.8 | Malware and unauthorised software | `structural_v1` scan and quarantine; dependency pinning; CSP | `platform.files` scan stats | Partial (no signature AV, RR4) |
| CC7.1 | Vulnerability detection | Dependabot, gitleaks secret scan in CI (GitHub secret scanning not relied on, `35` R-151); `security_findings` with `platform.vuln_fix_days_<severity>` | Findings register, alert history | Built |
| CC7.2 | Anomaly monitoring | Sentry, Better Stack heartbeats, invalid-signature spike alert (`26` §4.2), denied-attempt counts in L-19, API key failure notices | Alert history | Partial (log retention RR5) |
| CC7.3–7.5 | Incident evaluation, response, recovery | §12; `platform.incidents`; runbooks in `33` | Incident records and post-incident reviews | Partial (proposed breach register §12.6) |
| CC8.1 | Change management | PR-only to `main`; required checks, founder-dispatched production deploys and the deploy guard enforced inside the workflows (no protected branches or environment reviewers on GitHub Free private repositories **[verify]**); expand-then-contract migrations (`02` §5); two-phase release sync (ADR-0032); §13 checklist (`35` R-151) | Workflow gate logs (the CC8.1 evidence), GitHub PR history, CI logs | Built |
| CC9.1 | Business disruption risk | Backups RPO 24 h / RTO 8 h: GitHub Actions `backup.yml` (database and seven buckets, deletion replay) with monthly unattended drills in a CI-local Supabase stack and quarterly founder drills (`35` R-130, ADR-0028); manual pay-run runbook | Restore drill records via `platform.record_restore_drill`; H3 breaks after 35 days without a successful drill | Built (drills to run) |
| CC9.2 | Vendor risk | D-43 review, §11 register, S-18 change notices | Vendor review records, DPAs | Partial (DPAs to sign) |
| A1.1 | Capacity | Quota metering with 70% alerts (`01` §3.6) | Alert history | Built |
| A1.2 | Environmental protections, backups | Provider redundancy; nightly `age`-encrypted dumps and Storage object copies to R2 with bucket lock (`35` R-130) | Backup workflow logs, H4 heartbeat history | Built |
| A1.3 | Recovery testing | Monthly unattended restore into a local Supabase stack inside the CI runner (the Free plan's two projects are both in use), deletion replay included; quarterly founder drill with the offline identity (`35` R-130) | Drill records | Partial (first drill pending) |
| C1.1 | Identify and protect confidential information | Classification §7.1, tenant isolation §5 | Tag CI report, cross-tenant tests | Built |
| C1.2 | Dispose of confidential information | Tenant content deletion with certificates (C16, L-20) | Deletion certificates | Built |
| PI1.1–1.5 | Processing integrity | Pay reproducibility and reconciliation (`17`), DR chain verification (`18`), Ledger freeze hash (`20`), signed manifests (`21`) | Reconciliation reports, chain verification rows | Built (not in first scope) |
| P1–P8 | Privacy notice, choice, collection, use, access, disclosure, quality, monitoring | §8; `24` privacy requests; E-49 | Privacy request records, DPIAs | Partial (not in first scope) |

### 10.3 Evidence automation

| Evidence | Produced by | Cadence |
|---|---|---|
| Access review completion | `iam.open_quarterly_access_review`, `iam.lapse_unconfirmed_review_items` | Quarterly |
| MFA coverage | `iam.mfa_policy_audit` | Monthly |
| Staff access to tenant data | `platform.audit_log` export (`audit_log:export`) | Monthly |
| Change history | GitHub PRs, deploy workflow gate logs; `platform.change_proposals` | Continuous; monthly export |
| Vulnerability handling | `platform.security_findings` | Monthly report |
| Backup and restore | `backup.yml` and `restore-drill.yml` workflow logs; drill results recorded through `platform.record_restore_drill` (`35` R-130) | Monthly |
| Retention and deletion | `platform.deletion_receipts` | Monthly |
| Commitment controls | `ops.enforcement_test_results` | Per release and quarterly |
| Vendor reviews | §11 register updates | On change and yearly |
| Edge and dashboard logs | Cloudflare, Supabase, Doppler audit exports to the evidence folder (free retention is short) | Weekly until a paid log sink exists (`02` row 18 trigger) |

### 10.4 Policies to write before Type I

Information security policy · Access control (§4) · Secure development and change management (§13) · Encryption and key management (§6) · Data classification and retention (§7, D-08) · Incident response and breach notification (§12) · Business continuity and disaster recovery (`33`) · Vendor management (§11) · Risk assessment (§3) · Acceptable use and staff confidentiality · Privacy (§8) · Monitoring policy (M-11, §9).

---
## 11. Vendors and sub-processors

### 11.1 Register

The public list is S-18 (`content.legal_documents` key `subprocessors`, structured frontmatter, owned by 23); this register is the engineering view behind it. Every DPA, transfer mechanism and retention setting is **to be confirmed in the D-43 review before production use**; nothing below may be published as fact until it is.

| Vendor | Service (`02` row) | Personal data it processes | Subjects | Our configuration | DPA route (verify, D-43) | Transfer mechanism (verify) | MVP status |
|---|---|---|---|---|---|---|---|
| Cloudflare | Hosting, CDN, DNS, Access, Queues, Workflows, KV, R2, Turnstile, Web Analytics (1, 2, 4, 8, 12–14) | Request metadata, IP addresses at the edge, everything in transit; encrypted backups at rest in R2 | All | Workers Logs with IDs only; Web Analytics cookieless; R2 backups `age`-encrypted | Standard DPA in customer terms | SCCs / DPF | Required |
| Supabase (on AWS `eu-west-1`) | Postgres, Auth, Storage, Realtime (5–7) | All system-of-record data | All | Data API exposes no schema; MFA on org; Pro before money is owed | Vendor DPA | SCCs / DPF | Required |
| Resend | Transactional email out and in (9) | Email addresses, message bodies, inbound replies and inbound support mail (`support@in.pantheonsai.com` route) | P, L, V | 30-day data retention on Free; `mail.` and `in.` subdomains | Vendor DPA | SCCs / DPF | Required |
| Didit | Identity verification (21, ADR-0005) | ID document images, selfie and liveness video, extracted identity data, device and IP | P | Retention set to `C15.idv_vendor_retention_days`; deletion via `deleteSubjectData`; no training on images | Vendor DPA with biometric terms (ADR-0005 condition) | SCCs (vendor location to confirm) | Required before E-06 live |
| Stripe | Connect payouts, Global Payouts, tax reporting, Invoicing (22–24) | Payee identity, bank details, TIN, payout history; lab billing contacts | P, L | Express accounts; restricted API key | Stripe DPA | SCCs / DPF | Required before first pay run |
| Wise | Gap payout rail (22) | Payee name and bank details | P | Only for Stripe-gap countries | Vendor terms; possibly independent controller as a regulated payment institution **[Legal]** | SCCs / DPF | When first gap-country payee is engaged |
| Anthropic | LLM assist (29, ADR-0012) | CV text; evidence bundles without contact data; scrubbed support questions | P, V | Commercial terms with no training on inputs; spend limit; no lab content | Commercial terms and DPA | SCCs / DPF | Behind flags |
| PostHog EU Cloud | Product analytics only (16); feature flags are `platform.feature_flags`, server-evaluated (`35` R-144, ADR-0029) | Keyed distinct IDs, event names and registered properties; no IP | P, L | Replay, autocapture and IP capture off; reverse proxy; only keyed hashes and registered properties leave | Vendor DPA | EU hosting (ADR-0008, `35` R-155); revisit only if D-43 finds a contractual blocker | Optional (consent) |
| Sentry | Error monitoring (15) | Scrubbed errors, typed IDs, user agent family | All | Server-side PII scrubbing, replay off, DOM input breadcrumbs off on `/w/*` | Vendor DPA | SCCs / DPF | Required |
| Better Stack | Uptime, heartbeats, status page (17) | Status subscribers' emails (if enabled); no app data | V | Heartbeats carry no payload | Vendor DPA | SCCs | Required |
| Doppler | Secrets (19) | No personal data (secrets only) | — | MFA; least-privilege service tokens | Vendor DPA (security relevance, not PII) | — | Required |
| GitHub | Code, CI (20) | Staff identities; no production data (seed data is fictional, `02` §4) | S | gitleaks in CI; push protection where available **[verify]** (`35` R-151) | Customer agreement DPA | SCCs / DPF | Required |
| Zoho Mail | Staff mailboxes (11) | Mail to `privacy@`, `security@`, `press@`; the public `support@pantheonsai.com` is an alias forwarding to the Resend inbound route **[verify Zoho Mail Free forwarding]** (fallback: MX for `help.pantheonsai.com` at Resend inbound) | All | MFA | Vendor DPA | SCCs (data-centre region selectable) | Required |
| ~~Help Scout~~ | Removed: no third-party helpdesk at MVP; support is the built-in desk (A-31) with inbound mail through Resend (`35` R-149, ADR-0021). Runner-up for v1 live chat: Chatwoot behind a `ChatPort` (D-53) | — | — | — | — | — | Not used |
| Cal.com | Scheduling (26) | Names, emails of people booking calls | L, V, P (v1 screening) | Minimal booking fields | Vendor DPA | SCCs / DPF | Required for M-43 |
| Documenso Cloud | Lab SOW and MSA signatures (25) | Signer names, emails, signatures | L | Lab documents only | Vendor DPA | SCCs (EU-based vendor **[verify]**) | Required for first SOW |
| LiveKit Cloud | Screening rooms (30, v1) | Audio and video of screening conversations; recordings via egress | P, S | Egress to our staging prefix only (§6.4) | Vendor DPA | SCCs / DPF | v1 |
| Background check provider | E-10 (34, v1) | Criminal and employment history | P | Chosen by ADR | Vendor DPA with Art. 10 terms | Per vendor | v1 |
| SMS / WhatsApp provider | E-09, S-29 (34, v1) | Phone numbers, codes | P | Never for authentication | Vendor DPA | Per vendor | v1 |
| Counselling provider | E-56, A-23 (v1, D-54) | Referral fact only; never content | P | Manual adapter at launch | Contract | Per vendor | v1 |

Not sub-processors (no personal data leaves): FreeTSA and OpenTimestamps receive only daily chain root hashes (`18`). Google (OAuth) is an independent controller of the sign-in it performs.

### 11.2 Vendor onboarding and change

```mermaid
flowchart TB
  P["Proposal: new vendor or new data to an existing vendor"] --> C["Classify data sent, §7.1"]
  C --> D{"Personal or tenant data?"}
  D -->|"no"| CFG["Configure: MFA, least privilege,<br/>retention minimum, record account"]
  D -->|"yes"| R["D-43 review: DPA, sub-processors,<br/>region and transfers, retention,<br/>no-training terms, security report"]
  R --> DP{"DPIA trigger, §8.6?"}
  DP -->|"yes"| DPIA["DPIA updated or written"]
  DP -->|"no"| N
  DPIA --> N["Add to S-18 with effective date<br/>notify subscribers and labs<br/>content.subprocessor_notice_days ahead"]
  N --> CFG
  CFG --> REG["Register row §11.1 and evidence folder"]
  REG --> LIVE["Production use"]
```

1. Lab DPAs usually require advance notice of new sub-processors and a right to object. S-18 subscribers (`content.update_subscriptions` topic `subprocessors`) and each tenant's security contact are notified `content.subprocessor_notice_days` (**proposed**, default 30) before a new sub-processor processes tenant or practitioner data.
2. A vendor that processes `pii:sensitive` data needs a DPIA reference and the founder's sign-off recorded as a DR (`COMMIT` family, `25`) because it changes how a C15 promise is kept.
3. Yearly review: every row is re-checked against the vendor's current terms and free-tier limits (`02` R6, R10).

---
## 12. Incident response

Availability incidents and status communication are owned by 26 (`platform.incidents`, Better Stack, S-07/S-08/S-12). This section adds the security and personal-data-breach layer on top, so one incident record serves both.

### 12.1 Severity

| Severity | Definition | Examples | Response target |
|---|---|---|---|
| SEV-1 | Confirmed or likely exposure of `pii:sensitive` or tenant content to an unauthorised party; integrity loss of money, DR chain or Ledger; production down on a pay day | Cross-tenant read; leaked storage admin key; DR chain `row_mismatch`; payout redirected | Founder engaged within 30 min, containment within 4 h, Legal informed same day |
| SEV-2 | Suspected exposure under investigation; compromise of one account with elevated access; critical vulnerability exploitable in production | Phished lab admin; staff account with recovery-code use; critical CVE in a dependency on a reachable path | Engaged within 2 h; containment within 24 h; vulnerability mitigated ≤ 72 h (`01` §3.1) |
| SEV-3 | Security weakness without evidence of exploitation; single-user PII misdirection | High-severity finding; one email sent to the wrong address | Next business day; fix ≤ 14 days (high) |
| SEV-4 | Hygiene | Low findings, policy drift | Backlog with due date from `platform.vuln_fix_days_<severity>` |

### 12.2 Roles

| Role | At MVP | Later |
|---|---|---|
| Incident commander | Founder (`security_admin`) | On-call rota when staff exist (Better Stack responder trigger, `02` row 17) |
| Second pair of eyes | Contracted external reviewer (K4) for decisions about notification and for two-person actions | Second `security_admin` |
| Legal and regulator contact | External counsel (`legal_approver` grant) | In-house Legal |
| Communications | Founder using 22 templates and S-12 | `comms_editor` |
| Scribe and evidence | Incident timeline in `platform.incident_updates` plus the breach assessment (§12.6) | — |

### 12.3 Lifecycle

```mermaid
flowchart TB
  DET["Detect<br/>alert, report, disclosure, lab or vendor notice"] --> TRI["Triage<br/>DeclareIncident, severity, kind"]
  TRI --> CON["Contain<br/>revoke sessions, keys or grants<br/>flags off, maintenance window if needed"]
  CON --> PRE["Preserve evidence<br/>legal hold, export logs before free retention expires"]
  PRE --> ASS["Assess personal data breach<br/>which data, whose, risk to people"]
  ASS --> NOT{"Notification duties?"}
  NOT -->|"authority"| SA["Supervisory authority<br/>within 72 h of awareness"]
  NOT -->|"people at high risk"| PS["Practitioners via 22<br/>within C15.breach_notice_hours"]
  NOT -->|"tenant data"| LB["Lab security contacts<br/>within C16.lab_breach_notice_hours or DPA term"]
  NOT -->|"none"| DOC["Document why not"]
  SA --> ERA["Eradicate and recover<br/>rotate, patch, restore, verify chains"]
  PS --> ERA
  LB --> ERA
  DOC --> ERA
  ERA --> REV["Post-incident review within 10 business days<br/>findings to platform.security_findings"]
  REV --> CLS["ResolveIncident, L-20 state updated"]
```

### 12.4 Detection sources

| Source | Signal | Route |
|---|---|---|
| Sentry | Error spikes, new error types on auth or RLS paths | Founder |
| Better Stack | Missed heartbeats H1 dispatcher, H2 pay day, H3 composite of commitment-critical schedules (clocks, chain seal, anchoring and verification, retention, pay jobs, control probes, restore drill), H4 nightly backup (ADR-0030) | Founder page |
| `standing.verify_chain` | `row_mismatch`, `day_root_mismatch`, `anchor_mismatch`, `gap` | SEV-1 automatically |
| `platform.webhook_inbox` | Invalid-signature spike | `security_admin` |
| `platform.audit_log` | Denied-attempt spikes, `reveal_pii` volume per staff member, exports outside hours, break-glass use | Daily digest; break-glass immediate |
| `iam` | Recovery-code use on staff accounts, API key auth failures above `iam.api_auth_failures_per_key_per_hour`, new-device sign-ins for admins | `security_admin`, lab admin |
| `25` T&S signals | `takeover_suspected`, payout destination fingerprint collisions | T&S queue |
| Responsible disclosure | S-21 form → 24 ticket `security_report` → `platform.security_findings` (`source = responsible_disclosure`) | `security_admin` |
| Vendors and labs | Vendor breach notices; lab reports | `security@` |
| GitHub | gitleaks findings in CI, Dependabot critical alerts | `security_admin` |

### 12.5 Personal data breach notification

| Audience | Duty **[Legal]** | Clock | Mechanism |
|---|---|---|---|
| EU supervisory authority | Art. 33 GDPR: without undue delay and within 72 h of becoming aware, unless unlikely to result in risk | `SLA-BREACH-AUTHORITY` (operational parameter `platform.breach_authority_notice_hours`, 72, statutory default; seeded per `35` R-131, R-136) | Lead authority depends on EU establishment or representative (D-02) |
| UK ICO | UK GDPR Art. 33: same 72 h | same clock, regime `uk_gdpr` | — |
| Affected people | Art. 34: without undue delay when high risk; C15 promises a published window | `SLA-BREACH-NOTICE` with target `C15.breach_notice_hours` (value: D-84) | 22 template family `security.breach_notice` (rights-like priority, email plus in-app); E-50 security events entry |
| Labs | Contractual (DPA S-16) and C16 | `C16.lab_breach_notice_hours` (value: D-84), never longer than any signed DPA term | 22 type `platform.tenant_incident_notice` to lab security contacts (`lab_security`), triggered by `platform.incident.updated` with `affects_tenant_data = true` (`35` R-064); L-20 incident state from `platform.tenant_security_profiles.incident_state` |
| US state regulators and residents | State breach laws differ by state and data type (for example SSN or TIN, financial account, biometric) | Per state **[Legal]** | Tax and payout data live at Stripe; our exposure is mainly W-8BEN files (encrypted, §6.4) |
| Vendors' breaches affecting us | Vendor notifies us under the DPA | Our clock starts when we become aware | Treated as our incident |

Breach parameters, clocks, `platform.incidents.kind = 'personal_data_breach'`, `platform.breach_assessments` and the `BREACH` reason family are adopted by `35` R-131 (ADR-0019); the window values are a legal decision, decision-register row **D-84**. Copy rule: the C15 and C16 windows render from commitment parameters (`00` §12.3); the public statement "we notify within N hours" stays in its pre-live variant until the parameter is set and A-27 marks the control met.

```mermaid
sequenceDiagram
  autonumber
  participant IC as "Incident commander"
  participant PLT as "26 Platform"
  participant STD as "18 kernel"
  participant COM as "22 Comms"
  participant LAB as "Lab security contact"
  participant P as "Affected practitioners"
  participant SA as "Supervisory authority"
  IC->>PLT: DeclareIncident kind personal_data_breach
  PLT->>PLT: StartClock SLA-BREACH-AUTHORITY at awareness time
  IC->>PLT: PlaceLegalHold on affected scope
  IC->>PLT: RecordBreachAssessment data categories, subjects, tenants, risk
  alt risk to people likely
    IC->>SA: notification within 72 h, reference stored
    IC->>PLT: StopClock notified
  else unlikely to result in risk
    IC->>STD: RecordDecision BREACH no_authority_notice with reasoning
  end
  opt tenant data affected
    PLT->>COM: platform.incident.updated affects_tenant_data
    COM->>LAB: security notice within C16 window
  end
  opt high risk to practitioners
    IC->>COM: send security.breach_notice to listed subjects
    COM->>P: email and in-app, what happened, what we did, what to do
  end
  IC->>PLT: ResolveIncident and post-incident review
```

### 12.6 Additions to Platform (26)

All adopted by `35` R-131 (ADR-0019); 26 owns the tables and commands, 25 the commitment parameters, 18 the `BREACH` family.

| Addition | Shape | Why |
|---|---|---|
| `platform.incidents.kind` | `text check in ('availability','security','personal_data_breach')`, default `availability` | One incident record for status and security |
| `platform.breach_assessments` | Append-only: `incident_id`, `assessed_at`, `aware_at`, `data_categories text[]`, `classification_max`, `subject_counts jsonb` (by subject kind, no IDs), `affected_lab_org_ids uuid[]`, `risk_level` (`unlikely`,`risk`,`high_risk`), `authority_notified_at`, `authority_reference`, `subjects_notified_at`, `labs_notified_at`, `decision_record_id`; companion text table for reasoning (`00` §8.4) | GDPR Art. 33(5) requires documenting every breach, notified or not; SOC 2 CC7.4 evidence |
| Commands | `DeclareIncident(kind)`, `RecordBreachAssessment`, `RecordBreachNotification` | — |
| Clocks | `SLA-BREACH-AUTHORITY`, `SLA-BREACH-NOTICE` in the `31` §9.7 catalogue, seeded by 26 (`35` R-136) | Breaches cannot be silenced, only explained (`00` §12.2) |
| Reason family | `BREACH` (`notify_authority`, `no_authority_notice`, `notify_subjects`, `no_subject_notice`), a seeded row of 18's `standing.reason_code_families` (`35` R-112) | Notification decisions are consequential and must be re-explainable |

### 12.7 Playbooks

`30` owns the incident and breach runbook (`35` R-147); `33`'s RB-05, RB-09 and RB-13 cite it, and the remaining playbooks are runbooks in `33`. The first steps are fixed here.

| Scenario | First steps |
|---|---|
| Secret leaked (repo, log, vendor) | Rotate in Doppler and the issuing service (§6.2 "On compromise"); redeploy; search `platform.audit_log` and vendor logs for use since the leak; SEV per data reachable |
| Storage admin key exposed | Revoke key; issue new; list objects accessed in Storage logs (export before free retention expires); treat `pii:sensitive` buckets as protected only by §6.4 encryption; assess breach |
| Staff or lab admin account compromised | `RevokeOtherSessions` and protective lock (`25`); revoke grants or suspend membership; reset MFA through `ResetMfaForUser`; review that account's audit trail; notify the lab (L-19 shows the trail) |
| Cross-tenant exposure found | Feature flag off or maintenance window on the affected path; identify rows and viewers from `audit_log`; add the failing case to the tenant isolation suite before fixing; breach assessment |
| DR chain mismatch | Freeze consequential commands that write DRs (kill-switch flag through a change proposal); compare with anchored roots and the latest backup; never "repair" rows — a correction is a new DR (`00` §12.1) |
| Payout redirection | Stripe/Wise hold on the destination; `pay` hold through a case (`17`, C5 rules); protective lock; restore the practitioner's pay through the remedy path |
| Malicious upload | `QuarantineFile`; check who downloaded it (audit); notify recipients |
| Database destroyed or encrypted by an attacker | RB-06 (`33`): restore the latest `age`-encrypted dump into a new project; replay every deletion-replay entry with `executed_at` after the dump time as `app_retention`; run retention once; verify the DR chain against anchors, the pay journal and the frozen Ledger; resume the relay (`DeliverEvent` treats an unknown event id as a no-op); RPO 24 h (`01` §3.4; `35` R-130) |
| Vendor breach | Request scope from the vendor under the DPA; assess our data at the vendor (§11.1 column 3); notify per §12.5 |
| DDoS or quota exhaustion | Cloudflare rules; S-07/S-08; pay-run runbook keeps pay on time (C5) |

---
## 13. Security checklist for every pull request

The PR template includes this list. Items marked **[CI]** are enforced by an automated check (`33` owns the pipeline); the rest are reviewer checks. Test IDs cited in this document use the canonical `<owner>.<segments>` form (`sec.…`, `iam.…`, `profile.…`, `work.…`, `platform.…`; ADR-0027, `35` R-146); the registry normalises the legacy underscore spellings with a warning, and a registered test missing from a CI run is an `error`. A box that does not apply is ticked with "n/a" and a reason.

**Schema and data**
- [ ] [CI] Every new table has `enable` and `force row level security` and at least one `select` policy; tables nobody reads from a session have an explicit `using (false)` policy.
- [ ] [CI] Every new tenant table has `lab_org_id not null`, a composite foreign key to its parent and a generated cross-tenant denial test (§5.3).
- [ ] [CI] Every new append-only table has the `platform.forbid_mutation()` trigger, no update or delete policy, insert-only writer grants, and an update-and-delete-as-every-role test.
- [ ] [CI] Every column in a table holding personal data carries a classification tag (§7.1); any `pii:sensitive` column is on the allow-list with a DPIA reference.
- [ ] [CI] Any `*_ciphertext` or `*_enc` column is registered in `encryptedFields.ts` and has its `select` revoked from `authenticated`.
- [ ] Free text that may contain personal data in an append-only record lives in an erasable companion table referenced by hash (`00` §8.4).
- [ ] A retention category exists for the new data, and the owning module registered a `platform.retention_targets` row if it deletes anything.
- [ ] The migration is expand-then-contract and never issues `UPDATE`/`DELETE` grants on a ledger (`02` §5).

**Authorisation**
- [ ] Every new command has `authorize`, the permission exists in `iam.permissions`, and the role matrix in the module doc is updated.
- [ ] Every consequential command calls `recordDecision` (`00` §12.1) and two-person actions check distinct, conflict-free approvers.
- [ ] Every new `security definer` function sets `search_path = ''`, is owned by a non-login owner role, revokes `execute` from `public`, and validates its arguments.
- [ ] [CI] No code outside `db.withActor` issues `set role` or `set local role`.
- [ ] [CI] No import of the Supabase admin client or the admin key names (`SUPABASE_AUTH_ADMIN_KEY`, `SUPABASE_STORAGE_ADMIN_KEY`) outside `AuthAdminPort` and `StorageAdminPort` (§4.6, `35` R-072).
- [ ] Cross-tenant object access returns `404`, not `403` (`00` §11).
- [ ] Any new step-up requirement uses `iam.RequireRecentMfa` with `iam.step_up_max_age_seconds` (or shorter).

**Tenant isolation and lab views**
- [ ] [CI] Lab-facing queries and API responses pass the read-model contract test: no direct identifiers, no country of residence, no per-person time (X10).
- [ ] Aggregates shown to labs use `suppressSmallN`.
- [ ] [CI] No authenticated route is cached (ISR, data cache, `unstable_cache`) and authenticated responses send `Cache-Control: private, no-store`.
- [ ] Nothing tenant-specific is written to KV, queue messages or logs beyond IDs.

**Personal data, events and logs**
- [ ] [CI] Event payload schemas declare `pii` as `none` or `pseudonymous` and contain no free text, names or emails (`00` §9.1).
- [ ] Logs and error `details` contain typed IDs only; the log scrubber covers any new field names.
- [ ] Staff access to PII goes through a reveal function with a purpose code and `platform.record_audit`; tenant-relevant access is `client_visibility = 'visible'`.
- [ ] The practitioner's data export (`ExportPractitionerData`) includes any new practitioner data, and account-deletion handling erases or retains it per its category.
- [ ] Any new processing that meets a DPIA trigger (§8.6) links its DPIA.

**Secrets and cryptography**
- [ ] [CI] gitleaks secret scan passes; no secret in code, fixtures, logs, events, client bundles or `NEXT_PUBLIC_` variables.
- [ ] New secrets are added to Doppler (`dev`, `preview`, `prd`, or `backup`), reach Workers through `wrangler secret bulk` at deploy (no config syncs), and are added to the inventory in §6.2 with rotation and compromise steps.
- [ ] Cryptography uses the shared helpers (`encryptField` and `hmacWithPepper`, 26 library; `ArtifactSigner.sign(purpose, …)` for every Ed25519 signature, `35` R-079); no hand-rolled algorithms, no `Math.random` for tokens, constant-time comparison for secrets.

**Files and external calls**
- [ ] Uploads go through `RegisterUpload` and `FinaliseUpload` with a bucket MIME allowlist and size limit; downloads only through `IssueSignedUrl` or the decrypting route after an RLS-checked read.
- [ ] No external call inside a database transaction (`00` §10).
- [ ] Inbound webhooks verify the signature over the raw body before parsing and dedupe by provider event ID.
- [ ] Outbound requests to lab-supplied URLs use the SSRF guard (§3.5).
- [ ] Any new vendor or new data sent to an existing vendor went through §11.2.

**Web surface**
- [ ] Server Actions and mutating Route Handlers check origin (or a bearer credential), validate input with zod, and return `Result` errors without PII.
- [ ] [CI] CSP and security headers unchanged or deliberately updated; no third-party script on `app.`, `labs.`, `ops.`, and none at all on `/w/*`.
- [ ] Redirect targets are same-origin paths.
- [ ] User-supplied content is rendered as text, never as HTML.

**No spyware (C9)**
- [ ] [CI] No new Work log event type, analytics property or T&S rule input outside the published lists (`15`, `26`, `25`).
- [ ] No new capture of keystrokes, pointer movement, clipboard, screen, camera, microphone or other tabs; vendor SDK defaults (replay, autocapture, input breadcrumbs) stay off.

**Dependencies and build**
- [ ] [CI] Lockfile updated deliberately; new dependencies reviewed for maintenance, licence and install scripts; GitHub Actions pinned by commit SHA.
- [ ] [CI] Lint, typecheck, unit, RLS and integration tests pass (CLAUDE.md engineering rules).

**Copy**
- [ ] [CI] No security or privacy claim in UI copy that A-27 has not marked live (copy gates, CLAUDE.md principle 5); retention and notice periods render from parameters.

---

## 14. Parameters

Introduced or relied on by this document. Commitment parameters live in `ops.commitment_parameters` (25); operational ones in `platform.config_parameters` (26). Values are proposals until their owner signs off.

| Key | Default (proposed) | Owner | Status | Used in |
|---|---|---|---|---|
| `iam.step_up_max_age_seconds` | 600 | 10 | adopted (`35` R-081) | §4.2, §13 |
| `C15.breach_notice_hours` | 72 **[Legal]** | 25 (commitment) | adopted (`35` R-131); value D-84 | §12.5 |
| `C16.lab_breach_notice_hours` | 72 or the DPA term if shorter **[Legal]** | 25 (commitment) | adopted (`35` R-131); value D-84 | §12.5 |
| `platform.breach_authority_notice_hours` | 72 (statutory default) | 26 | adopted (`35` R-131) | §12.5 |
| `C15.manual_idv_document_retention_days` | 30, only if the D-43 fallback revives an encrypted manual-review bucket (`35` R-091) | 25 (commitment) | fallback only | §6.4 |
| `content.subprocessor_notice_days` | 30 | 23 | **proposed** | §11.2 |
| `platform.kek_rotation_days` | 365 | 26 | **proposed** | §6.3 |
| `platform.signing_key_rotation_days` | 365 | 26 (one registry, both purposes, `35` R-079) | **proposed** | §6.5 |
| `platform.provider_secret_rotation_days` | 180 | 26 | **proposed** | §6.2 |
| `iam.jwt_ttl_seconds` | 600 | 10 | existing | §3.4.9 |
| `iam.staff_grant_max_days`, `iam.break_glass_max_hours` | 90, per `10` | 10 | existing | §4.8 |
| `platform.signed_url_ttl_seconds` | 60 tenant content, 300 otherwise | 26 | existing | §3.4.10 |
| `platform.vuln_fix_days_<severity>` | 3, 14, … | 26 | existing | §12.1 |
| `platform.audit_retention_years` | 7 (provisional, D-08) | 26 | existing | §10 |
| `C15.idv_vendor_retention_days`, `C15.screening_recording_retention_days` | Legal (D-08) | 25 | existing | §7.2 |
| `support.privacy_response_days.<regime>`, `support.privacy_extension_days.<regime>` | 30/45 and 60/45 **[Legal]** | 24 | existing | §8.7 |

---

## 15. Cross-module conflicts

Each row is a disagreement between documents on a security or privacy point. None was silently resolved here; every row is now settled by `35_integration_resolutions.md`, and the last column names the R-id (the original text is kept).

| # | Conflict | Documents | Proposed resolution | Blocks MVP? |
|---|---|---|---|---|
| C-1 | **Service-role key use.** `00` §5.2 says `service_role` is never used by request or job code paths. `10` needs it for Auth admin (Q-10-2). `26` needs it implicitly: private buckets deny all direct reads, so `IssueSignedUrl`, `RegisterUpload`, `FinaliseUpload`, `ScanFile` and object deletion require Storage admin rights, which no module doc states | `00` §5.2, `10` §8 and Q-10-2, `26` §4.3 and §6.2 | Amend `00` §5.2 (ADR-0016 proposed): admin keys allowed only inside `AuthAdminPort` and a new `StorageAdminPort` (26), never for PostgREST, RPC or SQL; separate keys per port; import fence in CI; Data API exposes no schema (§4.6). **Resolved by `35` R-072** (ADR-0016) | Yes |
| C-2 | **Does the browser query Postgres?** `02` §3.1 says browser reads use `supabase-js` (PostgREST and Realtime) and `10` I-10-06 tests "browser PostgREST reads". `00` §10 says reads are Server Components and RPC is never called from the browser except via Realtime; `11` §6.2 assumes the `profile` schema is not exposed ("confirmed in `30`") | `02` §3.1, `10` §4.3 and I-10-06, `00` §10, `11` §6.2 | Browsers never use the Data API. Exposed schemas: none. Browser-to-Supabase traffic is Realtime private channels and Storage signed URLs only. `10` keeps `app.actor_kind()` returning `anonymous` for revoked sessions (still needed for Realtime authorisation); rename I-10-06 to "server requests and Realtime". Amend `02` §3.1. **Resolved by `35` R-071** (ADR-0016) | Yes |
| C-3 | **What break-glass means.** `00` §5.2 lists `service_role` as used by "break-glass (A-29)". `10` implements break-glass as `InvokeBreakGlass`, a time-boxed application grant with a DR and post-hoc review | `00` §5.2, `10` §4.5 | Application break-glass is `InvokeBreakGlass` only. Database break-glass (superuser via the Supabase dashboard) is a separate incident procedure with DR `ACCESS/db_break_glass` (§4.9). Amend `00` §5.2. **Resolved by `35` R-074** | No |
| C-4 | **Identity documents at rest.** `11` (C15 control, PRF-3) and ADR-0005 say no identity document image is ever stored on our side. `26` lists bucket `identity-documents` and retention category `identity_document`. `11`'s manual review asks for "one named document" (`request_document_code`) but gives it no storage path | `11` §1.3, PRF-3, §3.4; ADR-0005; `26` §2.2 `files.bucket`, `retention_policies` | Preferred: manual and accessibility reviews use the vendor's document-only flow (no liveness) or a live video check without recording, so nothing is stored; remove `identity-documents` from `26`'s bucket list. Fallback if D-43 shows the vendor cannot: keep the bucket, `age`-encrypted, officer-reveal only, deleted `C15.manual_idv_document_retention_days` after the decision, and amend PRF-3 to "no biometric media; ID documents only for manual review, encrypted and short-lived". **Resolved by `35` R-091** (preferred option; ADR-0025 amends ADR-0005; `identity-documents` removed; fallback only if D-43 shows Didit cannot) | Yes (E-06 manual review) |
| C-5 | **Signing keys.** `19` keeps Record keys in `record.signing_keys`, secret `RECORD_SIGNING_KEY_<key_ref>`, published at `/r/keys.json`, with rotation and compromise flows. `20`, `21` and `26` use one `ARTIFACT_SIGNING_KEY` with no version in its name, published at `/.well-known/pantheons-signing-keys.json`, with no registry, rotation or compromise flow (`20` Q-20.9 defers rotation to `30`) | `19` §2.2, §4.11; `20` §8, Q-20.9; `21` §4, Q-21.12; `26` §8, Q-26-7 | Two families, one publication: keep `record.signing_keys`; add `platform.signing_keys` (same shape plus `purpose`) for artifacts; rename the secret to `ARTIFACT_SIGNING_KEY_<key_ref>`; `/.well-known/pantheons-signing-keys.json` lists both families with `purpose`; `/r/keys.json` stays as the Record view; shared state machine and compromise runbook (§6.5). **Resolved by `35` R-079** with one registry `platform.signing_keys` for both purposes (19 drops `record.signing_keys`; ADR-0018) | No |
| C-6 | **"KMS" and "module KEK" without a KMS.** `22` stores `secret_key_id` as a "KMS key reference"; `21` encrypts with "the module KEK"; `02` chooses no KMS | `21` §4.1, `22` §2.2, `00` §14, `02` | Doppler-held, versioned KEK families `KEK_PII_V<n>` and `KEK_SECRETS_V<n>` with AES-KW-wrapped per-value DEKs and AAD binding (§6.3); `secret_key_id` holds the KEK id; a re-wrap job rotates; escrowed offline. ADR-0017 proposed. **Resolved by `35` R-077** (ADR-0017) | Yes (first encrypted column) |
| C-7 | **Sensitive files stored in plaintext.** `00` §14 requires tax IDs to be encrypted at the application layer, but `17` stores the signed W-8BEN (foreign TIN, address, date of birth) as a plain object in `tax-forms`, and `12` stores screening recordings and transcripts as plain objects in `screening` | `00` §14, `17` §2.2 tax profiles, `12` §2.2 screening conversations | Application-layer `age` encryption for every object in a `pii:sensitive` bucket, with a decrypting download route that audits like `IssueSignedUrl` (§6.4); `17` and `12` change their read paths accordingly. **Resolved by `35` R-078** | Yes for `tax-forms` (first non-US payout); v1 for `screening` |
| C-8 | **Which roles need MFA.** `01` §3.1: staff plus lab Admin, Signer, Security reviewer. `10` role matrix: also researcher and auditor, but not project manager (who holds `content:read`) or engineer — inconsistent with `10`'s own text "content roles". D-12 recommends all lab and ops roles. `21` and `26` require MFA recency for engineer actions (destinations) that `10` does not require MFA for | `01` §3.1, `10` §2.2 role matrix and §1.1, D-12, `21` §3.3, `26` §4.6 | Matrix in §4.11: add `lab_project_manager` and `lab_engineer` to `requires_mfa`; `lab_finance` nudged; guests only with `content:read`. Update `01` §3.1 and `10`; D-12 to confirm. **Resolved by `35` R-080** (also Referees) | Yes (D-12) |
| C-9 | **Step-up recency windows differ.** `10` export download: re-auth within 10 minutes. `21`: `delivery.restricted_reauth_max_age_seconds` = 900 and destination configuration "MFA within 15 min". `26`: audit export "MFA ≤ 15 min" | `10` §4.8, `21` §3.3 and §5.1, `26` §4.6 | One parameter `iam.step_up_max_age_seconds` (600) read through `iam.RequireRecentMfa`; module parameters may only be shorter; `21` keeps its key as an override capped by the IAM value. **Resolved by `35` R-081** | No |
| C-10 | **Which commitment owns the breach window.** `01` §3.1 ties breach notice to C15 and L-20; `26` §4.13 says the window "comes from a commitment parameter (C16)"; no parameter exists in any document | `01` §3.1, `26` §4.13, playbook C15 | Two parameters: `C15.breach_notice_hours` (practitioners) and `C16.lab_breach_notice_hours` (labs, never longer than a signed DPA); clocks `SLA-BREACH-AUTHORITY` and `SLA-BREACH-NOTICE` (§12.5–§12.6). **Resolved by `35` R-131** (values: D-84) | Yes (C15 copy) |
| C-11 | **Screening data and the right of access.** `12` withholds `transcript_file_id` and `recording_file_id` from the practitioner by column grant, and `10`'s exporter list names "12 applications and results" only; GDPR access covers the transcript, the recording while held, and the AI summary (which `12` already says is exported) | `12` §2.2, §6.2; `10` §4.8 | `vetting.ExportPractitionerData` includes the transcript, the recording if not yet deleted (as an encrypted part of the export or a separate short-lived download), and AI summaries; the column grant stays for in-app reads. **Resolved by `35` R-125** | No (v1) |
| C-12 | **Raw Didit payloads.** `11` says the IDV port returns normalised results only and nothing sensitive is stored beyond them; `26` stores every provider's raw webhook body in `platform.webhook_inbox`, tagging Didit rows `pii:sensitive` and relying on a masked view | `11` §1.3, §8; `26` §4.2 | Ingest-time allowlist for `pii:sensitive` providers: `ReceiveWebhook` stores the verified envelope with only the allow-listed fields (session ref, status, event ID, check outcomes); full detail is fetched by the ACL from the vendor API when needed and never persisted; retention `webhook_payload_didit` short. **Resolved by `35` R-092** | No |
| C-13 | **Classification label sets.** `00` §14 tags are `pii:direct`, `pii:sensitive`, `pii:indirect`, `tenant:confidential`, `public`; `26` `files.classification` uses `public`, `internal`, `tenant_confidential`, `pii_direct`, `pii_sensitive` (adds `internal`, lacks `pii_indirect`, which `26` itself uses for `original_filename`) | `00` §14, `26` §2.2 | Add `internal` to `00` §14 and `pii_indirect` to the files enum; §7.1 is the mapping. **Resolved by `35` R-023** | No |
| C-14 | **Malware scanning wording.** `00` §14 promises "virus/malware scan status"; `11` expects `infected`; `26` provides structural checks only and emits `blocked` | `00` §14, `11` §3.2, `26` §4.3, Q-26-5, Q-26-9 | Already tracked in `26` Q-26-5/Q-26-9. Amend `00` §14 to "structural scan status (signature antivirus by trigger)"; never claim antivirus in copy. **Resolved by `35` R-023** (`clean`/`blocked`; 11 maps `blocked` to `malware`) | No |
| C-15 | **No database login role is defined.** `00` §5.2 defines only non-login roles; `02` §3.1 connects through Hyperdrive without naming the login role; nothing states which roles that login may assume | `00` §5.2, `02` §3.1 | Define `app_server` (`noinherit`, `nobypassrls`, may `set local role` to `authenticated`, `anon`, writer roles, `app_system`, `app_retention`) and `migrator` (CI only), as in §4.5. Amend `00` §5.2. **Resolved by `35` R-073** (adds `backup_reader`; ADR-0016) | Yes |
| C-16 | **Storage policies vs prefix helpers.** `00` §4 says "Storage RLS checks the prefix with the same helper functions as table RLS" (implying direct reads by prefix); `26` §6.2 denies all direct reads on private buckets and uses signed URLs only | `00` §4, `26` §6.2 | Keep `26`'s stricter rule; amend `00` §4 to "storage insert policies check the prefix; reads only through signed URLs or the decrypting route". **Resolved by `35` R-076** | No |
| C-17 | **Cloudflare Access check strength.** `10` §8 treats a missing Access header as the failure condition; header presence alone can be forged on any path that bypasses Access | `10` §8, `02` row 4 | Middleware verifies the Access JWT signature, audience, issuer and expiry, and binds the Access email to the staff user (§4.7). **Resolved by `35` R-082** (ADR-0011) | Yes (ops host) |
| C-18 | **Ops console identity strength.** Blueprint A §0.1 and `01` §5.1 say "SSO-only, hardware keys"; MVP uses Access one-time PIN plus Supabase TOTP | `01` §5.1, OI-3, `10` Q-10-11, `02` §11 | Already tracked (OI-3, Q-10-11, proposed ADR-0011): accept for MVP; hardware keys at the second staff member; IdP at first hire. **Resolved by `35` R-083** (ADR-0011) | No |
| C-19 | **Audit column name.** `10` writes `client_visible = true`; `26` defines `client_visibility` with three values | `10` §4.5, `26` §4.6 | Already resolved by `26` Q-26-8 (`visible`); `10` text to be updated. **Resolved by `35` R-003** (`10` updated) | No |

---

## 16. Open questions and proposed additions

### 16.1 Open questions

| # | Question | Refs | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-30-1 | Adopt the narrow service-role rule and Storage admin port | C-1, `00` §5.2 | Yes; ADR-0016. **Resolved by `35` R-072** | Yes |
| Q-30-2 | Can Realtime broadcasts be sent from Postgres (`realtime.send`) on our plan, so no server key is needed for Realtime? | §4.6 | Verify in the week-1 spike with the Hyperdrive connection; fallback is broadcasting with the acting user's JWT. **Resolved by `35` R-075** (design) **and R-157** (on the ADR-0001 week-1 spike checklist) | Yes (spike) |
| Q-30-3 | Does the Supabase project support per-purpose secret API keys so the legacy `service_role` JWT can be disabled? | §4.6, §6.2 | Verify at project creation; if not, one admin key held only by the two ports. **Resolved by `35` R-072** (rule) **and R-157** (spike checklist) | No |
| Q-30-4 | Keep or remove the `identity-documents` bucket | C-4, D-43, D-08, E-06 | Remove if Didit supports a document-only manual flow. **Resolved by `35` R-091** (removed; fallback only if the D-43 review shows Didit cannot) | Yes |
| Q-30-5 | Platform signing-key registry and secret rename | C-5, `20` Q-20.9, `26` Q-26-7 | `platform.signing_keys` + `ARTIFACT_SIGNING_KEY_<key_ref>`; ADR-0018. **Resolved by `35` R-079** (one registry, two purposes) | No |
| Q-30-6 | Envelope-encryption design, KEK families, `encryptedFields.ts` registry, `platform.rewrap_ciphertexts` job | C-6, `00` §14 | As §6.3; ADR-0017 before the first encrypted column ships. **Resolved by `35` R-077** | Yes |
| Q-30-7 | MFA scope for lab roles and practitioners | C-8, D-12 | §4.11. **Resolved by `35` R-080** | Yes (D-12) |
| Q-30-8 | Breach-notice windows, `BREACH` reason family, `platform.breach_assessments`, `incidents.kind`, two clocks | C-10, §12.6 | Add to 25, 18 and 26. **Resolved by `35` R-131** (window values: D-84) | Yes (C15 copy) |
| Q-30-9 | EU and UK representative, lead supervisory authority, SCC module per contracting entity | D-02, §8.2, §8.4 | Decide with D-02 before the first EEA or UK practitioner is admitted. Default adopted per `35` R-166 (D-02) | Yes for EEA/UK admission |
| Q-30-10 | Does the EU Platform Work Directive apply to practitioners (self-employed) and from when in each member state? | §9.2 | Legal to confirm before EU admissions; design already meets the data-protection chapter except the per-person "systems that affect you" view (v1). Default adopted per `35` R-166 (D-43) | Yes for EU admission |
| Q-30-11 | BIPA-style written release on E-06 for Illinois (and Texas, Washington) residents | §8.2, E-06, ADR-0005 | Add the consent step and retention statement rendered from `C15.idv_vendor_retention_days`. Default adopted per `35` R-166 (D-43, D-08) | Yes (E-06) |
| Q-30-12 | Paid log sink to cover the SOC 2 audit window | RR5, `02` row 18 | Trigger: SOC 2 Type II window scheduled; until then weekly exports | No |
| Q-30-13 | Is `pgaudit` (or equivalent) available on our Supabase plan for DDL and role changes? | §3.4.8 | Verify; if not, rely on migrations-from-CI only and weekly schema drift checks. **Resolved by `35` R-157** (on the ADR-0001 week-1 spike checklist) | No |
| Q-30-14 | AI Act, NYC Local Law 144, Colorado AI Act and the Illinois video interview law for AI summaries and AI-assisted screening | §9.2, D-76 | Keep flags off for affected applicants until Legal confirms duties | No (flags off) |
| Q-30-15 | DPIA-01 to DPIA-04 and DPIA-08 | §8.6 | Write before the related features go live. Default adopted per `35` R-166 (D-08, D-43) | Yes |
| Q-30-16 | R2 object versioning or lock for backups | §3.4.13 | Verify; otherwise rely on write-only tokens and monthly off-account copy. **Resolved by `35` R-130** (30-day bucket lock, ADR-0028) **and R-157** (spike checklist) | No |
| Q-30-17 | Practitioner acknowledgement of the M-11 monitoring policy version at offer acceptance | §9.2, `14` | Add to `14` offer acceptance as a recorded consent (`content.consents`). **Resolved by `35` R-161** (consent kind `monitoring_policy_ack`, recorded by 14) | No |
| Q-30-18 | Sub-processor change notice period and lab right to object | §11.2, S-16 DPA | 30 days default; DPA may set longer | No |

### 16.2 ADRs

Numbers fixed by `35` R-156: ADR-0016 to ADR-0019 keep this document's topics and were written on 8 Oct 2026 (status Proposed, Accepted on founder sign-off).

| ADR | Decision | Write when |
|---|---|---|
| ADR-0016 | Supabase admin key usage: `AuthAdminPort` and `StorageAdminPort` only; Data API exposes no schema; login roles `app_server`, `migrator` and `backup_reader` (C-1, C-2, C-15) | Written (`35` R-071 to R-075) |
| ADR-0017 | Application-layer encryption: KEK families in Doppler, per-value DEKs, AAD binding, object encryption with `age`, rotation and escrow (C-6, C-7) | Written (`35` R-077, R-078) |
| ADR-0018 | One signing-key registry with purposes `record` and `artifact`, one publication, one rotation and compromise flow (C-5) | Written (`35` R-079) |
| ADR-0019 | Incident and breach notification model (C-10, §12.6) | Written (`35` R-131, R-064) |

### 16.3 Proposed additions to other documents

All rows below were taken up by `35_integration_resolutions.md` (see the R-ids in §15 and §16.1) and are applied in the named documents through `35` §11's edit batches.

| Document | Addition |
|---|---|
| `00` | §4 storage wording (C-16); §5.2 login roles and service-role rule (C-1, C-3, C-15); §14 `internal` tag and scan wording (C-13, C-14) |
| `01` | §3.1 MFA row (C-8) |
| `02` | §3.1 browser access paths (C-2); secrets list per §6.2 |
| `10` | `iam.step_up_max_age_seconds` and `iam.RequireRecentMfa` (C-9); `requires_mfa` for `lab_project_manager` and `lab_engineer` (C-8); Access JWT validation (C-17); I-10-06 wording (C-2); `ACCESS/db_break_glass`, `ACCESS/key_destroyed` reason codes |
| `11` | Manual-review document path (C-4); webhook allowlist for Didit (C-12); `PROFILE_HASH_PEPPER` name |
| `12` | Screening objects encrypted; exporter includes screening data (C-7, C-11) |
| `14` | `STAFFING_HASH_PEPPER` name; M-11 acknowledgement at offer acceptance (Q-30-17) |
| `17` | W-8BEN encrypted object and decrypting read path (C-7) |
| `18` | Reason families `BREACH`; `ACCESS` additions above |
| `19` | Publish Record keys also in `/.well-known/pantheons-signing-keys.json` (C-5) |
| `20`, `21` | Use `ARTIFACT_SIGNING_KEY_<key_ref>` and the platform key registry (C-5); `21` and `22` use KEK ids (C-6) |
| `23` | `content.subprocessor_notice_days`; S-18 structured fields matching §11.1 |
| `25` | Parameters `C15.breach_notice_hours`, `C16.lab_breach_notice_hours`, `C15.manual_idv_document_retention_days` |
| `26` | `StorageAdminPort`; decrypting download route; `platform.signing_keys`; `platform.rewrap_ciphertexts`; `incidents.kind`, `breach_assessments`, breach clocks; `pii_indirect` file class; `platform.GetProcessingRecord` |
| `33` | CI checks marked [CI] in §13; tenant isolation suite §5.3; evidence exports §10.3; runbooks §12.7 |
