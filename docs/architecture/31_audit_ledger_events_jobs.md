# 31 · Audit, ledgers, events and jobs

*Cross-cutting document 31 · Owner: founder (architecture) · Status: baseline v1, integration round 1 applied (`35_integration_resolutions.md`) · Date: 8 October 2026 · Inputs: `00`, `01`, `02`, `03`, module documents `10`–`26`, ADR-0020 (supersedes ADR-0003), ADR-0022, ADR-0023, `_integration_notes.md`*

| | |
|---|---|
| What this document owns | The merged, system-wide **event catalogue** and consumer matrix (`00` §9.3); the **outbox → relay → queue → consumer-receipt** design end to end, including the changes 26 Platform makes to ADR-0003; the **Decision Record chain** construction, sealing, anchoring and the normative **verifier specification** that `18_standing_appeals.md` §2.2 and §4.7 delegate here; the **audit log scope**; the **append-only enforcement** mechanisms used by every module; the merged **jobs and schedules catalogue** and the **SLA clock catalogue**; **failure handling** (retries, dead letters, replay, poison messages) |
| What it does not own | Table definitions (they stay in the owning module: `platform.*` in 26, `standing.*` in 18, `pay.*` in 17); vendor choices and limits (`02`); runbooks, alert routing tooling and backups (`33`); retention periods per category (`34`, D-08) |
| Precedence | `CLAUDE.md` → `00` → `03` → module documents → this document. Where this document proposes a change to a module or to ADR-0003 it says so explicitly ("**Proposed**") and lists it in §11; it never silently overrides a module. Since `35` (ADR-0022) §3 of this document is the **canonical event registry** (type, version, producer, ordering key, payload fields; R-031), and every §11 conflict is resolved there |
| Commitments touched | C1 (time paid on returned or voided work, enforced by consumers), C2, C3, C4, C5 (pay-run heartbeat, hold and release clocks), C6 (tamper-evident DR chain, clock history, frozen Ledger snapshots), C9 (no worker telemetry in events, audit or analytics), C10, C14, C15 (deletion receipts, erasure consumers), C16 (tenant-visible audit), C18 |
| Blueprint pages | A-01 (dead-letter and job health tiles, at-risk clocks), A-26 (audit readiness, DR chain status), A-27 (enforcement evidence), A-29 (Access log and Platform tab: receipts, dead letters, replay, job runs), L-19 (tenant audit log), L-20 (deletion certificates), E-43 / E-41 (DR references), E-49 (export, deletion receipts), E-50 (security events), S-12 (pay-run status) |

Contents: 1 Purpose and reading guide · 2 Event model rules · 3 System-wide event catalogue · 4 Producer → consumer flows by domain cluster · 5 Outbox, relay and consumer receipts end to end · 6 The Decision Record chain · 7 Audit log scope and the records of record · 8 Append-only enforcement · 9 Jobs, schedules and SLA clocks · 10 Failure handling · 11 Cross-module conflicts · 12 Open questions.

---

## 1. Purpose and reading guide

Pantheons AI promises things that only hold if the system can prove, after the fact, what it did and when: that a practitioner was told before being restricted (C4), that pay went out on the published date (C5), that published figures were not edited after freezing (C6), that deleted data was deleted (C15), that a lab can see who looked at its data (C16). Four mechanisms carry that proof, and this document describes them together because they share one transaction model:

1. **Domain events** in `platform.outbox_events`: what happened, in commit order per aggregate, kept 400 days.
2. **Decision Records** in `standing.decision_records`: why a consequential thing happened, who decided, under which reason code and evidence; hash-chained per UTC day and anchored externally every day.
3. **The audit log** in `platform.audit_log`: who accessed, viewed, revealed, exported or changed configuration, including denied attempts; the tenant slice is L-19.
4. **Append-only module ledgers** (pay lines and the pay journal, Work log events, submissions, Standing events, level assignments, Ledger metric values, deletion receipts, clock events): the facts themselves, corrected only by new rows.

Jobs are included because every one of them acts through the same command path and leaves the same evidence (`platform.job_runs`, DRs when consequential, outbox events).

```mermaid
flowchart LR
  subgraph TX["One Postgres transaction per command"]
    ST["Module state change<br/>writer_schema role"]
    DR["standing.decision_records<br/>via RecordDecision, if consequential"]
    AU["platform.audit_log<br/>via RecordAudit, if access or config"]
    OB["platform.outbox_events<br/>plus outbox_pending, via append_outbox"]
    LG["Module append-only ledger rows"]
  end
  CMD["Command: user, lab API key, staff or system job"] --> TX
  OB --> RL["Relay every minute or after-commit nudge"]
  RL --> Q["Cloudflare Queue domain-events"]
  Q --> DE["platform.deliver_event"]
  DE --> SUB["Subscribers in other modules<br/>each in its own transaction with a receipt"]
  SUB --> CMD
  DR --> SEAL["Daily seal and day root"]
  SEAL --> ANC["FreeTSA RFC 3161 and OpenTimestamps"]
  SEAL --> VER["Daily verification"]
```

Reading guide: §2 and §3 are the reference for anyone adding or consuming an event; §5 and §10 for anyone touching the job runner; §6 for anyone writing or verifying DRs; §8 for anyone writing a migration for an append-only table; §9 for anyone adding a schedule; §11 lists every mismatch found between module documents, each now marked with the `35` resolution that settles it.

---

## 2. Event model rules

The envelope, delivery rules and naming are defined in `00` §9 and §6 and implemented in `26_platform.md` §2.2 (`platform.outbox_events`) and §4.1. This section adds only the rules needed to read the catalogue and to keep it consistent.

### 2.1 What the catalogue columns mean

