# 00 · Conventions

*Principal architecture · 8 October 2026 · Status: baseline v1, amended by integration round 1 (`35_integration_resolutions.md`; ADR-0016, ADR-0017, ADR-0020, ADR-0022, ADR-0023, ADR-0024, ADR-0026) · Applies to: every module document (`10_*`–`26_*`), every cross-cutting document (`30_*`–`34_*`), every migration and every line of application code*

These are the shared rules every module follows so that 17 modules written by different hands read and behave as one system. Where a rule here conflicts with a module document, this document wins until it is amended. Vendor and library choices are in `02_stack_and_services.md`; anything below that names a library does so only as an example.

Contents: 1 Precedence · 2 Module layout and boundaries · 3 Identifiers · 4 Multi-tenancy · 5 Actors, roles and RLS · 6 Naming · 7 Data types: money, time, enums, JSON · 8 Mutability: append-only, versions, deletion, erasure · 9 Events and the outbox · 10 API style · 11 Error model · 12 Decision Records, SLA clocks and parameters · 13 i18n and copy · 14 Security and logging hygiene · 15 Diagrams · 16 Module document template.

---

## 1. Precedence and change control

1. `CLAUDE.md` principles → this document → `03_domain_model.md` → module documents → code.
2. A change to this document needs an ADR in `docs/decisions/` and a note in the README change log.
3. Words follow the glossary in `03_domain_model.md` §5. A term not in the glossary is added there before it is used in a schema, event or UI string.

---

## 2. Module layout and boundaries

Each module is a workspace package with one public surface (pnpm workspaces + Turborepo, one package per bounded context; ADR-0026, per `35` R-145). Illustrative layout; the package catalogue and path mapping are in `33` §2.3, and module documents' `src/modules/<schema>/…` paths are read as these package paths:

```
packages/contracts/src/<schema>/   # @pantheons/contracts/<schema>: types, zod schemas, command and
                                   #   query descriptors, event types, pure policies (the ONLY cross-module import)
packages/adapters/                 # @pantheons/adapters: shared runtime adapters (Cloudflare bindings, Sentry,
                                   #   PostHog, Better Stack, R2, transports)
modules/<schema>/src/              # one package per bounded context
  index.ts            # consumed ONLY by the composition root (apps/web), which wires the query registry
  commands/           # one file per command (defineCommand)
  queries/            # one file per query (defineQuery)
  events.ts           # event payload types + zod schemas, versioned
  domain/             # entities, value objects, state machines, invariants (pure TS, no I/O)
  infra/              # SQL, single-consumer provider adapters (ports implemented here, e.g. 17's payout rails)
  subscribers.ts      # handlers for events this module consumes
  jobs.ts             # scheduled and long-running jobs
supabase/migrations/  # YYYYMMDDHHMMSS_<schema>_<description>.sql
```

Rules:
- Other modules import only `@pantheons/contracts/<schema>` (per `35` R-145, ADR-0026). A module calls another module's queries through the query registry wired by the composition root, never by importing its `index.ts`. CI fails on a cyclic package graph, a deep import or an import of another module's package (module-boundary lint, dependency-cruiser).
- A module writes only to its own schema, plus the shared-kernel writes allowed inside its transaction, always through the owning module's function (per `35` R-026, ADR-0024). **Platform kernel** (synchronous, in the caller's transaction, `security definer`, writes only `platform` tables): outbox append (`platform.outbox_events`), `RecordAudit` (`platform.audit_log`), the clock commands `StartClock`, `PauseClock`, `ResumeClock`, `StopClock`, `ExtendClock` (`platform.sla_clocks`, `platform.sla_clock_events`), `RegisterUpload`, `FinaliseUpload`, `IssueSignedUrl`, `RequestFileDeletion`, `SetFileRetention`, `StreamDecryptedFile` (`platform.files`; the last is the decrypting read route for `age`-encrypted objects, R-078), `RecordDeletionReceipt`, `IndexDocument`, `RemoveDocument` (`platform.search_documents`), `CheckRateLimit` and idempotency keys (`platform.idempotency_keys`) (`StreamDecryptedFile` and `RemoveDocument` added in integration round 3, ADR-0033). **Kernel read helpers:** `platform.IsUnderLegalHold(scope)`, `platform.PreviewDueAt`, `app.uuid_v5`. **Standing kernel commands:** `RecordDecision`, `AttachEvidence`, `OpenAccountReview`, `ImposeRestriction`, `LiftRestriction`, which write `standing.decision_records`, `standing.decision_record_texts`, `standing.evidence_items`, `standing.account_reviews` and `standing.restrictions`. None of them calls a module, so the command graph stays acyclic; the module-boundary lint allows exactly this list. See `03_domain_model.md` §2.6. This is enforced by per-module database writer roles (§5.2, §5.4).
- Pure domain code (`domain/`) has no imports from `infra/`, Next.js or Supabase.
- UI routes live in the Next.js app (`app/(marketing)`, `app/(app)`, `app/(workspace)`, `app/(labs)`, `app/(ops)`), call module queries in Server Components and module commands in Server Actions, and export `pageId` (blueprint ID).

---

## 3. Identifiers

### 3.1 Primary keys

- Every table has `id uuid primary key default app.uuid_v7()`. UUIDv7 is time-ordered (good index locality, sortable cursors) and safe to generate in TypeScript or SQL.
- `app.uuid_v7()` is a plpgsql function installed by the first migration. If the managed Postgres version provides a native `uuidv7()`, the function becomes a thin wrapper; callers never change.
- Join tables also get an `id` (simplifies events, audit and polymorphic references) plus a unique constraint on the natural key.
- Aggregates whose identity is a natural key (a day, a code, a pair) derive a stable UUID with the kernel helper `app.uuid_v5(namespace text, natural_key text)`, namespace `'<schema>.<aggregate>'`; producers set `platform.outbox_events.aggregate_id` from it and keep the natural key in the payload (per `35` R-020).

### 3.2 External (typed) IDs

API responses, URLs, events and logs show IDs as typed strings: `<prefix>_<26-char Crockford base32 of the 128-bit UUID>`, e.g. `brf_01J9Z3K5QH8N4V2T7XW6YB0CDE`. The conversion is lossless, so there is no extra column. Prefixes are three lowercase letters (four where already declared: `sowd`, `rail`) and are **unique across the system**. This table is the registry (per `35` R-018, ADR-0024): every prefix declared in a module document's §2 is listed here, and CI test `platform.ids_prefixes_unique` fails on a duplicate or on a prefix used in code that is not registered. A module adds its prefix here before using it.

