# Integration notes (cross-module conflicts reported by module writers; resolved by the integrator)

**Resolved by `35_integration_resolutions.md` (8 Oct 2026); new conflicts go below this line.** Every note in the sections that follow is marked with the `35` resolution that settles it (original text kept as history). Conflicts found after integration round 1 are listed in "New conflicts after integration round 1"; integration round 2 resolved them (last section, "Integration round 2").

## From 12 Vetting & Qualification
- Admission emails: 22 sends from `vetting.application.decided`; 14 Q-1 wants them from panel-membership events. 12 sided with 14 (avoids "admitted" then "waitlisted" on a capacity race). 22's consumer table needs updating. BLOCKS MVP. **Resolved by `35` R-036.**
- 18's reason-code families need: APP-ADMIT, APP-WAITLIST, APP-INFO, QUAL-RESULT, QUAL-DEF, ELIGIBILITY. **Resolved by `35` R-112.**
- `pay.GetRateCard` missing from 17 (stop-gap `GetRateTables`). **Resolved by `35` R-100, R-070.**
- Several events marked † are not in 03; consumed `labs.engagement.requirements_changed` not in 13. **Resolved by `35` R-031, R-053.**

## From 17 Pay & Payouts (see its Q-PAY-20)
- 03: pay line events missing `superseded`; accrual key needs a `revision` column; pay run statuses missing `settled`. **Resolved by `35` R-024.**
- ADR-0004 says `pay.rails`; 17 uses `pay.pay_rails` (table names unique across schemas) — align ADR-0004. **Resolved by `35` R-002.**
- 17 now provides `GetRateCard` (resolves 12's gap), `GetReferenceFxRate`, `GetBriefPayStatus`, `RevealPayoutDetail`. **Resolved by `35` R-070.**
- 18 must provide a case-scoped pay-read helper; 19 a current-level query. **Resolved by `35` R-086, R-028.**

## From 26 Platform (see its §11)
- Q-26-1: 03 §2.6 kernel list missing FinaliseUpload, IssueSignedUrl, RecordDeletionReceipt, RequestFileDeletion, SetFileRetention, CheckRateLimit. **Resolved by `35` R-026.**
- Q-26-4: 03 says Platform consumes no events, but 17/21 list it as consumer of pay.pay_run.* and delivery.batch.content_deleted; it also needs iam.account_deletion.completed. **Resolved by `35` R-025.**
- Q-26-2/3: ADR-0003 must change: separate outbox_pending table (outbox stays insert-only), platform.job_runs (not jobs.runs), relay ordering (recorded_at,id) + per-aggregate consumer ordering check, single cron + dispatcher. **Resolved by `35` R-133.**
- Q-26-9: 11 expects `infected` from platform.file.scanned; Platform emits `blocked`. **Resolved by `35` R-023.**
- Q-26-8/10: 10 writes `client_visible` vs column `client_visibility`; 11 reads `region_group` vs 20 `ledger_country_group`. **Resolved by `35` R-003, R-004.**
- Q-26-11: six SLA clocks used by 13/10/25 missing from the Ops clock catalogue. **Resolved by `35` R-136.**
- tenant_security_profiles: 03 says it holds project tiers/attestations; actually read from 13 and 23. **Resolved by `35` R-022.**
- Better Stack free plan (10 monitors) fully used; 11th monitor = paid-upgrade trigger. **Resolved by `35` R-138.**

## From 19 Practice Record & Levels (see its §11)
- Q-7: 16 schedules a `referee_calibration` round after `record.level.changed`; 19 runs the calibration before the promotion decision. 16's `ProposeRefereeQualification` should accept a calibrated round within `quality.referee_calibration_valid_days` instead of scheduling another. **Resolved by `35` R-057.**
- Q-13: 11 expects 19 to write credential facts as Record entries (and supersede on withdrawal); 19 renders credentials live from 11 (`profile.ListRecordCredentials`, new) and only snapshots them in signed PDF payloads. 16 lists 19 as consumer of `quality.referee.qualified` for a "record entry"; 19 adds no entry (the level entry is the fact). **Resolved by `35` R-068, R-057.**
- Q-3: E-36 handle 3–30 chars vs 11's `^[a-z0-9-]{3,40}$`; 19 mirrors 11 so events never dead-letter; tighten in 11. **Resolved by `35` R-014.**
- Q-8 / Q-26-11: new clock `SLA-PROMOTION` (`C18.promotion_decision_business_days`) needed in 26's clock definitions and the Ops catalogue. **Resolved by `35` R-136.**
- Q-9: new sync queries needed: `staffing.GetPlacementSummary`, `staffing.CountDirectoryViews`, `quality.GetRecordReviewFacts`, `quality.GetLevelCriteriaFacts`, `work.ListCompletedTraining`, `vetting.GetQualificationResult` (12 has no events/queries tables yet; 19 assumes `vetting.qualification_result.issued` carries `qualification_result_id, practitioner_id, outcome, band_code, supersedes_result_id, decision_record_id`), `profile.ListRecordCredentials`, `iam.ListDeclaredConflicts` (also 18 Q-11). **Resolved by `35` R-070.**
- Q-10: 23's page map cites `19 GetLevel` for the public M-08 ladder; the public query is `record.GetLevelLadder`. 17's request for "a current-level query" is `record.GetLevel`. New 19 events (marked *new* in 19 §5.3) and the command `RestoreRecordEntry` (named by 18) need adding to 03 §3.10. 19 also consumes `quality.challenge.submitted`, `quality.referee.qualified`, `staffing.placement.extended`, `staffing.panel_membership.admitted`, `standing.restriction.*`, `standing.remedy.retry_requested`, `profile.handle.claimed`, `profile.credential.*`, `pay.rate_method.published`, `labs.engagement.opened` (not in 03's consumes list). **Resolved by `35` R-028, R-024.**
- Q-5: no blueprint page for a lab approving Record descriptions (C11, Q-2.3); proposed L-01 Action-needed row + L-04 panel; 13 must expose `client_name_disclosure` through `GetEngagementTerms`. **Resolved by `35` R-159.**
- Q-6: signer time on reference letters needs a paid subject in 15/17 (C1). **Resolved by `35` R-111.**
- Q-15: M-09 copy says verify codes are case-sensitive; `00` §3.3 says case-insensitive. Fix M-09 copy (23). **Resolved by `35` R-015.**

## From 24 Support
- Help Scout Free reportedly has no API/webhooks and ~100 contacts/month (third-party 2026 summaries) — 02 row 10 omits this. 24 keeps Postgres as system of record with email-copy bridge (forwarding + Auto Bcc), unconfirmed on Free (Q-24-1). Re-evaluate helpdesk choice (Chatwoot Free / build-in-house). **Resolved by `35` R-149.**
- 03 §3.15 under-lists entities/consumed events; new PV- prefix for privacy requests in 00 §3.3. **Resolved by `35` R-024, R-018.**
- 20 tags LG-SUPPORT-SLA as C21 (press access) — likely wrong. **Resolved by `35` R-017.**
- 26 needs six new SLA clock codes + PreviewDueAt query; 18 needs PRIVACY reason family + GetConflictExclusions; 22 needs fixed inbound address; 23 needs help-drawer page tags, candid-question flag, lab help categories; 25/17/16 commands should echo originating ticket ref. **Resolved by `35` R-136, R-137, R-112, R-085, R-149, R-161, R-162.**
- Blueprint has no staff support desk or privacy desk page (D-66 candidates). **Resolved by `35` R-158.**

## From 32 End-to-end journeys (see its §10 and §11)
Broken hand-offs (producer → consumer). BLOCKS MVP marked.
- HO-01 BLOCKS MVP: 15 ignores `staffing.placement.ready`; production briefs reservable during onboarding. 15 must gate production pools on ready. **Resolved by `35` R-040.**
- HO-02 BLOCKS MVP: 16 emits `quality.calibration_round.issued`; 15 subscribes to `.started`. Calibration briefs never issued. **Resolved by `35` R-037.**
- HO-03 BLOCKS MVP: 16 expects 15 to open `review` work sessions on `quality.review.started` / `quality.challenge.assigned`; 15 has no handler or command → Referee time unpaid (C1). **Resolved by `35` R-038.**
- HO-04 BLOCKS MVP: `quality.submission.not_accepted` has no consumer in 15, 17 or 22. **Resolved by `35` R-039.**
- HO-05 BLOCKS MVP (still open from 12's note): 22 still keys admission messages on `vetting.application.decided`; must use `staffing.panel_membership.*`. **Resolved by `35` R-036.**
- HO-06 BLOCKS MVP: `delivery.batch.rework_requested` not consumed by 16 (or 13); `delivery.batch.superseded` not consumed by 13. **Resolved by `35` R-041.**
- HO-07 BLOCKS MVP: restriction attached to an existing info-request review emits no `account_review.opened`; 22 doesn't consume `standing.restriction.imposed` → restriction without notice (C4). **Resolved by `35` R-042.**
- HO-08 BLOCKS MVP: 25 emits `ops.protective_lock.released`; 10 waits for `.lifted` (never emitted). 15, 17, 22 don't consume `.applied` (SLA-LOCK-NOTIFY always breaches). **Resolved by `35` R-043.**
- HO-09 BLOCKS MVP: name mismatches into 22: `quality.quality_alert.raised` (16) vs `quality.alert.raised`; `iam.sign_in.new_device` (10) vs `iam.session.new_device`. **Resolved by `35` R-044.**
- HO-10: 22 has no consumer for rework Action needed, `record.description.proposed` (C11 lab approval), `record.level.changed`, `record.entry.*`, `pay.late_pay.detected`, `pay.hold.forfeited`, `pay.payout_method.needs_attention`, `labs.invoice.overdue`, `standing.account_review.response_due_soon`, `standing.appeal.extension_requested`. **Resolved by `35` R-034, R-045.**
- HO-11: 19 calls `quality.StartCalibrationRound` synchronously (violates 03 §2.6 rule 3); 16 should consume `record.promotion.submitted`. **Resolved by `35` R-058.**
- HO-12: 14 doesn't consume `iam.account_deletion.scheduled/.cancelled`. HO-13: 14's amended/withdrawn ending-notice payloads lack the practitioner-agreement field 17 needs. HO-14: 13 doesn't consume ending-notice amended/withdrawn. HO-15: 24 doesn't consume `content.document_request.submitted`. HO-16: 25 named consumer of many pay events, consumes none. HO-17: 16 doesn't consume `ops.case.restriction_approved/closed`. HO-18: 17/22 don't consume `platform.maintenance_window.changed`. HO-19: 22 doesn't consume `platform.incident.updated` (tenant breach notices, C16). HO-20: `labs.engagement.requirements_changed` still unpublished by 13. **Resolved by `35` HO-12 R-059; HO-13 R-060; HO-14 R-060, R-094; HO-15 R-061; HO-16 R-035; HO-17 R-062; HO-18 R-063; HO-19 R-064, R-131; HO-20 R-053.**
Cross-module conflicts (proposed resolutions in 32 §10):
- CF-01 BLOCKS MVP: lab billing usage source (13 uses `work.brief.submitted` without seconds; 17 says `pay.pay_line.accepted`). Proposed: hours from `work.work_session.closed`, wind-down from `pay.pay_line.accepted`. **Resolved by `35` R-094, R-051.**
- CF-02 BLOCKS MVP: hold path — 17 proposes on `standing.account_review.opened`; 18/25 create it earlier against the T&S case (G8). **Resolved by `35` R-095.**
- CF-03 BLOCKS MVP: 18 expects 15 to call `standing.GetActiveRestrictions` synchronously; 15 reads a projection. **Resolved by `35` R-096.**
- CF-04: two DRs per admission (12 `APP/admit` + 14 `PANEL-admit`). **Resolved by `35` R-098.**
- CF-05 BLOCKS MVP: forfeiture timing — add `PAY.FORFEIT_APPEAL_PENDING` guard. **Resolved by `35` R-097.**
- CF-07: 16 starts onboarding calibration on `placement.started`; 14's order puts training first. **Resolved by `35` R-099.**
- CF-08 BLOCKS MVP: account-deletion completion vs per-module erasure receipts (no aggregation in 10/26). **Resolved by `35` R-123.**
- CF-09: held pay blocks deletion (17) though 10/E-51 say open reviews don't. **Resolved by `35` R-114.**
- CF-10: `pay.GetRateTables` (13, 15) vs `pay.GetRateCard` (14, 17). **Resolved by `35` R-100.**

## From 34 Data lifecycle and analytics (see its §11)
- Data map generated from module docs: 414 tables / 17 schemas; 105 tables state no retention on their own line, 6 have no inferable category (`staffing.referral_codes`, `staffing.referrals`, `ops.decision_samples`, `ops.decision_sample_items`, `ops.moderation_*`) (X-14). **Resolved by `35` R-121.**
- X-1 BLOCKS MVP: retention category codes — 26's example list (`pay_record`, `tax_record`, `evidence_item`, `identity_document`…) vs module codes (`pay_tax_records`, `standing_evidence`…); 21 `tenant_delivery_content` vs 26 `delivery_content`. 34 §4.2 is the canonical catalogue (78 codes). **Resolved by `35` R-121.**
- X-5 BLOCKS MVP: in-command erasure (10 account deletion, 24 privacy erase) skips the legal-hold check; propose kernel query `platform.IsUnderLegalHold`. X-4: `standing.evidence_items.is_legal_hold` duplicates `platform.legal_holds` on an append-only table. **Resolved by `35` R-122.**
- X-6 BLOCKS MVP: 25 has no `iam.account_deletion.completed` handler or exporter for sensitive welfare data; 10's consumer list omits 12, 14, 15, 16, 18, 23. **Resolved by `35` R-124, R-123.**
- X-7 BLOCKS MVP: reporting views — 20's names/grain vs 14 (`rv_offers_weekly` etc., pre-aggregated), 16 (`rv_project_agreement` vs `rv_agreement_snapshots`…), 22 (`v_rights_notice_delivery`), 11 (no practitioner IDs vs 20's need); 13 and 15 define none; 17 `pay_run_id`/`in_transit_at` vs 20 `run_id`/`sent_at`. Catalogue in 34 §6.3. **Resolved by `35` R-008, R-007.**
- X-11 / X-21 BLOCK MVP: Storage objects are in no backup (ADR-0002 is pg_dump only); deletion receipts keep only a digest, so a restore would resurrect erased data — propose off-site deletion replay log. **Resolved by `35` R-130.**
- X-3: two consent stores (`content.cookie_consents` vs `platform.analytics_consents`). X-2/X-19: blueprint W §0.14 and M §0.5 events conflict with C9 / 26 registry (34 §7.4 refusal list). X-10: 23's `help.search` (two-part name, free text) for zero-result searches. **Resolved by `35` X-3 R-127; X-2/X-19 R-128; X-10 R-019.**
- X-13: six append-only tables hold D/S data against 00 §8.4 (`profile.work_authorisations`, `staffing.document_signatures`, `pay.tax_documents`, `ops.protected_consents`, `ops.exposure_session_entries`, `platform.webhook_inbox`). **Resolved by `35` R-126.**
- X-20 BLOCKS MVP: only 19 and 24 specify `ExportPractitionerData`; 10 expects it from 11, 12, 14, 15, 16, 17, 18, 22. **Resolved by `35` R-125.**
- Naming: `profile.languages` (03) vs `profile.practitioner_languages` (11); bucket `attachments` (26) vs `support-attachments` (24); view naming `v_` prefix vs `_v` suffix; `security_invoker` (20) vs `security_barrier` (26); `00` §6 analytics example `pay.statement.download` vs surface-first names; 17 `rate_cards.country_group` vs Ledger `region_group`; contract-evidence periods 6 y (23) / 7 y (14) / parameter (13). **Resolved by `35` R-006, R-005, R-007, R-019, R-004, R-129.**

## From 30 Security, privacy and compliance (see its §15–§16)
- C-1/C-15 (BLOCKS MVP): `00` §5.2 bans service_role in code paths, but 10 (Auth admin) and 26 (Storage signed URLs, object admin) need admin keys; no DB login role is defined. Proposed ADR-0016: admin keys only in `AuthAdminPort` and a new `StorageAdminPort`; Data API exposes no schema; login roles `app_server` (noinherit, nobypassrls) and `migrator` (CI only). **Resolved by `35` R-072, R-073.**
- C-2 (BLOCKS MVP): `02` §3.1 and 10 I-10-06 assume browser PostgREST reads; `00` §10 and 11 assume none. Resolution: no exposed schemas; browser uses only Realtime private channels and Storage signed URLs. **Resolved by `35` R-071.**
- C-4 (BLOCKS E-06 manual review): 11/ADR-0005 store no ID images, but 26 has bucket `identity-documents`; 11 manual review asks for a document with no storage path. **Resolved by `35` R-091.**
- C-5: two Ed25519 key schemes (19 `record.signing_keys` + `/r/keys.json` vs 20/21/26 unversioned `ARTIFACT_SIGNING_KEY` + `/.well-known/...`). Proposed `platform.signing_keys`, `ARTIFACT_SIGNING_KEY_<key_ref>`, one publication with `purpose`. **Resolved by `35` R-079.**
- C-6/C-7: 22 "KMS key reference" and 21 "module KEK" with no KMS; W-8BEN (17) and screening media (12) stored as plaintext objects despite `00` §14. Proposed Doppler-held KEK families + `age` object encryption (ADR-0017). **Resolved by `35` R-077, R-078.**
- C-8/C-9: MFA role scope differs across 01, 10 (PM and engineer lack MFA despite content/delivery access) and D-12; step-up windows 10 min (10) vs 15 min (21, 26). Proposed `iam.step_up_max_age_seconds` = 600. **Resolved by `35` R-080, R-081.**
- C-10: breach window owned by C15 (01) or C16 (26); no parameter exists. Proposed `C15.breach_notice_hours`, `C16.lab_breach_notice_hours`, clocks `SLA-BREACH-AUTHORITY`/`SLA-BREACH-NOTICE`, `platform.breach_assessments`, reason family `BREACH`. **Resolved by `35` R-131.**
- C-11..C-19: screening data missing from the access export (12/10); raw Didit payloads in `webhook_inbox` (26 vs 11); classification enums differ (00 vs 26 files); malware wording; storage RLS wording (00 §4 vs 26); Access header presence vs JWT validation (10); ops SSO deviation (tracked); `client_visible` (tracked). **Resolved by `35` C-11 R-125; C-12 R-092; C-13/C-14 and malware wording R-023; C-16 R-076; C-17 R-082; C-18 R-083; C-19 R-003.**

## New conflicts after integration round 1 (found while applying `35`, batch B1)

- **Typed-ID prefix collisions (R-018).** Registering every module prefix in `00` §3.2 found ten duplicates. `00` §3.2 assigns replacements to the later declaration: 10 `inv` → `lmi` (lab invitation; `inv` is 13's invoice), 10 `cls` → `clo` (account closure; `cls` is 13's clause), 14 `sig` → `dsg` (document signature; `sig` is 13's SOW signature), 14 `rfl` → `rfr` (referral; `rfl` is 16's Referee calibration flag), 16 `adj` → `gad` (gold adjudication; `adj` is 17's adjustment), 20 `rst` → `rsm` (restatement; `rst` is 18's restriction; applied in 20), 21 `bac` → `bta` (batch acceptance; `bac` is 13's billing account), 24 `prq` → `pvr` (privacy request; `prq` is 23's press request), 25 `sig` → `tss` (T&S signal), 25 `crf` → `csr` (counselling referral; `crf` is 16's ceiling reference). Owners 10, 14, 16, 21, 24 and 25 adopt the replacement on their next edit. 19's `sgk` moves with the table to `platform.signing_keys` (26). **Resolved in integration round 2** (replacements applied in 10, 14, 16, 21, 24, 25).
- **R-079 vs R-033 (20 subscribing).** R-079 says 20 re-signs current artefacts when an `artifact` signing key is compromised; R-033 says 20 never subscribes except to its own `ledger.*` events. `20` §5.4 lists a `platform.signing_key.compromised` handler as the single exception, and `31` §3 lists 20 as a consumer. Next round: confirm the exception, or move re-signing of Ledger artefacts into 26 (which owns `ArtifactSigner`). **Resolved in integration round 2** (item B2 below).
- **Scroll-depth event (R-128 vs `34` §7.4).** R-128 makes the refusal list binding and names scroll depth as refused, but `34` §7.4's registry (as of this batch) still lists `marketing.page.scrolled` (aggregate-only). BP02 §0.5 follows R-128 (no scroll depth). `34` should drop the row or R-128 should be amended to allow aggregate-only depth buckets. **Resolved in integration round 2** (item B8 below).
- **Events left with no consumer after R-032.** Regenerating `31` §3 struck every "N?" wish that no consumer §5.4, `35` §3.2 row or 22 catalogue trigger owns. Some of these are notices a person may expect (for example `iam.lab_member.joined`, `iam.api_key.revoked`, `iam.contact_point.verified`, `ledger.quarter.published` subscriber email). 22's catalogue owners should check that each person-facing notice has a type with the event in `trigger_events` before `comms.catalogue_complete` runs, and producers should strike the remaining wishes in their §5.3 columns. **Resolved in integration round 2** (task A below).
- **Generated `03` §3 lists are a snapshot.** `03` §3 entity tables and Commands/Queries/Publishes/Consumes lines were regenerated from module documents while batches B2 to B6 were editing them, with `35`'s decisions overlaid. Rerun the regeneration once all batches land (or once `pnpm events:catalogue` exists) so `03` and `31` §3 reflect the final module documents. **Resolved in integration round 2** for the Publishes, Consumes, Commands and Queries lines (item B9 below); entity tables stay a snapshot until code manifests exist.

## Integration round 2 (8 Oct 2026)

Fixes applied to the problems found while applying `35` in round 1. Each is now true in the documents named; `35` is not edited (its rows stay the round-1 record). Open questions settled here say "Resolved in integration round 2".

### Task A: person-facing notices left without a notification type by R-032

| Fix | Files touched |
|---|---|
| 22's catalogue gains a §2.2 subsection "Catalogue additions, integration round 2": 90 type rows (type key = template key, audience and recipient rule, trigger and resolving events, channels, priority, category, facts query and page, MVP/v1 tier, source), resolving events added to existing types, and a "Reviewed, no notification type" list with the reason for each notice left page-only. §5.4 gains the matching rows; Q-COM-12 and new Q-COM-13 resolved | `22` |
| `recipient_rule` gains `requester`, `event_user:<payload_field>`, `recipient_query:<query_key>`, `topic:<topic_key>`; `audience` gains `any` (account-security and requester types) | `22` §2.2, §4.1; `31` §2.2 rule 8 |
| MVP types for the named cases: `support.ticket_acknowledged` (E-53, visitors' only email), `staff.lab_p1_page` and `staff.lab_p1_security_page` (lab P1 paging, `p0`), `staff.welfare_request_opened` (C14, `SLA-WELFARE`), `staffing.waitlist_opening` (M-19), `work.problem_report_update` (W-08), plus the other MVP rows in `22` §2.2. Signer-assignment and promotion notices in 19 are v1 types (`record.letter_signer_task`, `record.promotion_update`, `record.promotion_decided`, `record.entry_updated`, `staff.promotion_decision_at_risk`) | `22`; `13` Q-24, `14` Q-25, `15` Q-C8, `19` Q-19, `23` Q-CNT-13, `24` Q-24-20, `25` Q-25-17 marked resolved |
| 21 delivery events decided per event: `.accepted` resolves the S-30.1 item and sends `lab.batch_auto_accepted` only for auto-acceptance (v1); `.rework_requested` alerts the delivery lead (`staff.batch_rework_requested`), no lab notice (the lab asked for it); `.superseded` no notice (the replacement's S-30.1 names the batch it replaces); `delivery.destination.verified` no notice (a lab admin approved it; failures notify). 21's still-claimed notices for `.content_deleted`, `.datasheet.generated`, `.destination.failed`, `.schedule.revised` got types | `21` §5.3, §5.4 note; `22` |
| Producers' consumer columns that still named 22 with no type (10, 11, 12, 16, 17, 18, 20, 21) now name the type or record why 22 is struck (`pay.pay_line.accrued`, `.superseded`, `standing.reason_codes.published`, `ledger.metric.restated`) | `10`–`25` §5.3 |
| `31` §3: 22 restored as consumer for every trigger or resolving event (125 rows); 22 removed from `staffing.panel.expected_wait_published` (R-054, also fixed in 14's column) | `31` §3 intro and table; `14` |
| 14 handles the background-check events (`onBackgroundCheckChanged`, E-20 `client_checks` step; E-10 depends on it); 11's and `31`'s consumer columns list 14 | `14` §3.11, §5.4; `11` §5.3; `31` §3 |
| New read-only queries the recipient rules need: `work.ListPractitionersWithWorkInWindow`, `work.GetItemImport` (15), `pay.ListPayeesOnRail` (17), `content.ListTopicSubscribers` (23); topic `ledger_first_edition` for M-20 | `15`, `17`, `23` §5.2; `22` v1 table list |
| Inline "pending a 22 type" notes in sequence diagrams and tables updated | `13`, `19`, `24`, `25` |

### Task B: other conflicts

| # | Resolution | Files touched |
|---|---|---|
| B1 | Third admin credential: replaced, not excepted. Supabase Storage S3 keys cannot be scoped read-only, so `backup.yml` holds no Storage key. It lists file IDs as `backup_reader` and gets short-lived signed download URLs from `POST /api/jobs/platform.issue_backup_urls` (`StorageAdminPort`, ≤ 500 files, TTL 900 s, seven backed-up buckets only, audited as `ci:backup`), authorised by `BACKUP_JOB_TOKEN_SECRET` (Doppler `backup` only, accepted for no other endpoint, rotated with `backup_reader`). R-072's two-port rule holds | `26` §4.4 step 4, §7; `30` §4.6 item 3, §4.10, TB7; `33` §10.2 (diagram, credential row), §17 R-3, R-19; `31` §9.2 |
| B2 | R-079 vs R-033: 20 no longer subscribes to `platform.signing_key.compromised`. RB-14 starts 20's new job `ledger.resign_artifacts` (command `ledger.ResignArtifacts(keyRef)`), a command call; 19 and 21 keep their handlers | `20` §5.1, §5.4, §7; `26` §3.14, §5.3, §10.2; `30` §6.5; `33` RB-14; `31` §3, §9.2 |
| B3 | R-001 payload has no `field_id`: 14's `refreshFeatures` re-reads `vetting.GetQualificationResult` (which now returns field and panel and lists 14 as a caller); payload unchanged | `14` §5.4; `12` §5.2, §5.3 column |
| B4 | 13 joins the exporter registry (`labs.ExportPractitionerData`) and the eraser registry (`labs.on_account_deleted`: legal-hold check, pseudonymous acknowledgements kept until `operational` retention, `scheduled` receipt). 26 has no registry list; the registries live in 10 | `13` §5.2, §5.4, Q-23; `10` §4.8 registries; `34` §5 diagram and text, §9.4 bundle; `31` §3, §4.7 diagram |
| B5 | Definer views: documented exception "Lab-scoped definer view" (explicit `app.has_lab_permission` predicate, dedicated non-login owner `<schema>_lab_reader` with select and policy on exactly its base tables, `select` to `authenticated` only, CI `views.definer_allowlist`, pgTAP cross-tenant and missing-permission denial test plus no-identifier contract test). Applied to `work.lab_submission_v` (owner `work_lab_reader`); 11 grants its pseudonym view to that owner | `00` §6; `30` §4.4 item 8; `15` §6.2, Q-C9; `11` §2.2 |
| B6 | Consent revocation is read-time only: 19 shows no 23-consent-backed fact (named client credit is 13 + 19 + the practitioner's opt-in), 23 withdraws dependent documents itself, and `ForwardOpenDoorRequest` checks active consent at forward time, so 19 and 25 need no handler | `23` §5.3 row and note, Q-CNT-13 |
| B7 | 15 adds `work.ListPractitionersWithWorkInWindow(startsAt, endsAt)`; `platform.maintenance_scheduled` uses it as `recipient_query` and is active at MVP | `15` §5.2; `22` §5.4, Q-COM-12 |
| B8 | Scroll depth: R-128 stands; `marketing.page.scrolled` removed from `34` §7.4 and added to its refusal list | `34` §7.4 |
| B9 | Other round-1 new conflicts: typed-ID prefix replacements applied (10 `lmi`, `clo`; 14 `dsg`, `rfr`; 16 `gad`; 21 `bta`; 24 `pvr`; 25 `tss`, `csr`). `03` §3 Publishes and Consumes lines regenerated from `31` §3, Commands and Queries lines from module §5.1/§5.2 (this also replaces the stale `SendAuthEmail`); entity tables stay a snapshot | `10`, `14`, `16`, `21`, `24`, `25`; `03` §3 |

### Task C: names chosen by round-1 editors, adopted

Adopted as canonical (no `35` row): consumer and job `platform.mirror_deletion_receipt` (after-commit job plus hourly sweep `37 * * * *`); jobs `platform.rollup_noop_job_runs`, `platform.export_audit_log` (`ExportAuditLogWorkflow`), `platform.build_security_pack` (`BuildSecurityPackWorkflow`); command `RecordBreachAssessment` and query `ListSigningKeys` (26); columns `platform.sla_definitions.allowed_extension_reasons`, `platform.files.age_identity_ref`, `platform.deletion_receipts.status`; table `iam.conflict_declarations`; the protective-lock columns on `iam.users` and the bounce columns on `iam.contact_points` (10); 25's `AnnounceCommitment` / `WithdrawCommitmentAnnouncement` and `AttestCounsellingAttendance` with its attestation date column; 22's `RecordAuthEmailDelivery` and `RenderAuthEmail`, which replace `SendAuthEmail`; the hold parameter `pay.method_change_hold_hours`.

Registry checks: `31` §9.2 now lists `platform.mirror_deletion_receipt`, `platform.rollup_noop_job_runs`, `platform.issue_backup_urls` and `ledger.resign_artifacts`, and §9.3 names the two workflows as adopted; `34` §3 data map gains `iam.conflict_declarations` (its table count of 414 is the round-1 figure, now 415); the other tables named above were already in `34` §3. Commands and queries appear in `03` §3 through the regenerated lines.

Still open after round 2: none of the tasks above. The v1 notification types depend on their pages shipping; `90` Q-90-3 (warning mode for `comms.catalogue_complete` before M9) still applies.

## Integration round 3 (module-graph check)

*8 Oct 2026.* `pnpm --filter @pantheons/arch check` (`33` §2.5) on the generated manifests found 70 errors and 25 warnings. Each was fixed in the documents (or, where the reader was wrong, in `tooling/arch`), and `pnpm --filter @pantheons/arch generate` rewrote `packages/contracts/src/*` and `modules/*/src/manifest.ts`. As in round 2, `35` is not edited; its rows stay the round-1 record. Rule changes to `00` and `03` are ADR-0033.

### Check 2: published events with no subscriber (20)

| Event(s) | Resolution | Files touched |
|---|---|---|
| `record.description.approved` / `.declined` / `.lapsed`, `standing.appeal.deadline_extended` | Real subscriber: they are `resolve_on_events` of `record.description_approval_needed` and `standing.appeal_extension_requested`, which 22 §5.4 named only in prose. New "Resolve only" row in 22 §5.4 (with `pay.payout_method.ready`, see check 8) | `22` §5.4 |
| `record.entry.created`, `record.share_link.created`, `.revoked`, `record.public_handle.changed`, `standing.decision.recorded`, `standing.chain.anchored`, `pay.pay_line.superseded`, `pay.pay_run.settled`, `staffing.matching_policy.published`, `staffing.panel.expected_wait_published`, `staffing.panel.forecast_computed`, `staffing.waitlist.confirmed`, `profile.taxonomy_version.published`, `quality.method.published`, `comms.message.delivered`, `platform.sla_clock.breach_explained` | Audit/analytics only (`00` §16.1): no module document has a handler; 20 reads them through views (R-033). `31` §3 writes `(20), a/a only`; producers' columns say "audit/analytics only, no subscriber" where they did not already. `pay.pay_run.settled`: 17's column named 26 (S-12, R-025) but 26 §5.4, normative under R-032, handles only `.approved`, `.sent` and `.late`, so 26 is struck. `record.public_handle.changed`: the command revalidates the cache itself (no self-subscription) | `31` §2.1, §3; `11`, `14`, `17`, `18`, `19` §5.3 |

### Check 3: commands called across modules that are not kernel commands (5)

| Finding | Resolution | Files touched |
|---|---|---|
| `platform.StreamDecryptedFile` called by `vetting.RevealScreeningRecording` and `pay.RevealPayoutDetail` | Platform primitive, the encrypted-object twin of `IssueSignedUrl` (R-078): added to the kernel list | `00` §2, `03` §2.6, `26` §5.1 (marked kernel), ADR-0033 |
| `RemoveDocument` marked kernel in 26 but not in `03` | Added to the kernel list next to `IndexDocument` | `00` §2, `03` §2.6, ADR-0033 |
| `record.RotateSigningKey`, `record.MarkSigningKeyCompromised` calling 26; `content.RecordCookieConsent` calling `platform.RecordAnalyticsConsent` | Reader bug: these rows are struck through (removed by R-079 and R-127) and are history. `tooling/arch` now ignores `~~…~~` operation names, so the removed commands also leave `packages/contracts/src/{record,content}/commands.ts`. `RotateSigningKey`, `MarkSigningKeyCompromised` and `RecordAnalyticsConsent` stay ordinary 26 commands (called by staff and by S-17, not by modules) | `tooling/arch/src/generate/module-doc.ts` |

**Still needed outside this round's paths:** `packages/kernel/src/kernel-commands.ts` must add `'StreamDecryptedFile'` and `'RemoveDocument'` to `KERNEL_COMMANDS.platform` (and `packages/kernel/test/misc.test.ts` expects 24 names instead of 22). Until then the check reports the two `StreamDecryptedFile` calls.

### Check 5: consequential commands without a seeded reason-code family (38)

Families come only from 18's seed (R-112); none was added.

| Command(s) | Family now named | Files touched |
|---|---|---|
| `iam.OffboardStaffMember`, `ApproveStaffAccessSecond`, `InvokeBreakGlass`, `ConfirmAccessReviewItem`, `RevokeAccessReviewItem` | `ACCESS/revoke`, `/grant`, `/break_glass`, `/confirm`, `/revoke` | `10` §5.1 |
| `vetting.ApproveVettingDecision` | `APP/<outcome>` (as `DecideApplication`) | `12` §5.1 |
| `vetting.ApplyAppealOutcome`, `vetting.ReviseQualificationResult` | Not consequential on their own: they carry 18's appeal Decision Record or the source challenge/appeal Decision Record (`12` §4.7 steps 1 and 2); the rows now say "no DR of its own" | `12` §5.1 |
| `labs.ReturnScopeForChanges` | `CLOCK/pause` (the `SLA-SOW-DRAFT` pause DR) | `13` §5.1 |
| `labs.WithdrawEngagementNotice` | `ENG-TERMS/withdraw_notice` (notices are `ENG-TERMS/notice`) | `13` §5.1 |
| `staffing.ApproveEndingNotices`, `RejectEndingNotices` (one row) | `ENG-END/approve_batch` (seeded action) | `14` §5.1 |
| `pay.ApproveHold`, `RejectHold`, `ReleaseHold` | `PAY-HOLD` | `17` §5.1 |
| `pay.RequestDisputeInformation` | `CLOCK` (the `SLA-DISPUTE` pause DR) | `17` §5.1 |
| `pay.DecidePayDispute` (named `PAY-DISPUTE`, not seeded) | `PAY-ADJ` (its codes include `dispute_outcome`) [decided in round 3] | `17` §5.1 |
| `pay.ClassifyLateIncident` (named `PAY-LATE`, not seeded) | `PAY-RUN/late_classify` (lateness is measured against the pay run's published date, `SLA-PAY-RUN`) [decided in round 3] | `17` §5.1 |
| `pay.ResolveRunException` | `PAY-RUN` | `17` §5.1 |
| `pay.SubmitTaxForm` | `SIGN` (the typed signature) | `17` §5.1 |
| `pay.SetPayRail` | `TERMS-CHANGE` (a practitioner-facing change with `C5.rail_change_notice_days` notice, legal approver) [decided in round 3] | `17` §5.1 |
| `pay.ResolveReconciliationException`, `CloseAccountingPeriod`, `RestoreForfeitedLines` | `PAY-ADJ` (journal corrections already use `PAY-ADJ/journal_correction`; restorations use code `remedy_compensation`; period close `PAY-ADJ/period_close`) [period close decided in round 3] | `17` §5.1 |
| `record.WithdrawNamedCredit` | `RECORD/withdraw_named_credit` | `19` §5.1 |
| `record.ApplyRecordSharingPause`, `LiftRecordSharingPause` | Not consequential (the row said "no DR"; the reader caught the second "DR" in "18's review DR covers it", reworded) | `19` §5.1 |
| `ledger.PublishMetric` | `LEDGER/publish_metric` (was `publish-metric`, which the kernel's action pattern `^FAMILY/[a-z][a-z0-9_]*$` rejects; three places) | `20` §3.1, §5.1 |
| `content.WithdrawLegalDocumentVersion` | `TERMS-CHANGE/withdraw` (publish is `TERMS-CHANGE/publish`) | `23` §5.1 |
| `ops.ReopenSignal` | `TS-SIGNAL` (dismissals are `TS-SIGNAL`) | `25` §5.1 |
| `ops.DecideModerationReport` (v2) | `MODERATE/<action>` (was `MODERATE/*`, unreadable) | `25` §5.1 |
| `platform.SetScheduleEnabled`, `SetConfigParameter`, `ProposeChange`, `ApproveChange`, `RejectChange`, `WithdrawChange` | `CONFIG` (R-112: `CONFIG` absorbs `PLATFORM-CONFIG`; every `PLATFORM-CONFIG` in 26 renamed) | `26` §3.12, §4.8, §5.1 |
| `platform.MarkSigningKeyCompromised` | `ACCESS` (as `RotateSigningKey` in §3.14) | `26` §5.1 |

### Check 6: page IDs missing from the blueprint index (6 findings, 4 IDs)

E-57 Annual tax documents (v1), L-27 Lab notification settings (v1), A-31 Support desk (MVP) and A-32 Privacy desk (MVP), names and routes from R-158 / D-85, added to `design_research/blueprint/00_README.md` §5 as provisional rows with no spec file; the §4 totals (189) are unchanged until D-66 confirms them. The generated `packages/tooling/eslint-plugin-pantheons/src/page-ids.generated.js` follows.

### Check 7: forbidden subscription (1)

`record` subscribing to `pay.rate_method.published` is REC-3's own ladder exception (`GetPublicPaySheet`, P4): the handler checks ladder coverage and revalidates E-38 and M-08 and writes no pay into facts, and 17, `31` §3 and R-032 keep the handler. REC-3 now states the exception, and the check allows exactly this one pay event for 19.

### Check 8: documentation drift (25 warnings)

| Finding | Resolution | Files touched |
|---|---|---|
| `profile.background_check.*` (5): 31 lists 12, 12's §5.4 wrote `profile.background_check.*`, which no reader expands | Event names spelled out | `12` §5.4 |
| `profile.credential.withdrawn`: 19 handles it (`onCredentialChanged`), 31 did not list 19 | 19 added | `31` §3; `03` §3.11 Consumes |
| `labs.standard_release.effective`: 22's handler was only prose in the `.published` row | Own row in 22 §5.4 (`lab.standards_change`, S-30.5) | `22` §5.4 |
| `staffing.placement.ending_notice_amended`: 22 wrote `…ending_notice_amended` | Shorthand `.ending_notice_amended` | `22` §5.4 |
| `pay.payout_method.ready`, `standing.appeal.deadline_extended`, `record.description.*` (5): resolving events named only in prose | "Resolve only" row (check 2) | `22` §5.4 |
| Ordering key not in payload: `vetting.qualification_result.issued`, `work.work_session.closed` | 31 used `result_id` / `session_id`; the producer's `qualification_result_id` / `work_session_id` wins (`31` §2.1) | `31` §3 |
| `labs.sow.changes_requested`, `staffing.placement.ending_notice_amended`, `.ending_notice_withdrawn`, `ops.case.fraud_finding_reversed`, `ops.commitment.parameter_changed` | The aggregate's ID added to the payload (`sow_id`, `placement_id`, `case_id`, `commitment_code`), as their sibling events already carry | `13`, `14`, `25` §5.3; `31` §3 |
| `work.brief.resubmitted` | "as above" replaced by the field list of `work.brief.submitted` | `15` §5.3; `31` §3 |
| `work.item.withdrawn` | One event per item (`item_id`), so the `item` aggregate orders it; it has no subscriber | `15` §5.1, §5.3; `31` §3 |
| `content.contribution.accepted` | 31's payload replaced by the producer's (`document_id`, `contribution_kind`, `consent_id`); ordering key `document_id` (23 has no contribution table) | `31` §3 |
| `platform.signing_key.rotated` / `.compromised` | Reader bug: the natural key inside `app.uuid_v5(…)` was stripped with the parentheses; fixed (`orderingKeyOf`) | `tooling/arch/src/generate/registry.ts` |

### Test ID

`ids.prefixes_unique` → `platform.ids_prefixes_unique` (the `33` §7.2 form) in `00` §3.2 and §3.3 and in `packages/kernel/test/ids.test.ts`; `35` R-018 keeps the old spelling as the round-1 record (ADR-0033).

**Results.** `generate` is deterministic (a second run leaves no diff). `check`: 2 errors (the two `StreamDecryptedFile` calls, until `packages/kernel/src/kernel-commands.ts` carries the round-3 kernel list) and 0 warnings. Event schema snapshots for the seven v1 events whose payloads changed (`labs.sow.changes_requested`, `staffing.placement.ending_notice_amended` / `.ending_notice_withdrawn`, `work.brief.resubmitted`, `work.item.withdrawn`, `ops.case.fraud_finding_reversed`, `ops.commitment.parameter_changed`) were rewritten with `contracts:write`; no module code produces or consumes them yet, so no version bump is needed (`00` §9.1 applies once a producer ships).

## DB integration fixer (9 Oct 2026, migrations `20261009000000`–`20261009009999`)

| Finding | Resolution | Files touched |
|---|---|---|
| `content:read` had two meanings: tenant item content (00 §5.4, 10 L-21, 15 `GetItemContent`, 16 `GetSample` / `item_verdicts`, 21 batch items, 26 `platform.files.access_permission`) and 23's staff read of its own records. Mapping staff `content:read` to `delivery_lead`/`qa_lead` (15) opened consents, legal acceptances and press requests to them | `content:read` keeps the tenant-content meaning for labs and staff (client-scoped staff grants, `delivery_lead` and `qa_lead`), as vetting/labs did with `standards:read`. 23's staff reads use the new staff code `content_records:read` (`content_designer`, `comms_editor`, `legal_approver`), client-scoped on tables with `lab_org_id` (`consents`, `update_subscriptions`). Every unscoped content.* policy was rewritten with `alter policy` | `20261009000000`; `10` §2.2, `15` §6, `23` §6 |
| 16's `quality:read_practitioner` fails the 00 §5.5 verb list (`iam.ck_permissions__code`) | Renamed `practitioner_quality:read`; `agreement_snapshots__select__lab` reads it; seeded unmapped (L-12 is v1) | `20261009000100`; `16` (5 occurrences) |
| Lab permissions of 16 and 21 not seeded (`pilots:decide`, `lab_issues:write`, `deliveries:export`, `deliveries:configure`, `deliveries:decide`; `deliveries:read` for `lab_security_reviewer`, `lab_finance`, `lab_auditor`; `quality:read` for `lab_security_reviewer`) | Seeded and mapped exactly to the 16 §6.1 / 21 §6.1 role columns. Open: 21's `ApproveDestination` (lab_security_reviewer) names no permission; 16's "lab PM grantable" `pilots:decide` is not a role mapping | `20261009000100`; `10` §2.2 note |
| Module flags documented but not seeded (the platform tests counted every flag row) | 17 flags seeded with version 1 = documented default (all off except `work.outage_auto_credit`); `pay.payouts_enabled` and `support.ai_answers` have no stated default and are seeded off (kill switches; turned on with `SetFeatureFlag`) | `20261009000200` |
| `app.can_read_standard` lacked 13 §6.2's brief-pin (15) and Referee-assignment (16) branches | Added: active brief (same states as `app.has_active_brief_on`) pinned to a version of the Standard; active `quality.referee_assignments` row on the Standard's project | `20261009000300` |
| `vetting.current_brief_grades_v` ordered by `recorded_at desc, id desc`; a superseding grade in the same transaction or millisecond tied, and `app.uuid_v7` is random below the millisecond (intermittent `vetting.current_brief_grades_v_latest_per_brief`) | The current grade is the one no other grade supersedes (as `current_results_v`), then `recorded_at`, `id` | `20261009000500` |
| `platform/job_runs`, `feature_flags`, `feature_flag_versions` tests counted every row | Reads checked on the file's own slot / test-only key; whole-table denials kept | `supabase/tests/database/platform/` |
| Commitment parameters had no rows, so every `getParameter` failed closed | 39 documented build defaults seeded as version 1 `proposed` (never approved by a migration; proposer nil UUID; `effective_from` = seeding day + 14 days, because `ck_commitment_parameters__approved` needs `effective_from >= approved_at`). Not seeded, no documented value: `C2.min_notice_days.short`, `C2.min_change_notice_days`, `C3.min_grace_days.criterion_change` / `.scope_change`, `C4.appeal_extension_max_business_days`, `C4.appeal_sla_target_bps`, `C5.fraud_standard_of_proof`, `C5.fraud_approver_roles`, `C5.release_sla_business_days`, `C5.hold_review_sla_business_days`, `C5.dispute_*`, `C5.late_credit_*` amounts, `C5.rail_change_notice_days`, `C7.forecast_max_age_days`, `C7.pipeline_only_places_fraction`, `C10.challenge_sla_business_days`, `C14` caps and sessions, `C15.idv_vendor_retention_days`, `C16.document_review_business_days`. Alias conflicts for the owners: `C2.notice_days_min` (14) vs `C2.min_notice_days.long/.short` (13); `C2.max_client_pause_business_days` (32) vs `C2.max_pause_business_days`; `C4.response_window_days` (18) vs `C4.account_response_window_days` (25) | `20261009000600`; ops/standing tests use test-only keys or the next version |

## Integration round 4 (10 Oct 2026, module 25 build)

### Ruling: protective locks vs the `protective` restriction kind (25 vs 18)

25 §3.5 / §4.5 and OTS-7 say a protective lock is **not a restriction**: it never creates one, never changes Standing and never withholds pay owed. 18 §3.2 (`20261008800100`, `20261008800200`) carries a `protective` restriction **kind**, allowed only from `writer_ops` (`standing.impose_restriction` raises `STANDING.PROTECTIVE_ONLY_FROM_LOCK` otherwise), evidently anticipating that an ops lock would impose one.

**Resolution (follow 25).** Ops never calls `ImposeRestriction` for a protective lock. `ApplyProtectiveLock` / `ReviewProtectiveLock` / `ReleaseProtectiveLock` write only `ops.protective_locks` rows and emit `ops.protective_lock.*`; 10, 15, 17 and 22 react to those events (revoke sessions, freeze recently-changed payout methods only, suspend reservations, notify). Module 25's single call site into `standing.impose_restriction` is `ApproveRestriction`, and `modules/ops/src/infra/kernel.ts` `imposeRestriction` accepts only kinds `interim` and `final` (it throws on anything else). The `protective` restriction kind therefore stays **reserved and unused**; 18 keeps it (no migration change) in case a later design wants a Standing-visible protective restriction, but no ops path reaches it today. Proven by the app-level test `ops.c5.lock_never_withholds_pay_owed` / `ops.integration.lock_never_imposes_restriction` (`modules/ops/test/unit/locks.test.ts`): every lock command's reachable kernel calls are asserted to exclude `standing.ImposeRestriction`, and `RESTRICTION_KINDS_OPS_MAY_IMPOSE` is `['interim','final']`.