| Column | Meaning |
|---|---|
| Event | `<schema>.<aggregate_snake>.<past_tense_verb>` (`00` §6). Every event is version 1 today; a breaking payload change publishes `version = 2` alongside version 1 for one release (`00` §9.1) |
| Prod. | Producing module number. Only the owning module emits events in its schema (CI rule `events_schema_matches_producer`, adopted by `35` R-031). In a name mismatch the producer's name wins |
| Payload (key fields) | As stated by the producer's §5.3, shortened. Payloads carry IDs and facts only (`pii` is `none` or `pseudonymous`; `personal` is rejected by `platform.append_outbox`); consumers re-query details |
| Ordering key | The envelope `aggregate.type` (always the second segment of the event name) and the payload field that equals `aggregate.id`. Consumers may rely on order only within one ordering key (`00` §9.1, `26` PLT-4). Where the natural key is not a UUID (a chain day, a quarter, a metric key, a parameter key, a provider and period, a signing key ref), the producer sets `aggregate_id = app.uuid_v5('<schema>.<aggregate>', <natural key text>)` because `outbox_events.aggregate_id` is `uuid` (kernel helper adopted by `35` R-020; `00` §3.1) |
| Consumers | Module numbers that run a handler (regenerated 8 Oct 2026 per `35` R-032: the consumer's §5.4, in code its `subscribers.ts`, is normative; this column is informational). Every link is one of: a handler in the consumer's §5.4; a handler that `35` §3.2 (R-036 to R-069) assigns to that consumer; or, for 22, an event in the `trigger_events` or `resolve_on_events` of an active notification type (`35` R-034). The earlier marks `N*` (handler the producer did not list) became plain entries; `N?` links (producer wish, no handler) were struck unless one of those three applies. **`(20)`** = 20 Open Ledger reads the fact through a reporting view `rv_…` (catalogue `34` §6.3) and never subscribes (`35` R-033); **`own`** = self-subscription used to move work after commit; **`a/a only`** = audit and analytics only, no subscriber (written `(20), a/a only` when 20 also reads the fact through a view; `00` §16.1) |
| In 03 | `yes` if the event is in `03_domain_model.md` §3 "Publishes" (regenerated from module §5.3 on 8 Oct 2026, `35` R-031); `new` otherwise |

### 2.2 Rules every producer and consumer follows

1. **One writer per event type.** Only the producing module's command emits it, through `ctx.emit()` → `platform.append_outbox()` inside the command's transaction (`26` §4.1 step 1).
2. **Ordering key = aggregate.** The aggregate in the envelope is the aggregate named in the event type. An event about an ending notice is emitted on the `placement` aggregate because its name is `staffing.placement.ending_notice_issued`; that is what makes "issued → amended → withdrawn → ended" arrive in order for a consumer such as 17 or 18.
3. **No cross-aggregate order.** Two events on different aggregates (for example `staffing.placement.started` and `standing.restriction.imposed`) can be delivered in either order. Consumers that combine facts from several aggregates re-read current state through the producers' queries inside their handler and must be correct in either order (15's `ApplyRestrictionToWork`, 14's `refreshFeatures`).
4. **Subscribers are declared in code** (each module's `subscribers.ts`) and are the single source of truth for "who consumes what" (`35` R-031, R-032, ADR-0022). In code the registry is the union of each module's `events.ts` (zod schema per version); `pnpm events:catalogue` regenerates §3 here and the "Publishes"/"Consumes" lines of `03` §3. CI `events_subscribers_resolve` fails when a subscribed name or version is not in a producer registry (it alone would have caught the six name mismatches in §11.1); `events_schema_matches_producer` fails when a module emits outside its schema; `events_consumer_columns_match` warns on documentation drift. A producer that needs a reaction must find a consumer that agrees to own it, not list a wish.
5. **Payload validation on both ends.** The producer validates against its zod schema before `append_outbox`; the consumer parses with the same exported schema. A parse failure at the consumer is a **poison** error, not a retryable one (§10.4).
6. **Events are facts, never commands.** A consumer decides what to do with a fact in its own command; a producer never names the effect it expects (that is why `standing.remedy.retry_requested` carries a remedy ID and the target module decides how to retry).
7. **Self-subscription** (`own`) is the standard way to start work that must happen after commit: 10 `iam.data_export.requested` → `DataExportWorkflow`, 17 `pay.cycle.closed` → `PayRunWorkflow`, 20 `ledger.quarter.frozen` → render Workflow, 19 `record.snapshot.requested` → PDF render.
8. **22 is catalogue-driven** (`35` R-034). Each notification type in `comms/catalogue.ts` carries `trigger_events`, `resolve_on_events`, `recipient_rule` (`subject_practitioner`, `tenant_role:<lab_role>`, `staff_role:<staff_role>[@scope]`, `contact_point:verified`), `facts_query` and an optional `condition_query`; one generic subscriber `comms.notify_from_catalogue` subscribes to the union of `trigger_events` and `resolve_on_events` of all active types. Integration round 2 added the recipient rules `requester`, `event_user:<payload_field>`, `recipient_query:<query_key>` and `topic:<topic_key>` (`22` §2.2). Staff alerts are ordinary types with `audience = staff` and key prefix `staff.` (this replaces the `comms.staff_alert` subscriber proposed in the first draft of this document). Deploy check `comms.catalogue_complete` fails when an event that a producer documents as notifying a person has no type with it in `trigger_events` or `resolve_on_events`. Infrastructure alerts (dead letters, quotas) stay on Better Stack and Sentry from 26 and are mirrored on A-01.
9. **20 never subscribes** (`35` R-033): producers write "(20) reporting view `rv_…`" in their column and keep the view contract in their §2.3 or §8. A-01 tiles, A-27 evidence and ops overviews read through queries, and search indexing is the synchronous kernel command `platform.IndexDocument`, so 25 and 26 are not consumers for those purposes (`35` R-035).

### 2.3 Counts

| Module | Published | In `03` | Added by the module | Distinct events consumed |
|---|---|---|---|---|
| 10 IAM | 25 | 18 | 7 | 8 |
| 11 Profile | 33 | 16 | 17 | 6 |
| 12 Vetting | 18 | 9 | 9 | 37 |
| 13 Labs | 30 | 19 | 11 | 7 |
| 14 Staffing | 33 | 19 | 14 | 38 |
| 15 Work | 21 | 17 | 4 | 25 |
| 16 Quality | 29 | 21 | 8 | 19 |
| 17 Pay | 32 | 22 | 10 | 26 |
| 18 Standing | 21 | 10 | 11 | 20 |
| 19 Record | 24 | 10 | 14 | 25 |
| 20 Ledger | 5 | 5 | 0 | 2 (own) |
| 21 Delivery | 12 | 9 | 3 | 5 |
| 22 Comms | 12 | 8 | 4 | 64 |
| 23 Content | 13 | 7 | 6 | 7 |
| 24 Support | 14 | 5 | 9 | 20 |
| 25 Ops | 22 | 15 | 7 | 23 |
| 26 Platform | 13 | 9 | 4 | 9 |
| **Total** | **357** | **219** | **138** | **341 (event, consumer-module) pairs** |

Counts are taken from each module's §5.3 and §5.4 tables on 8 October 2026 (v1 events such as referrals and background checks included), before integration round 1. At that time, of the producer-declared (event, consumer) links, 371 had no matching handler in the consumer's §5.4 (176 of them naming 22 Communications; links to 20 excluded because 20 reads views), and 64 handlers were missing from the producer's list. **Resolved by `35` R-032:** the 64 unlisted handlers were added to §3 as plain entries; of the 371 wishes, 84 were kept because a §5.4 handler, a `35` §3.2 resolution or a 22 catalogue trigger owns them, and the rest were struck; eight events were added to the registry (R-038, R-044, R-053, R-079, R-111, R-123). The per-module counts above are the pre-round figures and are regenerated by `pnpm events:catalogue` once code exists.

---

## 3. System-wide event catalogue

**This section is the canonical event registry** (`35` R-031, ADR-0022). One row per event type, grouped by producing module, alphabetical within a module. Columns are explained in §2.1; consumer columns were regenerated on 8 Oct 2026 under `35` R-032 to R-069. Registry additions from integration round 1: `vetting.qualification.invited`, `standing.account_review.information_requested`, `pay.tax_document.ready` (v1) and 22's `comms.message.failed`, `comms.inbound_reply.received`, `comms.webhook_endpoint.disabled`, `comms.send_budget.threshold_reached` (R-066); 25's `ops.signal.dismissed`, `ops.case.fraud_finding_reversed`, `ops.protective_lock.reviewed`, `ops.protective_lock.released`, `ops.protected.settings_changed`, `ops.welfare_request.referred`, `ops.enforcement_test.failed` (R-067); `quality.adjudication.assigned`, `quality.gold_item.adjudicated` (R-038), `quality.quality_alert.recovered` (R-044), `labs.engagement.requirements_changed` (R-053), `platform.signing_key.rotated` and `.compromised` (R-079), `content.contribution.accepted` (v1, R-111), `iam.account_deletion.erasure_confirmed` (R-123). **Integration round 2** restored 22 as a consumer of every event that a notification type added in `22` §2.2 ("Catalogue additions, integration round 2") lists in `trigger_events` or `resolve_on_events` (the person-facing notices R-032 had struck), added 14 to the background-check events (onboarding step `client_checks`, E-10) and 13 to `iam.account_deletion.completed` (notice acknowledgements), removed 20 from `platform.signing_key.compromised` (20 re-signs through its own job started by RB-14, not a subscription, so R-033 holds without exception) and removed 22 from `staffing.panel.expected_wait_published` (S-26.8 fires on `staffing.panel_membership.expected_wait_slipped`, R-054). **Integration round 3 (module-graph check, `_integration_notes.md`)** marked the 16 events read only by 20's views `(20), a/a only` (`00` §16.1), added 19 to `profile.credential.withdrawn` (19 §5.4 `onCredentialChanged`), and aligned payloads with their ordering keys (producer's field name wins): `vetting.qualification_result.issued` and `work.work_session.closed` key on the producer's `qualification_result_id` and `work_session_id`; `sow_id`, `placement_id`, `case_id` and `commitment_code` were added to the payloads of `labs.sow.changes_requested`, `staffing.placement.ending_notice_amended` / `.ending_notice_withdrawn`, `ops.case.fraud_finding_reversed` and `ops.commitment.parameter_changed`; `work.item.withdrawn` is one event per item; `content.contribution.accepted` keys on `document_id` (23 has no contribution table).

| Event | Prod. | Payload (key fields) | Ordering key (aggregate · id) | Consumers | In 03 |
|---|---|---|---|---|---|
| `iam.access_request.submitted` | 10 | `request_id`, `role_code`, `stage` | `access_request` · request_id | 22 | yes |
| `iam.access_review.opened` | 10 | `review_id`, `period_label`, `due_at` | `access_review` · review_id | 22 | yes |
| `iam.account_deletion.cancelled` | 10 | `closure_id`, `user_id` | `account_deletion` · closure_id | 14, 17, 22 | yes |
| `iam.account_deletion.completed` | 10 | `closure_id`, `user_id`, `practitioner_id` (null for an account with no practitioner record) | `account_deletion` · closure_id | 11, 12, 13, 14, 15, 16, 17, 18, 19, 22, 23, 24, 25, 26 | yes |
| `iam.account_deletion.erasure_confirmed` | 10 | `closure_id`, `receipt_count`, `held_count`, `scheduled_count` | `account_deletion` · closure_id | a/a only | yes |
| `iam.account_deletion.scheduled` | 10 | `closure_id`, `user_id`, `practitioner_id` (null for an account with no practitioner record), `blocked`, `cooling_off_ends_at` | `account_deletion` · closure_id | 14, 17, 22 | yes |
| `iam.api_key.created` | 10 | `lab_org_id`, `api_key_id`, `scopes`, `expires_at`, `rotated_from_id` (null for a key that was created rather than rotated) | `api_key` · api_key_id | 22 | yes |
| `iam.api_key.revoked` | 10 | `lab_org_id`, `api_key_id`, `reason` | `api_key` · api_key_id | 22 | yes |
| `iam.auth_email.sent` | 10 | `user_id` (null for new addresses), `template_version_id`, `provider_message_id`, `attempt_id` | `auth_email` · attempt_id | 22 | yes |
| `iam.break_glass.invoked` | 10 | `grant_id`, `staff_member_id`, `client_lab_org_ids`, `incident_ref`, `clock_id` | `break_glass` · grant_id | 22, 25 | yes |
| `iam.contact_point.verified` | 10 | `user_id`, `contact_point_id`, `kind`, `channel`, `consent_security_messages`, `consent_alerts` | `contact_point` · contact_point_id | 12 | yes |
| `iam.data_export.ready` | 10 | `request_id`, `user_id`, `link_expires_at` | `data_export` · request_id | 22, 24 | yes |
| `iam.data_export.requested` | 10 | `request_id`, `user_id`, `due_at` | `data_export` · request_id | own | yes |
| `iam.lab_member.invited` | 10 | `lab_org_id`, `membership_id`, `invitation_id`, `role_code`, `kind`, `resend` | `lab_member` · membership_id | 22 | yes |
| `iam.lab_member.joined` | 10 | `lab_org_id`, `membership_id`, `user_id`, `role_code` | `lab_member` · membership_id | 22 | yes |
| `iam.lab_member.role_changed` | 10 | `lab_org_id`, `membership_id`, `from_role_code`, `to_role_code`, `project_scope` | `lab_member` · membership_id | 22 | yes |
| `iam.lab_member.suspended` | 10 | `lab_org_id`, `membership_id`, `removed` | `lab_member` · membership_id | 22, 24 | yes |
| `iam.mfa_factor.enrolled` | 10 | `user_id`, `factor_type` | `mfa_factor` · user_id | 14, 22 | yes |
| `iam.mfa_factor.removed` | 10 | `user_id`, `reason` (`user`, `recovery_code`, `staff_reset`) | `mfa_factor` · user_id | 22, 25 | yes |
| `iam.sign_in.new_device` | 10 | `user_id`, `session_context_id`, `device_label`, `city_region` | `sign_in` · session_context_id | 22 | yes |
| `iam.sso_connection.changed` | 10 | `lab_org_id`, `sso_connection_id`, `status`, `is_enforced` | `sso_connection` · sso_connection_id | 22, 26 | yes |
| `iam.staff_access.expired` | 10 | `grant_id`, `staff_member_id` | `staff_access` · grant_id | 18, 22, 24, 25 | yes |
| `iam.staff_access.granted` | 10 | `grant_id`, `staff_member_id`, `role_code`, `client_scope`, `client_lab_org_ids`, `field_scope`, `field_ids`, `expires_at`, `is_break_glass` | `staff_access` · grant_id | 22, 25 | yes |
| `iam.staff_access.revoked` | 10 | `grant_id`, `staff_member_id`, `kind` | `staff_access` · grant_id | 18, 22, 24, 25 | yes |
| `iam.unrecognised_sign_in.reported` | 10 | `user_id`, `session_context_id` | `unrecognised_sign_in` · session_context_id | 22, 25 | yes |
| `iam.user.created` | 10 | `user_id`, `signup_host`, `locale` | `user` · user_id | 11, 14 | yes |
| `profile.availability.changed` | 11 | `practitioner_id`, `hours_band`, `min_rate_changed` bool | `availability` · practitioner_id | 14, (20) | yes |
| `profile.background_check.completed` | 11 | `background_check_id`, `engagement_id`, `status` | `background_check` · background_check_id | 12, 14, 17, 22 | yes |
| `profile.background_check.declined` | 11 | `background_check_id`, `engagement_id`, `status` | `background_check` · background_check_id | 12, 14, 22 | yes |
| `profile.background_check.expired` | 11 | `background_check_id`, `engagement_id`, `status` | `background_check` · background_check_id | 12, 14, 22 | yes |
| `profile.background_check.required` | 11 | `background_check_id`, `engagement_id`, `status` | `background_check` · background_check_id | 12, 14, 22 | yes |
| `profile.background_check.started` | 11 | `background_check_id`, `engagement_id`, `status` | `background_check` · background_check_id | 12, 14, 22 | yes |
| `profile.credential.added` | 11 | `credential_id`, `credential_type_id`, `field_id`, `jurisdiction_code` | `credential` · credential_id | 12 | yes |
| `profile.credential.discipline_flag_found` | 11 | `credential_id`, `registry_id` | `credential` · credential_id | 25 | yes |
| `profile.credential.duplicate_detected` | 11 | `credential_id`, `other_credential_id` | `credential` · credential_id | 25 | yes |
| `profile.credential.expired` | 11 | `credential_id`, `basis`, `decision_record_id` | `credential` · credential_id | 12, 14, 15, 19, 22 | yes |
| `profile.credential.forgery_suspected` | 11 | `credential_id`, `decision_record_id` | `credential` · credential_id | 25 | yes |
| `profile.credential.needs_attention` | 11 | `credential_id`, `attention_code` | `credential` · credential_id | 12, 14, 22 | yes |
| `profile.credential.unverifiable` | 11 | `credential_id`, `decision_record_id` | `credential` · credential_id | 12, 22 | yes |
| `profile.credential.updated` | 11 | `credential_id`, `status` | `credential` · credential_id | 12 | yes |
| `profile.credential.verified` | 11 | `credential_id`, `credential_type_id`, `field_id`, `method`, `evidence_grade`, `verified_at`, `expires_on` | `credential` · credential_id | 12, 14, 19, (20), 22 | yes |
| `profile.credential.withdrawn` | 11 | `credential_id` | `credential` · credential_id | 12, 19, 22 | yes |
| `profile.cv.parse_failed` | 11 | `cv_document_id`, `failure_code` | `cv` · cv_document_id | 22 | yes |
| `profile.cv.parsed` | 11 | `cv_document_id`, `fields_found_count`, `parser_version` | `cv` · cv_document_id | 12 | yes |
| `profile.cv.uploaded` | 11 | `cv_document_id` | `cv` · cv_document_id | a/a only | yes |
| `profile.handle.claimed` | 11 | `practitioner_id`, `handle` | `handle` · practitioner_id | 19 | yes |
| `profile.identity_verification.failed` | 11 | `identity_verification_id`, `attempt_no`, `failure_code` | `identity_verification` · identity_verification_id | 12, 25 | yes |
| `profile.identity_verification.manual_review_requested` | 11 | `identity_verification_id`, `reason`, `due_at` | `identity_verification` · identity_verification_id | 12, 22 | yes |
| `profile.identity_verification.passed` | 11 | `identity_verification_id`, `method`, `document_country` | `identity_verification` · identity_verification_id | 12, 14, 22 | yes |
| `profile.identity_verification.referred` | 11 | `identity_verification_id`, `decision_record_id` | `identity_verification` · identity_verification_id | 25 | yes |
| `profile.identity_verification.started` | 11 | `identity_verification_id`, `attempt_no` | `identity_verification` · identity_verification_id | a/a only | yes |
| `profile.looking_for_work.paused` | 11 | `practitioner_id`, `until` | `looking_for_work` · practitioner_id | 14 | yes |
| `profile.looking_for_work.resumed` | 11 | `practitioner_id`, `until` | `looking_for_work` · practitioner_id | 14 | yes |
| `profile.practitioner.closed` | 11 | `practitioner_id` | `practitioner` · practitioner_id | 12 | yes |
| `profile.practitioner.created` | 11 | `practitioner_id`, `user_id` | `practitioner` · practitioner_id | 10, 12, 14, (20) | yes |
| `profile.profile.updated` | 11 | `practitioner_id`, `sections[]`, `confirmed` bool | `profile` · practitioner_id | 12, 14, (20) | yes |
| `profile.registry_coverage.changed` | 11 | `credential_type_id`, `jurisdiction_code` | `registry_coverage` · credential_type_id + jurisdiction_code | a/a only | yes |
| `profile.taxonomy_version.published` | 11 | `version_no`, `added`, `retired` counts | `taxonomy_version` · version_no | (20), a/a only | yes |
| `profile.work_authorisation.declared` | 11 | `work_authorisation_id`, `residence_country`, `tax_residence_country`, `eligibility_status` | `work_authorisation` · work_authorisation_id | 12, 14, 17 | yes |
| `vetting.application.checklist_reopened` | 12 | `application_id`, `step_kind`, `checklist_version` | `application` · application_id | 22 | yes |
| `vetting.application.completed` | 12 | `application_id`, `panel_id`, `field_id`, `decision_due_on`, `blocked_reason?` | `application` · application_id | 22 | yes |
| `vetting.application.decided` | 12 | `application_id`, `vetting_decision_id`, `outcome`, `reason_code`, `band_code?`, `qualification_result_id?`, `panel_id`, `engagement_id?`, `field_id`, … | `application` · application_id | 14, 18, (20), 22 | yes |
| `vetting.application.information_provided` | 12 | `application_id` | `application` · application_id | 22 | yes |
| `vetting.application.information_requested` | 12 | `application_id`, `vetting_decision_id`, `item_kind`, `respond_by` | `application` · application_id | 22 | yes |
| `vetting.application.started` | 12 | `application_id`, `ref`, `target_type`, `engagement_id?`, `panel_id`, `field_id`, `source`, `decision_window_business_days` | `application` · application_id | (20), 22 | yes |
| `vetting.application.withdrawn` | 12 | `application_id`, `by` (`practitioner`, `system`) | `application` · application_id | 15, 22 | yes |
| `vetting.jurisdiction.eligibility_changed` | 12 | `country_code`, `region_code?`, `eligibility`, `previous_eligibility`, `waitlist_allowed`, `version_no` | `jurisdiction` · country_code (+ region_code) | 14 | yes |
| `vetting.qualification.invited` | 12 | `application_id`, `qualification_id`, `estimate_min_seconds`, `estimate_max_seconds` | `qualification` · qualification_id | 22 | yes |
| `vetting.qualification.published` | 12 | `qualification_id`, `version_id`, `field_id`, `format` | `qualification` · qualification_id | a/a only | yes |
| `vetting.qualification.retired` | 12 | `qualification_id` | `qualification` · qualification_id | 15 | yes |
| `vetting.qualification_attempt.expired` | 12 | `attempt_id`, `counts_toward_limit` | `qualification_attempt` · attempt_id | 15, 22 | yes |
| `vetting.qualification_attempt.started` | 12 | `attempt_id`, `qualification_version_id`, `application_id?`, `brief_count` | `qualification_attempt` · attempt_id | 15 | yes |
| `vetting.qualification_attempt.submitted` | 12 | `attempt_id`, `result_due_on` | `qualification_attempt` · attempt_id | 22 | yes |
| `vetting.qualification_attempt.withdrawn` | 12 | `attempt_id`, `counts_toward_limit` | `qualification_attempt` · attempt_id | 15, 22 | yes |
| `vetting.qualification_result.issued` | 12 | `qualification_result_id`, `attempt_id`, `practitioner_id`, `qualification_id`, `field_id`, `outcome`, `band_code`, `cause`, `supersedes_result_id?`, … | `qualification_result` · qualification_result_id | 14, 19, 22 | yes |
| `vetting.screening_conversation.booked` | 12 | `conversation_id`, `attempt_id`, `scheduled_at?`, `recording_delete_on?` | `screening_conversation` · conversation_id | 22 | yes |
| `vetting.screening_conversation.completed` | 12 | `conversation_id`, `attempt_id`, `scheduled_at?`, `recording_delete_on?` | `screening_conversation` · conversation_id | 22 | yes |
| `labs.billing_account.changed` | 13 | `billing_account_id`, `lock_version` | `billing_account` · billing_account_id | a/a only | yes |
| `labs.engagement.closed` | 13 | `engagement_id`, `close_reason` | `engagement` · engagement_id | 12, 14, 15, 23 | yes |
| `labs.engagement.opened` | 13 | `engagement_id`, `project_id`, `listing_slug`, `field_ids[]` | `engagement` · engagement_id | 14, 19, 23 | yes |
| `labs.engagement.rate_raised` | 13 | `engagement_id`, `previous_rate`, `new_rate` (money), `rate_unit`, `effective_at`, `apply_to_active_placements` | `engagement` · engagement_id | 14, (20) | yes |
| `labs.engagement.requirements_changed` | 13 | `engagement_id`, `requirement_version_no` | `engagement` · engagement_id | 12 | yes |
| `labs.engagement_listing.revised` | 13 | `engagement_id`, `listing_id` | `engagement_listing` · engagement_id | a/a only | yes |
| `labs.engagement_notice.acknowledged` | 13 | `engagement_notice_id`, `subject_practitioner_id` (envelope) | `engagement_notice` · engagement_notice_id | (20), 22 | yes |
| `labs.engagement_notice.issued` | 13 | `engagement_notice_id`, `engagement_id`, `notice_type`, `effective_at`, `requires_acknowledgement` | `engagement_notice` · engagement_notice_id | 14, (20), 22 | yes |
| `labs.engagement_notice.withdrawn` | 13 | `engagement_notice_id`, `engagement_id` | `engagement_notice` · engagement_notice_id | 22 | yes |
| `labs.invoice.issued` | 13 | `invoice_id`, `kind`, `total` (money), `due_on` | `invoice` · invoice_id | (20), 22 | yes |
| `labs.invoice.overdue` | 13 | `invoice_id`, `due_on` | `invoice` · invoice_id | 22 | yes |
| `labs.invoice.paid` | 13 | `invoice_id`, `paid_at` | `invoice` · invoice_id | (20), 22 | yes |
| `labs.lab_org.created` | 13 | `lab_org_id`, `sector_label`, `source_lead_id` | `lab_org` · lab_org_id | 10, 24 | yes |
| `labs.lead.submitted` | 13 | `lead_id`, `organisation_type`, `needs[]`, `sla_clock_id` | `lead` · lead_id | 22 | yes |
| `labs.project.created` | 13 | `project_id`, `lab_org_id`, `origin` | `project` · project_id | (20), 26 | yes |
| `labs.project.pause_deadline_reached` | 13 | `project_id`, `paused_at`, `pause_decide_by_at` | `project` · project_id | 14, 22 | yes |
| `labs.project.paused` | 13 | `project_id`, `pause_reason`, `pause_decide_by_at` | `project` · project_id | 14, 15, 22 | yes |
| `labs.project.phase_changed` | 13 | `project_id`, `from_phase`, `to_phase`, `cause`, `phase_change_id` | `project` · project_id | 14, 16, (20), 21, 22, 26 | yes |
| `labs.project.resumed` | 13 | `project_id`, `paused_seconds` | `project` · project_id | 14, 15, 22 | yes |
| `labs.project_scope.returned` | 13 | `scope_id`, `project_id` | `project_scope` · scope_id | 22 | yes |
| `labs.project_scope.submitted` | 13 | `scope_id`, `project_id`, `sla_clock_id` | `project_scope` · scope_id | 22 | yes |
| `labs.sow.changes_requested` | 13 | `sow_id`, `sow_version_id` | `sow` · sow_id | 22 | yes |
| `labs.sow.sent` | 13 | `sow_id`, `sow_version_id`, `version_no`, `content_sha256` | `sow` · sow_id | 22 | yes |
| `labs.sow.signed` | 13 | `sow_id`, `sow_version_id`, `project_id`, `kind` | `sow` · sow_id | 14, (20), 21 | yes |
| `labs.standard_release.effective` | 13 | `standard_release_id`, `standard_version_id`, `superseded_version_id`, `grace_ends_at`, `engagement_ids[]` | `standard_release` · standard_release_id | 15, 16, 22 | yes |
| `labs.standard_release.published` | 13 | `standard_release_id`, `standard_version_id`, `previous_version_id`, `change_type`, `effective_at`, `grace_ends_at`, `engagement_ids[]`, … | `standard_release` · standard_release_id | (20), 22 | yes |
| `labs.standard_release.withdrawn` | 13 | `standard_release_id`, `standard_version_id` | `standard_release` · standard_release_id | 15, (20), 22 | yes |
| `labs.standard_version.approved` | 13 | `standard_version_id`, `content_sha256` | `standard_version` · standard_version_id | 22 | yes |
| `labs.standard_version.submitted` | 13 | `standard_version_id`, `standard_id`, `proposed_change_type` | `standard_version` · standard_version_id | 22 | yes |
| `labs.training_module.published` | 13 | `training_module_id`, `standard_version_id`, `kind`, `is_required` | `training_module` · training_module_id | 22 | yes |
| `labs.workflow_version.saved` | 13 | `workflow_version_id`, `project_id`, `sample_rate_bps`, `rework_cap_rounds`, `blind_first` | `workflow_version` · project_id | 16 | yes |
| `staffing.match_run.completed` | 14 | match_run_id, engagement_id, eligible_n, places_open | `match_run` · match_run_id | a/a only | yes |
| `staffing.matching_policy.published` | 14 | policy_version_id, version_no, decision_record_id | `matching_policy` · policy_version_id | (20), a/a only | yes |
| `staffing.offer.accepted` | 14 | offer_id, engagement_id, practitioner_id, revision_no | `offer` · offer_id | 11, (20), 22 | yes |
| `staffing.offer.declined` | 14 | offer_id, reason_codes | `offer` · offer_id | (20), 22 | yes |
| `staffing.offer.expired` | 14 | offer_id, phase (`unanswered`, `unsigned`) | `offer` · offer_id | 22 | yes |
| `staffing.offer.revised` | 14 | offer_id, revision_no, changed_fields | `offer` · offer_id | 22 | yes |
| `staffing.offer.sent` | 14 | offer_id, engagement_id, practitioner_id, revision_no, expires_at, pays_less | `offer` · offer_id | 11, (20), 22 | yes |
| `staffing.offer.withdrawn` | 14 | offer_id, reason_code | `offer` · offer_id | 22 | yes |
| `staffing.offer_parity.flagged` | 14 | panel_id, cohort_dimension, cohort_key, eligible_n, offered_n, panel_rate_bps, cohort_rate_bps, period | `offer_parity` · panel_id | (20), 25 | yes |
| `staffing.panel.expected_wait_published` | 14 | panel_id, published_expected_on, computed_expected_on | `panel` · panel_id | (20), a/a only | yes |
| `staffing.panel.forecast_computed` | 14 | panel_id, run_id, forecast_status, places_recommended, computed_expected_on | `panel` · panel_id | (20), a/a only | yes |
| `staffing.panel.intake_changed` | 14 | panel_id, field_id, intake_status, places_remaining, reason (`set`, `places_filled`, `forecast_lapsed`), intake_setting_id | `panel` · panel_id | 12, (20), own | yes |
| `staffing.panel_membership.admitted` | 14 | membership_id, panel_id, practitioner_id, from_waitlist, decision_record_id | `panel_membership` · membership_id | 12, 19, (20), 22, own | yes |
| `staffing.panel_membership.expected_wait_slipped` | 14 | membership_id, old_on, new_on | `panel_membership` · membership_id | 22 | yes |
| `staffing.panel_membership.left` | 14 | membership_id, panel_id | `panel_membership` · membership_id | (20), 22 | yes |
| `staffing.panel_membership.waitlisted` | 14 | membership_id, panel_id, expected_admission_on | `panel_membership` · membership_id | 12, (20), 22 | yes |
| `staffing.panel_spec.confirmed` | 14 | panel_spec_id, project_id, version_no, places_needed | `panel_spec` · panel_spec_id | 13, own | yes |
| `staffing.placement.ended` | 14 | placement_id, ended_on, end_kind, ending_notice_id | `placement` · placement_id | 10, 15, 16, 18, 19, (20), 22 | yes |
| `staffing.placement.ending_notice_amended` | 14 | ending_notice_id, placement_id, old_end_on, new_end_on, old_wind_down {amount_minor, currency}, new_wind_down {amount_minor, currency} | `placement` · placement_id | 17, 18, 22 | yes |
| `staffing.placement.ending_notice_issued` | 14 | ending_notice_id, placement_id, kind, reason_code, end_on, notice_days_required, notice_days_given, shortfall_days, wind_down {amount_minor, … | `placement` · placement_id | 15, 17, 18, (20), 22 | yes |
| `staffing.placement.ending_notice_withdrawn` | 14 | ending_notice_id, placement_id, decision_record_id | `placement` · placement_id | 17, 22 | yes |
| `staffing.placement.extended` | 14 | placement_id, old/new planned_end_on | `placement` · placement_id | 19, 22 | yes |
| `staffing.placement.rate_raised` | 14 | placement_id, old/new rate, effective_on, decision_record_id | `placement` · placement_id | 15, (20), 22 | yes |
| `staffing.placement.ready` | 14 | placement_id, ready_at | `placement` · placement_id | 15, 22 | yes |
| `staffing.placement.started` | 14 | placement_id, engagement_id, practitioner_id, locked_rate {amount_minor, currency}, rate_unit, notice_days, start_on, decision_record_id | `placement` · placement_id | 15, 16, 19, (20), 23 | yes |
| `staffing.referral.attributed` | 14 | referral_id, referral_code_id | `referral` · referral_id | 22 | yes |
| `staffing.referral.not_eligible` | 14 | referral_id, reason_code, decision_record_id | `referral` · referral_id | 22 | yes |
| `staffing.referral.qualified` | 14 | referral_id, referrer_practitioner_id, bonus_terms_version_ref, decision_record_id | `referral` · referral_id | 17, 22 | yes |
| `staffing.referral_link.created` | 14 | referral_code_id, target | `referral_link` · referral_code_id | a/a only | yes |
| `staffing.waitlist.confirmed` | 14 | subscription_id, panel_id, country_code | `waitlist` · subscription_id | (20), a/a only | yes |
| `staffing.waitlist.demand_signal` | 14 | subscription_id, field_free_text_sha256 | `waitlist` · subscription_id | a/a only | yes |
| `staffing.waitlist.notified` | 14 | subscription_id, trigger_type, trigger_ref, scheduled_for | `waitlist` · subscription_id | 22 | yes |
| `staffing.waitlist.subscribed` | 14 | subscription_id, panel_id | `waitlist` · subscription_id | 22 | yes |
| `work.brief.opened` | 15 | brief_id, session_id, rework_round | `brief` · brief_id | a/a only | yes |
| `work.brief.reported` | 15 | brief_id, problem_report_id, category | `brief` · brief_id | 12 | yes |
| `work.brief.reserved` | 15 | brief_id, item_id, purpose, engagement_id, qualification_attempt_id?, calibration_round_id?, standard_version_id, reserved_until | `brief` · brief_id | a/a only | yes |
| `work.brief.resubmitted` | 15 | brief_id, submission_id, revision_no, … (as `work.brief.submitted`), rework_round, supersedes_submission_id, rework_review_id | `brief` · brief_id | 16, 22 | yes |
| `work.brief.returned` | 15 | brief_id, cause, session_id | `brief` · brief_id | 12, 22 | yes |
| `work.brief.skipped` | 15 | brief_id, item_id, reason_code | `brief` · brief_id | a/a only | yes |
| `work.brief.submitted` | 15 | brief_id, submission_id, revision_no, item_id, engagement_id, brief_type_code, purpose, qualification_attempt_id?, calibration_round_id?, … | `brief` · brief_id | 12, 16, 17 | yes |
| `work.brief.voided` | 15 | brief_id, cause, problem_report_id? | `brief` · brief_id | 12, 16, 17, 22 | yes |
| `work.brief_config.published` | 15 | config_version_id, scope, brief_type, change_class, standard_release_id | `brief_config` · config_version_id | a/a only | yes |
| `work.item.authored` | 15 | item_id, engagement_id, submission_ids[] | `item` · item_id | 16 | yes |
| `work.item.withdrawn` | 15 | item_id, engagement_id, reason_code | `item` · item_id | a/a only | yes |
| `work.item_import.completed` | 15 | import_id, project_id, engagement_id, accepted_count, rejected_count | `item_import` · import_id | 22 | yes |
| `work.item_import.failed` | 15 | import_id, failure_code | `item_import` · import_id | 22 | yes |
| `work.problem_report.acknowledged` | 15 | report_id, acknowledged_by_role | `problem_report` · report_id | 22 | yes |
| `work.problem_report.resolved` | 15 | report_id, resolution | `problem_report` · report_id | 22 | yes |
| `work.problem_report.submitted` | 15 | report_id, brief_id, item_id, category, route, brief_handling, is_protected | `problem_report` · report_id | 16, 22, 25 | yes |
| `work.time_correction.decided` | 15 | correction_id, session_id, submission_id, outcome, delta_seconds, decision_record_id? | `time_correction` · correction_id | 13, 17, 22, 25 | yes |
| `work.time_correction.requested` | 15 | correction_id, session_id, delta_seconds, review_due_at | `time_correction` · correction_id | 22 | yes |
| `work.training.completed` | 15 | progress_id, training_module_id, standard_version_id, engagement_id, placement_id, session_id | `training` · progress_id | 14, 16, 17, 22 | yes |
| `work.work_session.closed` | 15 | work_session_id, subject_type, subject_id, practitioner_id, engagement_id, placement_id, lab_org_id, protected_category, close_reason, logged_seconds, … | `work_session` · work_session_id | 13, 16, 17, (20), 25 | yes |
| `work.work_session.credited` | 15 | session_id, seconds, incident_ref, decision_record_id | `work_session` · session_id | 17 | yes |
| `quality.adjudication.assigned` | 16 | `gold_item_id`, `round`, `adjudicator_practitioner_id`, `field_id`, `lab_org_id` (nullable) | `adjudication` · gold_item_id | 15 | yes |
| `quality.agreement.computed` | 16 | run_id, project_id?, scopes summary, as_of | `agreement` · project_id (run_id when unscoped) | (20), 21, 23 | yes |
| `quality.authenticity.signal_recorded` | 16 | signal_id, subject_practitioner_id, signal_type, signal_class | `authenticity` · subject_practitioner_id | a/a only | yes |
| `quality.calibration_round.completed` | 16 | round_id, practitioner_id, engagement_id, purpose, outcome, matched_count, scored_count | `calibration_round` · round_id | 14, 17, 19, 22, own | yes |
| `quality.calibration_round.issued` | 16 | round_id, practitioner_id, engagement_id, gold_item_ids | `calibration_round` · round_id | 15 | yes |
| `quality.ceiling_sample.requested` | 16 | run_id, project_id, standard_version_id, item_ids, raters_per_item, field_id | `ceiling_sample` · run_id | 15 | yes |
| `quality.challenge.assigned` | 16 | challenge_id, assignment_rule, decision_due_at | `challenge` · challenge_id | 15, 22 | yes |
| `quality.challenge.decided` | 16 | challenge_id, subject_type, subject_id, outcome, effect_on_assessment, new_band, decision_record_id, on_time | `challenge` · challenge_id | 12, 15, 17, 18, 19, 22 | yes |
| `quality.challenge.submitted` | 16 | challenge_id, subject_type, subject_id, sla_clock_id | `challenge` · challenge_id | 15, 19, 22 | yes |
| `quality.gold_item.adjudicated` | 16 | `gold_item_id`, `round`, `adjudicator_practitioner_id`, `consensus_reached` | `gold_item` · gold_item_id | 15 | yes |
| `quality.gold_item.disputed` | 16 | gold_item_id, source | `gold_item` · gold_item_id | 22 | yes |
| `quality.gold_item.retired` | 16 | gold_item_id, reason, decision_record_id | `gold_item` · gold_item_id | 15, own | yes |
| `quality.gold_set.published` | 16 | gold_set_version_id, standard_version_id, item_count | `gold_set` · gold_set_version_id | 15 | yes |
| `quality.investigation.finding_recorded` | 16 | investigation_id, subject_practitioner_id, outcome, evidence_item_ids, decision_record_id | `investigation` · investigation_id | 21, 22, 25 | yes |
| `quality.item.finalised` | 16 | item_verdict_id, item_id, version_no, how_reached, supersedes_id | `item` · item_id | 13, 15, 21 | yes |
| `quality.lab_issue.raised` | 16 | lab_issue_id, project_id, category, owner_kind | `lab_issue` · lab_issue_id | 22, 24 | yes |
| `quality.lab_issue.resolved` | 16 | lab_issue_id, resolution_type, resolution_standard_version_id? | `lab_issue` · lab_issue_id | 13, 22 | yes |
| `quality.method.published` | 16 | method_version_id, spec_sha256 | `method` · method_version_id | (20), a/a only | yes |
| `quality.pilot.decided` | 16 | pilot_round_id, project_id, decision, decision_record_id | `pilot` · pilot_round_id | 13, 14, 22 | yes |
| `quality.quality_alert.raised` | 16 | project_id, metric_kind, snapshot_id, consecutive_days | `quality_alert` · project_id | 22 | yes |
| `quality.quality_alert.recovered` | 16 | `project_id`, `metric_kind`, `snapshot_id`, `consecutive_days`, `recovered_at` | `quality_alert` · project_id | 22 | yes |
| `quality.referee.calibration_flagged` | 16 | flag_id, qualification_id, kind | `referee` · qualification_id | 22 | yes |
| `quality.referee.qualified` | 16 | qualification_id, practitioner_id, field_id | `referee` · qualification_id | 14, 19, 22 | yes |
| `quality.referee.status_changed` | 16 | qualification_id, from, to, decision_record_id? | `referee` · qualification_id | 15, 22 | yes |
| `quality.reference_disagreement.acted` | 16 | gold_item_id, action, clause_id? | `reference_disagreement` · gold_item_id | a/a only | yes |
| `quality.review.approved` | 16 | review_id, submission_id, band, is_exemplary, purpose | `review` · review_id | 12, 15, 19, 22 | yes |
| `quality.review.escalated` | 16 | review_id, reason, escalated_to | `review` · review_id | 15, 22 | yes |
| `quality.review.rework_requested` | 16 | review_id, submission_id, brief_id, must_fix_count, rework_round | `review` · review_id | 12, 15, 22 | yes |
| `quality.review.started` | 16 | review_id, assessment_id, referee_practitioner_id, review_kind | `review` · review_id | 15 | yes |
| `quality.submission.accepted` | 16 | assessment_id, submission_id, brief_id, item_id, engagement_id, accepted_via, purpose | `submission` · submission_id | 14, 15, 17 | yes |
| `quality.submission.not_accepted` | 16 | assessment_id, submission_id, brief_id, decision_record_id | `submission` · submission_id | 15, 17, 22 | yes |
| `quality.submission.sampled` | 16 | assessment_id, submission_id, brief_id, item_id, engagement_id, sampling_reason, inclusion_probability_bps | `submission` · submission_id | 15 | yes |
| `pay.balance.settled` | 17 | `practitioner_id`, `settled_at` | `balance` · practitioner_id | 10 | yes |
| `pay.cycle.closed` | 17 | `cycle_id`, `scheduled_pay_on` | `cycle` · cycle_id | 22 | yes |
| `pay.dispute.acknowledged` | 17 | `pay_dispute_id` | `dispute` · pay_dispute_id | 22 | yes |
| `pay.dispute.decided` | 17 | `pay_dispute_id`, `level`, `outcome`, `amount_changed`, `dr_id` | `dispute` · pay_dispute_id | 18, (20), 22 | yes |
| `pay.dispute.information_requested` | 17 | `pay_dispute_id` | `dispute` · pay_dispute_id | 22 | yes |
| `pay.dispute.opened` | 17 | `pay_dispute_id`, `ref`, `category`, `amount_in_question?`, `decide_by_on` | `dispute` · pay_dispute_id | 22, 24 | yes |
| `pay.hold.created` | 17 | `hold_id`, `basis_type`, `basis_id`, `amount`, `line_count`, `dr_id`, `sla_due_on` | `hold` · hold_id | 18, 22 | yes |
| `pay.hold.forfeited` | 17 | `hold_id`, `amount`, `fraud_finding_id`, `dr_id` | `hold` · hold_id | (20), 22 | yes |
| `pay.hold.released` | 17 | `hold_id`, `amount_released`, `release_due_on` | `hold` · hold_id | 18, (20), 22 | yes |
| `pay.late_compensation.issued` | 17 | `incident_id`, `credit`, `business_days_late` | `late_compensation` · incident_id | 18, (20), 22 | yes |
| `pay.late_pay.detected` | 17 | `incident_id`, `scheduled_pay_on`, `cause`, `expected_send_on?` | `late_pay` · incident_id | 22 | yes |
| `pay.pay_line.accepted` | 17 | `pay_line_id`, `line_type`, `amount`, `lab_org_id?`, `project_id?`, `engagement_id?`, `billable_class`, `work_date_on` | `pay_line` · pay_line_id | 13, (20) | yes |
| `pay.pay_line.accrued` | 17 | `pay_line_id`, `line_type`, `source_type`, `source_id`, `amount`, `status`, `cycle_id`, `placement_id?` | `pay_line` · pay_line_id | 11, 15, (20) | yes |
| `pay.pay_line.superseded` | 17 | `pay_line_id`, `replacement_line_id`, `delta` | `pay_line` · pay_line_id | (20), a/a only | yes |
| `pay.pay_rail.changed` | 17 | `pay_rail_id`, `country_code`, `status`, `retire_on?` | `pay_rail` · pay_rail_id | 22 | yes |
| `pay.pay_run.approved` | 17 | `pay_run_id`, totals per currency, `dr_id` | `pay_run` · pay_run_id | 26 | yes |
| `pay.pay_run.late` | 17 | `pay_run_id`, `unsent_count`, `cause` | `pay_run` · pay_run_id | 22, 26 | yes |
| `pay.pay_run.prepared` | 17 | `pay_run_id`, `exceptions`, `funding_shortfall?` | `pay_run` · pay_run_id | a/a only | yes |
| `pay.pay_run.sent` | 17 | `pay_run_id`, `sent_count`, `failed_count`, `was_late` | `pay_run` · pay_run_id | (20), 26 | yes |
| `pay.pay_run.settled` | 17 | `pay_run_id` | `pay_run` · pay_run_id | (20), a/a only | yes |
| `pay.payout.failed` | 17 | `pay_run_item_id`, `failure_class`, `retry_on?` | `payout` · pay_run_item_id | 22 | yes |
| `pay.payout.returned` | 17 | `pay_run_item_id`, `amount` | `payout` · pay_run_item_id | 22 | yes |
| `pay.payout.succeeded` | 17 | `pay_run_item_id`, `amount`, `rail`, `paid_at` | `payout` · pay_run_item_id | (20), 22 | yes |
| `pay.payout_method.changed` | 17 | `payout_method_id`, `eligible_from_at` | `payout_method` · payout_method_id | 10, 22, 25 | yes |
| `pay.payout_method.needs_attention` | 17 | `payout_method_id`, `reason_code` | `payout_method` · payout_method_id | 22 | yes |
| `pay.payout_method.ready` | 17 | `payout_method_id`, `practitioner_id` | `payout_method` · payout_method_id | 14, 22 | yes |
| `pay.rate_method.published` | 17 | `rate_method_version_id`, `version_no`, `effective_from_at` | `rate_method` · rate_method_version_id | 19, (20) | yes |
| `pay.reconciliation.exception_raised` | 17 | `exception_id`, `type`, `severity`, `provider_account_id?` | `reconciliation` · exception_id | 22 | yes |
| `pay.statement.published` | 17 | `statement_id`, `ref`, `cycle_id?`, `net`, `scheduled_pay_on` | `statement` · statement_id | 22 | yes |
| `pay.tax_document.ready` | 17 | `tax_document_id`, `tax_year`, `form` | `tax_document` · tax_document_id | 22 | yes |
| `pay.tax_form.status_changed` | 17 | `tax_profile_id`, `status`, `valid_until_on?` | `tax_form` · tax_profile_id | 22 | yes |
| `pay.tax_form.submitted` | 17 | `tax_profile_id`, `form_type` | `tax_form` · tax_profile_id | 22 | yes |
| `standing.account_review.decided` | 18 | `account_review_id`, `outcome`, `appeal_id`, `dr_id`, `revises_dr_id` | `account_review` · account_review_id | 17, 19, 22, 25 | yes |
| `standing.account_review.information_requested` | 18 | `account_review_id` or `appeal_id`, `message_id`, `due_at` | `account_review` · account_review_id | 22 | yes |
| `standing.account_review.opened` | 18 | `account_review_id`, `ref`, `kind`, `category`, `origin{module,ref}`, `respond_by_at`, `decision_promised_on`, `linked_hold_ids[]`, … | `account_review` · account_review_id | 17, 19, 22, 24, 25 | yes |
| `standing.account_review.responded` | 18 | `account_review_id`, `message_id` | `account_review` · account_review_id | a/a only | yes |
| `standing.account_review.response_due_soon` | 18 | `account_review_id`, `respond_by_at` | `account_review` · account_review_id | 22 | yes |
| `standing.appeal.assigned` | 18 | `appeal_id`, `reviewer_kind` (`internal`, `external`) | `appeal` · appeal_id | a/a only | yes |
| `standing.appeal.deadline_extended` | 18 | `appeal_id`, `new_due_at` | `appeal` · appeal_id | 22 | yes |
| `standing.appeal.decided` | 18 | `appeal_id`, `subject{type,id}`, `outcome`, `grounds`, `dr_id`, `original_dr_id`, `fraud_finding_dr_id`, `remedies[{remedy_id, direction, effect_type, …}]` | `appeal` · appeal_id | 12, 14, 16, 17, 19, 22, 25 | yes |
| `standing.appeal.escalated` | 18 | `appeal_id`, `reason` | `appeal` · appeal_id | 22, 25 | yes |
| `standing.appeal.extension_requested` | 18 | `appeal_id`, `message_id`, `business_days` | `appeal` · appeal_id | 22 | yes |
| `standing.appeal.information_added` | 18 | `appeal_id` or `account_review_id`, `message_id` | `appeal` · appeal_id | 22 | yes |
| `standing.appeal.submitted` | 18 | `appeal_id`, `ref`, `subject{type,id}`, `origin`, `review_level`, `decision_due_at`, `original_dr_id` | `appeal` · appeal_id | 17, 22, 25 | yes |
| `standing.appeal.withdrawn` | 18 | `appeal_id`, `by` | `appeal` · appeal_id | 22, 25 | yes |
| `standing.chain.anchored` | 18 | `chain_day`, `day_root_sha256`, `providers[]` | `chain` · chain_day | (20), a/a only | yes |
| `standing.chain.verification_failed` | 18 | `chain_day`, `result`, `first_bad_dr_id` | `chain` · chain_day | 22, 26 | yes |
| `standing.decision.recorded` | 18 | `dr_id`, `ref`, `action`, `reason_code`, `producer_module`, `subject{type,id}`, `case{type,id}`, `commitments[]`, `review_route_type` | `decision` · subject (type, id) of the DR | (20), a/a only | yes |
| `standing.reason_codes.published` | 18 | `version_no` | `reason_codes` · version_no | a/a only | yes |
| `standing.remedy.retry_requested` | 18 | `remedy_id`, `effect_type`, `target` | `remedy` · remedy_id | 19 | yes |
| `standing.restriction.imposed` | 18 | `restriction_id`, `account_review_id`, `scope`, `engagement_id`, `field_id`, `kind`, `effective_from`, `review_on`, `supersedes_id` | `restriction` · restriction_id | 14, 15, 16, 19, 22, 25 | yes |
| `standing.restriction.lifted` | 18 | `restriction_id`, `reason` (`decision`, `withdrawn`, `moot`, `superseded`, `protective_cleared`), `superseded_by_id` | `restriction` · restriction_id | 14, 15, 16, 19, 22, 25 | yes |
| `standing.status.changed` | 18 | `practitioner_id`, `from`, `to`, `access_mode` | `status` · practitioner_id | 10, 22 | yes |
| `record.criteria.published` | 19 | `criteria_version_id`, `level_code`, `version_no`, `effective_from` | `criteria` · criteria_version_id | (20), own | yes |
| `record.description.approved` | 19 | `description_id`, `engagement_id`, `named_credit_allowed` | `description` · description_id | (20), 22 | yes |
| `record.description.declined` | 19 | `description_id`, `engagement_id` | `description` · description_id | (20), 22 | yes |
| `record.description.lapsed` | 19 | `description_id`, `engagement_id` | `description` · description_id | (20), 22 | yes |
| `record.description.proposed` | 19 | `description_id`, `engagement_id`, `approval_due_on` | `description` · description_id | 22 | yes |
| `record.entry.created` | 19 | `entry_id`, `lineage_id`, `entry_type`, `status`, `source{type,id}`, `field_id` | `entry` · lineage_id | (20), a/a only | yes |
| `record.entry.finalised` | 19 | `entry_id`, `lineage_id`, `entry_type`, `engagement_id?`, `description_state` | `entry` · lineage_id | (20), 22, own | yes |
| `record.entry.superseded` | 19 | `entry_id` (new), `superseded_id`, `lineage_id`, `reason`, `remedy_id?`, `authorised_by_dr_id?` | `entry` · lineage_id | 18, (20), 22 | yes |
| `record.entry.visibility_changed` | 19 | `lineage_id`, `from`, `to` | `entry` · lineage_id | a/a only | yes |
| `record.letter.declined` | 19 | `request_id`, `reason_code`, `alternative` | `letter` · request_id | 17, (20), 22 | yes |
| `record.letter.requested` | 19 | `request_id`, `field_id`, `purpose` | `letter` · request_id | own | yes |
| `record.letter.signed` | 19 | `letter_id`, `request_id`, `entry_id`, `business_days_to_sign` | `letter` · request_id | 17, (20), 22 | yes |
| `record.letter.signer_assigned` | 19 | `request_id`, `signer_user_id`, `sign_by_on`, `reassignment_count` | `letter` · request_id | 22 | yes |
| `record.letter.withdrawn` | 19 | `request_id` | `letter` · request_id | a/a only | yes |
| `record.level.changed` | 19 | `level_assignment_id`, `practitioner_id`, `field_id`, `from_level`, `to_level`, `direction`, `source`, `remedy_id?`, `authorised_by_dr_id?` | `level` · practitioner_id + field_id | 14, 16, 18, (20), 22 | yes |
| `record.promotion.assigned` | 19 | `application_id`, `decider_kind`, `decision_due_on` | `promotion` · application_id | 22 | yes |
| `record.promotion.decided` | 19 | `application_id`, `outcome`, `target_level`, `dr_id`, `on_time` | `promotion` · application_id | 18, (20), 22 | yes |
| `record.promotion.submitted` | 19 | `application_id`, `field_id`, `target_level`, `requires_calibration` | `promotion` · application_id | 16, 22, own | yes |
| `record.promotion.withdrawn` | 19 | `application_id` | `promotion` · application_id | 22 | yes |
| `record.public_handle.changed` | 19 | `practitioner_id`, `status`, `is_indexable` | `public_handle` · practitioner_id | (20), a/a only | yes |
| `record.share_link.created` | 19 | `share_link_id`, `kind`, `item_count`, `expires_at`, `max_views` | `share_link` · share_link_id | (20), a/a only | yes |
| `record.share_link.revoked` | 19 | `share_link_id`, `by` | `share_link` · share_link_id | (20), a/a only | yes |
| `record.snapshot.requested` | 19 | `snapshot_id` | `snapshot` · snapshot_id | own | yes |
| `record.verify_code.revoked` | 19 | `verify_code_id`, `reason` | `verify_code` · verify_code_id | a/a only | yes |
| `ledger.metric.restated` | 20 | `restatement_id`, `metric_key`, `quarter`, `revision_no`, `cause` | `metric` · metric_key | 23, own | yes |
| `ledger.metric_computation.completed` | 20 | `computation_id`, `metric_key`, `definition_version_id`, `kind`, `status`, `period`, `as_of` | `metric_computation` · metric_key | 25 | yes |
| `ledger.metric_definition.revised` | 20 | `metric_key?`, `definition_version_id?`, `method_version_id?`, `change` (`approved`, `activated`, `published`, `retired`, `method_published`) | `metric_definition` · metric_key | a/a only | yes |
| `ledger.quarter.frozen` | 20 | `quarter_freeze_id`, `quarter`, `snapshot_sha256`, `public_snapshot_sha256`, `decision_record_id` | `quarter` · quarter | own | yes |
| `ledger.quarter.published` | 20 | `publication_id`, `quarter`, `revision_no`, `published_at` | `quarter` · quarter | 22, 23 | yes |
| `delivery.batch.accepted` | 21 | `batch_id`, `decision`, `item_count`, `accepted_at` | `batch` · batch_id | 13, 22 | yes |
| `delivery.batch.cancelled` | 21 | `batch_id`, `reason_code` | `batch` · batch_id | a/a only | yes |
| `delivery.batch.content_deleted` | 21 | `batch_id`, `deletion_receipt_id`, `object_count` | `batch` · batch_id | 22, 26 | yes |
| `delivery.batch.delivered` | 21 | `batch_id`, `project_id`, `ref`, `item_count`, `schema_version`, `standard_version_ids`, `manifest_sha256`, `acceptance_due_at` | `batch` · batch_id | 22 | yes |
| `delivery.batch.prepared` | 21 | `batch_id`, `project_id`, `item_count`, `kind` | `batch` · batch_id | 16 | yes |
| `delivery.batch.ready` | 21 | `batch_id`, `project_id`, `manifest_sha256` | `batch` · batch_id | 22 | yes |
| `delivery.batch.rework_requested` | 21 | `batch_id`, `failing_criterion_keys`, `affected_item_count` | `batch` · batch_id | 13, 16, 22 | yes |
| `delivery.batch.superseded` | 21 | `batch_id`, `superseded_by_batch_id`, `kind`, `diff_summary` counts | `batch` · batch_id | 13, 22 | yes |
| `delivery.datasheet.generated` | 21 | `batch_id`, `datasheet_id`, `version_no`, `content_sha256` | `datasheet` · batch_id | 22 | yes |
| `delivery.destination.failed` | 21 | `destination_id`, `provider_error_code` | `destination` · destination_id | 22 | yes |
| `delivery.destination.verified` | 21 | `destination_id`, `kind` | `destination` · destination_id | a/a only | yes |
| `delivery.schedule.revised` | 21 | `project_id`, `entry_ids`, `change` | `schedule` · project_id | 22 | yes |
| `comms.inbound_reply.received` | 22 | `inbound_message_id`, `target_type`, `target_id`, `recipient_user_id` | `inbound_reply` · inbound_message_id | 24 | yes |
| `comms.message.bounced` | 22 | `message_id`, `recipient_user_id`, `bounce_type`, `type_key` | `message` · message_id | 10, 14, 24 | yes |
| `comms.message.complained` | 22 | `message_id`, `recipient_user_id`, `type_key` | `message` · message_id | 14 | yes |
| `comms.message.delivered` | 22 | `message_id`, `channel`, `type_key`, `delivered_at` | `message` · message_id | (20), a/a only | yes |
| `comms.message.failed` | 22 | `message_id`, `priority_class`, `type_key`, `reason` | `message` · message_id | 24 | yes |
| `comms.message.sent` | 22 | `message_id`, `channel`, `type_key`, `recipient_user_id`, `subject_type`, `subject_id`, `decision_record_id?` | `message` · message_id | 18, (20), 25 | yes |
| `comms.notification.resolved` | 22 | `notification_id`, `resolve_key`, `resolved_by_event_id` | `notification` · notification_id | a/a only | yes |
| `comms.send_budget.threshold_reached` | 22 | `provider`, `period`, `used`, `limit`, `kind` (`alert_70`,`upgrade_trigger`,`exhausted`) | `send_budget` · provider + period | 22, own (staff alert type `staff.send_budget_threshold`, R-050) | yes |
| `comms.template.published` | 22 | `template_id`, `template_version_id`, `type_key`, `commitments`, `approver_role` | `template` · template_id | a/a only | yes |
| `comms.webhook.delivered` | 22 | `delivery_id`, `endpoint_id`, `event_type` (tenant) | `webhook` · endpoint_id | a/a only | yes |
| `comms.webhook.failed` | 22 | `delivery_id`, `endpoint_id`, `last_status_code` (tenant) | `webhook` · endpoint_id | a/a only | yes |
| `comms.webhook_endpoint.disabled` | 22 | `endpoint_id`, `reason` (tenant) | `webhook_endpoint` · endpoint_id | 22, 24, own | yes |
| `content.benchmark.published` | 23 | `benchmark_id`, `version_id` | `benchmark` · benchmark_id | 22 | yes |
| `content.consent.recorded` | 23 | `consent_id`, `consent_type`, `subject_kind` | `consent` · consent_id | a/a only | yes |
| `content.consent.revoked` | 23 | `consent_id`, `consent_type`, `subject_kind`, `subject_practitioner_id?`, `lab_org_id?` | `consent` · consent_id | a/a only | yes |
| `content.contribution.accepted` | 23 | `document_id`, `contribution_kind`, `consent_id` (v1; the practitioner is the envelope's `subject_practitioner_id`) | `contribution` · document_id | 17 | yes |
| `content.copy_gate.changed` | 23 | `gate_key`, `commitment_id`, `variant` | `copy_gate` · gate_key | 25 | yes |
| `content.diligence_document.published` | 23 | `document_id`, `category`, `series_key` | `diligence_document` · series_key | 22, 26 | yes |
| `content.document.published` | 23 | `document_id`, `version_id`, `type`, `route`, `field_id?`, `help_category?` | `document` · document_id | 22, 24 | yes |
| `content.document.retired` | 23 | `document_id`, `route`, `mode`, `successor_route?` | `document` · document_id | 24 | yes |
| `content.document_request.fulfilled` | 23 | `document_request_id`, `lab_org_id?` | `document_request` · document_request_id | 22 | yes |
| `content.document_request.submitted` | 23 | `document_request_id`, `lab_org_id?`, `request_type`, `due_at` | `document_request` · document_request_id | 22 | yes |
| `content.legal_document.effective` | 23 | `legal_document_key`, `version_id` | `legal_document` · legal_document_key | a/a only | yes |
| `content.legal_document.published` | 23 | `legal_document_key`, `version_id`, `version_label`, `effective_on`, `is_material`, `audience`, `decision_record_id?` | `legal_document` · legal_document_key | 22 | yes |
| `content.open_door.forwarded` | 23 | `press_request_id`, `practitioner_ids[]` (recipients only) | `open_door` · press_request_id | 22 | yes |
| `content.press_request.submitted` | 23 | `press_request_id`, `request_kind`, `field_id?`, `deadline_on?` | `press_request` · press_request_id | 22 | yes |
| `content.subscription.pending` | 23 | `subscription_id`, `topic` | `update_subscription` · subscription_id | 22 | yes |
| `support.account_team.changed` | 24 | `lab_org_id` (tenant), `slot`, `project_id?`, `change` | `account_team` · lab_org_id | 22 | yes |
| `support.advocate.assigned` | 24 | `practitioner_id`, `advocate_staff_member_id`, `reason_code` | `advocate` · practitioner_id | 22 | yes |
| `support.advocate.case_notified` | 24 | `practitioner_id`, `advocate_staff_member_id`, `account_review_id` | `advocate` · practitioner_id | 22 | yes |
| `support.privacy_request.decided` | 24 | `privacy_request_id`, `outcome`, `decision_record_id` | `privacy_request` · privacy_request_id | 22 | yes |
| `support.privacy_request.extended` | 24 | `privacy_request_id`, `new_due_at`, `decision_record_id` | `privacy_request` · privacy_request_id | a/a only | yes |
| `support.privacy_request.opened` | 24 | `privacy_request_id`, `ref`, `request_type`, `regime`, `subject_practitioner_id?`, `due_at` | `privacy_request` · privacy_request_id | 22 | yes |
| `support.ticket.assigned` | 24 | `ticket_id`, `assignee_staff_id`, `team` | `ticket` · ticket_id | 22 | yes |
| `support.ticket.escalated` | 24 | `ticket_id`, `ref`, `target_kind`, `target_module`, `subject_practitioner_id?`, `tenant_id?` | `ticket` · ticket_id | 22 | yes |
| `support.ticket.opened` | 24 | `ticket_id`, `ref`, `audience`, `route_key`, `priority?`, `lab_org_id?` (tenant), `requester_user_id?`, `links[] {kind, id}`, `clock_id`, … | `ticket` · ticket_id | 22 | yes |
| `support.ticket.overdue` | 24 | `ticket_id`, `ref`, `clock_id`, `escalated_role`, `tenant_id?` | `ticket` · ticket_id | 22 | yes |
| `support.ticket.rated` | 24 | `ticket_id`, `score`, `resolution_no`, `route_key` | `ticket` · ticket_id | a/a only | yes |
| `support.ticket.reopened` | 24 | `ticket_id`, `ref`, `clock_id` | `ticket` · ticket_id | a/a only | yes |
| `support.ticket.replied` | 24 | `ticket_id`, `ref`, `message_id`, `author_kind`, `is_first_human_reply`, `status_after` | `ticket` · ticket_id | 22 | yes |
| `support.ticket.resolved` | 24 | `ticket_id`, `ref`, `resolution_code`, `resolution_no`, `reopen_until` | `ticket` · ticket_id | 22 | yes |
| `ops.case.closed` | 25 | case_id, outcome, decision_record_id | `case` · case_id | 16, 17, 18, (20) | yes |
| `ops.case.fraud_finding_recorded` | 25 | case_id, fraud_finding_id, pay_line_ids, amount, decision_record_id | `case` · case_id | 17, 18, (20) | yes |
| `ops.case.fraud_finding_reversed` | 25 | case_id, fraud_finding_id, reverses_decision_record_id | `case` · case_id | 17, (20) | yes |
| `ops.case.opened` | 25 | case_id, case_type, origin, lab_org_id | `case` · case_id | a/a only | yes |
| `ops.case.restriction_approved` | 25 | case_id, proposal_id, account_review_id, restriction_id, decision_record_id | `case` · case_id | 16, (20) | yes |
| `ops.case.restriction_proposed` | 25 | case_id, proposal_id, scope, pay_effect | `case` · case_id | 22 | yes |
| `ops.commitment.claimability_changed` | 25 | commitment_code, from, to, event_kind | `commitment` · commitment_code / param_key | (20), 22, 23 | yes |
| `ops.commitment.parameter_changed` | 25 | commitment_code, param_key, version_no, effective_from, is_weakening, decision_record_id | `commitment` · commitment_code / param_key | 17, (20) | yes |
| `ops.enforcement_test.failed` | 25 | control_key, test_name, environment, commit_sha | `enforcement_test` · control_key | 22 | yes |
| `ops.moderation.action_published` | 25 | report_id, action, rule | `moderation` · report_id | a/a only | yes |
| `ops.protected.cap_reached` | 25 | practitioner_id, period (`day`,`week`), reset_at | `protected` · practitioner_id | 15, 22 | yes |
| `ops.protected.opted_in` | 25 | practitioner_id, categories | `protected` · practitioner_id | 14, 15 | yes |
| `ops.protected.settings_changed` | 25 | practitioner_id, categories | `protected` · practitioner_id | 14, 15 | yes |
| `ops.protected.stepped_away` | 25 | practitioner_id, source_page_id | `protected` · practitioner_id | 14, 15, 22 | yes |
| `ops.protective_lock.applied` | 25 | lock_id, trigger, decision_record_id | `protective_lock` · lock_id | 10, 15, 17, 22 | yes |
| `ops.protective_lock.released` | 25 | lock_id | `protective_lock` · lock_id | 10, 15, 17, 22 | yes |
| `ops.protective_lock.reviewed` | 25 | lock_id, outcome, recovery_requirements | `protective_lock` · lock_id | 10, 22 | yes |
| `ops.signal.dismissed` | 25 | signal_id, reason_code, decision_record_id | `signal` · signal_id | a/a only | yes |
| `ops.signal.recorded` | 25 | signal_id, signal_type, severity, source_kind, rule_key, rule_version | `signal` · signal_id | 22, 24 | yes |
| `ops.welfare_request.acknowledged` | 25 | welfare_request_id | `welfare_request` · welfare_request_id | 22 | yes |
| `ops.welfare_request.opened` | 25 | welfare_request_id, kind | `welfare_request` · welfare_request_id | 22, 24 | yes |
| `ops.welfare_request.referred` | 25 | welfare_request_id, referral_id, sessions_offered | `welfare_request` · welfare_request_id | 17 | yes |
| `platform.config_parameter.changed` | 26 | `key`, `version_no`, `effective_from`, `decision_record_id` | `config_parameter` · key | own | yes |
| `platform.feature_flag.changed` | 26 | `key`, `version_no`, `kind` | `feature_flag` · key | own | yes |
| `platform.file.scanned` | 26 | `file_id`, `owner_module`, `owner_type`, `owner_id`, `result` (`clean`, `blocked`), `detail_code` | `file` · file_id | 11, 12, 15 | yes |
| `platform.incident.updated` | 26 | `incident_id`, `ref`, `status`, `impact`, `affected_components`, `started_at`, `resolved_at`, `work_log_credit`, `affects_tenant_data`, … | `incident` · incident_id | 15, 22, 24, own | yes |
| `platform.maintenance_window.changed` | 26 | `window_id`, `status`, `starts_at`, `ends_at`, `expected_end_at`, `affected_hosts`, `affected_components`, `deadline_shift_seconds` | `maintenance_window` · window_id | 15, 22 | yes |
| `platform.retention.executed` | 26 | `receipt_id`, `category_code`, `owner_module`, `lab_org_id` (null when the batch is not a tenant's), `subject_practitioner_id` (null when the batch is not one practitioner's), `object_ids[]` (≤ 500), `row_count` | `retention` · receipt_id | 15, own | yes |
| `platform.signing_key.compromised` | 26 | `key_ref`, `purpose` (`record`, `artifact`), `compromised_at` | `signing_key` · `app.uuid_v5('platform.signing_key', key_ref)` | 19, 21 | yes |
| `platform.signing_key.rotated` | 26 | `key_ref`, `purpose`, `retired_key_ref`, `fingerprint_sha256` | `signing_key` · `app.uuid_v5('platform.signing_key', key_ref)` | a/a only | yes |
| `platform.sla_clock.at_risk` | 26 | `clock_id`, `clock_code`, `subject_type`, `subject_id`, `due_at` | `sla_clock` · clock_id | 16, 17, 18, 19, 22, 24, 25 | yes |
| `platform.sla_clock.breach_explained` | 26 | `clock_id`, `reason_code` (no note) | `sla_clock` · clock_id | (20), a/a only | yes |
| `platform.sla_clock.breached` | 26 | `clock_id`, `clock_code`, `subject_type`, `subject_id`, `due_at`, `breached_at`, `commitment_ids` | `sla_clock` · clock_id | 12, 16, 17, 18, 19, 22, 24, 25 | yes |
| `platform.sla_clock.paused` | 26 | `clock_id`, `clock_code`, `subject_type`, `subject_id`, `reason_code`; the Decision Record id is on the outbox envelope and not in the payload | `sla_clock` · clock_id | 25 | yes |
| `platform.sla_clock.resumed` | 26 | `clock_id`, `subject_type`, `subject_id`, `due_at` | `sla_clock` · clock_id | 25 | yes |
| `platform.sla_clock.started` | 26 | `clock_id`, `clock_code`, `definition_version`, `subject_type`, `subject_id`, `lab_org_id` (null for a clock with no tenant, such as a lead or a practitioner's appeal), `due_at`, `target_value`, `target_unit` | `sla_clock` · clock_id | 25 | yes |
| `platform.sla_clock.stopped` | 26 | `clock_id`, `clock_code`, `subject_type`, `subject_id`, `outcome`, `stop_reason`, `stopped_at` | `sla_clock` · clock_id | (20), 25 | yes |

---

## 4. Producer → consumer flows by domain cluster

Each diagram shows the events that move work between modules in one cluster. Solid arrows are handlers in the consumer's §5.4, including those assigned by `35` §3.2 (labelled with the R-id). The dashed "no handler" arrows of the first draft were resolved by `35` R-032 to R-069: each became a solid arrow or was struck. Kernel commands that run synchronously inside the caller's transaction (`03` §2.6 rule 3) are drawn as dotted lines labelled "sync kernel"; they are not events. Notifications to 22 are shown only where they drive a rights message; §4.6 covers 22 as a whole.

### 4.1 Supply and admission (10, 11, 12, 14, 15, 16, 18, 19)

```mermaid
flowchart LR
  M10["10 IAM"]
  M11["11 Profile"]
  M12["12 Vetting"]
  M14["14 Staffing"]
  M15["15 Work"]
  M16["16 Quality"]
  M18["18 Standing"]
  M19["19 Record"]
  M22["22 Comms"]
  M10 -->|"iam.user.created"| M11
  M11 -->|"profile.practitioner.created"| M12
  M11 -->|"profile.practitioner.created"| M10
  M11 -->|"profile.credential.*, identity_verification.*, work_authorisation.declared"| M12
  M11 -->|"profile.credential.verified, expired, availability.changed"| M14
  M12 -->|"vetting.qualification_attempt.started"| M15
  M15 -->|"work.brief.submitted, voided, returned, reported"| M12
  M16 -->|"quality.review.approved"| M12
  M12 -->|"vetting.application.decided"| M14
  M12 -->|"vetting.application.decided"| M18
  M12 -->|"vetting.application.decided"| M22
  M14 -->|"staffing.panel_membership.admitted, waitlisted"| M12
  M14 -->|"staffing.panel_membership.admitted"| M19
  M14 -->|"staffing.panel_membership.admitted, waitlisted: S-25.5, S-25.7 per R-036"| M22
  M14 -->|"staffing.panel.intake_changed"| M12
  M12 -->|"vetting.qualification_result.issued"| M19
  M12 -->|"vetting.qualification_result.issued"| M14
  M16 -->|"quality.challenge.decided"| M12
  M18 -->|"standing.appeal.decided"| M12
  M12 -->|"vetting.jurisdiction.eligibility_changed"| M14
```

The admission message is the one open rights-path conflict in this cluster: 22 still sends S-25.5 and S-25.7 from `vetting.application.decided`, while 12 and 14 agree it must come from the panel-membership events so a capacity race cannot produce "admitted" followed by "waitlisted" (§11 X-6, blocks MVP).

### 4.2 Labs, engagements and staffing (13, 14 with 10, 15, 16, 17, 18, 19, 21, 23, 24)

```mermaid
flowchart LR
  M10["10 IAM"]
  M13["13 Labs"]
  M14["14 Staffing"]
  M15["15 Work"]
  M16["16 Quality"]
  M17["17 Pay"]
  M18["18 Standing"]
  M19["19 Record"]
  M21["21 Delivery"]
  M23["23 Content"]
  M24["24 Support"]
  M13 -->|"labs.lab_org.created"| M10
  M13 -->|"labs.lab_org.created"| M24
  M13 -->|"labs.engagement.opened, closed"| M14
  M13 -->|"labs.engagement.opened, closed"| M23
  M13 -->|"labs.engagement.opened"| M19
  M13 -->|"labs.engagement.closed"| M15
  M13 -->|"labs.engagement.rate_raised, engagement_notice.issued"| M14
  M14 -->|"staffing.panel_spec.confirmed"| M13
  M16 -->|"quality.pilot.decided"| M13
  M16 -->|"quality.pilot.decided"| M14
  M13 -->|"labs.project.paused, resumed, phase_changed"| M14
  M13 -->|"labs.project.paused, resumed"| M15
  M13 -->|"labs.project.phase_changed, sow.signed"| M21
  M13 -->|"labs.project.phase_changed, workflow_version.saved"| M16
  M13 -->|"labs.standard_release.effective"| M15
  M13 -->|"labs.standard_release.effective"| M16
  M14 -->|"staffing.placement.started, rate_raised, ended"| M15
  M14 -->|"staffing.placement.started, ended"| M16
  M14 -->|"staffing.placement.started, extended, ended"| M19
  M14 -->|"staffing.placement.ending_notice_issued, amended, withdrawn"| M17
  M14 -->|"staffing.placement.ending_notice_issued, amended, ended"| M18
  M14 -->|"staffing.placement.ending_notice_issued"| M13
```

### 4.3 Work, quality, delivery and lab billing (15, 16, 21, 13, 23, 25)

```mermaid
flowchart LR
  M13["13 Labs billing"]
  M15["15 Work"]
  M16["16 Quality"]
  M21["21 Delivery"]
  M23["23 Content"]
  M25["25 Ops"]
  M15 -->|"work.brief.submitted, resubmitted, item.authored"| M16
  M15 -->|"work.brief.voided, problem_report.submitted, work_session.closed"| M16
  M16 -->|"quality.submission.sampled, accepted"| M15
  M16 -->|"quality.review.rework_requested, challenge.decided, item.finalised"| M15
  M16 -->|"quality.calibration_round.issued: IssueCalibrationBriefs per R-037"| M15
  M16 -->|"quality.review.started, challenge.assigned, adjudication.assigned: OpenReviewSession; ceiling_sample.requested per R-038, R-047"| M15
  M16 -->|"quality.item.finalised, agreement.computed, investigation.finding_recorded"| M21
  M21 -->|"delivery.batch.prepared"| M16
  M21 -->|"delivery.batch.rework_requested, prepared per R-041"| M16
  M16 -->|"quality.agreement.computed"| M23
  M15 -->|"work.brief.submitted"| M13
  M16 -->|"quality.item.finalised, lab_issue.resolved"| M13
  M21 -->|"delivery.batch.accepted"| M13
  M21 -->|"delivery.batch.superseded, rework_requested per R-041"| M13
  M16 -->|"quality.investigation.finding_recorded"| M25
  M15 -->|"work.problem_report.submitted, work_session.closed"| M25
```

### 4.4 Pay (17 and every module that changes what a practitioner is owed)

```mermaid
flowchart LR
  M10["10 IAM"]
  M11["11 Profile"]
  M14["14 Staffing"]
  M15["15 Work"]
  M16["16 Quality"]
  M17["17 Pay"]
  M18["18 Standing"]
  M22["22 Comms"]
  M25["25 Ops"]
  M26["26 Platform"]
  M15 -->|"work.work_session.closed, brief.submitted, brief.voided, time_correction.decided"| M17
  M15 -->|"work.work_session.credited: AccrueOutageCredit per R-046"| M17
  M16 -->|"quality.submission.accepted, challenge.decided, calibration_round.completed"| M17
  M16 -->|"quality.submission.not_accepted per R-039"| M17
  M14 -->|"staffing.placement.ending_notice_issued, amended, withdrawn, referral.qualified"| M17
  M18 -->|"standing.account_review.opened, decided, appeal.submitted, decided"| M17
  M25 -->|"ops.case.fraud_finding_recorded, fraud_finding_reversed, case.closed"| M17
  M25 -->|"ops.protective_lock.applied, released, welfare_request.referred per R-043, R-046"| M17
  M10 -->|"iam.account_deletion.scheduled, cancelled, completed"| M17
  M11 -->|"profile.work_authorisation.declared"| M17
  M26 -->|"platform.sla_clock.at_risk, breached"| M17
  M17 -->|"pay.cycle.closed starts PayRunWorkflow"| M17
  M17 -->|"pay.statement.published, payout.succeeded, failed, pay_run.late, hold.created"| M22
  M17 -->|"pay.dispute.decided, hold.created, released, late_compensation.issued"| M18
  M17 -->|"pay.pay_run.approved, sent, late"| M26
  M17 -->|"pay.balance.settled"| M10
  M17 -->|"pay.payout_method.ready"| M14
  M17 -->|"pay.pay_line.accrued"| M15
  M17 -->|"pay.pay_line.accrued"| M11
```

Money-moving links that are dashed are the highest-priority items in §11.2: an unhandled `work.work_session.credited` loses outage credit (C1, D-35), and an unhandled `ops.protective_lock.applied` leaves payouts flowing to a locked account.

### 4.5 Accountability: Standing, Record, Ops and access (18, 19, 25 with 10, 12, 14, 15, 16, 17, 22, 24)

```mermaid
flowchart LR
  M10["10 IAM"]
  M11["11 Profile"]
  M14["14 Staffing"]
  M15["15 Work"]
  M16["16 Quality"]
  M17["17 Pay"]
  M18["18 Standing"]
  M19["19 Record"]
  M22["22 Comms"]
  M24["24 Support"]
  M25["25 Ops"]
  M26["26 Platform"]
  M25 -.->|"sync kernel: OpenAccountReview, ImposeRestriction, RecordDecision"| M18
  M16 -->|"quality.investigation.finding_recorded"| M25
  M11 -->|"profile.credential.forgery_suspected, identity_verification.failed"| M25
  M18 -->|"standing.restriction.imposed, lifted"| M14
  M18 -->|"standing.restriction.imposed, lifted"| M15
  M18 -->|"standing.restriction.imposed, lifted"| M16
  M18 -->|"standing.restriction.imposed, lifted, account_review.opened, decided, appeal.decided"| M19
  M18 -->|"standing.status.changed"| M10
  M18 -->|"standing.account_review.opened"| M24
  M18 -->|"standing.account_review.opened, decided, restriction.imposed: SyncCaseStage per R-048"| M25
  M18 -->|"standing.appeal.submitted, decided, restriction.lifted"| M25
  M19 -->|"record.level.changed, promotion.decided, entry.superseded"| M18
  M19 -->|"record.level.changed"| M16
  M19 -->|"record.level.changed"| M14
  M25 -->|"ops.case.fraud_finding_recorded, case.closed"| M18
  M25 -->|"ops.protected.opted_in, stepped_away, cap_reached"| M15
  M25 -->|"ops.protected.opted_in, stepped_away"| M14
  M25 -->|"ops.protective_lock.released, reviewed per R-043"| M10
  M25 -->|"ops.protective_lock.applied"| M10
  M22 -->|"comms.message.sent: DR snapshot check"| M18
  M22 -->|"comms.message.sent: SLA-LOCK-NOTIFY stop"| M25
  M10 -->|"iam.staff_access.revoked, expired"| M18
  M10 -->|"iam.staff_access.granted, revoked, expired, break_glass.invoked"| M25
  M18 -->|"standing.chain.verification_failed: OpenIntegrityIncident per R-050"| M26
```

### 4.6 Notifications, support, content and the Ledger (22, 23, 24, 20, 25)

```mermaid
flowchart LR
  ALL["Producers 10 to 26<br/>64 subscribed event types"]
  M10["10 IAM"]
  M14["14 Staffing"]
  M18["18 Standing"]
  M20["20 Ledger"]
  M22["22 Comms"]
  M23["23 Content"]
  M24["24 Support"]
  M25["25 Ops"]
  ALL -->|"facts for S-25 to S-30 notices and outbound lab webhooks"| M22
  M22 -->|"comms.inbound_reply.received, message.bounced, message.failed"| M24
  M22 -->|"comms.webhook_endpoint.disabled per R-056"| M24
  M22 -->|"comms.message.bounced, complained"| M14
  M22 -->|"comms.message.bounced per R-049"| M10
  M24 -->|"support.ticket.replied, resolved"| M22
  M18 -->|"standing.account_review.opened"| M24
  M23 -->|"content.document.published, retired"| M24
  M23 -->|"content.legal_document.published, press_request.submitted, document_request.submitted"| M22
  M25 -->|"ops.commitment.claimability_changed"| M23
  M23 -->|"content.copy_gate.changed"| M25
  M20 -->|"ledger.quarter.published, metric.restated"| M23
  M20 -->|"ledger.metric_computation.completed"| M25
  M20 -->|"ledger.quarter.frozen, metric.restated: render Workflow"| M20
  M25 -->|"ops.welfare_request.acknowledged"| M22
```

### 4.7 Platform kernel events and account-deletion fan-out (26, 10)

```mermaid
flowchart LR
  M26["26 Platform"]
  CLK["platform.sla_clock.*"]
  FILE["platform.file.scanned"]
  RET["platform.retention.executed"]
  INC["platform.incident.updated"]
  DEL["iam.account_deletion.completed"]
  M10["10 IAM"]
  M17["17 Pay"]
  M21["21 Delivery"]
  OWN["Subscribing modules<br/>per the section 3 rows"]
  M25["25 Ops queue projection"]
  M22["22 Comms"]
  ER["Registered erasers 11, 12, 13, 14, 15, 16, 17, 18, 19, 22, 23, 24, 25, 26<br/>each writes RecordDeletionReceipt"]
  M26 --> CLK
  CLK --> OWN
  CLK --> M25
  CLK --> M22
  M26 --> FILE
  FILE -->|"owner_module filter"| OWN
  M26 --> RET
  RET -->|"MarkContentDeleted"| OWN
  M26 --> INC
  INC -->|"outage credit in 15, incident tagging in 24, L-20 profile in 26"| OWN
  M17 -->|"pay.pay_run.approved, sent, late"| M26
  M21 -->|"delivery.batch.content_deleted"| M26
  M10 --> DEL
  DEL --> ER
  ER -->|"receipts per closure_id"| CONF["iam.confirm_account_erasures<br/>emits iam.account_deletion.erasure_confirmed"]
```

---

## 5. Outbox, relay and consumer receipts end to end

Tables, state machines and the relay SQL are specified in `26_platform.md` §2.2, §3.1–§3.2 and §4.1–§4.4. This section joins them into one picture, records how 26 changed ADR-0003, and adds the rules that only become visible across modules (filtered subscriptions, per-consumer limits, queue topology, capacity).

### 5.1 ADR-0003 as amended by 26 Platform

**Resolved by `35` R-133: ADR-0003 is superseded by ADR-0020**, which adopts the right-hand column below (insert-only `platform.outbox_events` plus `platform.outbox_pending`, `(recorded_at, id)` relay with `FOR UPDATE SKIP LOCKED` and a 60 s lease, consumer-side ordering, event IDs only in queue messages, the receipt as the first statement of the handler's transaction, `platform.job_runs`, one Cron Trigger running `RelayOutbox` and `DispatchDueJobs` over `platform.schedules`, DLQ → `MarkConsumerDead` and `RequestEventReplay`, after-commit nudge for `is_urgent` events). The table is kept as the record of what changed (§11 X-14).

| # | ADR-0003 as written (8 Oct 2026) | As designed in 26 and used here | Why |
|---|---|---|---|
| 1 | `platform.outbox_events` "append-only apart from `relayed_at`"; the relay sets `relayed_at` | `outbox_events` is **strictly insert-only**; a separate ephemeral work table **`platform.outbox_pending`** (event ID, `recorded_at`, `available_at`, lease columns, `relay_attempts`) is written in the same transaction by `platform.append_outbox()` and deleted when the event is handed to the queue | An "append-only except one column" table cannot use `platform.forbid_mutation()` and needs an UPDATE grant on a ledger (`00` §8.2); the pending table also gives back-off and leases without touching the ledger |
| 2 | Relay reads in `(aggregate_id, seq)` order | Relay claims in **`(recorded_at, event_id)`** order with `FOR UPDATE SKIP LOCKED` and a 60 s lease; **per-aggregate order is enforced at the consumer** by the ordering guard (`26` §4.1 step 6) | Cloudflare Queues does not preserve order across batches and retries, so relay order alone cannot guarantee consumer order; reading by aggregate would also starve recent aggregates behind a busy one |
| 3 | The relay sends the events to the queue | The relay sends **event IDs only**; payloads stay in Postgres and `DeliverEvent` loads them | Messages stay tiny (one queue operation each), no personal or tenant data ever sits in the queue, and a payload is read from the system of record at delivery time |
| 4 | Consumers record `(consumer, event_id)` in `platform.consumer_receipts` "before acting" | The receipt row is inserted **inside the handler's own transaction** as its first statement; handler writes and the `processed` receipt commit together, failures are recorded in a separate short transaction (`failing`, attempts, error ref) | A receipt committed before acting would turn a crash into a lost effect; one shared transaction makes "processed" mean "effects committed" (`26` PLT-3) |
| 5 | Run records in `jobs.runs` | **`platform.job_runs`** (schema per module, `00` §6) with `uq_job_runs__job_name__idempotency_key__attempt` | Naming rule; the unique key is the dispatcher's double-run guard (`26` PLT-6) |
| 6 | Several Cron Triggers (relay, clock sweep, backup, anchor, retention, pay-run kickoff) | **One** Cron Trigger `* * * * *` on `pantheons-jobs` runs `RelayOutbox` and `DispatchDueJobs`; every schedule is a row in **`platform.schedules`** declared in code (`jobs.ts`) and synced at deploy | Fits the 5-cron Workers Free limit, adding a job needs no Worker redeploy, every run lands in `job_runs`, and two-person rules apply to critical schedules (`26` PLT-7) |
| 7 | DLQ "alerts through Sentry and Better Stack" | DLQ consumer runs `MarkConsumerDead` (receipt `dead` per subscriber without a `processed` receipt), alerts, raises the A-01 tile, pages the founder for commitment-critical consumers; staff replay with `RequestEventReplay` | Dead letters must be visible per consumer and replayable without touching consumers that succeeded |
| 8 | Pay-run heartbeat only | **Six** Better Stack heartbeats: dispatcher (also covers relay lag), pay run, `platform.sweep_clocks`, DR anchoring, `platform.execute_retention`, nightly backup (`26` §4.4 step 5; heartbeat naming fixed in §11 X-13) | Each commitment-critical job must page when silent, not only when failing |
| 9 | — | **After-commit nudge**: events marked `is_urgent` trigger one relay pass through the `RELAY` service binding right after commit | Sign-in follow-ups, protective locks and payout failures should not wait up to a minute; losing the nudge only costs that minute |
| 10 | Four Workflows | Workflows are named after the job that starts them (§9.3); 26 adds `DataExportWorkflow`, `AuditExportWorkflow`, `RetentionWorkflow`, `SecurityPackWorkflow` | One naming rule for jobs and Workflows (§11 X-15) |

### 5.2 The pipeline at a glance

```mermaid
flowchart TB
  subgraph APP["Next.js monolith on Workers"]
    CMD["Module command<br/>ctx.emit"]
    API["POST /api/jobs/platform.deliver_event<br/>signed job token, actor system"]
    SUBS["Subscriber registry<br/>each module subscribers.ts"]
    WH["/api/webhooks/:provider<br/>verify signature, store raw"]
  end
  subgraph PG["Supabase Postgres"]
    OE[("platform.outbox_events<br/>insert-only ledger")]
    OP[("platform.outbox_pending<br/>relay work table")]
    CR[("platform.consumer_receipts<br/>consumer x event")]
    WI[("platform.webhook_inbox<br/>insert-only")]
    JR[("platform.job_runs")]
  end
  subgraph JOBS["pantheons-jobs Worker"]
    CRON["Cron every minute"]
    RELAY["RelayOutbox<br/>claim, sendBatch, delete"]
    QC["Queue consumer domain-events"]
    DLQC["DLQ consumer<br/>MarkConsumerDead"]
    WHC["Queue consumer webhooks"]
    WF["Workflows"]
  end
  CMD -->|"append_outbox in the command transaction"| OE
  CMD --> OP
  CMD -.->|"is_urgent nudge after commit"| RELAY
  CRON --> RELAY
  RELAY --> OP
  RELAY -->|"event ids"| QD["Queue domain-events"]
  QD --> QC
  QC --> API
  API --> SUBS
  SUBS -->|"handler writes plus processed receipt, one transaction per subscriber"| CR
  SUBS -.->|"start after commit, instance id from event id"| WF
  QD -->|"after max retries"| DLQ["Queue domain-events-dlq"]
  DLQ --> DLQC
  DLQC --> CR
  WH --> WI
  WH -->|"inbox id"| QW["Queue webhooks"]
  QW --> WHC
  WHC -->|"provider ACL maps payload to a module command"| API
  CRON -->|"DispatchDueJobs"| JR
```

### 5.3 Producer side

1. A command calls `ctx.emit(type, payload, opts)`. The wrapper fills the envelope from the actor context (`00` §9.1): `actor`, `correlation_id`, `causation_id` (the event being handled, when the command runs inside a subscriber), `tenant_id`, `subject_practitioner_id`, and `decision_record_id` when `ctx.recordDecision()` ran earlier in the same command.
2. The payload is parsed with the event's registered zod schema in TypeScript, then `platform.append_outbox(...)` (security definer, `EXECUTE` granted to every `writer_<schema>`) checks `pii`, takes `pg_advisory_xact_lock(hashtext(aggregate_type), hashtext(aggregate_id::text))`, allocates `aggregate_seq = max + 1`, inserts `outbox_events` and `outbox_pending`. Rollback removes both (`26` PLT-1).
3. Commands that write a DR emit after `RecordDecision` so the event carries the DR ID; 18 additionally emits `standing.decision.recorded` from inside `RecordDecision`.
4. Urgent events (`is_urgent = true`): `iam.user.created`/sign-in follow-ups, `profile.practitioner.created`, `standing.restriction.imposed`, `pay.payout.failed`, and (**proposed**) `ops.protective_lock.applied`, whose 10 consumer revokes sessions and should not wait for the next minute.

```ts
// Module events.ts: the registry the CI check reads (sketch)
export const payEvents = defineEvents('pay', {
  'pay.statement.published': { version: 1, aggregate: 'statement', pii: 'pseudonymous',
    schema: z.object({ statement_id: TypedId('stm'), ref: z.string(), cycle_id: TypedId('cyc').nullable(),
      net: Money, scheduled_pay_on: CivilDate }) },
});
// Inside a command
await ctx.emit('pay.statement.published', { statement_id, ref, cycle_id, net, scheduled_pay_on },
  { aggregateId: statement_id });
```

### 5.4 Relay

The minute tick (and every nudge) runs one `RelayOutbox` pass (`26` §4.1 step 3):

```sql
-- claim (lease 60 s), oldest first
update platform.outbox_pending
   set claimed_until = now() + interval '60 seconds', claim_token = $token
 where event_id in (
   select event_id from platform.outbox_pending
    where available_at <= now() and (claimed_until is null or claimed_until < now())
    order by recorded_at, event_id
    limit $relay_batch_size
    for update skip locked)
returning event_id;
-- after queue.sendBatch(ids) succeeds (<= 100 per call):
delete from platform.outbox_pending where claim_token = $token;
-- on send failure:
update platform.outbox_pending
   set relay_attempts = relay_attempts + 1,
       available_at = now() + least(power(2, relay_attempts + 1), 300) * interval '1 second',
       claimed_until = null, claim_token = null
 where claim_token = $token;
```

Guarantees: at-least-once hand-off (a crash between send and delete re-sends; receipts make it harmless); no event is lost while Postgres holds it; lag is observable as the age of the oldest pending row (alarm at `platform.relay_lag_alert_seconds` = 300, which also withholds the dispatcher heartbeat).

### 5.5 Delivery, receipts and the ordering guard

`platform.deliver_event` receives one queue message per event and runs every subscriber registered for the event's type and version, each in its own transaction as actor `system` with `job = <consumer>`.

```mermaid
flowchart TB
  START["DeliverEvent event id"] --> LOAD["Load envelope and payload from outbox_events"]
  LOAD --> EACH{"For each subscriber of type and version"}
  EACH --> FILT{"Filter predicate on envelope and payload matches"}
  FILT -->|"no"| NEXT["Skip, no receipt"]
  FILT -->|"yes"| ORD{"ordered and an earlier event of the same aggregate<br/>that passes this filter lacks processed or dead receipt"}
  ORD -->|"yes, waited under 900 s"| DEFER["deferred: retry message in 30 s"]
  ORD -->|"yes, waited over 900 s"| WARN["log ordering warning and continue"]
  ORD -->|"no"| TX["Begin transaction<br/>insert receipt processed on conflict<br/>update only from failing or replay_requested"]
  WARN --> TX
  TX -->|"no row returned"| DUP["Already processed: rollback, skip"]
  TX -->|"row returned"| H["Run handler: module commands, own writes, emit events"]
  H -->|"ok"| COMMIT["Commit handler writes and receipt together"]
  H -->|"retryable error"| FAIL["Rollback; separate transaction:<br/>receipt failing, attempts plus 1, error ref"]
  H -->|"poison error"| POI["Rollback; receipt failing with poison flag<br/>dead after poison_max_attempts"]
  COMMIT --> NEXT
  FAIL --> NEXT
  POI --> NEXT
  DUP --> NEXT
  NEXT --> EACH
  EACH -->|"all done"| ACK{"Any failed or deferred"}
  ACK -->|"no"| A1["ack message"]
  ACK -->|"yes"| A2["message.retry with delay min 30 x 2 pow attempts, 3600 s"]
```

Subscriber registration (shape adopted by `35` R-134, R-135 and ADR-0022; 26 names `subscribers.ts`, this fixes its fields):

```ts
export const paySubscribers = defineSubscribers('pay', [
  {
    consumer: 'pay.accrue_work_time',            // <module>.<handler>, the receipt key
    on: ['work.work_session.closed@1'],          // type@version, resolved against producer registries in CI
    ordered: true,                               // ordering guard per aggregate (default true)
    filter: null,                                // declarative predicate, also applied by the ordering guard
    maxAttempts: 10,                             // <= platform.consumer_max_attempts (queue max_retries)
    critical: 'C5',                              // dead letter pages the founder
    handler: accrueWorkTime,                     // (tx, event) => Result
  },
]);
```

Rules added here:

1. **Filtered subscriptions** (adopted by `35` R-135, MVP-blocking). Several consumers want a subset of an event type (`platform.file.scanned` by `owner_module`, `platform.sla_clock.*` by `clock_code`, `work.brief.submitted` with purpose `qualification`). A filtered-out event writes no receipt, so the ordering guard must apply the **same filter** when it looks for earlier unprocessed events; otherwise every filtered consumer would wait 900 s behind events it will never process. Filters are therefore declarative (envelope fields and payload keys with equality or `in`) so the guard can evaluate them in SQL (**proposed**, §11 X-17).
2. **Per-consumer attempt limits.** The queue's `max_retries` (10) applies to the whole message. A consumer that wants fewer attempts (22's `comms.notify` says 8) declares `maxAttempts`; `DeliverEvent` marks that consumer `dead` once its receipt reaches the limit and treats it as done for the ack decision (§11 X-16; adopted by `35` R-134: per-consumer `maxAttempts ≤ 10` from `platform.consumer_max_attempts`, enforced by `DeliverEvent`; 22's `comms.notify` uses 8).
3. **Handlers may emit events.** Events emitted by a handler carry `causation_id = <handled event id>` and the same `correlation_id`, so A-29 can show the whole cascade from one user action.
4. **Long work never runs inline.** A handler that needs minutes or waits starts a Workflow after its transaction commits with instance ID `<consumer>:<event_id>`, so a redelivery cannot start a second instance (`26` §4.1 step 10).
5. **Concurrency.** The queue consumer processes batches of up to 10 messages (`max_batch_timeout` 5 s) and calls `deliver_event` per message; subscriber transactions for different aggregates run in parallel, and the receipt's unique index serialises any duplicate delivery of the same event.

### 5.6 Receipt states

`consumer_receipts` is the only mutable table in the pipeline; its state machine is `26` §3.1. Summary of what each state means to an operator on A-29:

| State | Meaning | Who moves it | Visible where |
|---|---|---|---|
| (no row) | Not yet delivered to this consumer, or filtered out | — | — |
| `processed` | The consumer's writes committed with this receipt | `DeliverEvent` | A-29 per event |
| `failing` | Last attempt failed; `attempts`, `last_error_code`, `last_error_ref` (ERR-…) set | `DeliverEvent` | A-29, A-01 platform tile when older than 15 min |
| `dead` | Gave up (max attempts, poison, or queue DLQ) | `MarkConsumerDead` | A-01, A-29, Sentry, Better Stack; founder paged when the consumer is `critical` |
| `replay_requested` | Staff asked for redelivery after a fix | `RequestEventReplay` (`outbox:write`, audited `config_change`) | A-29 |

### 5.7 Queue topology

26 declares `domain-events`, `domain-events-dlq`, `webhooks` and `webhooks-dlq`. Module documents use three more (`10` `iam-after-commit`, `22` `email`, and 22's outbound `webhooks-out` messages on the inbound `webhooks` queue). The topology below is the single declaration owned by 26 in `wrangler` configuration (§11 X-18; adopted by `35` R-134: `domain-events`, `iam-after-commit`, `email`, `webhooks-in`, `webhooks-out`, each with its own DLQ, every enqueue backed by a sweepable database fact):

| Queue | Sent by | Consumer (job) | Message body | max_retries / delay | Dead letters |
|---|---|---|---|---|---|
| `domain-events` | `platform.relay_outbox` | `platform.deliver_event` | `{ event_id }` | 10; `min(30 × 2^n, 3600)` s | `domain-events-dlq` → `platform.mark_consumer_dead` |
| `webhooks-in` (renamed from `webhooks`) | `/api/webhooks/:provider` after storing the inbox row | `platform.process_webhook` | `{ inbox_id }` | 10 | `webhooks-in-dlq`; `platform.requeue_webhooks` re-enqueues rows with no receipt after 2 min |
| `webhooks-out` | `comms` delivery creation (from its subscriber) | `comms.deliver_webhooks` | `{ delivery_id, attempt_no }` | per endpoint back-off in 22, queue retries 5 | `webhooks-out-dlq`; endpoint auto-disable in 22 §4.6 |
| `email` | `comms.Notify` after commit | `comms.deliver_messages` | `{ message_id }` | 8 | `email-dlq`; the minute sweep of `queued` messages is the backstop for a lost enqueue |
| `iam-after-commit` | IAM subscriber on its own events | `iam.after_commit_auth_calls`, `iam.complete_account_deletions` | `{ outbox_event_id }` or `{ closure_id }` | 10; 24 h total for deletions | `iam-after-commit-dlq` pages the founder (C15) |

Rule: a message is only ever enqueued from a committed database fact that a sweep can find again (an outbox event, an inbox row, a `queued` message, a closure in `executing`), so losing a queue send can delay but never drop work.

### 5.8 Inbound and outbound webhooks

- **Inbound** (`26` §4.2): signature verified before parsing, raw body hashed and stored in `platform.webhook_inbox` (append-only, duplicates by provider event ID acknowledged without a new row), then `{ inbox_id }` is enqueued. The provider anticorruption layer in the owning module (`stripeInvoiceAcl` in 13, payout and account webhooks in 17, Didit in 11, Resend in 22, Documenso and Cal.com in 13) maps the payload to a module command; receipts use `source = webhook_inbox` and consumer `<module>.webhook.<provider>`.
- **Outbound lab webhooks** (`22` §4.6, L-17) are one more subscriber: 22's `comms.notify` subscriber maps the source events in `22` §5.3.1 to webhook deliveries, signs them, and delivers per endpoint with back-off and auto-disable, so a slow lab endpoint never delays other tenants or domain consumers.

### 5.9 Capacity on the included Workers Paid quotas [est]

Cloudflare counts each queue write, read and delete as an operation per 64 KB; with ID-only messages an event costs about 3 operations plus 1 read per retry. Using the `02` §6.1 scale assumptions and about 9 events per completed brief (reserve, open, submit, session closed, sampled or accepted, pay line accrued and accepted, item finalised) plus account, notice and pay events:

| Scale (`02` §6.1) | Domain events per month | Queue operations per month | Against 1 M included |
|---|---|---|---|
| 100 practitioners | about 15k | about 50k | 5% |
| 1,000 practitioners | about 110k | about 350k | 35% |
| 10,000 practitioners | about 1 M | about 3.3 M | 2.3 M over, about $0.92 at $0.40/M |

The `platform.check_quota_usage` job alerts at 70% of any quota (`26` §7). Workflows are used only for long jobs (pay runs, exports, freezes, anchoring, retention), well under the 500k included steps.

---

## 6. The Decision Record chain

The DR ledger, its tables and its jobs belong to 18 (`18_standing_appeals.md` §2.2 `decision_records`, `decision_record_texts`, `decision_chain_days`, `decision_chain_anchors`, `decision_chain_verifications`; §3.6; §4.1; §4.7; §7). 18 delegates the verifier specification to this document. This section states how the chain is built, sealed, anchored and verified end to end, and fixes the byte-level encoding so that an outside party can re-implement the verifier.

### 6.1 What is chained, and why per day

- **One chain per UTC day, days linked by their roots.** Every consequential action in every module writes exactly one DR through `RecordDecision` inside its own transaction (`00` §12.1, AP3). The insert trigger `decision_records__chain` serialises inserts per UTC day with a transaction-scoped advisory lock, numbers them gaplessly (`chain_seq`), and links each row to the previous one by hash. At the end of the day the day is **sealed** into a day root that also commits to the previous day's root, so the sequence of day roots is itself a chain from the first day.
- **Why per day:** one external anchor per day costs two free timestamp requests (FreeTSA and OpenTimestamps, `02` row 31) instead of one per decision; a day is the natural unit for audit samples, A-26 status and the `DR-YYYY-MM-DD-NNNNNN` reference (`00` §3.3).
- **What the chain proves:** no DR of a sealed day was changed, removed, inserted or reordered after the day's root was anchored. It does not prove that a decision was right; the reason code, evidence citations and review route do that.
- **Other hash-chained ledgers:** `pay.journal_entries` gets `prev_sha256` in v1 and is anchored with the DR chain (`17` §2.2.7 rule 8, Q-PAY-16). `00` §8.2 item 4 names `pay.pay_lines` instead (§11 X-20).

```mermaid
flowchart LR
  G1["genesis of day d<br/>sha256 of pantheons-dr-genesis:d"] --> R1["DR d.1<br/>row_sha256 = sha256 of prev and canonical"]
  R1 --> R2["DR d.2"]
  R2 --> RN["DR d.n"]
  RN --> DR0["day root d<br/>sha256 of prev root, d, n, last row"]
  PR["day root d-1"] --> DR0
  DR0 --> NX["day root d+1"]
  DR0 --> TSA["FreeTSA RFC 3161 token"]
  DR0 --> OTS["OpenTimestamps receipt<br/>upgraded to a Bitcoin attestation"]
  TXT["decision_record_texts<br/>salted body, erasable"] -.->|"reasoning_sha256 only"| R1
  EV["evidence_citations<br/>evidence content hashes"] -.->|"facts.evidence_digest"| R1
```

### 6.2 Building a DR (write path)

The write path is `18` §4.1. The cross-cutting rules are:

1. The caller renders the practitioner-visible snapshot through `comms.PreviewTemplate` **before** opening its transaction (no external call inside a transaction, `01` §8).
2. Inside the transaction, `RecordDecision` validates (action registered for the producing module, current reason code and family, reasoning length and lint, evidence and redaction, review route, second approver, conflicts, human actor or `authorised_by_dr_id` for adverse system actions, field gate, snapshot, commitments, reversal target) and inserts texts, citations and the DR.
3. The trigger takes `pg_advisory_xact_lock(hashtextextended('standing.dr_chain:' || chain_day, 0))`. The lock is held until the caller commits, so **every DR writer in the system serialises on it**. Rule for command authors: call `RecordDecision` as late as possible in the command (after validation and the module's own writes, immediately before `ctx.emit`) and never hold a DR-writing transaction open across user think-time or network calls. At the planned volumes (hundreds of DRs a day) this costs nothing; it matters only if a command is slow.
4. A command retried with the same `command_execution_id` returns the existing DR (unique index), so the DR is exactly-once even when the command is retried by a client or a Workflow step.
5. The DR ID is copied into the outbox envelope (`decision_record_id`) and into the practitioner notice ("Decision reference DR-…"); 18 emits `standing.decision.recorded` in the same transaction.
6. **Midnight.** The DR's `chain_day` is the UTC day of `clock_timestamp()` when the trigger runs. If that day is already sealed the insert fails with `STANDING.CHAIN_DAY_SEALED` and the wrapper retries once, landing on the new day. **Clarification (adopted by `35` R-115(b), MVP-blocking):** `SealChainDay` takes the same day advisory lock before reading the day's last row, so a transaction that inserted a DR at 23:59:59 and commits after the grace period blocks the seal until it commits and is included, rather than being lost from the day root (§11 X-21).

### 6.3 Canonical serialisation, hash version 1 (normative)

`18` §2.2 lists the fields of `standing.dr_canonical_v1` and their order. This table fixes the encoding of each value so independent implementations produce identical bytes. The SQL function and the TypeScript verifier must both pass the shared test vectors (`standing.dr_canonical_v1_vectors`, **proposed**, checked in CI and published with the verifier).

| Element | Encoding |
|---|---|
| Character set | UTF-8. All concatenations below are of text; digests are written as 64 lowercase hex characters and concatenated as text |
| Field separator | U+001F (unit separator) between fields, none at the start or end |
| Null | The two characters `\N` |
| `uuid` | Lowercase canonical 8-4-4-4-12 form |
| `text` (codes, roles, names of commands and jobs) | Exactly as stored. Every text column that enters the canonical form has a check constraint forbidding U+001F and the exact value `\N` (**proposed**, keeps the encoding unambiguous); free text never enters it (only `<name>_sha256`) |
| `int`, `smallint` | Base-10, no sign for positives, no leading zeros |
| `date` (`chain_day`) | `YYYY-MM-DD` |
| `timestamptz` (`recorded_at`) | UTC `YYYY-MM-DDTHH:MM:SS.ffffffZ`, always six fractional digits |
| `commitments` | Elements sorted by their numeric part (C1, C2, …, C22; `18` says only "sorted", this fixes the order) and joined with `,`; empty array is the empty string |
| `facts` | RFC 8785 JSON Canonicalization Scheme (JCS) text, computed in TypeScript and re-checked in SQL by `standing.jcs(jsonb)`; `facts.evidence_digest` = sha256 of the citations sorted by `evidence_item_id`, each as `evidence_item_id:content_sha256:visible` with `visible` as `true`/`false`, joined by `\n` |
| Row hash | `row_sha256 = sha256(prev_sha256 ‖ canonical_v1(row))` |
| Day genesis | `sha256('pantheons-dr-genesis:' ‖ chain_day)` |
| Day root | `sha256(prev_day_root_sha256 ‖ chain_day ‖ dr_count ‖ last_row_sha256)`, `dr_count` in base-10; first day's `prev_day_root_sha256` is 64 zeros; a day with no DRs uses its genesis hash as `last_row_sha256` |
| Companion text hash | `text_sha256 = sha256(salt_bytes ‖ utf8(body))` with a 16-byte random salt (binary, not hex) |
| Anchor imprint | The 32 raw bytes of `day_root_sha256` (hex-decoded) are the RFC 3161 `messageImprint` (SHA-256) and the OpenTimestamps file digest |

A change to any line of this table is a new `hash_version`. Rows keep the version they were written with and the verifier dispatches on it.

### 6.4 Sealing and anchoring

```mermaid
sequenceDiagram
  autonumber
  participant DSP as "26 dispatcher"
  participant STD as "18 standing jobs"
  participant DB as "Postgres"
  participant WF as "Workflow standing.anchor_chain_day"
  participant TSA as "FreeTSA RFC 3161"
  participant OTS as "OpenTimestamps calendars"
  participant ST as "Storage bucket evidence"
  DSP->>STD: standing.seal_chain_day at 00:15 UTC
  STD->>DB: day advisory lock, last row, dr_count
  STD->>DB: insert decision_chain_days sealed with day root
  STD->>WF: start, instance id anchor chain day
  WF->>STD: AnchorChainDay inserts requested anchor rows
  WF->>TSA: timestamp query with the day root imprint
  TSA-->>WF: TSR token with genTime
  WF->>OTS: submit day root digest
  OTS-->>WF: pending OTS receipt
  WF->>ST: store tsr and ots files under s/standing/chain
  WF->>STD: anchors granted and pending_confirmation, day anchored
  loop every 6 h until attested
    WF->>OTS: upgrade receipt
  end
  WF->>STD: UpgradeOtsReceipt, day confirmed, emit standing.chain.anchored
  DSP->>STD: standing.verify_chain at 02:30 UTC
  STD->>DB: verify yesterday plus sampled days, write verification rows
```

- **Seal** (`standing.seal_chain_day`, 00:15 UTC daily, after `standing.chain_seal_grace_minutes`): seals yesterday and any unsealed earlier day in order; a day with no DRs is still sealed so the day-root chain has no gaps. Alert if a day is unsealed at 01:00.
- **Anchor** (`standing.anchor_chain_day`, Workflow): one anchor row per provider attempt (append-only; an OTS upgrade is a new row). `anchored` needs at least one verifiable receipt whose imprint equals the day root; `confirmed` needs the OTS Bitcoin attestation and a verifying RFC 3161 token. All providers failing → `anchor_failed`, retries up to `standing.anchor_max_attempts`, alert at 24 h without any anchor (`01` §3.2 target).
- **Storage:** receipts are files in bucket `evidence` (path `s/standing/chain/<chain_day>/…`) registered in `platform.files` with retention `standing_ledger`, and are included in the nightly off-platform backup (`33`), so a database-only attacker cannot replace both the chain and its anchors.

### 6.5 Verification

Three verifiers run the same algorithm:

| Verifier | Runs | Scope | Result goes to |
|---|---|---|---|
| `standing.verify_chain` (system job) | 02:30 UTC daily; 03:30 UTC Sundays full | Daily: yesterday plus `standing.chain_verify_sample_days` random earlier days. Weekly: every day since the first | `standing.decision_chain_verifications` (`run_kind` `daily`, `sample`, `full`); any non-`ok` result emits `standing.chain.verification_failed` and raises a P1 |
| `VerifyChainDay` (query, on demand) | A-26 audit readiness, auditor sessions | One day | Read-only view of the day row, anchors, latest verification, receipt URLs |
| Offline verifier (`pantheons-dr-verify`, **proposed** open-source CLI built from the same TypeScript module) | By an auditor, Legal or a court-appointed expert on an `ExportDecisionTrail` bundle | The days and DRs in the bundle | The person running it; nothing is trusted from our servers except the bundle |

**Algorithm (hash version 1).** Input: day rows in date order, DR rows per day in `chain_seq` order, anchor receipts, optionally texts and evidence hashes.

```ts
function verifyDay(day: ChainDay, rows: DrRow[], prevDayRoot: Hex, anchors: Anchor[]): VerifyResult {
  let prev = sha256Hex(`pantheons-dr-genesis:${day.chain_day}`);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.chain_day !== day.chain_day || r.chain_seq !== i + 1) return { result: 'gap', firstBad: r.id };
    if (r.prev_sha256 !== prev) return { result: 'row_mismatch', firstBad: r.id };
    const canonical = canonicalV1(r);                        // section 6.3, dispatch on r.hash_version
    if (sha256Hex(prev + canonical) !== r.row_sha256) return { result: 'row_mismatch', firstBad: r.id };
    if (r.facts.evidence_digest !== undefined && r.citations && evidenceDigest(r.citations) !== r.facts.evidence_digest)
      return { result: 'row_mismatch', firstBad: r.id };
    prev = r.row_sha256;
  }
  if (rows.length !== day.dr_count || prev !== day.last_row_sha256) return { result: 'gap', firstBad: rows.at(-1)?.id ?? null };
  if (day.prev_day_root_sha256 !== prevDayRoot) return { result: 'day_root_mismatch', firstBad: null };
  const root = sha256Hex(prevDayRoot + day.chain_day + String(day.dr_count) + day.last_row_sha256);
  if (root !== day.day_root_sha256) return { result: 'day_root_mismatch', firstBad: null };
  const ok = anchors.some(a =>
    (a.provider === 'freetsa_rfc3161' && verifyTsr(a.receipt, hexToBytes(root), FREETSA_CERT_CHAIN)) ||
    (a.provider === 'opentimestamps' && verifyOts(a.receipt, hexToBytes(root)) === 'bitcoin_attested'));
  if (!ok && day.status !== 'sealed' && day.status !== 'anchor_pending') return { result: 'anchor_mismatch', firstBad: null };
  return { result: 'ok', firstBad: null };
}
```

Additional checks the internal job runs (they need data that an export may not contain): every DR referenced by an outbox envelope (`decision_record_id`) exists; every `snapshot_sha256` equals the hash of the message 22 actually sent (`standing.verify_notice_snapshot` on `comms.message.sent`); every companion text that still exists satisfies `sha256(salt ‖ body) = text_sha256`; every DR with `reverses_dr_id` points backwards in time.

**On a failure:** a DR is never edited or re-hashed. The P1 runbook (`33`) freezes DR-writing deploys, compares the affected days with the latest off-platform backup and the stored receipts, records the finding as a new DR under an incident reason code from 18's taxonomy (never by editing the affected rows) and, if rows were altered, keeps both the altered rows and the restored backup copies as evidence; 25 records the failed C6 enforcement result on A-27.

### 6.6 Who can verify what

| Who | What they can verify | How |
|---|---|---|
| System (`standing.verify_chain`) | Every day, every row, receipts, snapshot hashes | Daily and weekly jobs |
| `security_admin`, `legal_approver`, `external_auditor`, `appeals_lead` (read-only) | Any day's status, anchors and latest verification; export bundles for a subject, case or day range with a recorded purpose | `VerifyChainDay` (A-26), `ExportDecisionTrail` (audited); caller list fixed by `35` R-115(c) (plus `system`) |
| Third party holding an export bundle | That the bundle's DRs are unaltered members of anchored days, independently of our code | Offline verifier against public FreeTSA certificates and Bitcoin block headers |
| Practitioner | Today: the DR reference and the verbatim reasoning on E-41/E-43 and in their E-49 export. They cannot yet verify membership themselves | Open question §12 Q-31-3 (publish day roots) |
| Lab member with `audit:read` | DRs about tenant objects with no practitioner subject (e.g. Standard releases) through `GetDecisionRecord`; not the chain | L-05, L-10 |

### 6.7 Erasure without breaking the chain

DR rows contain no direct identifiers and no free text; free text lives in `standing.decision_record_texts` keyed by a **salted** hash (`00` §8.4). Erasure (account deletion after the legal-defence period, D-08) deletes the body **and** the salt through `app_retention` with a deletion receipt. The chain still verifies because only `reasoning_sha256` and `snapshot_sha256` are in the canonical form; the bundle shows "erased on … under policy …" for the text, and nobody can confirm a guessed short text against the hash because the salt is gone.

### 6.8 Other integrity mechanisms (not chained)

| Mechanism | Owner | What it protects | Anchored |
|---|---|---|---|
| `pay.journal_entries.row_sha256` (MVP), `prev_sha256` daily chain (v1) | 17 | The double-entry pay books | v1, with the DR anchor: one daily root over both chains, `anchor_root_sha256` on `standing.decision_chain_days`, `hash_version` 2 (§12 Q-31-2, resolved by `35` R-115(a)) |
| `pay.statements.document_sha256` and rendered-file hash checks | 17 | Statements re-derivable from pay lines (`pay.rederive_statements`) | No |
| `ledger.quarter_freezes.snapshot_sha256`, signed publication artefacts (`ArtifactSigner`, `26` Q-26-7) | 20 | Frozen quarterly figures (`ledger.verify_frozen_snapshots` weekly) | No; signatures with published keys |
| Ed25519-signed verify codes over a canonical payload (`payload_sha256`) | 19 | Practice Record verify links, PDF snapshots and reference letters (`record.verify_signature_sample` weekly) | No; signatures checked against the published keys |
| `delivery` manifests (`manifest_sha256`, file hashes) | 21 | Dataset batches delivered to labs | No |
| `platform.webhook_inbox.raw_body_sha256` | 26 | The exact bytes a provider sent | No |
| `standing.evidence_items.content_sha256` | 18 | Evidence files, bound into DRs through `facts.evidence_digest` | Through the DR |

---

## 7. Audit log scope and the records of record

### 7.1 Which record answers which question

Five kinds of record are written by the platform. They overlap on purpose (a staff restriction writes a DR, an outbox event and module ledger rows), but each answers a different question and has a different reader, so none of them is a substitute for another.

| Record | Table(s) and owner | Answers | Written by | Primary readers | Kept |
|---|---|---|---|---|---|
| Decision Record | `standing.decision_records` + texts, citations (18) | Why was this consequential change made, by whom, under which reason, evidence and review route, and what exactly was the practitioner told? | `RecordDecision` in the deciding command's transaction | Practitioner (own, E-40–E-43), reviewers (A-24, A-25), auditors, 20 (DR coverage), 25 (A-27 evidence) | Life of the platform (`standing_ledger`); texts per D-08 |
| Domain event | `platform.outbox_events` (26) | What happened, in which order per aggregate, caused by what? | `append_outbox` in the producing command's transaction | Subscribers; A-29 event browser; E-49 export (`subject_practitioner_id` index); Standing history rebuilds | 400 days, then archived to R2 with a receipt (`26` §4.1 step 11) |
| Audit entry | `platform.audit_log` (26), monthly partitions | Who accessed, viewed, searched, revealed, exported, downloaded, uploaded or changed configuration or permissions, and was it allowed? | `RecordAudit` in the command transaction, or before a query returns data (fail closed) | L-19 (tenant slice), A-29 Access log, E-50 (own security events), Ops audit drawer | `platform.audit_retention_years` (placeholder 7, D-08) |
| Module ledgers | Pay lines and events, journal, Work log events, submissions, Standing events, level assignments, Ledger metric values, clock events, deletion receipts, consents and others (§8.4) | What is the fact (money owed, time worked, level held, figure published, promise met)? | Module commands | The module's pages and reporting views | Per module retention category |
| Job run | `platform.job_runs` (26) | Which automation ran, for which slot or event, with what outcome? | Dispatcher, `deliver_event`, Workflow steps, `pg_cron` via `record_job_run` | A-29 Platform tab, A-01 health, incident review | 400 days (volume rule in §9.6) |

Supporting records: `platform.consumer_receipts` (who processed which event), `platform.webhook_inbox` (what providers sent), `platform.sla_clock_events` (promise timing), `platform.deletion_receipts` (what was deleted), `comms` message snapshots and deliveries (what was sent).

| Question someone asks | Answered from |
|---|---|
| "Why was my account restricted, and was I told?" | DR (reason, evidence, snapshot hash) + 22 message delivery + `standing.verify_notice_snapshot` result |
| "Who at Pantheons looked at our project data last month?" (lab) | `audit_log` rows with `client_visibility = visible`, through L-19 |
| "Was this pay run on time, and if not, was compensation paid?" | `pay` ledgers + `platform.sla_clock_events` (`SLA-PAY-RUN`) + `pay.late_compensation.issued` event |
| "Did the system actually delete my data?" | `platform.deletion_receipts` (`DEL-…`) + per-module erasure receipts, shown on E-49/E-51 |
| "Did the overnight retention job run?" | `job_runs` + its Better Stack heartbeat |
| "Has anyone edited a decision after the fact?" | DR chain verification (§6.5) |
| "Why did this practitioner not get the event-driven update?" | `consumer_receipts` for the event and consumer (A-29) |

### 7.2 What the audit log records

`26` §4.6 is the specification; the table below is the cross-module scope (every module that exposes the action must call `RecordAudit`).

| `action` | Recorded when | Typical callers | `client_visibility` |
|---|---|---|---|
| `view`, `view_masked`, `search` | Staff read tenant data or practitioner records; lab members and API keys read tenant objects | Query wrappers in 13, 15, 16, 21 (lab-facing reads); 25 and 24 staff consoles; 26 search | `visible` when `lab_org_id` set and actor is staff, lab member, API key or job; `aggregate_only` for practitioner item views (D-19); otherwise `none` |
| `reveal_pii` | Masked field revealed; `purpose_code` mandatory | `RevealPii` in the owning modules (10, 11, 12, 17 `RevealPayoutDetail`, 18, 23, 24, 25) | `visible` when the subject belongs to a tenant context (mirrored to L-19), else `none` |
| `export`, `download` | CSV/JSON exports, dataset downloads, statement and evidence downloads, audit exports | 13 (L-18), 17, 18 (`ExportDecisionTrail`), 20, 21, 26 (`ExportAuditLog`) | `visible` for tenant data |
| `upload`, `create`, `edit`, `publish`, `delete` | Changes to tenant content and to configuration-like objects | 13 (Standards, SOWs), 16 (gold sets), 21, 23 (CMS publish) | `visible` for tenant objects |
| `permission_change`, `config_change`, `flag_change` | Role and grant changes, parameter and flag versions, schedule changes, replay requests | 10, 25 (commitment parameters), 26 (flags, config, `RequestEventReplay`, critical schedules) | `visible` when a tenant's members or grants change |
| `login`, `logout`, `key_use` | Sign-in events, API key authentication | 10 | `visible` for lab members and API keys of that tenant; E-50 for the user's own |
| `webhook_received`, `retention_execute` | Provider payload stored; retention batch executed | 26 | `visible` when a tenant's content is deleted (L-20 certificate) |

Not recorded, by design:

- A practitioner reading **their own** data (no self-surveillance).
- Any keystroke, pointer, focus-timing or screen data: it is never collected (C9); Work log events record only focused time on an open brief.
- Values, free text or message bodies: `details` holds IDs, field names and counts only, validated against a registered schema per action (`26` §2.2).
- Denied attempts **are** recorded (`result = denied`, `denial_code`); a cross-tenant 404 is recorded with `client_visibility = none` so neither tenant learns the other exists (`26` §10.2).

### 7.3 Audit, Decision Record or both

| Kind of action | DR | Audit entry | Domain event | Example |
|---|---|---|---|---|
| Consequential change to a practitioner's access, money, level, record, terms or notice (`00` §12.1) | Yes | Only if it is also an access, permission or config change | Yes | `ImposeRestriction`, `ApprovePayRun`, `IssueEndingNotice` |
| Consequential change to a Standard, rate, Ledger figure or staff permission | Yes | Yes (`publish`, `permission_change`, `config_change`) | Yes | `PublishStandardRelease`, `GrantStaffAccess`, `ApproveCommitmentParameter`, `FreezeQuarter` |
| Staff reading tenant data or revealing PII | No | Yes (fail closed) | No | Delivery lead opens L-13 item; finance reveals a payout destination |
| Export or download | No (unless it discloses beyond policy, then a DR for the exception) | Yes | Sometimes (`iam.data_export.ready`) | L-18 project ledger export |
| Routine system automation | Only when consequential; adverse system actions need `authorised_by_dr_id` pointing at a human DR (`18` §4.1) | No | Yes | `pay.close_cycle` (no DR), `standing.open_default_reviews` (DR, authorised) |
| Job runs, deliveries, retries | No | No (`job_runs`, `consumer_receipts`) | No | Relay, dispatcher |

### 7.4 Staff decisions are append-only too

`CLAUDE.md` principle 2 covers staff decisions as well as pay and Standing. The append-only records of staff decisions are: `iam.access_grants` and `iam.access_grant_revocations` (10), `platform.change_proposals` approvals for platform settings and critical schedules (26), `ops.commitment_signoffs` and `ops.commitment_status_events` (25), `ops.decision_samples` (25), the DRs themselves (every staff decision of consequence), and the audit log for every permission, configuration and flag change.

---

## 8. Append-only enforcement

### 8.1 Layers

No single control is trusted alone. An append-only table is protected by every layer below; a test per table proves the first four (`00` §8.2 item 5).

```mermaid
flowchart TB
  subgraph L1["1 Privileges"]
    G["writer_schema has INSERT only<br/>no UPDATE, DELETE, TRUNCATE for any request or job role"]
  end
  subgraph L2["2 Row-level security"]
    R["insert policy for the writer role only<br/>no update or delete policy exists"]
  end
  subgraph L3["3 Triggers"]
    T["BEFORE UPDATE OR DELETE: platform.forbid_mutation<br/>BEFORE TRUNCATE statement trigger<br/>status-only guard triggers where a status column exists"]
  end
  subgraph L4["4 One path in"]
    F["security definer posting functions:<br/>append_outbox, record_audit, record_deletion_receipt,<br/>RecordDecision chain trigger, pay.post_journal_entry, clock functions"]
  end
  subgraph L5["5 Evidence"]
    H["hash chains, day roots, external anchors<br/>daily verification and rebuild-and-compare jobs"]
  end
  subgraph L6["6 Process"]
    P["service_role never on request or job paths, every use audited<br/>migrations reviewed, no session_replication_role replica"]
  end
  L1 --> L2 --> L3 --> L4 --> L5 --> L6
```

### 8.2 Mechanisms

| # | Mechanism | Detail | Where used |
|---|---|---|---|
| M1 | Grants | Writer roles get `INSERT` (and `SELECT` where needed) on append-only tables; `UPDATE`, `DELETE`, `TRUNCATE` are never granted to `authenticated`, `writer_*`, `app_system`. `app_retention` gets `DELETE` only on erasable companion tables, expired drafts and, for 26, outbox rows past 400 days with an archive receipt | Every module (`00` §5.2) |
| M2 | RLS | `enable` and `force row level security`; an `insert` policy for the writer role; **no** `update` or `delete` policy for any role | Every table (`00` §8.2 item 2) |
| M3 | `platform.forbid_mutation()` | `BEFORE UPDATE OR DELETE FOR EACH ROW` raises `APPEND_ONLY_VIOLATION` with schema, table and operation. Triggers fire even for roles that bypass RLS (`service_role`), so the only bypass is `session_replication_role = replica`, which no migration or code path may set (CI check adopted by `35` R-115(d)). Row triggers do not fire on `TRUNCATE`, so each append-only table also gets a `BEFORE TRUNCATE FOR EACH STATEMENT` trigger with the same function (**proposed**, §11 X-23) | Every append-only table: `<table>__append_only` |
| M4 | Registered exceptions | `forbid_mutation()` allows a `DELETE` only when `current_user = 'app_retention'` and the table is registered in a **proposed** `platform.append_only_registry` (table, erasable, minimum age, required receipt kind), e.g. `platform.outbox_events` after 400 days with an `outbox_archive` receipt, `audit_log` by dropping whole partitions | 26, erasable companions |
| M5 | Security-definer posting functions | The only way rows enter a protected table; they validate invariants and compute derived columns the caller cannot forge: `platform.append_outbox` (sequence per aggregate), `platform.record_audit` (registered `details` schema), `platform.record_deletion_receipt` (`DEL-` ref), clock functions (owner check), the DR chain trigger (sequence, ref, hashes), `pay.post_journal_entry` (balanced per currency, period open, non-negative accounts; `writer_pay` has `EXECUTE` but no `INSERT` on the journal) | 26, 18, 17 |
| M6 | Status-only guard triggers | Tables that are append-only except for a lifecycle column allow only listed transitions of that column: `standing.decision_chain_days__guard`, `labs.sow_versions__immutable_after_draft`, `labs.standard_versions__immutable_after_review`, `pay.rate_method_versions__freeze`, and every "versioned document" (`00` §8.1) | 13, 17, 18, 19, 20 and other versioned documents |
| M7 | Transition-check triggers on event ledgers | An event row is validated against the projection's current state and updates the projection in the same statement, so the projection can never disagree with the ledger: `pay.pay_line_events__transition_check` | 17 (other projections are rebuilt and compared, M10) |
| M8 | Erasable companions | Free text and personal data referenced from append-only rows live in companion tables keyed by a salted hash (`standing.decision_record_texts`, `quality.quality_texts`, `record.record_texts`, `vetting` texts, `labs.sow_signature_texts`); updates forbidden, deletes only by `app_retention` with a receipt (`00` §8.4) | 12, 13, 16, 18, 19 |
| M9 | Hash chains and anchors | §6 | 18 (DRs), 17 (journal, v1) |
| M10 | Rebuild-and-compare | Projections are rebuilt from their ledgers and compared, never silently swapped: `pay.rebuild_projections`, `standing.rebuild_standing_statuses`, `record.rebuild_level_projections`, `staffing.rebuild_candidate_features`, `work.reconcile_work_log`, `support.rebuild_advocate_current`, `ops.reconcile_exposure`, `ledger.verify_frozen_snapshots` | §9 catalogue |
| M11 | Tests | Per table and per role: update and delete must fail with `APPEND_ONLY_VIOLATION` or a privilege error (`plt_append_only_tables_reject_update_delete` in 26, 17's PAY-I1 tests, `standing.dr_chain_verifies` in 18); a CI lint fails a migration that creates a table classed append-only without the trigger and policies | Every module |

### 8.3 Correcting an append-only fact

| Situation | Pattern | Example |
|---|---|---|
| A decision was wrong | New DR with `reverses_dr_id` and `reversal_kind` (`reverse`, `supersede`, `correct`); the module applies the effect with its own new rows | Appeal overturns a restriction: `standing.appeal.decided` → remedies; the original DR stays |
| An amount was wrong | Supersede the pay line (new line with `revision + 1`, `pay.pay_line.superseded`); reverse and repost journal entries; corrections to a closed period post in the current period with `corrects_period_key` | Time correction after review |
| A level or Record fact changed | New `level_assignments` row; Record entry superseded with a lineage | Promotion or appeal remedy |
| A published figure was wrong | Restatement (new revision, `ledger.metric.restated`); frozen values never change | `ledger.restatements` |
| A consent, opt-in or sign-off was withdrawn | New row with `kind = withdraw` (latest row wins) | `ops.protected_consents`, `ops.commitment_signoffs` |
| Personal data must go | Delete the companion text or file through `app_retention` with a receipt; the ledger row keeps its hash and pseudonymous IDs | Account deletion (E-51) |

### 8.4 Inventory of append-only tables

From the module documents' table classes (8 October 2026). Hash-chained tables in bold.

| Module | Append-only ledgers | Erasable companions |
|---|---|---|
| 10 IAM | `access_grants`, `access_grant_revocations` | — |
| 11 Profile | `credential_verifications`, `work_authorisations` | — |
| 12 Vetting | `application_events`, `vetting_decisions`, `qualification_results`, `qualification_result_criteria`, `qualification_brief_grades`, `jurisdiction_eligibility` | `vetting_texts` |
| 13 Labs | `project_phase_changes`, `sow_signatures`, `standard_version_approvals`, `engagement_notice_acknowledgements`, `usage_records`, `usage_allocations`, `invoice_payments` | `sow_signature_texts` |
| 14 Staffing | `intake_settings`, `demand_forecasts`, `expected_wait_publications`, `waitlist_notifications`, `offers`, `offer_revisions`, `document_signatures`, `placements`, `placement_rate_changes`, `ending_notice_amendments` | — |
| 15 Work | `submissions`, `submission_payloads`, `work_log_events`, `work_process_events`, `skips` | `work_log_notes` (erasable by retention) |
| 16 Quality | `issue_messages`, `lab_issue_messages`, `challenge_decisions`, `referee_calibration_flags`, `adjudications`, `calibration_results`, `reference_disagreement_actions`, `agreement_snapshots`, `item_verdicts` | `quality_texts` |
| 17 Pay | `pay_lines`, `pay_line_events`, `adjustments`, `wind_down_calculations`, `tax_documents`, `hold_lines`, `pay_dispute_lines`, `pay_dispute_messages`, `pay_run_item_lines`, `payout_attempt_events`, `fx_rates`, `statements`, `statement_lines`, `statement_documents`, **`journal_entries`** (v1 chain), `journal_postings`, `provider_report_lines`, `reconciliation_matches`, `provider_balance_snapshots` | dispute texts (erasable per D-08) |
| 18 Standing | **`decision_records`**, `decision_chain_days` (status-guarded), `decision_chain_anchors`, `decision_chain_verifications`, `evidence_items`, `evidence_citations`, `conflict_exclusions`, `account_review_reasons`, `appeal_reason_responses`, `appeal_attachments`, `appeal_messages`, `outcome_feedback`, `standing_events` | `decision_record_texts` |
| 19 Record | `level_assignments`, `share_link_items`, `record_snapshots` | `record_texts` |
| 20 Ledger | `metric_computations`, `metric_values`, `data_quality_results`, `freeze_signoffs`, `publications`, `publication_artifacts`, `published_figures`, `restatements`, `project_ledger_exports` | — |
| 21 Delivery | `delivery_batches`, `batch_items`, `batch_item_exclusions`, `delivery_files`, `batch_criterion_results`, `batch_acceptances`, `batch_rework_items` | — |
| 22 Comms | `message_deliveries`, `message_bodies`, `webhook_delivery_attempts` | message bodies (13 months) |
| 23 Content | `legal_acceptances`, `article_feedback`, `benchmark_results` (`cookie_consents` dropped: one consent store `platform.analytics_consents`, `35` R-127) | — |
| 24 Support | `ticket_events`, `ticket_ratings`, `ticket_escalations`, `advocate_assignments`, `privacy_request_events` | ticket bodies (`support_ticket_body` category) |
| 25 Ops | `case_signals`, `case_findings`, `case_evidence_links`, `protected_consents`, `exposure_session_entries`, `no_penalty_audits`, `enforcement_test_results`, `commitment_signoffs`, `commitment_status_events`, `decision_samples` | `case_texts` |
| 26 Platform | `outbox_events`, `webhook_inbox`, `audit_log` (partitioned), `deletion_receipts`, `sla_clock_events`, flag and parameter versions, `analytics_consents`, `incident_updates`; `job_runs` is append-mostly (one update at finish) | — |

**Append-only, retention-deletable** (`00` §8.1, `35` R-126): `pay.tax_documents`, `ops.protected_consents`, `ops.exposure_session_entries`, `platform.webhook_inbox` are insert-only and never edited, but `app_retention` deletes whole rows with a receipt at the end of their retention period. Typed signature names and declaration details move to companion text tables (`staffing.document_signature_texts`, `profile.work_authorisation_texts`).

Not append-only, by design: `platform.consumer_receipts` (status), `platform.outbox_pending` and `idempotency_keys` (ephemeral), projections (`standing_statuses`, `pay_line_states`, `gl_account_balances`, `current_levels`, `candidate_features`, `queue_items`, `audit_daily_rollups`), mutable aggregates (`00` §8.1).

### 8.5 Migration template for an append-only table

```sql
-- 20261012093000_pay_create_pay_lines.sql (excerpt)
create table pay.pay_lines ( /* columns; recorded_at, recorded_by */ );
alter table pay.pay_lines enable row level security;
alter table pay.pay_lines force row level security;
revoke all on pay.pay_lines from public, anon, authenticated;
grant select on pay.pay_lines to app_system;
grant insert, select on pay.pay_lines to writer_pay;
create policy pay_lines__insert__writer on pay.pay_lines for insert to writer_pay with check (true);
create policy pay_lines__select__system on pay.pay_lines for select to app_system using (true);
-- owner read policies for authenticated go here; never an update or delete policy
create trigger pay_lines__append_only before update or delete on pay.pay_lines
  for each row execute function platform.forbid_mutation();
create trigger pay_lines__no_truncate before truncate on pay.pay_lines
  for each statement execute function platform.forbid_mutation();   -- required on every append-only table (35 R-115(d))
comment on table pay.pay_lines is 'class:append_only';   -- read by the CI lint and the per-table test generator
```

CI fails a migration that creates an append-only table without both triggers, or that sets `session_replication_role` anywhere (`35` R-115(d), `00` §8.2 item 3).

---

## 9. Jobs, schedules and SLA clocks

### 9.1 How every job runs

All jobs follow the schedule path of `01` §8 and the dispatcher of `26` §4.4:

1. **Declared in code.** Each module's `jobs.ts` declares `{ jobName, cron (UTC), kind: 'short' | 'workflow', maxRuntimeSeconds, isCommitmentCritical, heartbeatRef }`. `platform.sync_schedules` mirrors them into `platform.schedules` at deploy (production only; preview environments run no crons, so a preview can never send a pay run, `02` §4).
2. **One cron, one dispatcher.** The single Cron Trigger `* * * * *` runs `RelayOutbox` and `DispatchDueJobs`. A module document that says "Cron Trigger" for its job means a `platform.schedules` row (§11 X-24).
3. **Claim by slot.** The dispatcher inserts a `job_runs` row with `idempotency_key` = the slot instant; a second claim of the same slot becomes `skipped`. Missed slots after an outage run once (latest slot only), except pay-run and retention jobs, which run every missed slot.
4. **Run as system.** Short jobs call `POST /api/jobs/<job>` with an HMAC job token (`JOB_TOKEN_SECRET`); the handler resolves actor `system` with `job = <job>` and calls module commands only. Long jobs are Cloudflare Workflows whose `step.do` calls `/api/jobs/<job>/<step>` with a deterministic step key.
5. **Event-triggered jobs** are subscribers (§5.5) or Workflows started by subscribers; their idempotency is the consumer receipt or the Workflow instance ID.
6. **In-database maintenance** (`pg_cron`): partition creation, audit rollups, ephemeral purges; no outbound calls; each run writes `job_runs` through `platform.record_job_run()`.

**SLA classes** used in the catalogue:

| Class | Meaning | Failure handling |
|---|---|---|
| **C ★** commitment-critical | Must succeed in its slot; protects C1, C4, C5, C6 or C15 | Better Stack heartbeat on success (a missed heartbeat pages the founder); disabling or re-timing needs a two-person change proposal (`26` PLT-7); catch-up of missed slots |
| **S** standard | Must succeed before its next slot (cron) or within `max_runtime_seconds` (event) | Retry as `attempt + 1` up to `platform.job_max_attempts` (5), then alert; `timed_out` alert from `platform.sweep_stuck_job_runs`; module-specific thresholds in the last column |
| **B** best effort | A missed run is repaired by the next run or by another mechanism | Skip and log; alert only where the module says so |

### 9.2 Jobs and schedules catalogue

Every job declared in a module's §7, in module order (260 entries on 8 October 2026). Trigger and failure text are the owning module's; cron in UTC.

| Job | Mod. | Trigger (UTC cron, event, queue or deploy) | Kind | SLA class | Failure handling and alerts (owning module) |
|---|---|---|---|---|---|
| `iam.expire_grants` | 10 | `*/5 * * * *` | cron | S | Retry; alert if lag > 30 min |
| `iam.notify_expiring_grants` | 10 | `43 7 * * *` | cron | S | Retry next day |
| `iam.open_quarterly_access_review` | 10 | `52 8 1 1,4,7,10 *` | cron | S | Alert `security_admin` on failure; review must open the same day |
| `iam.lapse_unconfirmed_review_items` | 10 | `11 6 * * *` | cron | S | Retry; failures alert, the grant is still bounded by its own expiry |
| `iam.expire_access_requests` | 10 | `7 * * * *` | cron | S | Retry |
| `iam.expire_invitations` | 10 | `9 * * * *` | cron | S | Retry |
| `iam.expire_guest_memberships` | 10 | `13 * * * *` | cron | S | Retry; alert if a guest stays active > 1 h past expiry |
| `iam.expire_api_keys` | 10 | `*/5 * * * *` | cron | S | Retry; authentication already refuses expired keys |
| `iam.notify_expiring_api_keys` | 10 | `31 7 * * *` | cron | S | Retry |
| `iam.reevaluate_account_closures` | 10 | `21 5 * * *` and on `pay.balance.settled`, `staffing.placement.ended` | cron + event | S | Retry; a closure stuck in `blocked` > 60 days raises a support task |
| `iam.execute_account_deletions` | 10 | `25 * * * *` | cron | S | `CLOSURE_BLOCKED_PAY_OWED` is a normal outcome (back to `blocked`); other failures alert |
| `iam.complete_account_deletions` | 10 | queue `iam-after-commit` | queue | S | Exponential retry 24 h; dead letter pages the founder (account half-deleted is a C15 incident) |
| `iam.confirm_account_erasures` | 10 | `*/15 * * * *` | cron | S | Moves `account_closures.status` `erasing` → `closed` and emits `iam.account_deletion.erasure_confirmed` when every registered eraser has a receipt; a missing receipt after `iam.erasure_confirmation_alert_hours` (24) alerts `data_owner` and opens a C15 incident (`35` R-123) |
| `iam.after_commit_auth_calls` | 10 | queue `iam-after-commit` | queue | S | Retry; until it succeeds, `app.actor_kind()` already treats revoked sessions as anonymous |
| `DataExportWorkflow` | 10 | event `iam.data_export.requested` | workflow + event | S | Per-step retry; `MarkDataExportFailed` after `iam.data_export_max_attempts`; alert |
| `iam.watch_data_export_due` | 10 | `*/15 * * * *` | cron | B | — |
| `iam.expire_data_export_links` | 10 | `35 * * * *` | cron | S | Retry |
| `iam.verify_sso_domains` | 10 | `41 * * * *` | cron | S | Stops after 72 h with an admin notice |
| `iam.prune_unconfirmed_auth_users` | 10 | `17 3 * * *` | cron | S | Retry next day |
| `iam.reconcile_auth_users` | 10 | `27 3 * * *` | cron | S | Ops alert on any mismatch |
| `iam.purge_ephemeral` | 10 | `47 * * * *` | cron | S | Retry |
| `iam.mfa_policy_audit` | 10 | `37 6 1 * *` | cron | S | Report to `security_admin`; feeds A-27 C16 evidence |
| `profile.parse_cv` | 11 | `platform.file.scanned` (clean) for a CV | event | S | 2 retries on provider error; timeout → `parse_failed(timeout)`; spend metered against the `02` row 29 trigger |
| `profile.run_registry_lookup` | 11 | `profile.credential.added`, `profile.credential.updated`, re-check rows | event | S | Retry schedule `profile.registry_retry_schedule`; after the 2nd failure the item shows on A-04 with "Registry unavailable since hh:mm" |
| `profile.check_registry_health` | 11 | cron `*/15 * * * *` | cron + event | S | Status change alerts to the verification team; never pauses SLA clocks |
| `profile.expire_credentials` | 11 | cron `15 2 * * *` | cron + event | S | Retry next day; count reported on A-04 |
| `profile.recheck_credentials` | 11 | cron `45 2 * * *` | cron + event | S | Spreads load over `profile.recheck_daily_cap` per registry |
| `profile.reconcile_identity_sessions` | 11 | cron `*/10 * * * *` | cron + event | S | Vendor outage → `dependency` banner on E-06; alert after 3 consecutive failures |
| `profile.purge_vendor_identity_data` | 11 | cron `30 3 * * *` | cron + event | S | Missed or failed deletion is an ops alert and an A-27 C15 enforcement failure |
| `profile.resume_looking_for_work` | 11 | cron `5 * * * *` | cron + event | S | Retry |
| `profile.refresh_pool_index` | 11 | events (`profile.*` changes, `pay.pay_line.accrued`) + nightly rebuild `0 4 * * *` | cron + event | S | Rebuild is safe to rerun; drift > 0.5% alerts |
| `profile.erase_practitioner_pii` | 11 | `profile.practitioner.closed` | event | S | Resumable per table; alert at D-08 deadline − 2 days |
| `profile.ensure_tenant_pseudonyms` (v1) | 11 | `labs.lab_org.created`; nightly for directory-enabled tenants | event | S | Retry; exhausted code space alert |
| `profile.cleanup_cv_superseded` | 11 | cron `0 5 * * 0` | cron + event | S | Via `app_retention` with receipts |
| `vetting.convert_intent` | 12 | `profile.practitioner.created` | event | S | Retry; dead letter alerts supply ops |
| `vetting.purge_application_intents` | 12 | cron `20 * * * *` | cron + event | S | Retry next hour |
| `vetting.refresh_checklists_nightly` | 12 | cron `5 5 * * *` | cron + event | S | Diff count > 1% alerts |
| `vetting.reconcile_application_clocks` | 12 | cron `25 4 * * *` | cron + event | S | Mismatch alerts the vetting lead; never auto-corrects a clock |
| `vetting.expire_qualification_attempts` | 12 | cron `10 * * * *` | cron + event | S | Retry |
| `vetting.grader_handover` | 12 | cron `35 * * * *` | cron + event | S | Alert QA lead when no eligible grader |
| `vetting.generate_ai_summary` | 12 | `vetting.application.completed`; staff regenerate | event | S | One retry; then `failed`; spend metered (`02` row 29) |
| `vetting.propose_capacity_waitlist` | 12 | `staffing.panel.intake_changed` | event | S | Retry |
| `vetting.reevaluate_jurisdiction` | 12 | `vetting.jurisdiction.eligibility_changed` | event | S | Retry |
| `vetting.delete_screening_recordings` (v1) | 12 | cron `40 3 * * *` | cron + event | S | Missed deletion = A-27 C15 enforcement failure alert |
| `vetting.redact_decided_applications` | 12 | cron `50 3 * * *` | cron + event | S | Resumable; alert at deadline − 2 days |
| `vetting.reconcile_screening_bookings` (v1) | 12 | cron `*/30 * * * *` | cron + event | S | Alert after 3 failures |
| `labs.make_release_effective` | 13 | `*/5 * * * *` | cron | S | Retries; a release more than 15 minutes past `effective_at` and still `published` pages the delivery lead (15 would keep pinning the old … |
| `labs.flag_pause_deadlines` | 13 | `0 * * * *` | cron | S | Retries; A-01 queue item |
| `labs.close_due_engagements` | 13 | `15 0 * * *` | cron | S | Retries; failure leaves the listing open with the honest "Closing …" date |
| `labs.archive_closed_listings` | 13 | `30 1 * * *` | cron | S | Retries |
| `labs.render_sow_pdf` | 13 | event `labs.sow.sent` | event | S | Retries; signing remains possible (hash binds to content) |
| `labs.manage_sow_envelopes` | 13 | events `labs.sow.sent` (create), version withdrawn or superseded (void) | event | S | `dependency` error surfaced on L-03 with provider status; quota exhaustion alert |
| `labs.prepare_invoice_drafts` | 13 | `0 6 1 * *` (monthly cadence) plus milestone events | cron + event | S | Alert to finance_preparer if a draft cannot be priced (SOW unit price missing) |
| `labs.sync_invoice_to_provider` | 13 | event `labs.invoice.issued`; void events | event | S | Exponential backoff; L-22 shows "payment link pending"; dead letter alerts finance |
| `labs.mark_overdue_invoices` | 13 | `0 7 * * *` | cron | S | Retries |
| `labs.reconcile_provider_invoices` | 13 | `0 8 * * *` | cron | S | Alert on any mismatch |
| `labs.sync_billing_customer` | 13 | `SetBillingAccount` outbox (`labs.billing_account.changed`, internal) | event | S | Retries |
| `labs.schedule_content_deletion` | 13 | event `labs.project.phase_changed` with `to_phase = complete` | event | S | Retention failures alert Security; a certificate is never issued before all owning modules report deletion |
| `labs.expire_stale_leads` | 13 | `0 3 * * 1` | cron | S | Retries |
| `staffing.refresh_candidate_features` | 14 | Events in §5.4 | event | S | Retry with backoff; row marked stale in `source_versions`; dead-letter alert |
| `staffing.rebuild_candidate_features` | 14 | `15 2 * * *` | cron | S | Partial failure keeps previous rows; alert if > 1% stale |
| `staffing.compute_demand_forecasts` | 14 | `10 3 * * *`, and `labs.sow.signed` | cron + event | S | Alert to supply ops; panel stays at last forecast until stale |
| `staffing.publish_expected_waits` | 14 | `40 3 * * *` | cron | S | Alert; published values unchanged on failure |
| `staffing.close_forecast_weeks` | 14 | `5 0 * * 1` | cron | S | Retry next day |
| `staffing.compute_matches` | 14 | Events (`labs.engagement.opened`, `staffing.panel_spec.confirmed`, place freed); `30 4 * * *` for every open … | cron + event | S | Run `failed`, previous run kept; alert to delivery lead |
| `staffing.expire_offers` | 14 | `*/15 * * * *` | cron | S | Retry; nothing expires early |
| `staffing.remind_offer_expiry` | 14 | `0 * * * *` | cron | B | Skip if missed (expiry still accurate on page) |
| `staffing.countersign_documents` | 14 | Event (signature recorded) | event | S | Retry; E-18 shows "waiting for countersignature" |
| `staffing.mark_ready_on_start_date` | 14 | `5 * * * *` | cron | S | Retry hourly |
| `staffing.issue_planned_end_notices` | 14 | `20 * * * *` | cron | S | Alert to delivery lead; A-06 "End date without notice" flag |
| `staffing.issue_ending_notices` | 14 | Workflow on batch `approved` | workflow | S | Blocked notices listed; batch `partially_blocked`; alert |
| `staffing.end_placements` | 14 | `25 * * * *` | cron | S | Retry; A-07 alert if a placement is past end and still `ending` |
| `staffing.remind_unacknowledged_notices` | 14 | `0 9 * * *` | cron | B | Skip on failure (acknowledgement never gates pay) |
| `staffing.check_client_pauses` | 14 | `0 8 * * 1-5` | cron | S | Alert escalates to supply ops after 1 business day |
| `staffing.notify_waitlist` | 14 | `staffing.panel.intake_changed` (to open), `labs.engagement.opened`; drain `50 7 * * *` | cron + event | S | Retry; budget overflow rolls to next day |
| `staffing.purge_unconfirmed_waitlist` | 14 | `35 1 * * *` (as `app_retention`) | cron | S | Alert on failure (retention ≤ 7 days late, `01` §3.3) |
| `staffing.expire_referral_attributions` (v1) | 14 | `45 1 * * *` | cron | S | Retry |
| `staffing.compute_offer_parity` | 14 | `20 4 * * 1` | cron | S | Alert to data_owner on failure |
| `staffing.compute_override_rates` | 14 | `25 4 * * 1` | cron | S | Alert |
| `staffing.reorder_waitlist` | 14 | `staffing.panel.intake_changed`; `45 3 * * *` | cron + event | S | Retry |
| `work.return_expired_reservations` | 15 | `* * * * *` | cron | S | Retries next minute; alert if a brief stays lapsed > 10 min (C1 time paid on return) |
| `work.warn_reservation_expiry` | 15 | `* * * * *` | cron | B | Best effort; the client also warns from its own copy of `reserved_until` |
| `work.close_stale_counting_intervals` | 15 | `*/2 * * * *` | cron | S | Alert if > 1% of counting sessions time out within 5 min (possible outage → incident) |
| `work.process_item_import` | 15 | Queue message on `ImportItems`; Workflow for large files | workflow + queue + event | S | Per-chunk retry ×5; then `failed` + lab notice |
| `work.refresh_brief_queue_counts` | 15 | On item/brief state change (debounced 5 s) + `*/5 * * * *` sweep | cron | S | Stale counts show their as-of time (AP13) |
| `work.reconcile_work_log` | 15 | `15 2 * * *` | cron | S | Any mismatch → ops alert and `GetWorkLogReconciliation` blocks 17's pay-run approval (AP11) |
| `work.purge_expired_drafts` | 15 | `30 3 * * *` (`app_retention`) | cron | S | Deletion receipt via 26 |
| `work.rebuild_eligibility` | 15 | Manual and `0 4 * * 0` | cron | S | Reservations fall back to sync queries during rebuild |
| `work.sync_brief_type_registry` | 15 | On deploy (post-migration step) | deploy/CI | S | Hash change for an existing version fails the deploy |
| `work.credit_outage_time` | 15 | `platform.incident.updated` (resolved) | event | S | Retry; alert on DR failure (credit not applied without its DR) |
| `work.expire_problem_report_slas` | 15 | Via 26 SLA clocks (`SLA-PROBLEM-ACK`) | event | S | Breaches recorded, never silenced (AP13) |
| `work.estimate_accuracy_alert` | 15 | `0 6 * * *` | cron | B | — |
| `quality.release_stale_reviews` | 16 | `*/15 * * * *` | cron | S | retried next tick; alert if > 50 stale |
| `quality.expire_challenge_drafts` | 16 | `5 * * * *` | cron | S | next tick |
| `quality.compute_agreement` (daily) | 16 | `20 2 * * *`, Workflow fan-out, one step per active project | cron + workflow | S | step retries ×3 with backoff; run `failed` → ops alert; pages keep the previous snapshot with its as-of |
| `quality.compute_agreement` (weekly) | 16 | `10 3 * * 1` | cron | S | as above |
| `quality.compute_agreement` (event) | 16 | `delivery.batch.prepared`, pilot completion, ceiling completion, gold change, freeze | event | S | freeze mismatch blocks 20's freeze and alerts the data owner |
| `quality.detect_gold_disputes` | 16 | `40 3 * * *` | cron | S | next day |
| `quality.recalculate_after_gold_change` | 16 | `quality.gold_item.retired`, re-adjudication confirmed | event | S | retry; alert after 3 |
| `quality.scan_referee_calibration` | 16 | `5 4 * * *` | cron | S | next day |
| `quality.schedule_ceiling` | 16 | `25 4 * * *` | cron | S | alert if raters insufficient |
| `quality.cohort_fairness` | 16 | `40 3 * * 1` | cron | S | next week |
| `quality.time_anomaly_check` | 16 | `work.work_session.closed` | event | B | skipped after 24 h |
| `quality.lab_issue_response_watch` | 16 | `15 * * * *` | cron | S | next tick |
| `quality.verify_observation_projection` | 16 | `0 5 * * 0` | cron | S | alert on any repaired row |
| `pay.open_cycles` | 17 | `10 0 * * *` | cron | S | Retry; alert if fewer than 2 future cycles exist |
| `pay.close_cycle` | 17 | `*/5 * * * *` | cron | C ★ | Retry each run; heartbeat; page if a cycle is open > 30 min past cutoff |
| `PayRunWorkflow` (Cloudflare Workflow) | 17 | `pay.cycle.closed`; ad hoc on `CreateAdHocPayRun` | workflow + event | C ★ | Each step retries with backoff; a step failure never repeats a provider call without the attempt's idempotency key; heartbeat "run sent by … |
| `pay.prepare_deadline_check` | 17 | `0 * * * *` | cron | C ★ | Page finance approver and founder |
| `pay.execute_due_attempts` | 17 | `*/5 * * * *` | cron | S | Retry; alert on attempts `created` > 1 h |
| `pay.resolve_unknown_payouts` | 17 | `*/10 * * * *` | cron | C ★ | Backoff; alert after `pay.unknown_max_lookups`; never creates a new attempt while unresolved |
| `pay.poll_payouts` | 17 | `*/15 * * * *` (only acts when non-final attempts exist) | cron | S | Retry; alert if an attempt is non-final > `pay.payout_max_transit_business_days` |
| `pay.detect_late_pay` | 17 | `5 * * * *` | cron | C ★ | Retry; heartbeat |
| `pay.accrue_late_credit_daily` | 17 | `20 0 * * *` | cron | S | Retry |
| `pay.enforce_hold_limits` | 17 | `*/15 * * * *` | cron | C ★ | Alert finance approver; A-01 breach tile |
| `pay.release_due_holds` | 17 | `0 * * * *` | cron | S | Retry; page if release would breach in < 1 business day |
| `pay.render_statement_documents` | 17 | `pay.statement.published` | event | S | Retry; E-30 renders on demand meanwhile; alert after 6 h |
| `pay.mark_payout_methods_eligible` | 17 | `*/15 * * * *` | cron | S | Retry |
| `pay.sync_payee_status` | 17 | `0 5 * * *` | cron | S | Retry; dependency alert |
| `pay.tax_form_expiry_notices` | 17 | `0 6 * * *` | cron | S | Retry |
| `pay.snapshot_fx_rates` | 17 | `30 16 * * 1-5` | cron | S | Retry; stale rate (> 3 business days) raises `fx_missing` at prepare |
| `pay.fund_check` | 17 | `0 12 * * *` | cron | S | Alert; shortfall at approval is blocking |
| `pay.ingest_provider_reports` | 17 | `15 3 * * *` per provider account; `15 * * * *` on pay days and the 3 days after | cron | S | Retry; `DEPENDENCY` → run `failed`, alert if no successful ingest for 36 h |
| `pay.reconcile_ledger_integrity` | 17 | `30 2 * * *` | cron | S | P1 alert on `ledger_unbalanced`; blocks approvals |
| `pay.reconcile_subledger` | 17 | `40 2 * * *` | cron | S | Alert; blocks the affected practitioners' items |
| `pay.reconcile_work_log` | 17 | `50 2 * * *` and inside `PreparePayRun` | cron | S | Alert on mismatch; blocks the run |
| `pay.rederive_statements` | 17 | `0 4 * * *` (last 2 days); `0 5 * * 0` (weekly 2% sample of older, `pay.statement_sample_bps`) | cron | S | P1 alert on mismatch; stops further publication until explained |
| `pay.rebuild_projections` | 17 | `0 3 * * 0` | cron | S | Alert; never swaps a drifting projection silently |
| `pay.settle_payee_balances` | 17 | `pay.payout.succeeded` for `closure_pending` payees; `30 5 * * *` | cron + event | S | Retry; 10's daily re-evaluation is the second backstop |
| `pay.open_accounting_period` | 17 | `5 0 1 * *` | cron | S | Retry |
| `pay.period_close_reminder` | 17 | `0 9 3 * *` | cron | B | — |
| `pay.export_journal` | 17 | on `CloseAccountingPeriod` | event | S | Retry; alert |
| `pay.issue_annual_tax_documents` (v1) | 17 | `0 6 10 1 *` | cron | S | Retry; alert before the statutory deadline (31 Jan for 1099-NEC) |
| `standing.seal_chain_day` | 18 | `15 0 * * *` | cron | C ★ | Retry every 5 min; alert if a day is unsealed at 01:00 |
| `standing.anchor_chain_day` | 18 | after seal (Workflow `standing-anchor`) | workflow + event | C ★ | Exponential retry up to `standing.anchor_max_attempts`; alert at 24 h without any anchor (`01` §3.2) |
| `standing.verify_chain` | 18 | `30 2 * * *` (daily: yesterday + `standing.chain_verify_sample_days` random days); `30 3 * * 0` (full) | cron | C ★ | Any non-`ok`: P1 alert (Sentry + Better Stack), event `standing.chain.verification_failed` |
| `standing.open_default_reviews` | 18 | `*/15 * * * *` | cron | S | Retry; alert if any review is > 1 h past its window without a review |
| `standing.remind_response_window` | 18 | `0 * * * *` | cron | S | Retry |
| `standing.escalate_unassigned_appeals` | 18 | `*/15 * * * *` | cron | S | Alert to appeals lead |
| `standing.capture_system_record_evidence` | 18 | on `standing.appeal.submitted` with pointers | event | S | Retry; on permanent failure posts a `system_notice` so the reviewer reads the record directly |
| `standing.watch_remedies` | 18 | `0 * * * *` | cron | S | Alert appeals lead and owning team; A-01 breach count |
| `standing.restriction_review_due` | 18 | `0 7 * * *` | cron | S | Alert |
| `standing.rebuild_standing_statuses` | 18 | `0 3 * * *` | cron | S | Alert on drift > 0 |
| `standing.verify_notice_snapshot` | 18 | on `comms.message.sent` for Standing templates | event | S | P2 alert on mismatch |
| `standing.expire_appeal_drafts` | 18 | `0 4 * * *` | cron | S | Retry |
| `standing.export_decision_trail` | 18 | on `ExportDecisionTrail` | event | S | Retry; audit failure |
| `record.refresh_entry_facts` | 19 | Queue, enqueued by `quality.review.approved`, `quality.challenge.decided`, `staffing.placement.extended` … | cron + queue + event | S | Retry with backoff; stale facts show their as-of time on E-35 |
| `record.finalise_sweep` | 19 | `15 1 * * *` | cron | S | Alert if an entry stays `in_progress` > 24 h after its placement ended |
| `record.evaluate_level_criteria` | 19 | `20 2 * * *` (all), plus Queue per practitioner (debounce `record.criteria_debounce_minutes`) on 16 events … | cron + queue + event | S | Source query down → keep last values with as-of, no promotion that night; alert after 2 consecutive failed nights |
| `record.lapse_record_descriptions` | 19 | `10 6 * * *` | cron | S | Retry |
| `record.remind_description_approvers` | 19 | `0 9 * * 1-5` | cron | S | Retry |
| `record.assign_letter_signers` | 19 | Queue on `record.letter.requested`; sweep `*/30 * * * *` for `unassigned` | cron + queue + event | S | Nobody eligible for > `record.letter_unassigned_alert_hours` → alert `qa_lead` (A-12) |
| `record.letter_signing_watch` | 19 | `0 8 * * 1-5` | cron | S | Alert on second reassignment |
| `record.render_letter_pdf` | 19 | Queue on `record.letter.signed` | queue + event | S | Retry up to `record.pdf_render_max_attempts`; HTML stays canonical |
| `record.render_record_pdf` | 19 | Queue on `record.snapshot.requested` | queue + event | S | as above; owner told on failure |
| `record.expire_share_links` | 19 | `5 * * * *` | cron | S | Retry |
| `record.purge_ephemeral_links` | 19 | `0 5 * * *` | cron | S | Retry |
| `record.rebuild_level_projections` | 19 | `40 3 * * *` | cron | S | Alert on drift > 0 (P2) |
| `record.verify_signature_sample` | 19 | `0 4 * * 1` | cron | S | Any failure → P1 incident (signing or storage integrity) |
| `record.resign_codes` | 19 | On `MarkSigningKeyCompromised` (Workflow, batches of `record.resign_batch_size`) | workflow | S | Resumable; progress on A-29 tooling |
| `record.erase_after_deletion` | 19 | On `iam.account_deletion.completed` (as `app_retention`, after the D-08 window per kind) | event | S | Retry; alert if not done by the D-08 due date |
| `record.promotion_clock_watch` | 19 | On `platform.sla_clock.at_risk` / `breached` for `SLA-PROMOTION` | event | S | Retry |
| `ledger.compute_live_metrics` | 20 | `7 * * * *` (hourly; staff tiles and `public_live`) | cron | S | Failed computation → next hour; 3 consecutive failures for one metric → Sentry + A-26 banner "unavailable since" |
| `ledger.compute_project_ledgers` | 20 | `20 3 * * *` (daily) | cron | S | per-project retry; L-18 shows last as-of |
| `ledger.checkpoint_weekly` | 20 | `40 2 * * 1` (Mondays) | cron | S | retry next hour until success that day |
| `ledger.open_quarter` | 20 | `5 0 1 1,4,7,10 *` | cron | S | alert on failure |
| `ledger.start_freeze` | 20 | `15 4 * * *` (daily check) | cron | S | alert |
| `ledger.freeze_quarter` | 20 | Workflow, started by `StartFreezeComputation` / `RecomputeFreeze` | workflow | S | per-step retries (5, exponential); persistent failure leaves checklist false |
| `ledger.freeze_reminders` | 20 | `0 13 * * 1-5` | cron | B | — |
| `ledger.render_publication` | 20 | Workflow on `ledger.quarter.frozen` / `ledger.metric.restated` | workflow + event | S | retries; hash mismatch → stop and alert |
| `ledger.publish_scheduled` | 20 | `* * * * *` piggybacks on the outbox relay tick | cron + event | S | alert if late by > 5 min |
| `ledger.activate_definition_versions` | 20 | `10 0 1 1,4,7,10 *` | cron | S | alert |
| `ledger.verify_frozen_snapshots` | 20 | `30 5 * * 0` (weekly) | cron | S | Mismatch → Sentry + A-26 red banner + C6 enforcement test result `fail` (25); investigate source mutation |
| `ledger.purge_live_values` | 20 | `50 3 * * *` | cron | S | alert on failure; DB size watch (`02` row 5 trigger) |
| `ledger.sync_metric_consumers` | 20 | deploy step | deploy/CI | S | fails deploy on unknown key |
| `ledger.resign_artifacts` | 20 | manual: started by RB-14 after `platform.MarkSigningKeyCompromised` for purpose `artifact` (integration round 2; no event subscription, `35` R-033) | manual | S | Resumable; P1 alert to `security_admin` until every artefact is re-signed |
| `delivery.plan_batches` | 21 | `25 2 * * *` | cron | S | per-entry retry; A-07 flag |
| `delivery.prepare_batch` | 21 | Workflow from `PrepareBatch` | workflow | S | step retries (5, exponential); persistent → `preparation_error_code`, alert delivery lead |
| `delivery.push_to_destination` | 21 | Workflow from `DeliverBatch` / `RetryDelivery` | workflow | S | attempt `failed` with `next_retry_at` |
| `delivery.retry_failed_deliveries` | 21 | `10 * * * *` | cron | S | then destination `failed`, notify lab and delivery lead |
| `delivery.reverify_destinations` | 21 | `45 4 * * *` | cron | S | two failures → `failed` |
| `delivery.acceptance_reminders` | 21 | `0 14 * * 1-5` | cron | B | — |
| `delivery.auto_accept_batches` | 21 | `20 * * * *` | cron | S | alert on failure (billing depends on it) |
| `delivery.flag_late_schedules` | 21 | `5 1 * * *` | cron | B | — |
| `delivery.expire_batch_downloads` | 21 | `35 3 * * *` | cron | S | retry next day; alert if a batch is > 7 days past retention with files (`01` §3.3 target) |
| `delivery.retire_export_schemas` | 21 | `55 3 * * *` | cron | S | flag otherwise |
| `comms.notify` (subscribers) | 22 | Outbox events in §5.4 via `domain-events` queue | queue + event | S | Backoff, dead letter after 8 attempts; rights types → P1 alert |
| `comms.deliver_messages` | 22 | `email` queue; plus `* * * * *` sweep of `queued` with `scheduled_for <= now()` | cron + queue | S | Provider outage → retries; > 15 min outage → Better Stack alert; status page not affected |
| `comms.sweep_deferred` | 22 | `* * * * *` | cron | B | — |
| `comms.run_scheduled_notifications` | 22 | `*/5 * * * *` | cron | S | Condition query error → retry next run; 3 errors → cancel + alert |
| `comms.send_digests` | 22 | `5 * * * *` (hourly; sends to users whose local 07:30 fell in the last hour) | cron | B | Skip and retry next hour |
| `comms.apply_provider_status` | 22 | `webhooks` queue (Resend events) | queue + event | S | Dead letter → alert |
| `comms.receive_inbound` | 22 | `webhooks` queue (Resend inbound) | queue | S | Dead letter → alert |
| `comms.deliver_webhooks` | 22 | `webhooks-out` messages on the `webhooks` queue + `* * * * *` retry sweep | cron + queue | S | Per-endpoint backoff; auto-disable; never blocks other tenants (one consumer invocation per delivery) |
| `comms.reconcile_provider_status` | 22 | `17 * * * *` | cron | S | Leaves status; alerts if > 5% unknown |
| `comms.budget_monitor` | 22 | `*/15 * * * *` and `1 0 * * *` (create next day row; `1 0 1 * *` month row) | cron | S | Alert to Better Stack + A-01 |
| `comms.rights_delivery_watch` | 22 | `*/10 * * * *` | cron | B | — |
| `comms.lint_drift` | 22 | `23 3 * * *` | cron | B | — |
| `comms.sync_catalogue` | 22 | Deploy hook | deploy/CI | S | Deploy blocked |
| `comms.expire_reply_routes` | 22 | `41 2 * * *` | cron | B | — |
| Retention (26 executor) | 22 | Daily (platform) | event | S | Receipt in `platform.deletion_receipts` |
| `content.sync_release` | 23 | Post-deploy hook `/api/jobs/content.sync_release` | deploy/CI | S | Retry ×5; release marked `content_unsynced`; next deploy blocked; Sentry alert |
| `content.preflight` | 23 | CI call per PR | deploy/CI | S | CI fails closed if unreachable |
| `content.publish_scheduled` | 23 | `*/10 * * * *` | cron | S | Retry next run |
| `content.legal_effective` | 23 | `5 0 * * *` in the entity zone (expressed in UTC by `CRON_TZ`) | cron | S | Alert to Legal on failure; pages keep showing the pending banner until it runs |
| `content.render_legal_pdf` | 23 | `content.legal_document.published` | event | S | Retry; page shows "PDF being prepared" |
| `content.reconcile_gates` | 23 | `30 2 * * *` | cron | S | Alert on any drift found |
| `content.review_due` | 23 | `0 7 * * 1` | cron | B | — |
| `content.expire_consents` | 23 | `15 3 * * *` | cron | B | — |
| `content.withdrawal_watch` | 23 | `0 * * * *` | cron | S | P2 alert |
| `content.document_request_sla` | 23 | `0 * * * *` | cron | B | — |
| `content.press_ack_watch` | 23 | `0 * * * *` | cron | B | — |
| `content.reindex_search` | 23 | `content.document.published` | event | B | — |
| Retention (26 executor) | 23 | Daily | event | S | Receipts |
| `support.sync_contact_routes` | 24 | Deploy (post-migration) | deploy/CI | S | Deploy blocked |
| `support.auto_resolve_waiting` | 24 | `17 * * * *` (hourly) | cron | S | Retry next hour; counts in desk health |
| `support.reconcile_ticket_clocks` | 24 | `27 * * * *` (hourly) | cron | S | Sentry alert; never silently stops a clock |
| `support.reassign_orphaned_advocates` | 24 | `10 6 * * *` | cron | S | A-01 alert when no eligible advocate exists (D-49, K4) |
| `support.check_account_team_coverage` | 24 | `20 6 * * *` | cron | S | A-01 configuration alert |
| `support.privacy_due_digest` | 24 | `5 7 * * *` | cron | S | Retry |
| `support.helpdesk_bridge_probe` | 24 | `40 8 * * 1` (weekly) plus Better Stack heartbeat | cron | C ★ | Missed heartbeat → founder alert; desk banner "Email bridge may be down: log support@ mail manually" |
| `support.ai_spend_check` | 24 | `50 23 * * *` | cron | S | Alert; flag change audited |
| `support.rebuild_advocate_current` | 24 | `30 3 * * 0` (weekly) | cron | S | Alert |
| Retention (26 executor) | 24 | Daily (platform) | event | S | Receipt in `platform.deletion_receipts`; failures alert |
| `ops.evaluate_batch_rules` | 25 | `7 * * * *` (hourly) | cron | S | Per-rule transaction; failing rule marked in job run; Sentry alert after 3 consecutive failures |
| `ops.reconcile_exposure` | 25 | `17 3 * * *` | cron | S | Mismatch > 0 alerts Welfare lead and founder; never lowers counters silently (corrections are entries) |
| `ops.rebuild_queue_items` | 25 | `27 2 * * *` | cron | S | Projection; on failure A-01 keeps last good projection and shows its as-of time |
| `ops.recompute_claimability` | 25 | `37 4 * * *` | cron | S | Any auto-revocation alerts owner and founder via 22 |
| `ops.run_control_probes` | 25 | `47 1 * * *` | cron | C ★ | A `fail` triggers auto-revocation and `ops.enforcement_test.failed`; Better Stack heartbeat expects the job daily |
| `ops.record_enforcement_tests` | 25 | Route handler, called by GitHub Actions on `main` and release tags | HTTP (CI) | S | Unknown test names rejected loudly; missing results simply age out and block claimability |
| `ops.compute_rule_precision` | 25 | `57 5 * * 1` (Mondays) | cron | B | Analytics only |
| `ops.draw_weekly_decision_sample` | 25 | `3 6 * * 1` | cron | B | Non-critical; retry next hour |
| `ops.no_penalty_audit` (v1) | 25 | `13 6 2 1,4,7,10 *` (quarterly) | cron | S | `difference_found` alerts the C14 owner and Welfare lead; it is not auto-revocation (needs human analysis) |
| `ops.signal_triage_ageing` | 25 | `23 * * * *` | cron | S | Alert only; signals never auto-dismissed (AP13) |
| `ops.project_report_rate_alert` (v1) | 25 | `33 7 * * *` | cron | S | Aggregate only; suppressed below n |
| Retention of ops data | 25 | 26 `platform.execute_retention` | event | S | Owned by 26 |
| `platform.dispatch_due_jobs` | 26 | Cloudflare Cron `* * * * *` (the only cron trigger) | cron + event | C ★ | Heartbeat every minute; a missed heartbeat pages the founder |
| `platform.relay_outbox` | 26 | same tick, plus after-commit nudge | event | C ★ | Shares the dispatcher heartbeat (withheld when lag > 300 s); `relay_attempts ≥ 5` alerts |
| `platform.deliver_event` | 26 | queue `domain-events` | queue + event | S | Backoff, 10 attempts, DLQ |
| `platform.mark_consumer_dead` | 26 | queue `domain-events-dlq` | queue + event | S | Founder paged for critical consumers |
| `platform.process_webhook` | 26 | queue `webhooks` | queue | S | Backoff, 10 attempts, `webhooks-dlq` |
| `platform.requeue_webhooks` | 26 | `*/5 * * * *` | cron | S | Alert if > 0 for 15 min |
| `platform.sweep_clocks` | 26 | `*/5 * * * *` | cron | C ★ | Heartbeat; a sweep gap > 15 min alerts (clock events would be late) |
| `platform.sweep_stuck_job_runs` | 26 | `*/5 * * * *` | cron | S | Alert |
| `platform.scan_file` | 26 | event (after `FinaliseUpload`) | event | S | 3 retries; `scanning` > 30 min alerts |
| `platform.delete_file_objects` | 26 | `*/10 * * * *` | cron | S | Retry; > 24 h pending alerts `data_owner` |
| `platform.expire_abandoned_uploads` | 26 | `23 * * * *` | cron | S | Retry |
| `platform.execute_retention` (`ExecuteRetentionWorkflow`; `RetentionWorkflow` retired, `35` R-134) | 26 | `17 2 * * *` | cron + workflow | C ★ | Per-step retry; lag over `platform.retention_max_lag_days` alerts `data_owner` |
| `platform.recompute_retain_until` | 26 | event (policy published, owner trigger date set) | event | S | Retry |
| `platform.archive_outbox` | 26 | `41 3 * * *` | cron | S | Retry; never deletes without an R2 object and receipt |
| `platform.forward_analytics` | 26 | `*/5 * * * *` | cron | S | Retry; events older than buffer days dropped and counted |
| `platform.rollup_audit_daily` | 26 | `pg_cron` `11 0 * * *` | pg_cron | S | Retry; L-19 shows "as of" time |
| `platform.create_audit_partitions` | 26 | `pg_cron` `0 4 1 * *` | pg_cron | S | Alert if fewer than two future partitions exist |
| `platform.purge_ephemeral` | 26 | `pg_cron` `47 * * * *` | pg_cron | S | Retry |
| `platform.expire_change_proposals` | 26 | `13 * * * *` | cron | S | Retry |
| `platform.sweep_maintenance` | 26 | `* * * * *` (dispatcher) | cron | S | Alert on overrun; founder paged if a pay run is now inside |
| `platform.refresh_tenant_security_profiles` | 26 | `29 1 * * *` and on events (§5.4) | cron + event | S | Retry |
| `platform.write_status_fallback` | 26 | `*/5 * * * *` | cron | S | Alert after 3 failures |
| `platform.check_calendar_coverage` | 26 | `7 9 1 11 *` | cron | S | Alert `data_owner`; clocks fail closed in that year until filled |
| `platform.check_quota_usage` | 26 | `53 6 * * *` | cron | S | Alert to founder |
| `platform.reconcile_files` | 26 | `3 5 * * 0` | cron | S | Report; never auto-deletes tenant objects |
| `platform.sync_schedules` | 26 | deploy step | deploy/CI | S | Deploy fails if a critical schedule would be removed without a change proposal |
| `platform.mirror_deletion_receipt` | 26 | after commit of each deletion receipt; hourly sweep `37 * * * *` for receipts with no succeeded run (adopted in integration round 2) | event + cron | C | Retry like any consumer; unmirrored receipts older than 1 h alert; a drill without replay fails (ADR-0028, `35` R-130) |
| `platform.rollup_noop_job_runs` | 26 | `43 0 * * *` (adopted in integration round 2) | cron | S | Retry (`35` R-139) |
| `platform.issue_backup_urls` | 26 | `backup.yml`, backup token (integration round 2) | CI | S | Refusal fails that night's object copy; H4 not sent |

### 9.3 Durable Workflows

Workflows are used where a job waits (hours to weeks) or has many externally visible steps. Each `step.do` is idempotent with a deterministic key and is recorded in `job_runs` (`trigger_kind = workflow_step`).

| Workflow (job name) | Module | Started by | Steps and waits | Instance ID | Name used in ADR-0003 / 26 |
|---|---|---|---|---|---|
| `PayRunWorkflow` (`pay.run_pay_run`, **proposed** job name) | 17 | `pay.cycle.closed` (own); `CreateAdHocPayRun` | Fetch balances and FX → `PreparePayRun` → daily refresh until `approved` (`step.sleep` 24 h, 06:00 UTC) → `step.sleepUntil(send_not_before_at)` → `SendPayRun` → one step per payout attempt with the provider idempotency key → poll to final → `ReconcilePayRun`; heartbeat by 10:00 on pay day | `pay_run_id` | `PayRunWorkflow` |
| `DataExportWorkflow` (`iam.export_data`, **proposed** job name) | 10 | `iam.data_export.requested` (own) | One step per module exporter → zip → `RegisterUpload` → `MarkDataExportReady`; due in 48 h | request ID | `DataExportWorkflow` |
| `staffing.issue_ending_notices` | 14 | A-10 batch approved | One step per notice, each in its own transaction calling `pay.CalculateWindDown`; blocked notices listed | batch ID | `WindDownWorkflow` (no weeks-long wind-down Workflow exists: endings are driven by the hourly `staffing.end_placements`) |
| `delivery.prepare_batch` | 21 | `PrepareBatch` (from `delivery.plan_batches` or size trigger) | Assemble content → `delivery.batch.prepared` → wait for `quality.agreement.computed` (batch scope) → criteria → `MarkBatchReady` | batch ID | `DatasetExportWorkflow` |
| `delivery.push_to_destination` | 21 | `DeliverBatch`, `RetryDelivery` | Push files to the lab destination; attempts with `next_retry_at` | (batch, attempt) | `DatasetExportWorkflow` |
| `ledger.freeze_quarter` | 20 | `StartFreezeComputation`, `RecomputeFreeze` | One step per metric version × scope → `CompleteFreezeComputation` | (freeze, run) | `LedgerFreezeWorkflow` |
| `ledger.render_publication` | 20 | `ledger.quarter.frozen`, `ledger.metric.restated` (own) | Figures, CSV, JSON, PDF, signature → `MarkPublicationReady` | (publication, revision) | — |
| `standing.anchor_chain_day` | 18 | After `standing.seal_chain_day` | FreeTSA and OTS requests → store receipts → sleep 6 h and upgrade OTS until attested | chain day | — (26 calls its heartbeat `standing.anchor_dr_chain`) |
| `platform.execute_retention` | 26 | `17 2 * * *` | Per policy, target, as-of day and batch; legal-hold check; receipts | (policy, target, day) | `RetentionWorkflow` |
| `ExportAuditLogWorkflow` (`platform.export_audit_log`, adopted in integration round 2) | 26 | `ExportAuditLog` (L-19) | Page `platform.audit_log_tenant_v` → file → sign → audit row | export ID | `AuditExportWorkflow` (retired, `35` R-134) |
| `BuildSecurityPackWorkflow` (`platform.build_security_pack`, adopted in integration round 2) | 26 | L-20 "Download security pack" | Zip 23's diligence documents and the tenant's certificates | request ID | `SecurityPackWorkflow` (retired, `35` R-134) |
| `quality.compute_agreement` (daily, weekly) | 16 | Cron fan-out | One step per active project, 3 retries | (project, schedule, date) | — |
| `profile.parse_cv` | 11 | `platform.file.scanned` (clean CV) | Signed URL → `CvParser.parse` → `ApplyCvParseResult` | (cv, parser version) | — |
| `work.process_item_import` (large files) | 15 | `ImportItems` | Per chunk, 5 retries | (import, chunk) | — |
| `record.resign_codes` | 19 | `MarkSigningKeyCompromised` | Batches of `record.resign_batch_size` | (code, new key) | — |

Rule (adopted by `35` R-134, §11 X-15): the Workflow class is the PascalCase of its job name (the schema prefix is dropped, as in `35` R-134's example `staffing.issue_ending_notices` → `IssueEndingNoticesWorkflow`; so `ledger.freeze_quarter` → `FreezeQuarterWorkflow`), and ADR-0003's names (`WindDownWorkflow`, `DatasetExportWorkflow`, `LedgerFreezeWorkflow`) are retired. `PayRunWorkflow` and `DataExportWorkflow` keep their names as aliases because 17 and 10 use them throughout.

### 9.4 Commitment-critical schedules and heartbeats

| Job | Module | Cadence | Why critical | Heartbeat or page |
|---|---|---|---|---|
| `platform.dispatch_due_jobs` + `platform.relay_outbox` | 26 | every minute | Nothing else runs without them | Heartbeat every minute; withheld when relay lag > 300 s |
| `platform.sweep_clocks` | 26 | every 5 min | Every SLA promise (C2, C4, C5, C7, C8, C10, C14) | Heartbeat; gap > 15 min alerts |
| `platform.execute_retention` | 26 | daily 02:17 | C15 deletion on time | Heartbeat; lag > `platform.retention_max_lag_days` alerts |
| `pay.close_cycle`, `PayRunWorkflow`, `pay.prepare_deadline_check`, `pay.resolve_unknown_payouts`, `pay.detect_late_pay`, `pay.enforce_hold_limits` | 17 | 5 min to hourly; pay day | C5 paid in full, on time; holds released on time | Pay-run heartbeat by 10:00 on pay day; pages finance approver and founder |
| `standing.seal_chain_day`, `standing.anchor_chain_day`, `standing.verify_chain` | 18 | daily | C4, C6 tamper evidence | Alert if unsealed at 01:00, no anchor at 24 h, any non-`ok` verification |
| `ops.run_control_probes` | 25 | daily 01:47 | A-27 claimability evidence for all commitments | Heartbeat expected daily |
| `support.helpdesk_bridge_probe` | 24 | weekly | E-53 promise of a human reply | Heartbeat; founder alert |
| Nightly backup | `33` | daily | Recovery (ADR-0002) | Heartbeat |

Better Stack Free has 10 monitors and `26` Q-26-16 says they are already used, while the list above asks for at least 12 heartbeats (26's six, 17's six critical jobs, 25's probe, 24's bridge probe). **Resolved by `35` R-138 (ADR-0030):** U1–U3 uptime monitors, H1 dispatcher, H2 pay day, H3 composite `platform.check_critical_schedules`, H4 nightly backup; three slots spare. The original proposal follows. **Proposed** resolution (§11 X-25): keep three dedicated heartbeats (dispatcher, pay run, nightly backup) and replace the others with one composite heartbeat pinged every 5 minutes by `platform.check_critical_schedules`, which pings only if every `is_commitment_critical` schedule has `last_succeeded_at` within its expected interval plus grace and no critical consumer is `dead`; A-01 shows which schedule broke the composite.

### 9.5 The nightly window

Most daily jobs run between 00:00 and 06:00 UTC. Durations below are estimates for scheduling only [est]; the point is the order of dependent jobs and the cluster at 02:15–02:30.

```mermaid
gantt
  title Nightly batch window, UTC, selected daily jobs
  dateFormat HH:mm
  axisFormat %H:%M
  section Integrity
  standing.seal_chain_day           :i1, 00:15, 10m
  standing.anchor_chain_day starts  :i2, after i1, 20m
  standing.verify_chain             :i3, 02:30, 20m
  pay.reconcile_ledger_integrity    :i4, 02:30, 10m
  pay.reconcile_subledger           :i5, 02:40, 10m
  work.reconcile_work_log           :i6, 02:15, 15m
  pay.reconcile_work_log            :i7, 02:50, 10m
  pay.rederive_statements           :i8, 04:00, 20m
  section Retention and archive
  platform.execute_retention        :r1, 02:17, 40m
  platform.archive_outbox           :r2, 03:41, 15m
  section Computations
  quality.compute_agreement daily   :c1, 02:20, 40m
  record.evaluate_level_criteria    :c2, 02:20, 30m
  staffing.rebuild_candidate_features :c3, 02:15, 30m
  ledger.compute_project_ledgers    :c4, 03:20, 20m
  staffing.compute_matches          :c5, 04:30, 20m
  ops.recompute_claimability        :c6, 04:37, 10m
  section Projections
  ops.rebuild_queue_items           :p1, 02:27, 10m
  standing.rebuild_standing_statuses :p2, 03:00, 15m
  record.rebuild_level_projections  :p3, 03:40, 10m
```

Ordering rules that matter (and that a future re-timing must keep):

1. `work.reconcile_work_log` (02:15) before `pay.reconcile_work_log` (02:50): 17's check reads 15's reconciliation result, and a mismatch blocks pay-run approval.
2. `standing.seal_chain_day` (00:15) before `standing.verify_chain` (02:30): verification of yesterday needs the sealed day and at least the RFC 3161 token.
3. `staffing.rebuild_candidate_features` (02:15) and `record.rebuild_level_projections` (03:40) before `staffing.compute_matches` (04:30).
4. **Risk (resolved by `35` R-141: `record.evaluate_level_criteria` moves to 05:10 UTC):** `record.evaluate_level_criteria` (02:20) starts at the same minute as `quality.compute_agreement` (02:20) and may read the previous day's agreement snapshot. If 19's criteria use agreement figures, move it after 16's run (for example 05:10) (**proposed**, §11 X-26).
5. **Load:** nine jobs start between 02:15 and 02:30 on a small Postgres. The dispatcher caps concurrent job calls (`platform.dispatch_max_concurrency` = 4, adopted by `35` R-141) and modules should spread new daily jobs across 00:00–06:00 using jittered minutes (`26` §7).

### 9.6 Load and run-record volume

Cadence of the 260 declared jobs:

| Cadence | Jobs |
|---|---|
| Every minute | 8 (dispatcher, `work.return_expired_reservations`, `work.warn_reservation_expiry`, `ledger.publish_scheduled`, `comms.deliver_messages` sweep, `comms.sweep_deferred`, `comms.deliver_webhooks` retry sweep, `platform.sweep_maintenance`) |
| Every 2 to 30 minutes | 30 |
| Hourly | 39 |
| Daily | 83 |
| Weekly or weekdays | 25 |
| Monthly, quarterly, yearly | 11 |
| Event, queue or deploy only | 64 |

At one `job_runs` row per execution this is about 18,500 rows a day [est] before Workflow steps and event jobs, about 7 million rows over the 400-day retention: several gigabytes with indexes, against the 500 MB Supabase Free database and a large share of the paid tier's 8 GB. **Rule adopted by `35` R-139** (§11 X-27): runs that did no work (`skipped`, or `succeeded` with `output_summary.items = 0`) of jobs with a cadence under one hour are kept for 7 days and rolled up into a daily count per job; failed, timed-out and non-empty runs keep the 400-day retention. This keeps the evidence that matters (what ran and did something, what failed) without storing a million empty minute-ticks.

### 9.7 SLA clock catalogue

**This is the canonical clock catalogue** (`35` R-136; `00` §12.2 points here). Clocks are definitions in `platform.sla_definitions` (26), started, paused, resumed, extended and stopped only by their owner module's commands through the kernel clock commands (`ExtendClock` added by `35` R-113), swept every 5 minutes. The catalogue below merges `00` §12.2 (Ops §0.4), `26` Q-26-11 and every code the module documents use. 26's seed migration installs every row; operational clocks carry no C-ID, and C-linked clocks need A-27 sign-off before they become `active`.

| Clock | Owner | Commitment | Target parameter (examples from module docs) | In `00` §12.2 | Defined in 26 |
|---|---|---|---|---|---|
| `SLA-APP-DECIDE` | 12 | Ops §0.4 | D-39 (proposed 10 business days) | yes | yes |
| `SLA-QUAL-RESULT` | 12 | Ops §0.4 | D-39 (proposed 5 business days) | yes | yes |
| `SLA-CRED-VERIFY` | 11 | Ops §0.4 | per 11; pause reason `referred_to_trust_and_safety` (a DR, reported separately; R-136) | yes | yes |
| `SLA-IDV-REVIEW` | 11 | — | `profile.idv_manual_review_business_days` | no | seed (R-136) |
| `SLA-CHALLENGE` | 16 | C10 | per 16 | yes | yes |
| `SLA-LAB-ISSUE` (v1) | 16 | — | operational, hours | no | seed (R-136) |
| `SLA-APPEAL` | 18 | C4 | `C4.appeal_sla_business_days` | yes | yes |
| `SLA-RELEASE` | 17 (with 18 remedies) | C5 | `C5.release_sla_business_days` | yes | yes |
| `SLA-HOLD-REVIEW` | 17 | C5 | `C5.hold_review_sla_business_days` | yes | yes |
| `SLA-DISPUTE` | 17 | C5 | `C5.dispute_decision_business_days` | yes | yes |
| `SLA-PAY-RUN` | 17 | C5 | explicit `due_at` end of `scheduled_pay_on` | yes | yes |
| `SLA-NOTICE` | 14 | C2 | per 14 | yes | yes |
| `SLA-RULE-GRACE` | 13 | C3 | explicit `due_at` (release `effective_at`) | yes | yes |
| `SLA-LEAD-REPLY`, `SLA-SOW-DRAFT` | 13 | — | operational | no | seed (R-136) |
| `SLA-PROBLEM-ACK` | 15 | — | per 15 §11 Q-C3 | no | seed (R-136) |
| `SLA-PROMOTION` (v1) | 19 | C18 | `C18.promotion_decision_business_days` (10) | no | seed (R-136) |
| `SLA-WELFARE` | 25 | C14 | per 25 | yes | yes |
| `SLA-TS-TRIAGE`, `SLA-LOCK-NOTIFY`, `SLA-LOCK-REVIEW` | 25 | — | operational | no | seed (R-136) |
| `SLA-BREAK-GLASS-REVIEW` | 10 | — | operational | no | seed (R-136) |
| `SLA-SUPPORT-HUMAN` | 24 | — | E-53 (1 business day) | yes | yes |
| `SLA-SUPPORT-URGENT` | 24 | — | `support.urgent_reply_business_hours` (4) | no | seed (R-136) |
| `SLA-SUPPORT-LAB-P1` … `-P4` | 24 | — (L-25) | `support.lab_p1_response_hours` (1 in hours; out of hours `support.lab_p1_out_of_hours_target`, MVP "next 8 hours, best effort", `35` R-163), P2 4, P3 8, P4 16 business hours | no | seed (R-136) |
| `SLA-PRIVACY-RESPONSE`, `SLA-PRIVACY-EXTENSION` | 24 | C15 | statutory (regime-specific) | no | seed (R-136) |
| `SLA-LEDGER-PUBLISH` (v1) | 20 | C6 | open question in 20 | no | seed (R-136) |
| `SLA-BREACH-AUTHORITY` | 26 with 25 | — (statutory) | `platform.breach_authority_notice_hours` (72) | no | seed (R-131, R-136) |
| `SLA-BREACH-NOTICE` | 26 with 25 | C15, C16 | `C15.breach_notice_hours`, `C16.lab_breach_notice_hours` (D-84) | no | seed (R-131, R-136) |

Twelve codes (counting `-P1` to `-P4` separately) were used by modules with no definition in 26, beyond the six 26 already listed in Q-26-11; without a definition `StartClock` fails closed (§11 X-28). **Resolved by `35` R-136:** every code above is seeded by 26 (v1 rows for `SLA-LAB-ISSUE`, `SLA-PROMOTION`, `SLA-LEDGER-PUBLISH`), plus the breach clocks of R-131.

---

## 10. Failure handling

### 10.1 Retry policy by layer

| Layer | What fails | Retry | Gives up after | Then | Alert |
|---|---|---|---|---|---|
| Command transaction | Any error inside the producer's transaction | None inside; the caller retries with its `idempotency_key` (24 h, `platform.idempotency_keys`) or the Workflow step retries | — | Rollback: no state, no DR, no event (`26` PLT-1) | `ERR-…` reference to the user (S-07) |
| After-commit nudge | Service-binding call to the relay | None (fire and forget) | 1 attempt | Next minute tick relays the event | None |
| Relay hand-off | `sendBatch` to `domain-events` | `available_at = now + min(2^n, 300) s` | Never gives up | Event stays in `outbox_pending` | `relay_attempts >= 5`; oldest pending > 300 s withholds the dispatcher heartbeat |
| Event delivery | Any subscriber of the message failed or was deferred | `message.retry`, delay `min(30 × 2^attempts, 3600) s` | 10 queue attempts (about 9 h), or the consumer's `maxAttempts` | DLQ → `MarkConsumerDead` for each subscriber without a `processed` receipt | Sentry + Better Stack; A-01 tile; founder paged for `critical` consumers |
| Ordering guard | An earlier event of the same aggregate is unprocessed | Retry in 30 s | 900 s | Proceed and log an ordering warning (the earlier event dead-letters on its own) | Warning count on A-29 |
| Poison handler error | Payload parse failure, unknown version, invariant breach | No back-off | `platform.poison_max_attempts` (**proposed** 3) | `dead` immediately, without burning 9 hours of retries | As dead letter, tagged `poison` |
| Inbound webhook | Provider ACL failed | As event delivery, on `webhooks-in` | 10 | `webhooks-in-dlq`; `platform.requeue_webhooks` re-enqueues inbox rows without a receipt after 2 min | Alert if unprocessed > 15 min |
| Scheduled job | Handler error | New `job_runs` row with `attempt + 1` | `platform.job_max_attempts` (5) | Run stays `failed`; next slot runs normally | Alert; critical jobs also miss their heartbeat |
| Stuck job | Running beyond `max_runtime_seconds` | — | — | `timed_out` by `platform.sweep_stuck_job_runs` (5 min) | Alert |
| Workflow step | Step threw | Per step: exponential, limit per Workflow (3 to 5 in module docs) | Step limit | Workflow `errored`; `job_runs` failed; the next trigger or a manual run resumes from the failed step (instance ID is deterministic) | Alert; pay run pages |
| Provider call inside a step | Timeout or unknown result | Never blind: resolve the unknown first (`pay.resolve_unknown_payouts`) and repeat only with the same provider idempotency key | `pay.unknown_max_lookups` | Manual resolution on A-16 | Alert |
| Outbound lab webhook | Lab endpoint non-2xx | Per endpoint back-off (22 §4.6) | 22's attempt limit | Delivery `failed`; endpoint auto-disabled after repeated failures; `comms.webhook_endpoint.disabled` | Lab admins notified (S-30.7); 24 opens a system ticket |
| Email | Resend error or outage | 22 §4.3 retries within the send budget | 22 limit | Message `failed`; `comms.message.failed` | Rights messages not sent within 60 min → P1 (`comms.rights_delivery_watch`) |

### 10.2 Dead letters

A dead receipt is never silent and never deleted:

1. **Detection.** `MarkConsumerDead` (DLQ consumer), the poison fast path, or a consumer's own limit sets `status = dead`, `dead_at`, and keeps `last_error_code` and `last_error_ref`.
2. **Alert.** Sentry event tagged with consumer and event ID; Better Stack incident; A-01 platform tile with the count per consumer; the composite critical heartbeat (§9.4) stops while a `critical` consumer has dead receipts.
3. **Who is paged.** Consumers whose loss harms a person directly are `critical`: every `pay.*` subscriber and 17's provider ACLs (C5); every `standing.*` subscriber and 18's remedy targets (C4); 22's rights-locked notification types (C2, C3, C4, C5); 10's `onProtectiveLockApplied` and `iam.complete_account_deletions` (security, C15); 11's `CreatePractitioner`, 12's `ConvertApplicationIntent` and 14's `onApplicationDecided` (an applicant would see nothing); every erasure consumer of `iam.account_deletion.completed` (C15).
4. **Business fallback while dead.** Owning modules already define one: nightly rebuilds (15 `work.rebuild_eligibility`, 14 `staffing.rebuild_candidate_features`, 18 `standing.rebuild_standing_statuses`, 19 `record.finalise_sweep`), re-accrual (`pay.reconcile_work_log`), reconcile jobs (`vetting.refresh_checklists_nightly`, `content.reconcile_gates`, `ops.rebuild_queue_items`), and A-01 queue items for human follow-up.

### 10.3 Replay

```mermaid
sequenceDiagram
  autonumber
  participant OPS as "security_admin or founder on A-29"
  participant PLT as "26 RequestEventReplay"
  participant PG as "Postgres"
  participant RL as "Relay"
  participant DE as "deliver_event"
  OPS->>OPS: fix deployed, root cause written
  OPS->>PLT: replay by event ids or by consumer and time range, reason
  PLT->>PG: receipts dead to replay_requested, audit config_change
  PLT->>PG: re-insert outbox_pending for those events
  RL->>DE: event ids again
  DE->>PG: subscribers with processed receipts skip
  DE->>PG: replay_requested subscribers run, processed or failing
```

Rules:

1. Replay never re-runs a consumer that has a `processed` receipt; there is no "force reprocess". To rebuild a projection from history, use the consumer's own rebuild job (§8.2 M10).
2. Replay is by event ID list or by (consumer, time range) and needs a written reason; it is an audited `config_change`.
3. Before replaying a consumer whose handler changed, the reviewer confirms the handler is still idempotent for old payload versions (`00` §9.1 dual-publish window).
4. Replaying events older than 400 days is not possible from the outbox (archived to R2). An archived event can be re-imported for replay only through a migration reviewed by two people; this is expected never to be needed.

### 10.4 Poison messages

A poison message is one that will fail the same way however often it is retried. Retrying it for 9 hours delays the alert and holds the ordering guard for every later event of the same aggregate. Classification (**proposed** extension of `26` §4.1 step 7, which retries every failure):

| Error | Class | Example | Handling |
|---|---|---|---|
| `DEPENDENCY`, `TIMEOUT`, serialization failure, deadlock, `CONFLICT` (`lock_version` miss) | Retryable | Provider down, concurrent update | Back-off retries |
| Referenced entity not yet visible | Retryable (bounded) | Consumer reads an aggregate whose own event is still in flight | Back-off; dead after the normal limit |
| Payload fails the consumer's zod parse; unknown `version` | Poison | Producer shipped version 2 without dual-publishing | Dead after `platform.poison_max_attempts`; alert names producer and version |
| Domain invariant breach the consumer declares impossible | Poison | 12's `RejectQualificationRework` (rework on a qualification brief, cap 0) | Dead and alert the owner (12 already specifies this) |
| Precondition that cannot become true by waiting | Poison | 13's `onPilotDecided` when the project is paused | Dead with an A-07 alert; never a silent skip (13 already specifies this) |
| Handler bug (unexpected exception) | Retryable until the limit | — | Normal dead letter, fix, replay |

The ordering guard treats a `dead` receipt as "done" for later events (`26` PLT-4), so one poison event cannot stall its aggregate for longer than the poison limit.

### 10.5 End-to-end failure scenarios

| Scenario | What happens | Recovery |
|---|---|---|
| Postgres unavailable | Commands fail with `ERR-…`; nothing is written; dispatcher calls fail; heartbeat misses | Founder paged; on recovery, dispatcher catches up (latest slot, every slot for pay and retention) |
| Cloudflare Queues degraded | Relay back-off; events accumulate in `outbox_pending`; lag alarm at 5 min | Nothing lost; relay drains on recovery; receipts dedupe re-sends |
| `pantheons-jobs` Worker down on pay day | Dispatcher heartbeat misses within minutes; pay-run heartbeat misses at 10:00 | Founder paged; manual pay runbook pays the same day (`33`, C5); catch-up runs every missed pay slot without double pay (slot idempotency, provider idempotency keys) |
| Consumer bug dead-letters thousands of events | Dead receipts for one consumer; others unaffected | Fix, then one replay by consumer and time range |
| Producer ships an incompatible payload | Consumers parse-fail → poison → dead in minutes | Producer dual-publishes or rolls back; replay |
| Two cron ticks overlap | Second claim of a slot is `skipped` | None needed |
| DR inserted at midnight while the day is being sealed | Seal waits on the day lock (§6.2 rule 6) or the insert lands on the next day | None needed |
| Both timestamp providers down | Day stays `anchor_pending`, retries | Alert at 24 h; anchor later (the receipt time then proves the root existed at that later time, still before any later tampering) |
| Verification mismatch | P1; DR-writing deploys frozen | §6.5 runbook |
| Retention job fails | Heartbeat misses; lag alert after `platform.retention_max_lag_days` | Fix and rerun; every executed batch has a receipt |
| Erasure consumer of an account deletion dead | That module still holds personal data | Critical page; fix and replay; daily completeness check (§11 X-29) |

---

## 11. Cross-module conflicts

Every conflict found while merging the module documents, with the proposal made at the time. **All of them are resolved by `35_integration_resolutions.md`** (each row names its R-id; the original proposal is kept as history), and §3 now shows the resolved state. "Blocks MVP" means a runtime failure or a broken promise if shipped as written.

### 11.1 Event names and payloads that do not match

| # | Conflict | Documents | Proposed resolution | Blocks MVP? |
|---|---|---|---|---|
| X-1 | 138 published events are not in `03` §3 "Publishes", and many consumed events are not in `03`'s "Consumes" lists (each module flags its own: 10 *added*, 11 §5.3 note, 12 †, 13 **new**, 16 Q-3, 17 *(new)*, 18 §5.3 note, 19 *(new)*, 21 Q-21.6, 22 Q-COM-2, 25 †) | `03` §3, all module §5.3/§5.4 | **Resolved by `35` R-031.** Original proposal: Regenerate `03`'s Publishes and Consumes lines from the §3 catalogue once the items below are fixed; afterwards generate both from code (§2.2 rule 4) | No (doc) |
| X-2 | 22 subscribes to `iam.session.new_device` (proposed name); 10 publishes `iam.sign_in.new_device` | `22` §5.4, `10` §5.3 | **Resolved by `35` R-044.** Original proposal: 22 subscribes to `iam.sign_in.new_device` (producer's name wins) | Yes (security notice never sent) |
| X-3 | 12 consumes `labs.engagement.requirements_changed` (adds client-required checklist steps); 13 does not publish it | `12` §5.4, `13` §5.3 | **Resolved by `35` R-053.** Original proposal: 13 adds `labs.engagement.requirements_changed` (aggregate `engagement`; payload `engagement_id`, `requirement_version_no`) emitted when client-required checks change; until then 12 re-reads requirements on `labs.engagement.opened` | No (v1 checks) |
| X-4 | 10 consumes `ops.protective_lock.lifted` ("assumed name"); 25 publishes `ops.protective_lock.released` and `ops.protective_lock.reviewed` | `10` §5.4, `25` §5.3 | **Resolved by `35` R-043.** Original proposal: 10 subscribes to `.released` (allow sign-in) and `.reviewed` (recovery requirements) | Yes (a released practitioner stays locked out) |
| X-5 | 22 consumes `quality.alert.raised` / `quality.alert.recovered`; 16 publishes `quality.quality_alert.raised` and no recovery event | `22` §5.4 and §5.3.1 (`quality.alert` webhook), `16` §5.3 | **Resolved by `35` R-044.** Original proposal: 22 subscribes to `quality.quality_alert.raised`; 16 adds `quality.quality_alert.recovered` (same payload plus `recovered_at`) for S-30.2's "it recovered" follow-up and the webhook `state` | No (L-17 webhooks are v1), yes for S-30.2 recovery copy |
| X-6 | Admission and waitlist messages: 22 sends S-25.5 and S-25.7 from `vetting.application.decided`; 12 and 14 say they come from `staffing.panel_membership.admitted` / `.waitlisted` (a capacity race can turn an admit into a waitlist); 14 lists 22 as consumer of both, 22 has no handler | `_integration_notes` (12), `12` §11 Q-1, `14` §5.3, `22` §5.4 | **Resolved by `35` R-036.** Original proposal: 22 moves S-25.5 to `staffing.panel_membership.admitted` and S-25.7 to `.waitlisted`; keeps S-25.6 (decline, rights-locked) on `vetting.application.decided` with `outcome = decline`; `vetting.application.decided` with `admit`/`waitlist` only cancels the S-25.2/S-25.4 schedules | **Yes** |
| X-7 | 15 subscribes to `quality.calibration_round.started`; 16 publishes `quality.calibration_round.issued` (consumer 15) | `15` §5.4, `16` §5.3 | **Resolved by `35` R-037.** Original proposal: 15 subscribes to `quality.calibration_round.issued` | Yes (calibration briefs never issued; D-45 onboarding stalls) |
| X-8 | Expected-wait slip: 14 emits per-member `staffing.panel_membership.expected_wait_slipped` (D-41 threshold applied by 14) for 22; 22 instead consumes panel-level `staffing.panel.expected_wait_published` and applies its own `comms.wait_slip_notify_days` | `14` §5.3, `22` §5.4 | **Resolved by `35` R-054.** Original proposal: 22 subscribes to the per-member event and drops its own threshold, so the rule lives in one place (14) | No |
| X-9 | Outbound `delivery.ready` webhook: 22's catalogue maps it to `delivery.batch.ready`; 21 says the lab email and the `delivery.ready` webhook fire on `delivery.batch.delivered` (`ready` only notifies the delivery lead) | `22` §5.3.1 and §5.4, `21` §5.3 | **Resolved by `35` R-055.** Original proposal: Lab email S-30.1 and webhook `delivery.ready` on `delivery.batch.delivered` (the signed download URL exists only after `DeliverBatch`); `delivery.batch.ready` → internal delivery-lead notice | Yes for L-17 webhook correctness (v1), no for MVP email if fixed |
| X-10 | 24 consumes `comms.webhook.failed` "(endpoint auto-disabled)"; 22 publishes a separate `comms.webhook_endpoint.disabled` | `24` §5.4, `22` §5.3 | **Resolved by `35` R-056.** Original proposal: 24 subscribes to `comms.webhook_endpoint.disabled` | No (v1) |
| X-38 | `platform.file.scanned.result`: 11 expects `clean`/`infected`; 26 emits `clean`/`blocked` | `26` Q-26-9, `11` §3–§4 | **Resolved by `35` R-023.** Original proposal: 11 maps `blocked` to its `malware` failure code (26's answer); no rename | No |
| X-39 | 16 lists 19 as consumer of `quality.referee.qualified` "for a record entry"; 19 consumes it but adds no entry (the level entry is the Record fact) | `16` §5.3, `19` §11 Q-13 | **Resolved by `35` R-057.** Original proposal: 16's consumer note changes to "capability cache and E-38 note" | No |
| X-40 | After `record.level.changed`, 16 schedules a `referee_calibration` round; 19 runs calibration before the promotion decision | `16` §5.4, `19` §11 Q-7 | **Resolved by `35` R-057.** Original proposal: 16's `ProposeRefereeQualification` accepts a calibrated round within `quality.referee_calibration_valid_days` and schedules a new one only when none exists | No |
| X-41 | 19 expects `vetting.qualification_result.issued` to carry `qualification_result_id` and `decision_record_id`; 12's payload names the field `result_id` and carries the DR ID only in the envelope | `19` §11 Q-9, `12` §5.3 | **Resolved by `35` R-001.** Payload: `qualification_result_id, application_id, practitioner_id, qualification_id, outcome, band_code, supersedes_result_id`. Original proposal: 12 renames the payload field to `qualification_result_id` (glossary name) before the first release; consumers read the DR ID from the envelope (`00` §9.1), not the payload | Yes (schema freeze before first consumer ships) |

### 11.2 Consumer lists that disagree

The marks in §3 show every disagreement. Most are documentation drift, but some leave a promise unimplemented. The high-risk ones first:

| # | Conflict | Proposed resolution | Blocks MVP? |
|---|---|---|---|
| X-30a | **17 Pay has no handler** for `work.work_session.credited` (outage credit seconds, D-35), `work.brief.resubmitted` (rework is paid, C1), `quality.submission.not_accepted` (D-26 time still paid or not), `staffing.placement.started`, `.rate_raised` and `.ended` (rate snapshot, final pay), `ops.protective_lock.applied` / `.released` (payout freeze), `ops.welfare_request.referred` (paid counselling time, Q-25-09), `labs.project.paused` (standby pay, D-35) | **Resolved by `35` R-039, R-046.** Original proposal: 17 adds handlers for `work.work_session.credited`, `work.brief.resubmitted`, `ops.protective_lock.applied` / `.released` and `quality.submission.not_accepted` (each with its C1/C5 rule); for the placement events 17 either adds a final-pay check on `.ended` or 14 removes 17 from the list because rates come from the session snapshot; `ops.welfare_request.referred` and `labs.project.paused` wait for Q-25-09 and D-35 | **Yes** (money) |
| X-30b | **15 Work has no handler** for `quality.review.started` (opens the Referee work session), `quality.challenge.assigned`, `quality.ceiling_sample.requested`, `quality.gold_set.published`, `quality.gold_item.retired`, `quality.referee.status_changed`, `quality.submission.not_accepted`, `staffing.placement.ready`, `ops.protective_lock.applied` / `.released`, `ops.protected.settings_changed`, `platform.maintenance_window.changed` (deadline shift, D-58), `profile.credential.expired`, `vetting.qualification.*` and `vetting.qualification_attempt.expired` / `.withdrawn` | **Resolved by `35` R-038, R-039, R-040, R-043, R-047.** Original proposal: 15 adds handlers or the producers drop 15; Referee time (`quality.review.started`, `quality.challenge.assigned`) and maintenance deadline shifts must be handled because they are paid time (C1) and promised deadlines | **Yes** (C1) |
| X-30c | **25 Ops has no handler** for 43 events it is listed for, including `iam.unrecognised_sign_in.reported` (may apply a protective lock), `profile.identity_verification.referred`, `profile.credential.discipline_flag_found` / `.duplicate_detected`, `standing.account_review.opened` / `.decided` (case stages), `standing.restriction.imposed`, `standing.decision.recorded` (A-27 evidence), `staffing.offer_parity.flagged` (governance signal), and the pay A-01 tiles | **Resolved by `35` R-035, R-048.** Original proposal: 25 adds `RecordSignal` handlers for the four signal sources and case-stage handlers for 18's events; A-01 tiles read through queries (`ListOpenClocks`, pay queries) so the pay and vetting "A-01" links are struck from the producers' lists | **Yes** for the signal sources (T&S intake) |
| X-30d | **10 IAM has no handler** for `ops.protective_lock.released` / `.reviewed` (X-4), `pay.payout_method.changed` (E-50 security event), `comms.message.bounced` (contact point flag), `support.privacy_request.opened`, `content.legal_document.published` / `.effective` (acknowledgement prompts) | **Resolved by `35` R-043, R-049.** Original proposal: 10 adds `.released`/`.reviewed`, `pay.payout_method.changed` (security event row) and `comms.message.bounced`; legal acknowledgement prompts are a v1 decision | Yes (lock release) |
| X-31 | 26 is listed as consumer of `standing.chain.verification_failed` (incident), `ops.enforcement_test.failed`, `pay.reconciliation.exception_raised`, `comms.send_budget.threshold_reached`, and of `content.document.*`, `labs.project.created`, `record.public_handle.changed`, `iam.sso_connection.changed` for search and L-20 refresh; 26's §5.4 has none of them | **Resolved by `35` R-026, R-035, R-050.** Original proposal: Search indexing is synchronous through `IndexDocument` (26 §1.1), so producers drop 26 for indexing; 26 adds `OpenIntegrityIncident` for `standing.chain.verification_failed` (like its pay-run auto-incident) and `RefreshTenantSecurityProfile` for `iam.sso_connection.changed`; budget and enforcement alerts go through 25 | Yes for the chain incident (C6) |
| X-32 | 17 lists 13 as consumer of `pay.pay_line.accepted` for "billing usage"; 13 records usage from `work.brief.submitted`, `quality.submission.accepted`, `quality.item.finalised`, `delivery.batch.accepted` and `staffing.placement.ending_notice_issued` | **Resolved by `35` R-094.** Original proposal: 13's own list is the single usage source; 17 removes 13. Lab billing must not depend on practitioner pay events, and two sources would double-count | No (doc), but prevents double billing |
| X-11 | 176 producer-listed links name 22 without a 22 subscriber row in its §5.4. Some of them are covered by 22's generic resolver, which acts on every event type listed in a notification type's `resolve_on_events` (`22` §2.2, for example `pay.payout_method.ready` resolving S-27.5, `vetting.application.completed` unpinning the information request); the rest have no handler at all (for example `staffing.panel_membership.admitted`, `record.level.changed`, `record.letter.signer_assigned`, `pay.hold.forfeited`, `pay.payout_method.ready`, `pay.tax_form.*`, `support.ticket.opened`, `support.privacy_request.*`, staff alerts such as "22 (QA lead)") | **Resolved by `35` R-032, R-034, R-045.** 22 is catalogue-driven with one subscriber `comms.notify_from_catalogue`; staff alerts are `staff.` types (no `comms.staff_alert` subscriber); the missing rights-locked types are added by R-045. Original proposal: 22's §5.4 is the subscriber registry. For each link: (a) practitioner or lab notice with an S-25–S-30 row → add the subscriber and notification type; (b) staff alert → one **proposed** `comms.staff_alert` subscriber driven by a declarative event-to-role table, so 22 does not grow one handler per alert; (c) no template exists → the producer removes 22 | Yes for rights-locked types (C2, C3, C4, C5) that are missing; no for the rest |
| X-12 | 74 events list 20 Open Ledger as a consumer; 20 consumes no events by design and reads reporting views | **Resolved by `35` R-032, R-033.** Original proposal: Producers mark these as "(20) reporting view" (as §3 does) and keep the view contract in their §2.3 or §8 | No |
| X-33 | All remaining drift: producer lists a module with no handler, or a handler exists that the producer does not list (tables below) | **Resolved by `35` R-032.** Original proposal: Fix in each document; long term generate both lists from `subscribers.ts` (§2.2 rule 4) | No |

**Producer lists the consumer, but the consumer's §5.4 has no handler** (excluding 20), by consumer module. **Resolved by `35` R-032:** each link below was struck from §3 unless `35` §3.2 assigns the handler to that consumer (for example 10's four links via R-043 and R-049, 15's via R-037 to R-047, 17's via R-039, R-043 and R-046, 25's via R-043 and R-048); the list is kept as the record of what was struck:

| Consumer | Links | Events |
|---|---|---|
| 10 | 7 | `comms.message.bounced`, `content.legal_document.effective`, `content.legal_document.published`, `ops.protective_lock.released`, `ops.protective_lock.reviewed`, `pay.payout_method.changed`, `support.privacy_request.opened` |
| 11 | 1 | `staffing.waitlist.demand_signal` |
| 12 | 4 | `labs.engagement.opened`, `pay.pay_rail.changed`, `work.brief.opened`, `work.brief.reserved` |
| 13 | 29 | `content.legal_document.effective`, `content.legal_document.published`, `delivery.batch.delivered`, `delivery.batch.rework_requested`, `delivery.batch.superseded`, `delivery.schedule.revised`, `iam.lab_member.joined`, `iam.lab_member.suspended`, `pay.pay_line.accepted`, `pay.rate_method.published`, `profile.taxonomy_version.published`, `quality.agreement.computed`, `quality.quality_alert.raised`, `quality.reference_disagreement.acted`, `quality.submission.accepted`, `record.level.changed`, `staffing.placement.ended`, `staffing.placement.ending_notice_amended`, `staffing.placement.ending_notice_withdrawn`, `support.account_team.changed`, `support.ticket.opened`, `support.ticket.resolved`, `vetting.jurisdiction.eligibility_changed`, `work.brief_config.published`, `work.item.authored`, `work.item.withdrawn`, `work.item_import.completed`, `work.problem_report.resolved`, `work.problem_report.submitted` |
| 14 | 21 | `content.legal_document.effective`, `content.legal_document.published`, `iam.account_deletion.cancelled`, `iam.account_deletion.scheduled`, `labs.project.pause_deadline_reached`, `labs.training_module.published`, `ops.protected.settings_changed`, `pay.rate_method.published`, `profile.background_check.completed`, `profile.background_check.declined`, `profile.background_check.expired`, `profile.background_check.required`, `profile.background_check.started`, `profile.practitioner.closed`, `profile.taxonomy_version.published`, `record.entry.finalised`, `standing.status.changed`, `support.ticket.opened`, `vetting.application.started`, `vetting.application.withdrawn`, `work.brief.skipped` |
| 15 | 21 | `ops.protected.settings_changed`, `ops.protective_lock.applied`, `ops.protective_lock.released`, `platform.file.scanned`, `platform.maintenance_window.changed`, `profile.credential.expired`, `quality.calibration_round.issued`, `quality.ceiling_sample.requested`, `quality.challenge.assigned`, `quality.gold_item.retired`, `quality.gold_set.published`, `quality.referee.status_changed`, `quality.review.started`, `quality.submission.not_accepted`, `staffing.placement.ending_notice_issued`, `staffing.placement.ready`, `vetting.application.withdrawn`, `vetting.qualification.published`, `vetting.qualification.retired`, `vetting.qualification_attempt.expired`, `vetting.qualification_attempt.withdrawn` |
| 16 | 10 | `delivery.batch.rework_requested`, `labs.standard_release.published`, `labs.standard_release.withdrawn`, `ops.case.closed`, `ops.case.opened`, `ops.case.restriction_approved`, `platform.file.scanned`, `vetting.qualification_result.issued`, `work.brief.reported`, `work.item.withdrawn` |
| 17 | 13 | `labs.invoice.overdue`, `labs.project.paused`, `ops.protective_lock.applied`, `ops.protective_lock.released`, `ops.welfare_request.referred`, `platform.maintenance_window.changed`, `quality.submission.not_accepted`, `record.level.changed`, `staffing.placement.ended`, `staffing.placement.rate_raised`, `staffing.placement.started`, `work.brief.resubmitted`, `work.work_session.credited` |
| 18 | 5 | `pay.hold.forfeited`, `platform.file.scanned`, `quality.challenge.submitted`, `staffing.placement.ending_notice_withdrawn`, `support.advocate.assigned` |
| 19 | 2 | `content.consent.revoked`, `profile.practitioner.closed` |
| 21 | 4 | `iam.api_key.revoked`, `platform.file.scanned`, `platform.retention.executed`, `work.item.withdrawn` |
| 22 | 176 | `content.benchmark.published`, `content.copy_gate.changed`, `content.diligence_document.published`, `content.document.published`, `content.document_request.fulfilled`, `content.open_door.forwarded`, `delivery.batch.accepted`, `delivery.batch.content_deleted`, `delivery.batch.rework_requested`, `delivery.batch.superseded`, `delivery.datasheet.generated`, `delivery.destination.failed`, `delivery.destination.verified`, `delivery.schedule.revised`, `iam.access_request.submitted`, `iam.access_review.opened`, `iam.api_key.created`, `iam.api_key.revoked`, `iam.auth_email.sent`, `iam.break_glass.invoked`, `iam.contact_point.verified`, `iam.lab_member.joined`, `iam.mfa_factor.enrolled`, `iam.mfa_factor.removed`, `iam.sign_in.new_device`, `iam.sso_connection.changed`, `iam.staff_access.expired`, `iam.staff_access.granted`, `iam.staff_access.revoked`, `iam.unrecognised_sign_in.reported`, `iam.user.created`, `labs.engagement.opened`, `labs.engagement.rate_raised`, `labs.engagement_notice.acknowledged`, `labs.engagement_notice.withdrawn`, `labs.invoice.overdue`, `labs.invoice.paid`, `labs.lead.submitted`, `labs.project.pause_deadline_reached`, `labs.project.paused`, `labs.project.phase_changed`, `labs.project.resumed`, `labs.project_scope.returned`, `labs.project_scope.submitted`, `labs.sow.changes_requested`, `labs.sow.sent`, `labs.sow.signed`, `labs.standard_release.withdrawn`, `labs.standard_version.approved`, `labs.standard_version.submitted`, `labs.training_module.published`, `ledger.metric.restated`, `ledger.quarter.frozen`, `ledger.quarter.published`, `ops.case.restriction_proposed`, `ops.commitment.claimability_changed`, `ops.enforcement_test.failed`, `ops.protected.cap_reached`, `ops.protected.stepped_away`, `ops.protective_lock.applied`, `ops.protective_lock.released`, `ops.protective_lock.reviewed`, `ops.signal.recorded`, `ops.welfare_request.opened`, `ops.welfare_request.referred`, `pay.dispute.acknowledged`, `pay.dispute.information_requested`, `pay.hold.forfeited`, `pay.late_pay.detected`, `pay.pay_line.accrued`, `pay.pay_line.superseded`, `pay.pay_rail.changed`, `pay.payout_method.needs_attention`, `pay.payout_method.ready`, `pay.tax_form.status_changed`, `pay.tax_form.submitted`, `platform.file.scanned`, `platform.incident.updated`, `platform.maintenance_window.changed`, `platform.retention.executed`, `platform.sla_clock.breach_explained`, `platform.sla_clock.paused`, `platform.sla_clock.resumed`, `platform.sla_clock.started`, `profile.background_check.completed`, `profile.background_check.declined`, `profile.background_check.expired`, `profile.background_check.required`, `profile.background_check.started`, `profile.credential.expired`, `profile.credential.needs_attention`, `profile.credential.unverifiable`, `profile.credential.verified`, `profile.cv.parse_failed`, `profile.identity_verification.manual_review_requested`, `profile.identity_verification.passed`, `profile.practitioner.created`, `quality.calibration_round.completed`, `quality.challenge.assigned`, `quality.challenge.submitted`, `quality.gold_item.disputed`, `quality.lab_issue.raised`, `quality.lab_issue.resolved`, `quality.quality_alert.raised`, `quality.referee.calibration_flagged`, `quality.referee.qualified`, `quality.referee.status_changed`, `quality.review.approved`, `quality.review.escalated`, `quality.review.rework_requested`, `quality.submission.not_accepted`, `record.description.approved`, `record.description.declined`, `record.description.lapsed`, `record.description.proposed`, `record.entry.created`, `record.entry.finalised`, `record.entry.superseded`, `record.letter.requested`, `record.letter.signer_assigned`, `record.level.changed`, `record.promotion.assigned`, `record.promotion.decided`, `record.promotion.submitted`, `record.promotion.withdrawn`, `staffing.offer.withdrawn`, `staffing.panel.intake_changed`, `staffing.panel_membership.admitted`, `staffing.panel_membership.expected_wait_slipped`, `staffing.panel_membership.left`, `staffing.panel_membership.waitlisted`, `staffing.placement.ending_notice_withdrawn`, `staffing.placement.extended`, `staffing.referral.attributed`, `staffing.referral.not_eligible`, `staffing.referral.qualified`, `staffing.waitlist.notified`, `standing.account_review.response_due_soon`, `standing.appeal.deadline_extended`, `standing.appeal.escalated`, `standing.appeal.extension_requested`, `standing.appeal.information_added`, `standing.appeal.withdrawn`, `standing.chain.verification_failed`, `standing.reason_codes.published`, `support.account_team.changed`, `support.advocate.assigned`, `support.advocate.case_notified`, `support.privacy_request.decided`, `support.privacy_request.extended`, `support.privacy_request.opened`, `support.ticket.assigned`, `support.ticket.escalated`, `support.ticket.opened`, `support.ticket.overdue`, `support.ticket.reopened`, `vetting.application.checklist_reopened`, `vetting.application.completed`, `vetting.application.information_provided`, `vetting.application.withdrawn`, `vetting.qualification_attempt.expired`, `vetting.qualification_attempt.submitted`, `vetting.qualification_attempt.withdrawn`, `vetting.qualification_result.issued`, `vetting.screening_conversation.booked`, `vetting.screening_conversation.completed`, `work.brief.returned`, `work.brief.voided`, `work.brief_config.published`, `work.item_import.completed`, `work.item_import.failed`, `work.problem_report.acknowledged`, `work.problem_report.resolved`, `work.problem_report.submitted`, `work.time_correction.decided`, `work.time_correction.requested` |
| 23 | 17 | `labs.engagement_listing.revised`, `ledger.metric_definition.revised`, `ops.commitment.parameter_changed`, `ops.moderation.action_published`, `pay.pay_rail.changed`, `pay.rate_method.published`, `platform.file.scanned`, `profile.registry_coverage.changed`, `profile.taxonomy_version.published`, `quality.method.published`, `record.criteria.published`, `staffing.matching_policy.published`, `staffing.panel.expected_wait_published`, `staffing.panel.intake_changed`, `vetting.jurisdiction.eligibility_changed`, `vetting.qualification.published`, `vetting.qualification.retired` |
| 24 | 6 | `comms.message.complained`, `content.document_request.submitted`, `iam.staff_access.granted`, `labs.project.created`, `staffing.offer.sent`, `work.problem_report.submitted` |
| 25 | 43 | `comms.message.failed`, `comms.send_budget.threshold_reached`, `comms.template.published`, `content.consent.revoked`, `iam.access_review.opened`, `iam.mfa_factor.enrolled`, `iam.mfa_factor.removed`, `iam.unrecognised_sign_in.reported`, `labs.project.pause_deadline_reached`, `ledger.metric.restated`, `ledger.metric_definition.revised`, `ledger.quarter.frozen`, `ledger.quarter.published`, `pay.dispute.opened`, `pay.hold.created`, `pay.late_pay.detected`, `pay.pay_run.late`, `pay.pay_run.prepared`, `pay.pay_run.sent`, `pay.payout.failed`, `pay.payout.returned`, `pay.reconciliation.exception_raised`, `platform.config_parameter.changed`, `platform.file.scanned`, `platform.incident.updated`, `platform.sla_clock.breach_explained`, `profile.credential.discipline_flag_found`, `profile.credential.duplicate_detected`, `profile.identity_verification.referred`, `record.promotion.submitted`, `staffing.offer_parity.flagged`, `standing.account_review.decided`, `standing.account_review.opened`, `standing.appeal.escalated`, `standing.appeal.withdrawn`, `standing.chain.verification_failed`, `standing.decision.recorded`, `standing.reason_codes.published`, `standing.restriction.imposed`, `support.privacy_request.decided`, `vetting.application.completed`, `vetting.application.information_provided`, `vetting.qualification_attempt.submitted` |
| 26 | 12 | `comms.send_budget.threshold_reached`, `comms.webhook_endpoint.disabled`, `content.document.published`, `content.document.retired`, `iam.sso_connection.changed`, `labs.project.created`, `ledger.metric_computation.completed`, `ops.commitment.parameter_changed`, `ops.enforcement_test.failed`, `pay.reconciliation.exception_raised`, `record.public_handle.changed`, `standing.chain.verification_failed` |

**Consumer has a handler, but the producer's §5.3 does not list it**, by consumer module (producer in brackets). **Resolved by `35` R-032(a):** these handlers are correct and now appear as plain entries in §3:

| Consumer | Links | Events |
|---|---|---|
| 10 | 2 | `profile.practitioner.created` (11), `staffing.placement.ended` (14) |
| 11 | 2 | `pay.pay_line.accrued` (17), `staffing.offer.sent` (14) |
| 12 | 3 | `iam.account_deletion.completed` (10), `platform.file.scanned` (26), `platform.sla_clock.breached` (26) |
| 14 | 8 | `comms.message.bounced` (22), `comms.message.complained` (22), `iam.account_deletion.completed` (10), `iam.mfa_factor.enrolled` (10), `iam.user.created` (10), `labs.engagement_notice.issued` (13), `profile.credential.needs_attention` (11), `quality.submission.accepted` (16) |
| 15 | 5 | `iam.account_deletion.completed` (10), `labs.engagement.closed` (13), `labs.standard_release.withdrawn` (13), `pay.pay_line.accrued` (17), `quality.challenge.submitted` (16) |
| 16 | 5 | `iam.account_deletion.completed` (10), `labs.project.phase_changed` (13), `platform.sla_clock.at_risk` (26), `staffing.placement.ended` (14), `work.work_session.closed` (15) |
| 17 | 2 | `ops.case.closed` (25), `ops.commitment.parameter_changed` (25) |
| 18 | 7 | `comms.message.sent` (22), `iam.account_deletion.completed` (10), `iam.staff_access.expired` (10), `iam.staff_access.revoked` (10), `ops.case.closed` (25), `pay.late_compensation.issued` (17), `platform.sla_clock.at_risk` (26) |
| 19 | 9 | `labs.engagement.opened` (13), `pay.rate_method.published` (17), `platform.sla_clock.at_risk` (26), `platform.sla_clock.breached` (26), `quality.calibration_round.completed` (16), `quality.challenge.submitted` (16), `standing.remedy.retry_requested` (18), `standing.restriction.imposed` (18), `standing.restriction.lifted` (18) |
| 21 | 1 | `quality.investigation.finding_recorded` (16) |
| 22 | 4 | `staffing.offer.declined` (14), `staffing.panel.expected_wait_published` (14), `staffing.placement.ended` (14), `standing.restriction.lifted` (18) |
| 23 | 2 | `iam.account_deletion.completed` (10), `quality.agreement.computed` (16) |
| 24 | 9 | `iam.lab_member.suspended` (10), `iam.staff_access.expired` (10), `iam.staff_access.revoked` (10), `ops.signal.recorded` (25), `ops.welfare_request.opened` (25), `pay.dispute.opened` (17), `platform.incident.updated` (26), `platform.sla_clock.at_risk` (26), `quality.lab_issue.raised` (16) |
| 25 | 5 | `comms.message.sent` (22), `content.copy_gate.changed` (23), `pay.payout_method.changed` (17), `profile.identity_verification.failed` (11), `work.time_correction.decided` (15) |

### 11.3 Mechanics, naming and catalogue conflicts

| # | Conflict | Documents | Proposed resolution | Blocks MVP? |
|---|---|---|---|---|
| X-13 | 26 names a heartbeat `standing.anchor_dr_chain`; 18's jobs are `standing.seal_chain_day`, `standing.anchor_chain_day` (Workflow) and `standing.verify_chain`; `01` §3.2 names `standing.verify_chain` | `26` §4.4 step 5, `18` §7, `01` §3.2 | **Resolved by `35` R-138.** Heartbeat allocation (ADR-0030): U1–U3 uptime, H1 dispatcher, H2 pay day, H3 composite `platform.check_critical_schedules`, H4 nightly backup; 18's job names are used. Original proposal: Use 18's names. One signal covers all three: `standing.verify_chain` succeeds only if yesterday is sealed and anchored, so it feeds the composite heartbeat (X-25) | No |
| X-14 | ADR-0003 says `relayed_at` on the outbox, `(aggregate_id, seq)` relay order, payloads in queue messages, receipts "before acting", `jobs.runs`, several Cron Triggers; `02` §3.2's diagram repeats `relayed_at` | ADR-0003, `02` §3.2, `26` Q-26-2/3 | **Resolved by `35` R-133.** Original proposal: Amend ADR-0003 and `02` §3.2 with §5.1's right-hand column before sign-off | No (doc), but must precede build |
| X-15 | Workflow names: ADR-0003 and 26 use `WindDownWorkflow`, `DatasetExportWorkflow`, `LedgerFreezeWorkflow`; the modules' jobs are `staffing.issue_ending_notices`, `delivery.prepare_batch` / `delivery.push_to_destination`, `ledger.freeze_quarter`; no weeks-long wind-down Workflow exists | ADR-0003, `26` §4.4, `14`, `20`, `21` §7 | **Resolved by `35` R-134.** Original proposal: Workflow class = PascalCase of the job name; retire the three ADR names; keep `PayRunWorkflow`, `DataExportWorkflow` as aliases | No |
| X-16 | 22's `comms.notify` "dead letter after 8 attempts"; 26's queue `max_retries = platform.consumer_max_attempts` (10) for the whole message | `22` §7, `26` §4.1 | **Resolved by `35` R-134.** Original proposal: Per-consumer `maxAttempts ≤ 10` in the subscriber registry, enforced by `DeliverEvent` (§5.5 rule 2) | No |
| X-17 | 26's ordering guard looks for earlier unprocessed events "of a type this consumer subscribes to"; consumers that filter (by `owner_module`, `clock_code`, purpose) write no receipt for filtered events, so the guard would defer them up to 900 s | `26` §4.1 step 6; filtered consumers in 11, 12, 16, 18, 19, 24 | **Resolved by `35` R-135.** Original proposal: Declarative filters applied by the guard as well (§5.5 rule 1) | Yes (latency of every filtered consumer) |
| X-18 | Queues used by modules but not declared by 26: `iam-after-commit` (10), `email` (22), outbound `webhooks-out` messages on the inbound `webhooks` queue (22) | `10` §7, `22` §7, `26` §4.1–§4.2 | **Resolved by `35` R-134.** Original proposal: 26 owns one queue declaration (§5.7): separate `webhooks-in` and `webhooks-out`, a DLQ per queue, every enqueue backed by a sweepable database fact | No |
| X-19 | `outbox_events.aggregate_id` is `uuid`, but several aggregates have natural keys (`standing.chain` by `chain_day`, `ledger.quarter` by quarter, `ledger.metric*` by `metric_key`, `platform.config_parameter` by key, `content.legal_document` by key, `comms.send_budget` by provider and period, `ops.commitment` by code) | `26` §2.2, those producers | **Resolved by `35` R-020.** Original proposal: Kernel helper `app.uuid_v5(namespace, natural_key)`; producers use it for `aggregate_id` and keep the natural key in the payload | No (decide before first such event) |
| X-20 | `00` §8.2 item 4: "optionally `pay.pay_lines` in v1" is hash-chained; 17 chains `pay.journal_entries` (v1) and only hashes pay lines | `00` §8.2, `17` §2.2.7 rule 8, Q-PAY-16 | **Resolved by `35` R-115.** Original proposal: Amend `00` to name `pay.journal_entries` | No |
| X-21 | 18's chain trigger refuses inserts into a sealed day but does not say that `SealChainDay` takes the day's advisory lock; without it a DR committed just after the seal read could be left out of the day root (the next verification would report `gap`) | `18` §2.2, §3.6 | **Resolved by `35` R-115.** Original proposal: `SealChainDay` takes the same `pg_advisory_xact_lock` before reading the last row (§6.2 rule 6) | Yes (false integrity alarms) |
| X-22 | Who may call `VerifyChainDay`: 18 §5.2 says `external_auditor`, `legal_approver`, `security_admin`; 18 §6.1 matrix says `appeals_lead`, `legal_approver`, `external_auditor`, `system` (no `security_admin` column) | `18` §5.2, §6.1 | **Resolved by `35` R-115.** Original proposal: Union: `security_admin`, `legal_approver`, `external_auditor`, `appeals_lead` (read-only), `system` (§6.6) | No |
| X-23 | `00` §8.2 relies on "no TRUNCATE privilege" plus a row-level trigger; row triggers do not fire on `TRUNCATE`, and `service_role` has the privilege | `00` §8.2 | **Resolved by `35` R-115.** Original proposal: Add a statement-level `BEFORE TRUNCATE` trigger on every append-only table (§8.5) and a CI check that no migration sets `session_replication_role` | No |
| X-24 | 13, 14 and 20 describe their schedules as Cloudflare Cron Triggers ("within the 250 on Workers Paid"); 26 uses one cron and the `platform.schedules` dispatcher | `13` §7, `14` §7, `20` §7, `26` §4.4 | **Resolved by `35` R-140.** Original proposal: Wording fix: every schedule is a `platform.schedules` row (§9.1) | No |
| X-25 | Heartbeats requested (26's six, 17's six critical jobs, 25's daily probe, 24's bridge probe) exceed Better Stack Free's 10 monitors, which 26 says are already used | `26` §4.4, Q-26-16; `17` §7; `24` §7; `25` §7; `02` row 17 | **Resolved by `35` R-138, R-150.** Original proposal: Three dedicated heartbeats (dispatcher, pay run, backup) plus one composite critical-schedules heartbeat (§9.4); the 11th monitor remains the paid-upgrade trigger in `02` | No |
| X-26 | `record.evaluate_level_criteria` and `quality.compute_agreement` both start at 02:20 UTC; if 19's criteria use agreement figures they read yesterday's snapshot | `19` §7, `16` §7 | **Resolved by `35` R-141.** `record.evaluate_level_criteria` moves to 05:10 UTC; dispatcher cap `platform.dispatch_max_concurrency = 4`. Original proposal: 19 confirms its inputs; if agreement is one, move the job after 16's daily run (§9.5) | No |
| X-27 | 26 records every run in `job_runs` for 400 days; at the declared cadences that is about 7 M rows [est], far beyond the Supabase Free 500 MB and a large share of the paid tier | `26` §2.2, §7; `02` §6 | **Resolved by `35` R-139, R-150.** Original proposal: Keep no-op runs of sub-hourly jobs 7 days with a daily rollup; keep failed and non-empty runs 400 days (§9.6) | No (cost and size, before launch) |
| X-28 | SLA clocks used by modules with no definition in 26: `SLA-PROMOTION` (19), `SLA-PROBLEM-ACK` (15), `SLA-IDV-REVIEW` (11), `SLA-LAB-ISSUE` (16, v1), `SLA-SUPPORT-URGENT`, `SLA-SUPPORT-LAB-P1`–`P4`, `SLA-PRIVACY-RESPONSE`, `SLA-PRIVACY-EXTENSION` (24), `SLA-LEDGER-PUBLISH` (20, open), in addition to Q-26-11's six | `26` §2.2 `sla_definitions`, Q-26-11; §9.7 | **Resolved by `35` R-136.** Original proposal: Seed all of them in 26's migration (operational ones without a C-ID; C-linked ones need A-27 sign-off before `active`); `StartClock` fails closed without a definition | **Yes** (owning commands fail at runtime) |
| X-29 | 22, 23 and 24 say a dead letter on `iam.account_deletion.completed` "blocks 26's deletion receipt"; the account-level receipt is written by 10 at `CompleteAccountDeletion`, before the fan-out | `22` §5.4, `23` §5.4, `24` §5.4, `10` §4 | **Resolved by `35` R-123.** The proposed `iam.verify_erasure_fanout` is replaced by 10's eraser registry, per-module `RecordDeletionReceipt(kind = 'account_deletion', closure_id, …)` and job `iam.confirm_account_erasures`, which emits `iam.account_deletion.erasure_confirmed`. Original proposal: Keep 10's receipt as the account-level receipt; each erasure consumer writes its own module receipt; a daily **proposed** `iam.verify_erasure_fanout` job checks that every registered erasure consumer has a `processed` receipt for each completed deletion within the D-08 deadline and raises a C15 incident otherwise | No (but C15 evidence) |
| X-34 | `03` §3.17 says Platform consumes no events; 26 §5.4 consumes `pay.pay_run.*`, `delivery.batch.content_deleted`, `iam.account_deletion.completed` and its own events | `03`, `26` Q-26-4 | **Resolved by `35` R-025.** Original proposal: Amend `03` (projections and system pages only) | No |
| X-35 | `01` §3.2 measures L-19 freshness by an "audit log consumer lag metric", but audit rows are written synchronously (no consumer); it also names a `pay.reconcile` job, which is four jobs in 17 (`pay.reconcile_ledger_integrity`, `pay.reconcile_subledger`, `pay.reconcile_work_log`, `pay.rederive_statements`) | `01` §3.2, `26` §4.6, `17` §7 | **Resolved by `35` R-142.** Original proposal: `01`: L-19 rows are committed with the action; rollup freshness ≤ 1 h (`platform.rollup_audit_daily` hourly partial); list 17's four jobs | No |

---

## 12. Open questions

| # | Question | Refs | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-31-1 | Should event documentation be generated from code (`events.ts`, `subscribers.ts`) from the first commit, replacing the hand-written §5.3/§5.4 tables? | §2.2 rule 4, X-1, X-33 | **Resolved by `35` R-031, R-146.** Original proposal: Yes: `pnpm events:catalogue` regenerates §3 and the module tables; CI fails on unresolved names and on producer/consumer drift | No |
| Q-31-2 | Shape of the v1 pay-journal anchor: a second chain anchored separately, or one daily anchor over both roots? | §6.8, `17` Q-PAY-16 | **Resolved by `35` R-115.** Original proposal: One anchor per day over `sha256('dr:' ‖ dr_day_root ‖ '\n' ‖ 'pay:' ‖ pay_day_root)`, stored as a new `anchor_root_sha256` on `standing.decision_chain_days`; needs an 18 schema change and a `hash_version` for the day row | No (v1) |
| Q-31-3 | Publish daily DR day roots (hashes only, no personal data) so practitioners and labs can check membership of their own decisions without an auditor? | §6.6, C4, C6 | Yes in v1, on a well-known URL next to the signing keys; copy must not claim C6 tamper-evidence publicly until A-27 marks it live | No |
| Q-31-4 | Poison fast path: 3 attempts, and which error codes count as poison? | §10.4 | Payload parse failures, unknown versions and consumer-declared invariant breaches only | No |
| Q-31-5 | Do minute-cadence jobs need separate `job_runs` rows when they find no work? | §9.6, X-27 | **Resolved by `35` R-139.** Original proposal: No; daily rollup for no-op runs | No |
| Q-31-6 | Should the offline verifier and its test vectors be open-sourced from day one? | §6.5 | Yes, it is the cheapest way to make "anyone can check" true; publish when the first anchored day exists | No |