| Owner | Prefixes |
|---|---|
| 10 `iam` | `usr` user · `cpt` contact point · `ses` session context · `lmb` lab membership · `lmi` lab invitation (10 declared `inv`, taken by 13's invoice) · `sso` SSO connection · `stf` staff member · `acq` access request · `grt` access grant · `acr` access review · `key` API key · `clo` account closure (10 declared `cls`, taken by 13's clause) · `dex` data export request |
| 11 `profile` | `prc` practitioner · `cvd` CV document · `crd` credential · `cvr` credential verification · `idv` identity verification · `wau` work authorisation · `bgc` background check · `psn` pseudonym · `fld` field · `cty` credential type · `rgy` registry · `txv` taxonomy version |
| 12 `vetting` | `apn` application · `qal` qualification · `api` application intent · `aps` application step · `qav` qualification version · `qat` qualification attempt · `qgr` brief grade · `qrs` qualification result · `vdd` vetting decision draft · `vdc` vetting decision · `ais` AI-assist summary · `scn` screening conversation · `jel` jurisdiction eligibility · `sbs` score-band scheme |
| 13 `labs` | `lab` lab org · `prj` project · `eng` engagement · `sow` SOW version · `std` Standard version · `rel` Standard release · `lea` lead · `scp` project scope · `phc` phase change · `sowd` SOW · `sig` SOW signature · `swc` SOW comment · `stn` Standard · `cls` clause · `stc` Standard clause comment · `sva` Standard version approval · `trm` training module · `wfl` workflow · `wfv` workflow version · `lst` engagement listing · `ntc` engagement notice · `nak` notice acknowledgement · `bac` billing account · `usg` usage record · `inv` invoice · `inl` invoice line · `ipy` invoice payment |
| 14 `staffing` | `ofr` offer · `plc` placement · `pnl` panel · `pmb` panel membership · `ins` intake setting · `dfc` demand forecast · `ewp` expected wait publication · `wls` waitlist subscription · `psp` panel spec · `mpv` matching policy version · `mrn` match run · `mca` match candidate · `ofv` offer revision · `onb` onboarding step · `dsg` document signature (14 declared `sig`, taken by 13) · `enb` ending notice batch · `enn` ending notice · `rfc` referral code · `rfr` referral (14 declared `rfl`, taken by 16) · `cfp` candidate features row |
| 15 `work` | `itm` item · `brf` brief · `sub` submission · `wss` work session · `bty` brief type · `btv` brief type version · `bcv` brief configuration version · `imp` item import · `drf` brief draft · `tcr` time correction · `skp` skip · `prb` problem report · `trp` training progress · `wle` Work log event |
| 16 `quality` | `rev` review · `chl` challenge · `rvp` review policy · `sba` submission assessment · `iss` review issue · `ism` issue message · `chp` challenge point · `cdc` challenge decision · `rfq` Referee qualification · `rfl` Referee calibration flag · `rfa` Referee assignment · `gst` gold set · `gsv` gold set version · `gld` gold item · `gad` adjudication (16 declared `adj`, taken by 17) · `clr` calibration round · `clx` calibration result · `plt` pilot round · `pcr` pilot criterion result · `rda` reference-disagreement action · `rob` rating observation · `agm` agreement method version · `crf` ceiling reference · `agn` agreement run · `agr` agreement snapshot · `ivd` item verdict · `aus` authenticity signal · `aui` authenticity investigation · `lis` lab issue · `lim` lab-issue message · `qtx` quality text |
| 17 `pay` | `pln` pay line · `cyc` pay cycle · `run` pay run · `stm` statement · `hld` hold · `pqy` pay dispute · `rmt` rate method · `rmv` rate method version · `rcd` rate card · `cen` contracting entity · `rail` pay rail · `pva` provider account · `pye` payee · `pom` payout method · `txp` tax profile · `txd` tax document · `adj` adjustment · `wdc` wind-down calculation · `lpi` late pay incident · `pri` pay run item · `pyt` payout attempt · `gla` GL account · `jre` journal entry · `rcn` reconciliation run · `rex` reconciliation exception · `prl` provider report line |
| 18 `standing` | `dcr` decision record · `evd` evidence item · `arv` account review · `apl` appeal · `rst` restriction · `ard` appeal decision · `rmd` remedy · `rcv` reason-code version · `sev` Standing event · `cxd` chain day |
| 19 `record` | `rec` record entry · `ltr` reference letter · `lvl` level assignment · `lcv` level criteria version · `pra` promotion application · `rds` Record description · `shl` share link · `rsp` Record snapshot (PDF) · `vfc` verify code · `lrq` letter request |
| 20 `ledger` | `mdf` metric definition · `mdv` metric definition version · `mth` method version · `mcm` metric computation · `mvl` metric value · `qfz` quarter freeze · `pub` publication · `rsm` restatement (20 declared `rst`, taken by 18) · `ple` project ledger export |
| 21 `delivery` | `bat` delivery batch · `dst` destination · `xsc` export schema · `dsc` schedule entry · `bti` batch item · `dfl` delivery file · `dat` delivery attempt · `dsh` datasheet · `bta` batch acceptance (21 declared `bac`, taken by 13) |
| 22 `comms` | `msg` message · `nty` notification type · `tpl` template · `tpv` template version · `ntf` in-app notification · `whe` webhook endpoint · `whd` webhook delivery · `rpr` reply route · `inb` inbound message · `snt` scheduled notification |
| 23 `content` | `doc` document · `dcv` document version · `lgd` legal document · `lgv` legal document version · `lga` legal acceptance · `gat` copy gate · `cns` consent · `med` media asset · `bmk` benchmark · `bmv` benchmark version · `bmr` benchmark result · `dil` diligence document · `drq` document request · `prq` press request · `ups` update subscription |
| 24 `support` | `tkt` ticket · `tkm` ticket message · `tkl` ticket link · `tke` ticket event · `tkr` ticket rating · `tes` ticket escalation · `crt` contact route · `aia` AI answer · `act` account team · `atm` account team member · `adv` advocate assignment · `pvr` privacy request (24 declared `prq`, taken by 23) · `pre` privacy request event. (`hdc` helpdesk conversation is withdrawn with the table, R-149) |
| 25 `ops` | `cas` T&S case · `tss` T&S signal (25 declared `sig`, taken by 13) · `tsr` T&S rule · `fnd` case finding · `pac` proposed action · `frf` fraud finding · `plk` protective lock · `pcs` protected consent · `wfr` welfare request · `csr` counselling referral (25 declared `crf`, taken by 16) · `cmt` commitment · `cpv` commitment parameter · `cso` commitment sign-off · `etr` enforcement test result · `dsm` decision sample · `mrp` moderation report (v2) |
| 26 `platform` | `fil` file · `evt` outbox event · `job` job run · `sch` schedule · `aud` audit entry · `clk` SLA clock · `sld` SLA definition · `ret` retention policy · `del` deletion receipt · `lgh` legal hold · `whk` webhook inbox entry · `flg` feature flag · `cfg` config parameter · `inc` incident · `mnt` maintenance window · `sdc` search document · `sfd` security finding · `cpr` change proposal · `sgk` signing key (`platform.signing_keys`, R-079; 19 declared it for the retired `record.signing_keys`) |

**Collisions settled at registration** (R-018). Ten declared prefixes were already taken; the later declaration takes the replacement noted in the registry above: 10 `inv` → `lmi`, 10 `cls` → `clo`, 14 `sig` → `dsg`, 14 `rfl` → `rfr`, 16 `adj` → `gad`, 20 `rst` → `rsm`, 21 `bac` → `bta`, 24 `prq` → `pvr`, 25 `sig` → `tss`, 25 `crf` → `csr`. Owning documents adopt the replacement on their next edit (recorded in `_integration_notes.md`).

### 3.3 Human reference codes

Short codes shown to people for support, citation and email, stored in a `ref` column with a unique index. They never replace the typed ID in URLs or APIs.

| Kind | Format | Example | Rule |
|---|---|---|---|
| Decision Record | `DR-YYYY-MM-DD-NNNNNN` | `DR-2026-10-08-004417` | Daily sequence (matches the per-day hash chain, Ops §0.2) |
| Practitioner-, lab- and staff-facing cases and objects | `<PREFIX>-<6 Crockford chars>` | `BR-7K2QMA`, `AR-3XH9PQ`, `PQ-8D2KFT`, `TK-…` | Random, not sequential, so refs do not leak volumes. Registered prefixes (per `35` R-018; CI `platform.ids_prefixes_unique` also covers this list): `AP` application (12), `LD` lead (13), `OF` offer, `EN` ending notice (14), `BR` brief, `RP` problem report (15), `CH` challenge, `LI` lab issue (16), `PQ` pay query, `ST` statement (17), `AR` account review, `RV` reviewable decision without an account review (18), `RC` Record ID (19), `BT` delivery batch (21), `MSG` message (22), `DQ` document request, `OD` press request (23), `TK` ticket, `PV` privacy request (24), `TS` T&S case (staff only), `WF` welfare request (25), `DEL` deletion receipt, `INC` incident, `ERR` error (26) |
| Appeal | `<subject ref>-R<level>` | `AR-3XH9PQ-R1`, `RV-7K2QMA-R2` | 18; the appeal cites the subject it appeals (E-42) |
| Invoice number | `INV-YYYY-NNNNNN` | `INV-2026-000042` | 13; gapless per contracting entity because invoice numbering is a legal requirement (the one exception to random refs) |
| Pseudonym (lab view) | `P-<4 Crockford chars>` | `P-7Q2K` | Unique per (audience scope); per-tenant so labs cannot correlate across tenants |
| Referee ID (practitioner view) | `RF-<4 Crockford chars>` | `RF-2M8D` | Stable per Referee (D-40) |
| Verify code | `XXX-XXX-XXX` Crockford | `R7K-2QM-9XD` | 45 bits; lookups rate-limited |
| Slug | kebab-case ASCII | `clinical-reasoning-evaluation` | Immutable after publication; changes create a redirect |

Crockford base32 excludes `I`, `L`, `O`, `U`; codes are case-insensitive on input and upper-case on display. This applies to verify codes too: M-09 copy reads "Codes are not case-sensitive; check with the practitioner" (per `35` R-015).

---

## 4. Multi-tenancy model

