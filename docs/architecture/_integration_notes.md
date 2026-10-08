# Integration notes (cross-module conflicts reported by module writers; resolved by the integrator)

**Resolved by `35_integration_resolutions.md` (8 Oct 2026); new conflicts go below this line.** Every note in the sections that follow is marked with the `35` resolution that settles it (original text kept as history). Conflicts found after integration round 1 are listed in the last section, "New conflicts after integration round 1", and wait for the next round.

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

- **Typed-ID prefix collisions (R-018).** Registering every module prefix in `00` §3.2 found ten duplicates. `00` §3.2 assigns replacements to the later declaration: 10 `inv` → `lmi` (lab invitation; `inv` is 13's invoice), 10 `cls` → `clo` (account closure; `cls` is 13's clause), 14 `sig` → `dsg` (document signature; `sig` is 13's SOW signature), 14 `rfl` → `rfr` (referral; `rfl` is 16's Referee calibration flag), 16 `adj` → `gad` (gold adjudication; `adj` is 17's adjustment), 20 `rst` → `rsm` (restatement; `rst` is 18's restriction; applied in 20), 21 `bac` → `bta` (batch acceptance; `bac` is 13's billing account), 24 `prq` → `pvr` (privacy request; `prq` is 23's press request), 25 `sig` → `tss` (T&S signal), 25 `crf` → `csr` (counselling referral; `crf` is 16's ceiling reference). Owners 10, 14, 16, 21, 24 and 25 adopt the replacement on their next edit. 19's `sgk` moves with the table to `platform.signing_keys` (26).
- **R-079 vs R-033 (20 subscribing).** R-079 says 20 re-signs current artefacts when an `artifact` signing key is compromised; R-033 says 20 never subscribes except to its own `ledger.*` events. `20` §5.4 lists a `platform.signing_key.compromised` handler as the single exception, and `31` §3 lists 20 as a consumer. Next round: confirm the exception, or move re-signing of Ledger artefacts into 26 (which owns `ArtifactSigner`).
- **Scroll-depth event (R-128 vs `34` §7.4).** R-128 makes the refusal list binding and names scroll depth as refused, but `34` §7.4's registry (as of this batch) still lists `marketing.page.scrolled` (aggregate-only). BP02 §0.5 follows R-128 (no scroll depth). `34` should drop the row or R-128 should be amended to allow aggregate-only depth buckets.
- **Events left with no consumer after R-032.** Regenerating `31` §3 struck every "N?" wish that no consumer §5.4, `35` §3.2 row or 22 catalogue trigger owns. Some of these are notices a person may expect (for example `iam.lab_member.joined`, `iam.api_key.revoked`, `iam.contact_point.verified`, `ledger.quarter.published` subscriber email). 22's catalogue owners should check that each person-facing notice has a type with the event in `trigger_events` before `comms.catalogue_complete` runs, and producers should strike the remaining wishes in their §5.3 columns.
- **Generated `03` §3 lists are a snapshot.** `03` §3 entity tables and Commands/Queries/Publishes/Consumes lines were regenerated from module documents while batches B2 to B6 were editing them, with `35`'s decisions overlaid. Rerun the regeneration once all batches land (or once `pnpm events:catalogue` exists) so `03` and `31` §3 reflect the final module documents.