| Rule | Detail |
|---|---|
| Tenant = lab organisation | Column `lab_org_id uuid not null` on every row of client-segregated data: projects, engagements, Standards, items, briefs on client items, submissions, reviews of client items, item verdicts, deliveries, invoices, lab issues, lab memberships, API keys, webhook endpoints, lab audit entries |
| Practitioners are global | Practitioner-owned rows (`profile.*`, `pay.*`, `standing.*`, `record.*`) have no tenant. A practitioner meets a tenant only through placements and briefs |
| Staff are cross-tenant by grant | Staff see tenant data only through `access_grants` whose client scope includes the tenant and whose permission covers the action (A-29) |
| No cross-tenant references | Parent tables expose `unique (lab_org_id, id)`; children use composite foreign keys `(lab_org_id, <parent>_id) references <parent> (lab_org_id, id)`. Tenant composite keys stay within one schema |
| No cross-module foreign keys | No foreign key crosses a module schema. A reference to another module's row is a plain `uuid` column validated through the owner's query at command time (`03` §2.6). Exception: foreign keys into the shared kernel (`platform.files`, `platform.sla_clocks`, `platform.signing_keys`) are allowed (per `35` R-021, R-079) |
| Pseudonymous by default | Lab-facing queries join `profile.pseudonyms` for the tenant scope and never select from `profile.practitioner_identities` |
| Small-n suppression | Lab-facing aggregates use the shared helper `suppressSmallN(n, threshold = 5)`; public Ledger uses 30 |
| Storage paths | `t/<lab_org_id>/<schema>/<entity>/<id>/<file>` for tenant data; `p/<practitioner_id>/<schema>/…` for practitioner-private data; `s/<schema>/…` for staff-only data; `public/…` for public assets. Storage insert policies check the path prefix with the table-RLS helpers; reads happen only through signed URLs issued after an RLS-checked query, or through the decrypting route `platform.StreamDecryptedFile` (per `35` R-076, R-078). Signed-URL TTLs: 60 s; 300 s for delivery files; 120 s on Restricted tier (R-071) |
| Security tiers | `project.security_tier` (`standard`, `restricted`, `isolated`) drives download, device-check and retention rules. `isolated` is not offered before v2 |
| Data region | One region per environment at MVP (chosen in `02`); per-tenant region pinning is a v1+ upgrade trigger |

---

## 5. Actors, roles and row-level security

### 5.1 Actor context

Every request and job runs with exactly one actor:

```ts
type ActorKind = 'anonymous' | 'practitioner' | 'lab_member' | 'staff' | 'api_key' | 'system';

interface ActorContext {
  kind: ActorKind;
  userId: string | null;          // iam.users.id (null for system, anonymous, api_key)
  practitionerId?: string;        // when kind = practitioner
  labOrgId?: string;              // when kind = lab_member or api_key (the tenant in scope for this request)
  staffRoles?: string[];          // when kind = staff, resolved from active grants
  apiKeyId?: string;              // when kind = api_key
  job?: string;                   // when kind = system, e.g. 'pay.prepare_pay_run'
  onBehalfOf?: string;            // break-glass or support impersonation is NOT supported; field reserved
  correlationId: string;
  locale: string;                 // BCP 47
  timeZone: string;               // IANA
}
```

A user may hold more than one actor kind (for example a Panel Lead who is also staff, D-17). Each host yields one actor kind per session, and conflict checks exclude a person from deciding anything about their own work or account. The host decides the actor kind: `app.` → practitioner, `labs.` → lab member, `ops.` → staff. The access-token claims carry only `actor_kind`, `user_id`, `practitioner_id` (if any) and `session_id`; memberships, roles and grants are always read from tables, so revocation is immediate.

### 5.2 Database roles

**Server-only database access** (per `35` R-071, ADR-0016). The Supabase Data API exposes no schema (empty exposed-schema list), so PostgREST serves nothing. Browsers reach Supabase only for (1) Realtime private channels with the user's JWT and the publishable key (§5.3), (2) Storage uploads and downloads through server-issued signed URLs (§4), and (3) Supabase Auth's own sign-in endpoints driven by 10's flows. All reads are Server Components; all writes are Server Actions or Route Handlers (§10). RLS still applies to every server query because `db.withActor` sets role and claims.

Login roles (per `35` R-073):

| Role | Login | Used by | Can do |
|---|---|---|---|
| `app_server` | yes (Hyperdrive, from the Workers) | `pantheons-web` and `pantheons-jobs` | `noinherit`, `nobypassrls`; owns nothing; may only `set local role` to `authenticated`, `anon`, `writer_<schema>`, `app_system`, `app_retention`. Statement timeouts 15 s (requests) / 120 s (jobs). Only `db.withActor` may issue `set local role` (lint) |
| `migrator` | yes | The CI migration step only | Member of the owner roles; password in Doppler `prd`/`preview` |
| `backup_reader` | yes | `backup.yml` (ADR-0028) | `BYPASSRLS`, select-only on all schemas; password only in Doppler `backup` **[verify `BYPASSRLS` on Supabase; fallback: the `postgres` password held in Doppler `backup` only]** |

Roles assumed by `app_server` per transaction:

| Role | Login | Used by | Can do |
|---|---|---|---|
| `anon` | no (set by `app_server`) | Public pages rendered on the server | `SELECT` on published, public rows only (listings, Ledger publications, legal documents, public Record pages) through explicit policies |
| `authenticated` | no (set by `app_server`) | All actor-bound reads; self-service writes | RLS-filtered `SELECT`; `INSERT`/`UPDATE` only where a self-service policy exists (drafts, preferences, profile fields, appeal statements, tickets) |
| `writer_<schema>` (one per module, e.g. `writer_pay`) | no | Command handlers after domain authorisation | `INSERT`/`UPDATE` on its own schema's mutable tables; `INSERT` only on its append-only tables; `EXECUTE` on the shared-kernel functions listed in §2 (platform kernel and Standing kernel commands), which run as `security definer` |
| `app_system` | no | Jobs and webhook processors (actor kind `system`) | Cross-tenant `SELECT` through `to app_system` policies; inherits writer roles only through the module command it calls |
| `app_retention` | no | Retention executor and registered erasers only | `DELETE` on erasable payload tables, append-only retention-deletable tables (§8.1) and expired drafts; writes deletion receipts |

**Supabase admin keys** (per `35` R-072, ADR-0016). The legacy `service_role` JWT is never used by code. Admin rights exist only inside two ports, each with its own Supabase secret key: `AuthAdminPort` (10: `deleteUser`, `mfa.deleteFactor`, `signOut`, SSO provider CRUD; called from after-commit jobs and the Send Email Hook handler; key `SUPABASE_AUTH_ADMIN_KEY`) and `StorageAdminPort` (26: signed upload and download URLs, `HEAD`, hash and scan streaming, quarantine move, delete; called only by the kernel file commands; key `SUPABASE_STORAGE_ADMIN_KEY`). The legacy `service_role` JWT is disabled when per-purpose keys exist **[verify at project creation]**; otherwise one key is loaded by both ports only. Admin keys are never used for PostgREST, RPC, SQL or Realtime. A CI import fence fails if a key name or the admin client constructor appears outside the two adapters, and every call writes `RecordAudit`.

**Break-glass** (per `35` R-074). Application break-glass is 10's `InvokeBreakGlass` only (a time-boxed grant, A-29). Database break-glass (Supabase dashboard as `postgres`) is an incident procedure that records DR `ACCESS/db_break_glass` and opens an S-12 internal incident.

The pooled database connection used by the server (login `app_server`) sets roles per transaction:

```ts
await db.withActor(actor, async (tx) => {
  // set_config('request.jwt.claims', <claims json>, true); set local role authenticated;
  const view = await queries.getStatement(tx, input);          // RLS applies
  await tx.asWriter('pay', async (w) => {                       // set local role writer_pay; reset after
    await commands.publishStatements(w, input);                 // domain authorisation already done
  });
});
```

### 5.3 RLS helper functions

All RLS helpers live in schema `app`, are owned and migrated by 26, `stable`, `security definer`, `set search_path = ''`, read owner tables, and are wrapped in `(select …)` inside policies so Postgres evaluates them once per statement. No module defines helpers in its own schema (per `35` R-086); one test suite covers them all.

| Function | Returns |
|---|---|
| `app.uid()` | `auth.uid()` |
| `app.actor_kind()` | `actor_kind` claim; `anonymous` when the session in the JWT is revoked (per `35` R-075) |
| `app.practitioner_id()` | `practitioner_id` claim (validated against `profile.practitioners.user_id`) |
| `app.has_lab_permission(lab_org_id uuid, permission text, project_id uuid default null)` | Active membership with a role granting the permission; with `project_id`, project-scoped members and guests are covered (replaces `app.lab_project_in_scope`) |
| `app.staff_can(permission text, lab_org_id uuid default null, field_id uuid default null)` | Active, unexpired grant whose client and field scope cover the arguments |
| `app.is_referee_for(field_id uuid)` | Active Referee qualification in the field (or its taxonomy parent) |
| `app.has_active_brief_on(item_id uuid)` | The practitioner holds a brief on the item in an active state, or reviews it as an assigned Referee |
| `app.is_engaged_on(engagement_id uuid)` | The practitioner holds an active placement on the engagement |
| `app.can_read_standard(standard_id uuid)` | Lab permission on the Standard's tenant, or an engaged practitioner on an engagement that pins it |
| `app.is_standards_author_for(standard_id uuid)` | The practitioner is an assigned Standards author for the Standard |
| `app.can_review_submission(submission_id uuid)` | Assigned Referee for the submission (replaces `quality.referee_review_access`) |
| `app.is_assigned_to_case(subject_type text, subject_id uuid)` | Staff member assigned to the case or review (replaces `standing.is_assigned_to_subject`; also used for 17's case-scoped pay reads) |
| `app.is_advocate_for(practitioner_id uuid)` | Staff member is the practitioner's assigned Practitioner Advocate (24) |
| `app.practitioner_id_for_user(user_id uuid)` | The practitioner id of a user, or null |
| `app.is_system()` | Current role is `app_system` |

**Realtime authorisation** (per `35` R-075, ADR-0016). All channels are private. Policies on `realtime.messages` admit topics `user:<app.uid()>`, `practitioner:<app.practitioner_id()>`, `brief:<id>` with `app.has_active_brief_on`, and `lab:<lab_org_id>` with `app.has_lab_permission(lab_org_id, 'projects:read')`. Broadcasts are sent with `realtime.send()` inside the writer transaction, so they are delivered on commit **[verify in the week-1 spike, ADR-0001; fallback: server broadcast with the acting user's JWT, never an admin key]**.

### 5.4 Policy patterns

Every table: `alter table … enable row level security; alter table … force row level security;` plus at least one policy. Policy names: `<table>__<command>__<audience>`.

| Pattern | Use for | Example |
|---|---|---|
| **Owner** | Practitioner-private rows | `using (practitioner_id = (select app.practitioner_id()))` |
| **Tenant** | Client-segregated rows for lab users | `using ((select app.has_lab_permission(lab_org_id, 'projects:read')))` |
| **Tenant content** | Item content and verdict text (recipe protection, L-21 content role) | `using ((select app.has_lab_permission(lab_org_id, 'content:read')))` |
| **Assigned practitioner** | Items and Standards a practitioner works on | `using ((select app.has_active_brief_on(id)))` |
| **Staff scoped** | Ops reads | `using ((select app.staff_can('pay:read')))`; tenant rows: `app.staff_can('content:read', lab_org_id)` |
| **Public** | Published content | `for select to anon, authenticated using (status = 'published')` |
| **Writer** | Command writes | `for insert to writer_pay with check (true)`; mutable tables also `for update to writer_pay using (true)` |
| **System** | Jobs | `for select to app_system using (true)` |
| **Append-only** | Ledgers (§8.2) | No `UPDATE`/`DELETE` policy for any role; only `INSERT` grants; mutation-blocking trigger |

Example:

```sql
alter table pay.statements enable row level security;
alter table pay.statements force row level security;

create policy statements__select__owner on pay.statements
  for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));

create policy statements__select__staff on pay.statements
  for select to authenticated
  using ((select app.staff_can('pay:read')));

create policy statements__insert__writer on pay.statements
  for insert to writer_pay with check (true);

create policy statements__select__system on pay.statements
  for select to app_system using (true);

create trigger statements__append_only
  before update or delete on pay.statements
  for each row execute function platform.forbid_mutation();
```

CI checks (in `33`): every table has RLS enabled and forced; every table has a `select` policy; append-only tables have the trigger and no update/delete policies; every tenant table has a cross-tenant denial test.

### 5.5 Role catalogue

Permissions are `<resource>:<verb>` with verbs `read`, `read_masked`, `reveal_pii`, `write`, `decide`, `approve`, `export`, `configure`. Module docs list the permissions they introduce and map them to roles in their permission matrix.

| Actor kind | Roles (code) | Scope |
|---|---|---|
| Practitioner | capability flags from level: `practitioner`, `referee` (field-scoped), `standards_author`, `panel_lead` | Own rows; assigned items; fields qualified |
| Lab member | `lab_admin`, `lab_project_manager`, `lab_researcher`, `lab_engineer`, `lab_security_reviewer`, `lab_finance`, `lab_signer`, `lab_guest`, `lab_auditor` (v1, D-07) | One tenant; optionally specific projects |
| Staff | `vetting_reviewer`, `verification_officer`, `supply_ops`, `delivery_lead`, `qa_lead`, `finance_preparer`, `finance_approver`, `ts_investigator`, `ts_lead`, `welfare_lead`, `appeals_reviewer`, `appeals_lead`, `data_owner`, `comms_editor`, `legal_approver`, `security_admin`, `support_agent`, `practitioner_advocate`, `content_designer`, `external_auditor` | Client scope (`all` or list of `lab_org_id`), field scope (`all` or list of `field_id`), expiry |
| API key | scopes `items:write`, `deliveries:read`, `quality:read`, `standards:read` (L-17) | One tenant, optional project list |
| System | named job | As needed through module commands |

Separation of duties (Ops §0.5) is enforced in the domain layer: two-person actions record `actor` and `second_approver` on the Decision Record with a check that they differ and that neither is in the case's conflict exclusions.

---

## 6. Naming

| Thing | Convention | Example |
|---|---|---|
| Schema | Module schema name (one per module) | `iam`, `profile`, `vetting`, `labs`, `staffing`, `work`, `quality`, `pay`, `standing`, `record`, `ledger`, `delivery`, `comms`, `content`, `support`, `ops`, `platform`; helper functions in `app` |
| Table | `snake_case`, plural noun, **unique across all schemas** | `work.briefs`, `pay.pay_lines`, `standing.decision_records` |
| Reporting view | `rv_<name>`, created `with (security_invoker = true, security_barrier = true)`; catalogue in `34` §6.3 (per `35` R-007, R-008) | `quality.rv_project_agreement`, `comms.rv_rights_notice_delivery` |
| Access view (masking or narrowing) | `<name>_v`, created `with (security_invoker = true, security_barrier = true)`, so RLS applies to the caller and predicates cannot leak through functions (per `35` R-007) | `vetting.my_decisions_v`, `profile.identities_masked_v`, `platform.audit_log_tenant_v` |
| Lab-scoped definer view (the only exception to `security_invoker = true`, integration round 2) | `<name>_v`, created `with (security_invoker = false, security_barrier = true)`, allowed only for a lab-facing read model over tables labs have no policy on (C20, D-07). Conditions, all required: (1) an explicit lab-scoping predicate inside the view, `lab_org_id` from the row plus `(select app.has_lab_permission(lab_org_id, '<permission>'))`; (2) owned by a dedicated non-login role `<schema>_lab_reader` that has `select` on exactly the base tables the view reads and a `<table>__select__lab_reader` policy on each (it owns nothing else, so forced RLS still applies to every other path); (3) `select` granted to `authenticated` only; (4) listed in the CI allowlist `views.definer_allowlist`, which fails any other `security_invoker = false` view; (5) a pgTAP test proving that a member of another tenant and a member of the same tenant without the permission read zero rows, plus the read-model contract test that no `practitioner_id`, per-person time or `pii:direct` column is exposed | `work.lab_submission_v` |
| Column | `snake_case`; PK `id`; FK `<entity>_id`; tenant `lab_org_id`; instants `<verb>_at`; civil dates `<noun>_on`; booleans `is_…`/`has_…`; money `<name>_minor` + `currency`; durations `<name>_seconds`; counts `<name>_count`; ratios `<name>_bps` (basis points); hashes `<name>_sha256` (lowercase hex `char(64)`); human ref `ref` | `submitted_at`, `effective_on`, `amount_minor`, `logged_seconds`, `sample_rate_bps` |
| Audit columns (mutable tables) | `created_at`, `created_by`, `updated_at`, `updated_by`, `lock_version int` (optimistic concurrency) | – |
| Audit columns (append-only tables) | `recorded_at`, `recorded_by` | – |
| Document versions | `version_no int` + `status`, never `lock_version` | `standard_versions.version_no` |
| Enum-like columns | `text` + `check (col in (…))`, values `snake_case`; no Postgres enum types | `status text check (status in ('draft','sent','signed'))` |
| Constraints and indexes | `pk_<table>`, `fk_<table>__<column>`, `uq_<table>__<cols>`, `ck_<table>__<rule>`, `ix_<table>__<cols>` | `uq_briefs__ref` |
| Triggers and functions | `<table>__<purpose>`; functions `<schema>.<verb>_<noun>` | `pay_lines__append_only` |
| Domain events | `<schema>.<aggregate_snake>.<past_tense_verb>` | `pay.statement.published`, `staffing.placement.ending_notice_issued` |
| Commands | `PascalCase` verb-first, qualified by module in docs; TS `camelCase` function | `pay.ApprovePayRun` / `approvePayRun` |
| Queries | `GetX`, `ListX`, `CountX`, `SearchX` | `quality.GetReviewDetail` |
| Jobs | `<schema>.<verb_noun_snake>` | `pay.prepare_pay_run` |
| Permissions | `<resource>:<verb>` | `pay_runs:approve` |
| Feature flags | `<schema>.<feature_snake>` | `labs.workflow_designer` |
| Config / commitment parameters | `<owner>.<name_snake>`; commitment parameters prefixed by C-ID | `C4.appeal_sla_business_days`, `work.idle_hold_minutes` |
| Analytics events | `<surface>.<page_or_component>.<past_tense_verb>` with `page_id` property; surfaces `marketing`, `app`, `workspace`, `labs`, `ops`, `system` (per `35` R-019; taxonomy in `34` §7.3; refusal list in `34` §7.4) | `app.statement.downloaded`, `marketing.faq_search.performed` |
| Page routes | Exactly as the blueprint sitemap; kebab-case; params `:camelCase` in docs, `[camelCase]` folders in Next.js | `/standing/reviews/[id]/appeal` |
| Lab API routes | `/api/v1/<plural-kebab-resource>[/<typed-id>[/<sub-resource>]]`; JSON fields `snake_case` | `/api/v1/delivery-batches/bat_…/files` |
| Storage buckets | Owner-qualified kebab-case plural; the canonical catalogue (owner, path scope, retention category, backup) is `35` R-093 / ADR-0007 and `34` §2.4 | `cv-documents`, `screening`, `evidence`, `item-content`, `deliveries`, `statements`, `tax-forms`, `record-documents`, `data-exports`, `ledger-exports`, `audit-exports`, `certificates`, `diligence`, `support-attachments`, `public-assets` (R2) |
| Environment variables | `SCREAMING_SNAKE`; `NEXT_PUBLIC_` only for non-secrets | `RESEND_API_KEY` |
| Migrations | `YYYYMMDDHHMMSS_<schema>_<description>.sql` | `20261012093000_pay_create_pay_lines.sql` |

---

## 7. Data types

### 7.1 Money

| Rule | Detail |
|---|---|
| Storage | Integer minor units in `bigint` (`<name>_minor`) plus ISO 4217 `currency char(3)` with `check (currency ~ '^[A-Z]{3}$')`. Never `float`/`real`/`double`; never `numeric` for money |
| Rates | `rate_minor bigint` (minor units per unit) + `rate_unit text check (rate_unit in ('hour','brief','item','review','module'))` + `currency` |
| Time × rate | `amount_minor = (rate_minor × seconds + 1800) / 3600` (integer arithmetic, round half up, non-negative inputs); computed per line, never on aggregates. Totals are sums of rounded lines |
| Caps | Overrun caps stored in seconds (`cap_seconds`); a line records `logged_seconds`, `paid_seconds` and the cap applied |
| Percentages | Basis points `int` (`share_bps`); premiums as bps of the base line |
| FX | `numeric(20,10)` rate with source and `fetched_at`, stored on the pay run; conversion only when a run is locked |
| TypeScript | `type Money = { amountMinor: bigint; currency: CurrencyCode }`; arithmetic only through a `money` helper module; formatting through `Intl.NumberFormat` with the currency's minor digits from `platform.currencies` |
| API/JSON | `{"amount_minor": "12345", "currency": "USD"}` (amount as a decimal string) |
| Signs | Amounts are non-negative; direction is the line type. A negative effect is a separate line type (`adjustment_debit`) that requires a fraud-finding DR (C5) |

### 7.2 Time

| Rule | Detail |
|---|---|
| Instants | `timestamptz`, stored UTC; database session time zone `UTC`; `now()` inside transactions (one consistent instant per command) |
| Civil dates | `date` with `_on` suffix; each such column documents the time zone that defines its day boundaries (for example `ending_notices.end_on` is interpreted in the engagement's `time_zone`) |
| Cutoffs | Stored as instants (`cutoff_at`), displayed in the viewer's zone and the reference zone ("Fri 17:00 UTC") |
| Durations | Integer seconds (`*_seconds`); estimates as ranges (`estimate_min_seconds`, `estimate_max_seconds`), never a single number (P5) |
| Business days | Computed from `platform.business_calendars` for the jurisdiction named by the SLA definition (default: the contracting entity's) |
| Time zones | IANA names on users (`iam.users.time_zone`), engagements and calendars |
| Display | Absolute dates written out ("Wednesday 16 October 2026"); time zone shown where a cutoff matters; promises show dates, never countdowns (P5) |
| TypeScript | Business logic on instants as ISO strings or a date library's zoned types; no implicit local time |

### 7.3 Other types

| Kind | Rule |
|---|---|
| Text | `text` with `check (char_length(col) <= N)` where the UI has a limit (e.g. appeal response 5,000) |
| JSON | `jsonb` only for genuinely variable structures (verdict answers, Standard clause bodies, scoping answers, event payloads). Each has a named, versioned zod schema; a `<name>_schema_version int` column sits beside it |
| Booleans | `not null default false` |
| Hashes | SHA-256, lowercase hex |
| Files | Never in the database; `platform.files` row + storage object |
| Free text that may contain personal data in append-only records | Stored in an erasable companion table and referenced by hash (§8.4) |

---

## 8. Mutability

### 8.1 Classes of table

| Class | Examples | Allowed writes |
|---|---|---|
| **Mutable aggregate** | `profile.practitioners`, `labs.projects`, `work.briefs`, `quality.reviews`, `support.tickets` | Insert; update through commands with `lock_version` check and allowed state transitions; no delete (use `status` / `archived_at`) |
| **Append-only ledger** | `pay.pay_lines`, `pay.pay_line_events`, `pay.statements`, `standing.decision_records`, `standing.evidence_items`, `standing.standing_events`, `record.level_assignments`, `work.work_log_events`, `work.submissions`, `quality.issue_messages`, `platform.audit_log`, `platform.outbox_events`, `ledger.metric_values` (frozen) | Insert only. Corrections are new rows referencing the corrected row (`corrects_id` / `reverses_dr_id`) |
| **Append-only, retention-deletable** (per `35` R-126, ADR-0023) | `pay.tax_documents`, `ops.protected_consents`, `ops.exposure_session_entries`, `platform.webhook_inbox` | Insert only; never updated or edited. At the end of the retention period `app_retention` deletes whole rows and writes a deletion receipt. Used where an append-only record must itself hold direct or sensitive data |
| **Versioned document** | `labs.standard_versions`, `labs.sow_versions`, `comms.template_versions`, `pay.rate_method_versions`, `ledger.metric_definition_versions`, `content.legal_document_versions`, `quality.gold_set_versions`, `content.document_versions` | Mutable while `draft`; immutable from the first non-draft status (enforced by trigger on status); a new version is a new row |
| **Projection** | `standing.standing_statuses`, review-record summaries, queue counts | Rebuilt from sources by jobs or subscribers; may be truncated and rebuilt |
| **Ephemeral** | `work.brief_drafts`, `platform.idempotency_keys`, expired share links | Hard delete by retention job |

### 8.2 Append-only enforcement

1. Writer roles have `INSERT` only on append-only tables (no `UPDATE`, `DELETE`, `TRUNCATE`).
2. No `UPDATE`/`DELETE` RLS policy exists for any role (the retention-deletable class adds only an `app_retention` whole-row delete, §8.1).
3. Trigger `platform.forbid_mutation()` on `BEFORE UPDATE OR DELETE` raises `APPEND_ONLY_VIOLATION` (for the retention-deletable class: `BEFORE UPDATE`, and `DELETE` unless the role is `app_retention`). Every append-only table also has a statement-level `BEFORE TRUNCATE` trigger that raises the same error; CI fails on a migration that sets `session_replication_role` (per `35` R-115).
4. Hash-chained ledgers (`standing.decision_records`; `pay.journal_entries` in v1) store `prev_sha256` and `row_sha256` computed in a `security definer` insert function that serialises per chain day with a `pg_advisory_xact_lock`; `standing.SealChainDay` takes the same lock before reading the last row. From v1 one daily root over both chains is anchored (`anchor_root_sha256` on `standing.decision_chain_days`, `hash_version` 2) (per `35` R-115).
5. A test per table attempts update, delete and truncate as every role and expects failure.

### 8.3 Soft vs hard delete

| Situation | Rule |
|---|---|
| Business records | Never hard-deleted by application code. Lifecycle by `status`; hide with `archived_at` |
| User-removable content (draft standards, unsent tickets, CMS drafts) | Soft delete `deleted_at`, restorable for 30 days, then hard-deleted by the retention job |
| Data past its retention period (D-08) | Hard delete or redaction by `app_retention`, recorded in `platform.deletion_receipts` (what, when, policy, row counts), which is append-only |
| Tenant content after SOW retention (C16, L-20) | Content objects deleted; metadata retained with "content deleted on …" state; deletion certificate issued to the lab |
| Account deletion (E-51) | PII tables erased; practitioner rows keep the pseudonymous ID so ledgers stay consistent; pay and tax records kept for the legal period |

### 8.4 Erasure inside append-only data

Append-only rows must not contain direct identifiers. When a ledger row needs free text that may contain personal data (DR reasoning, practitioner-visible snapshots, appeal statements, typed signature names, declaration details), the row stores `<name>_sha256` and the text lives in a companion table (`standing.decision_record_texts`, `labs.sow_signature_texts`, `staffing.document_signature_texts`, `profile.work_authorisation_texts`) keyed by the hash (per `35` R-126). Only `app_retention` may delete companion rows. The hash chain covers the hash, so erasure leaves the chain verifiable.

### 8.5 Concurrency and state transitions

- Mutable aggregates carry `lock_version`; updates use `where id = $1 and lock_version = $2` and increment it; a miss returns `CONFLICT`.
- State transitions use `where id = $1 and status = $expected`; the allowed transition table lives in `domain/` and is mirrored in the module doc's state diagram.
- Commands that are retried by clients carry an `idempotency_key`; the result is stored in `platform.idempotency_keys` for 24 h.

---

## 9. Events and the transactional outbox

### 9.1 Envelope

Every domain event is one row in `platform.outbox_events`, written in the same transaction as the state change.

```json
{
  "id": "0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e55",
  "type": "pay.statement.published",
  "version": 1,
  "occurred_at": "2026-10-16T09:12:03.120Z",
  "producer": { "module": "pay", "release": "3f2c1ab" },
  "aggregate": { "type": "statement", "id": "stm_01J9…", "seq": 3 },
  "actor": { "kind": "staff", "id": "usr_01J8…", "role": "finance_approver" },
  "tenant_id": null,
  "subject_practitioner_id": "prc_01J7…",
  "decision_record_id": "dcr_01J9…",
  "correlation_id": "c0a8…",
  "causation_id": "0192f1c4-…",
  "pii": "pseudonymous",
  "payload": { "statement_id": "stm_01J9…", "cycle_id": "cyc_01J9…", "net": { "amount_minor": "124000", "currency": "USD" } }
}
```

| Field | Rule |
|---|---|
| `id` | UUIDv7; also the idempotency key for consumers |
| `type`, `version` | Name per §6; `version` increments only on breaking payload changes; producers dual-publish old and new versions for one release |
| `aggregate.seq` | Monotonic per aggregate; consumers may rely on per-aggregate order only |
| `actor` | From the command's actor context; `kind = system` carries `job` |
| `tenant_id` | `lab_org_id` for tenant events; `null` otherwise |
| `subject_practitioner_id` | Set whenever a practitioner is affected (drives Standing history, notifications, data export) |
| `decision_record_id` | Set when the change was consequential |
| `pii` | `none`, `pseudonymous` or `personal`; payloads must be `none` or `pseudonymous` (IDs and facts only). Consumers re-query for details |
| `payload` | Minimal facts needed to route and act; money per §7.1; no secrets, no free text |

TypeScript:

```ts
interface DomainEvent<TType extends string, TPayload> {
  id: string; type: TType; version: number; occurred_at: string;
  producer: { module: string; release: string };
  aggregate: { type: string; id: string; seq: number };
  actor: { kind: ActorKind; id: string | null; role?: string; job?: string };
  tenant_id: string | null; subject_practitioner_id: string | null;
  decision_record_id: string | null; correlation_id: string; causation_id: string | null;
  pii: 'none' | 'pseudonymous'; payload: TPayload;
}
```

### 9.2 Delivery

1. The relay job reads committed outbox rows in `(recorded_at, id)` order, at least once.
2. Each subscriber handles an event in its own transaction and inserts `(consumer, event_id)` into `platform.consumer_receipts` in that same transaction; a duplicate insert means "already processed".
3. Failures retry with exponential backoff; after N attempts the receipt is marked `dead` and an ops alert fires. Dead events are replayable from A-29 tooling.
4. External webhooks (22) are just another subscriber.
5. Events are never deleted before 400 days (Ledger audit window); older rows may be archived to storage as JSON lines.

### 9.3 Event catalogue

Each module doc lists its events (published and consumed) with payload fields. `31_audit_ledger_events_jobs.md` §3 is the canonical event registry (type, version, producer, ordering key, payload fields); in code it is the union of each module's `events.ts` and is regenerated by `pnpm events:catalogue`. The consumer's §5.4 (in code its `subscribers.ts`) is normative; a producer's "Consumers" column is informational and regenerated from the subscriber registries (per `35` R-031, R-032, ADR-0022).

---

## 10. API style

| Mechanism | Use for | Rules |
|---|---|---|
| **React Server Components** | All page reads | Call module queries inside `db.withActor`; render facts server-side (P7); never fetch the app's own API from the server. Browsers never query the database: the Data API exposes no schema (§5.2, per `35` R-071) |
| **Server Actions** | In-app mutations from forms (practitioner app, workspace except autosave, lab portal, ops console) | One action per command; `<form action>` so forms work without JS; validate with the command's zod schema; return a typed `Result`; revalidate affected paths |
| **Route Handlers** | Lab public API (`/api/v1/*`, v1), inbound provider webhooks (`/api/webhooks/<provider>`), job callbacks (`/api/jobs/<job>`), workspace autosave (`PATCH /api/work/briefs/<id>/draft`, per W §0.5), file downloads (signed URL redirects), exports, health check | Authenticate per mechanism (session, API key, provider signature, job token); same command layer underneath; responses follow §11 |
| **Postgres functions (RPC)** | RLS helpers, hash-chain append, set-based metric computation, retention redaction | Not a general API; called only from server code inside `db.withActor`, never from the browser (no schema is exposed to PostgREST) |
| **Supabase Realtime** | Push of notifications, autosave conflicts, queue counts | Private channels only (§5.3), subscribed with the publishable key and the user's JWT; broadcasts via `realtime.send()` on commit. Signals only; the page re-reads the truth through a query |
| **Supabase Storage** | Uploads and downloads | Browsers use only server-issued signed URLs (§4); sensitive objects stream through `platform.StreamDecryptedFile` |
| **No GraphQL, no tRPC** | – | The module function surface is the internal API |

Command definition (illustrative):

```ts
export const approvePayRun = defineCommand({
  name: 'pay.ApprovePayRun',
  input: z.object({ payRunId: typedId('run'), idempotencyKey: z.string().uuid() }),
  consequential: true,                         // forces a Decision Record
  commitments: ['C5'],
  authorize: (actor) => hasStaffRole(actor, 'finance_approver'),
  handler: async (ctx, input) => {
    // load, check invariants (preparer ≠ approver, exceptions resolved, holds inside SLA)
    // write state with ctx.asWriter('pay', …)
    // ctx.recordDecision({ action: 'PAY-RUN/approve', reasonCode, reasoning, evidence, reviewRoute })
    // ctx.emit({ type: 'pay.pay_run.approved', … })
    return ok({ payRunId: input.payRunId });
  },
});
```

Further rules:
- **Validation:** zod at every boundary; database constraints as the last line.
- **Pagination:** cursor = typed ID of the last row plus the sort key; default 50, maximum 200.
- **Lab API format:** JSON, `snake_case`, typed IDs, RFC 9457 problem details for errors, `Idempotency-Key` header on POST, API version in the path.
- **No external calls inside a transaction.** Calls to providers happen in jobs triggered by outbox events, or before the transaction with their result passed in.

---

## 11. Error model

```ts
type Result<T> = { ok: true; value: T } | { ok: false; error: AppError };

interface AppError {
  code: string;            // '<MODULE>.<REASON>' e.g. 'PAY.HOLD_REQUIRES_CASE'
  category: 'validation' | 'unauthenticated' | 'forbidden' | 'not_found' | 'conflict'
          | 'precondition' | 'rate_limited' | 'dependency' | 'internal';
  messageKey: string;      // i18n key for the user-facing text
  details?: Record<string, unknown>;   // field errors, current state; never PII
  refCode: string;         // 'ERR-7F3KQA' (six Crockford chars, 26), logged with correlation_id
}
```

| Category | HTTP | Meaning | UI treatment |
|---|---|---|---|
| `validation` | 422 | Input fails schema or a field rule | Inline field errors + summary at top |
| `unauthenticated` | 401 | No or expired session | S-05 / S-10 re-auth, work preserved |
| `forbidden` | 403 | Authenticated but not allowed | "You don't have access" with route to request it; for cross-tenant objects return **404** instead, to avoid revealing existence |
| `not_found` | 404 | Object absent or not visible | S-06 pattern |
| `conflict` | 409 | Stale `lock_version` or invalid state transition | Show the newer state; never a silent overwrite (W §0.5) |
| `precondition` | 412 | A commitment guard or business rule blocked the action (e.g. `STAFFING.WIND_DOWN_UNAVAILABLE`, `STANDING.RESTRICTION_REQUIRES_EVIDENCE`, `PAY.NEGATIVE_ADJUSTMENT_REQUIRES_FRAUD_FINDING`) | Checklist of what is missing (Ops §0.7); counted as a "control-bypass attempt" metric (Ops §0.10) |
| `rate_limited` | 429 | Too many attempts | Show the actual time to retry, not a countdown (S-01) |
| `dependency` | 503 | Provider or job runner unavailable | Honest state with as-of time; retry scheduled |
| `internal` | 500 | Bug | S-07 with `refCode`; error monitoring alert |

Error codes are listed per module in its Commands table. Every user-facing error message states cause + fix + two exits (S §0.2, E-01–E-28 §0.4) and the reference code.

---

## 12. Decision Records, SLA clocks and parameters

### 12.1 Decision Records

A command is **consequential** (Ops §0.2) if it changes a practitioner's access, money, level, record, terms or notice, or changes a Standard, rate, Ledger figure or staff permission. A consequential command must call `ctx.recordDecision(...)` with:

| Field | Required | Notes |
|---|---|---|
| `action` | yes | `<REASON-FAMILY>/<action>` e.g. `RESTRICT/impose`, `ENG-END/notice` |
| `reason_code` | yes | From `standing.reason_codes` current version; banned stand-alone codes rejected |
| `reasoning` | yes | ≥ 1 sentence; stored as erasable text by hash (§8.4) |
| `evidence_ids` | for C4/C10 actions | ≥ 1 or a recorded redaction reason |
| `second_approver_id` | for two-person actions | Different from actor; conflict-checked |
| `commitments` | yes | C-IDs; auto-suggested by action, may only be added to |
| `practitioner_snapshot` | when the practitioner is notified | Exact rendered text + template version |
| `review_route` | for C4/C10 actions | Route type + SLA clock ID |
| `reverses_dr_id` | for corrections | Never edit; reverse and supersede |

The DR is written in the same transaction as the state change; its ID is included in the outbox event and in the practitioner-facing notice.

Peer judgments are not DRs by themselves. Example (per `35` R-027): an individual Referee review is not a consequential command; it has full evidence in 16, is challengeable (C10) and, with `pay.submitted_time_payable_policy = on_submission`, changes no pay. In 16 the DRs are `not_accepted` outcomes, challenge decisions, Referee status changes, gold publish and retire, pilot decisions, method changes and authenticity findings.

Reason-code families (the `<REASON-FAMILY>` part of `action`) are data in `standing.reason_code_families`, not a check constraint, so a module adds a family by seed row (per `35` R-112).

### 12.2 SLA clocks

The canonical clock catalogue is `31` §9.7 (per `35` R-136); 26's seed migration installs every definition, and `StartClock` fails closed on an unknown code. It holds the promise clocks of Ops §0.4 (`SLA-APP-DECIDE`, `SLA-CRED-VERIFY`, `SLA-QUAL-RESULT`, `SLA-CHALLENGE`, `SLA-APPEAL`, `SLA-NOTICE`, `SLA-RULE-GRACE`, `SLA-PAY-RUN`, `SLA-HOLD-REVIEW`, `SLA-RELEASE`, `SLA-DISPUTE`, `SLA-WELFARE`, `SLA-SUPPORT-HUMAN`) plus the operational and module clocks added by R-136 (for example `SLA-IDV-REVIEW`, `SLA-PROBLEM-ACK`, `SLA-LOCK-NOTIFY`, `SLA-PRIVACY-RESPONSE`, `SLA-BREACH-AUTHORITY`, `SLA-BREACH-NOTICE`). Operational clocks carry no C-ID; C-linked clocks need A-27 sign-off before they become `active`. Clocks are started, paused, resumed, extended and stopped only through the kernel clock commands (`StartClock`, `PauseClock`, `ResumeClock`, `ExtendClock`, `StopClock`), from the owning module's command. Pauses and extensions are allowed only for reasons listed in the clock definition and each is a DR (an appeal extension also needs the practitioner's agreement DR, R-113). Breaches cannot be silenced, only explained.

### 12.3 Parameters ("N values")

Every number the blueprint leaves as N (notice days, SLA days, grace periods, caps, thresholds, suppression n) is a **versioned parameter**, never a literal in code:
- commitment parameters (C1–C22) live in `ops.commitment_parameters` (module 25) and change only with commitment-owner sign-off (A-27);
- operational parameters live in `platform.config_parameters`;
- code reads them through `getParameter('C4.appeal_sla_business_days', at)` with the effective-at time, so historical decisions are re-explainable;
- UI copy that states a parameter renders it from the same source.

---

## 13. i18n and copy

| Rule | Detail |
|---|---|
| Locales | `en` only at v1 (M §0.4). All UI strings still go through message catalogues; no hard-coded strings in components |
| Format | ICU MessageFormat; keys `<pageId>.<section>.<name>` for page copy (`E-41.header.title`) and `component.<name>.<key>` for shared components |
| Glossary lock | Lexicon terms (Practitioner, Brief, Engagement, Panel, Referee, Standard, Good Standing, Practice Record, Open Ledger, Work log, Pay sheet, Whole-Time Pay, Rate Lock, Rule Lock, Wind-Down Pay, Protected Assignment) are constants, never translated as free words |
| Banned words | Playbook §5.2 and blueprint lint lists (`04` §6.4, A-30) enforced in CI on catalogues, templates and CMS content |
| Commitment-gated copy | Any string that states a commitment is a `copy_gate` with `live` and `prelive` variants, switched by the Commitment Register (A-27, module 25). Reviewers can see the gate in the string's metadata |
| Numbers in copy | Never hand-typed. Figures render through the Ledger figure component (value, unit, definition, as-of, n) from module 20; personal figures from their owning query |
| Content tables | `locale text not null default 'en'` (BCP 47) on CMS, templates and legal documents |
| Formatting | `Intl` for numbers, currencies and dates in the viewer's locale; ISO date in email facts boxes (S-24) |
| Translation workflow | Human-reviewed translations for C2/C4/C5 templates before any locale launches (D-58) |

---

## 14. Security and logging hygiene

| Rule | Detail |
|---|---|
| Secrets | Environment variables or the host's secret store; never in the repo, logs, events or client bundles |
| PII classification | Every column in a table holding personal data carries a comment tag: `pii:direct`, `pii:sensitive` (identity-verification results, tax IDs, biometrics, welfare), `pii:indirect`, `tenant:confidential`, `internal`, `public`. CI fails on an untagged column in a tagged table. `platform.files.classification` uses the 1:1 underscore form (`pii_direct`, `pii_sensitive`, `pii_indirect`, `tenant_confidential`, `internal`, `public`) (per `35` R-023) |
| Sensitive values | `pii:sensitive` columns and third-party credentials are encrypted in the Worker with WebCrypto (per `35` R-077, ADR-0017; no cloud KMS at MVP): a fresh AES-256-GCM DEK per value, wrapped with AES-KW under a KEK held in Doppler and bound to the Workers as a secret. KEK families `KEK_PII_V<n>` (`pii:sensitive` columns) and `KEK_SECRETS_V<n>` (delivery destinations, webhook secrets, share-link tokens). Envelope (`bytea`): format byte, KEK id (e.g. `kek_pii_v1`), wrapped DEK, IV, ciphertext and tag; AAD = `<schema>.<table>.<column>:<row id>`. Every encrypted column is registered in `encryptedFields.ts` (26); CI fails on an unregistered `*_ciphertext` column. Rotation: a new KEK version, job `platform.rewrap_ciphertexts`, old KEK destroyed after 30 days with DR `ACCESS/key_destroyed`; each KEK version is escrowed to the offline backup `age` identity. Objects in `pii_sensitive` buckets are `age`-encrypted before upload (R-078). Payout and bank details are never stored, only provider tokens |
| Staff PII access | Masked by default; `RevealPii` requires a purpose and writes an audit event; client-relevant reveals are mirrored to the lab audit log (L-19) |
| Logs | Structured JSON; typed IDs and pseudonyms only, never names, emails or free text; `correlation_id` on every line; error monitoring scrubs request bodies |
| Analytics | First-party, consent-gated; no session replay; no keystroke or pointer telemetry anywhere (C9) |
| Uploads | Size and type limits per use; structural scan status (`clean`, `blocked`) in `platform.files`; signature antivirus added by ADR when the first lab requires it or S-21 accepts attachments (per `35` R-023). Copy never says "antivirus". Served only via short-lived signed URLs or the decrypting route (§4) |
| Webhooks in | Signature verified before parsing; body stored in `platform.webhook_inbox` (append-only, retention-deletable, §8.1); for providers marked `pii:sensitive` (Didit) only the allowlisted envelope is stored (R-092); replay-safe |

---

## 15. Diagrams

- Mermaid only, in fenced ` ```mermaid ` blocks; GitHub must render them.
- Use `flowchart` (C4-style with `subgraph`), `sequenceDiagram`, `stateDiagram-v2`, `erDiagram`, `classDiagram`.
- One concern per diagram; split above roughly 30 nodes or 25 relationships.
- Node IDs ASCII without spaces; put labels with spaces or punctuation in double quotes; avoid `&`, `;`, `#` and unquoted parentheses in labels.
- `erDiagram` attributes: `type name PK|FK|UK "comment"`; comments without parentheses or semicolons; use the same column names as the column table.
- `stateDiagram-v2` state names equal the `status` values in the schema; transitions labelled `command [guard] / effect`.
- `sequenceDiagram` participants are modules (`WRK`, `QUA`, …), surfaces, providers and the outbox; show the transaction boundary with `rect` or a note.

---

## 16. Module document template

Every module document `NN_<name>.md` uses exactly these sections, in this order, with these headings. Sections that genuinely do not apply say "None" with one sentence of why. Replace angle-bracket placeholders. Tables keep the listed columns (more columns are allowed at the end).

````markdown
# NN · <Module name>

*Module <NN> · Code <CODE> · Schema `<schema>` · Owner: <function> · Status: <draft | baseline v1> · Date: <D Month YYYY>*

| | |
|---|---|
| Depends on (upstream) | <modules, with relationship type from 03 §2.1> |
| Depended on by (downstream) | <modules> |
| Commitments enforced | <C-IDs with the control in one phrase each> |
| Blueprint pages | Primary: <IDs> · Contributes: <IDs> |
| Decisions referenced | <D-IDs> |

## 1. Purpose

<What this module is responsible for, in 3–6 sentences; what it explicitly does not own and which module does.>

### 1.1 Responsibilities
- <bullet list>

### 1.2 Out of scope
- <bullet list with the owning module>

### 1.3 Commitments enforced

| Commitment | Hard control in this module | Test name | Ledger metric |
|---|---|---|---|

## 2. Entities

### 2.1 Entity-relationship diagram

```mermaid
erDiagram
  ENTITY_A ||--o{ ENTITY_B : "relationship"
  ENTITY_A {
    uuid id PK
    uuid lab_org_id FK "tenant"
    text status "see state machine"
  }
```

### 2.2 Tables

One subsection per table: `#### <schema>.<table>` followed by a one-line description, its class (mutable aggregate, append-only ledger, versioned document, projection, ephemeral), tenant scope (tenant, practitioner-private, staff-only, public), retention category, and the column table:

| Column | Type | Null | Constraint | Notes |
|---|---|---|---|---|
| id | uuid | no | PK, default app.uuid_v7() | typed prefix `<pfx>` |

Then: indexes (name and columns), triggers, and PII tags for columns that hold personal data.

## 3. State machines

One subsection per stateful entity.

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> sent : SendX [guard] / effect
```

| From | To | Command or event | Guard | Side effects (writes, events, DR, SLA clock, notifications) |
|---|---|---|---|---|

## 4. Key workflows

One subsection per workflow, each with a diagram (`sequenceDiagram` or `flowchart`) and numbered steps that name commands, events, transaction boundaries and failure handling.

```mermaid
sequenceDiagram
  participant U as Practitioner
  participant M as <MODULE>
  participant OB as Outbox
  U->>M: Command
  M->>OB: event in same transaction
```

## 5. Commands, queries, events

### 5.1 Commands

| Command | Actor(s) | Input (key fields) | Preconditions and guards | Effects (state, events, DR, clocks) | Errors | Idempotency | Pages |
|---|---|---|---|---|---|---|---|

### 5.2 Queries

| Query | Caller(s) | Returns | Visibility rule | Pages |
|---|---|---|---|---|

### 5.3 Events published

| Event | Version | Emitted when | Payload (key fields) | Consumers |
|---|---|---|---|---|

### 5.4 Events consumed

| Event | Producer | Handler | Effect | Failure handling |
|---|---|---|---|---|

## 6. Permissions and RLS policies

### 6.1 Role × action matrix

Rows are commands and queries; columns are the roles from `00_conventions.md` §5.5 that matter to this module, plus `system`. Cells: `✓` allowed, `own` own rows only, `scoped` within grant scope, `2p` requires a second approver, `–` not allowed.

| Action | <role> | <role> | … | system |
|---|---|---|---|---|

### 6.2 RLS policies

| Table | Policy name | Command | To role | Using / with check |
|---|---|---|---|---|

## 7. Background jobs and schedules

| Job | Trigger (cron in UTC, or event) | Idempotency key | What it does | Failure handling and alerts |
|---|---|---|---|---|

## 8. Integrations

| External system or module | Direction | Port (interface) | Data exchanged | Failure mode and fallback | Free-tier limit / upgrade trigger (ref `02`) |
|---|---|---|---|---|---|

## 9. Page mapping

| Page ID | Page | Priority | This module's role (primary or contributes) | Queries used | Commands issued |
|---|---|---|---|---|---|

## 10. Invariants and edge cases

### 10.1 Invariants

| ID | Invariant | Enforced by (domain, DB, job) | Test name |
|---|---|---|---|

### 10.2 Edge cases

| Case | Expected behaviour | Source (page or decision) |
|---|---|---|

## 11. Open questions

| # | Question | Refs (D-xx, page, C-xx) | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
````

### 16.1 Definition of done for a module document

- [ ] Every entity named in `03_domain_model.md` §3 for this module appears in §2 with full columns, or is explicitly deferred with a version (v1/v2).
- [ ] Every primary page in `03` §4 appears in §9 with at least one query.
- [ ] Every stateful entity has a state diagram whose states equal the `status` check values.
- [ ] Every consequential command says "DR" in its effects and lists its reason-code family.
- [ ] Every commitment in the header has a hard control and a named test.
- [ ] Every N value is a named parameter (§12.3), never a literal.
- [ ] Every table has RLS policies listed; every append-only table is marked and has its trigger.
- [ ] Every event published has at least one consumer or is marked "audit/analytics only".
- [ ] Money, time, IDs and names follow §§3, 6 and 7.
- [ ] Open questions cite D-xx where the decision register covers them.
