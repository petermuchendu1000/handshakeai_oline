# Integration notes (cross-module conflicts reported by module writers; resolved by the integrator)

## From 12 Vetting & Qualification
- Admission emails: 22 sends from `vetting.application.decided`; 14 Q-1 wants them from panel-membership events. 12 sided with 14 (avoids "admitted" then "waitlisted" on a capacity race). 22's consumer table needs updating. BLOCKS MVP.
- 18's reason-code families need: APP-ADMIT, APP-WAITLIST, APP-INFO, QUAL-RESULT, QUAL-DEF, ELIGIBILITY.
- `pay.GetRateCard` missing from 17 (stop-gap `GetRateTables`).
- Several events marked † are not in 03; consumed `labs.engagement.requirements_changed` not in 13.

## From 17 Pay & Payouts (see its Q-PAY-20)
- 03: pay line events missing `superseded`; accrual key needs a `revision` column; pay run statuses missing `settled`.
- ADR-0004 says `pay.rails`; 17 uses `pay.pay_rails` (table names unique across schemas) — align ADR-0004.
- 17 now provides `GetRateCard` (resolves 12's gap), `GetReferenceFxRate`, `GetBriefPayStatus`, `RevealPayoutDetail`.
- 18 must provide a case-scoped pay-read helper; 19 a current-level query.

## From 26 Platform (see its §11)
- Q-26-1: 03 §2.6 kernel list missing FinaliseUpload, IssueSignedUrl, RecordDeletionReceipt, RequestFileDeletion, SetFileRetention, CheckRateLimit.
- Q-26-4: 03 says Platform consumes no events, but 17/21 list it as consumer of pay.pay_run.* and delivery.batch.content_deleted; it also needs iam.account_deletion.completed.
- Q-26-2/3: ADR-0003 must change: separate outbox_pending table (outbox stays insert-only), platform.job_runs (not jobs.runs), relay ordering (recorded_at,id) + per-aggregate consumer ordering check, single cron + dispatcher.
- Q-26-9: 11 expects `infected` from platform.file.scanned; Platform emits `blocked`.
- Q-26-8/10: 10 writes `client_visible` vs column `client_visibility`; 11 reads `region_group` vs 20 `ledger_country_group`.
- Q-26-11: six SLA clocks used by 13/10/25 missing from the Ops clock catalogue.
- tenant_security_profiles: 03 says it holds project tiers/attestations; actually read from 13 and 23.
- Better Stack free plan (10 monitors) fully used; 11th monitor = paid-upgrade trigger.

## From 19 Practice Record & Levels (see its §11)
- Q-7: 16 schedules a `referee_calibration` round after `record.level.changed`; 19 runs the calibration before the promotion decision. 16's `ProposeRefereeQualification` should accept a calibrated round within `quality.referee_calibration_valid_days` instead of scheduling another.
- Q-13: 11 expects 19 to write credential facts as Record entries (and supersede on withdrawal); 19 renders credentials live from 11 (`profile.ListRecordCredentials`, new) and only snapshots them in signed PDF payloads. 16 lists 19 as consumer of `quality.referee.qualified` for a "record entry"; 19 adds no entry (the level entry is the fact).
- Q-3: E-36 handle 3–30 chars vs 11's `^[a-z0-9-]{3,40}$`; 19 mirrors 11 so events never dead-letter; tighten in 11.
- Q-8 / Q-26-11: new clock `SLA-PROMOTION` (`C18.promotion_decision_business_days`) needed in 26's clock definitions and the Ops catalogue.
- Q-9: new sync queries needed: `staffing.GetPlacementSummary`, `staffing.CountDirectoryViews`, `quality.GetRecordReviewFacts`, `quality.GetLevelCriteriaFacts`, `work.ListCompletedTraining`, `vetting.GetQualificationResult` (12 has no events/queries tables yet; 19 assumes `vetting.qualification_result.issued` carries `qualification_result_id, practitioner_id, outcome, band_code, supersedes_result_id, decision_record_id`), `profile.ListRecordCredentials`, `iam.ListDeclaredConflicts` (also 18 Q-11).
- Q-10: 23's page map cites `19 GetLevel` for the public M-08 ladder; the public query is `record.GetLevelLadder`. 17's request for "a current-level query" is `record.GetLevel`. New 19 events (marked *new* in 19 §5.3) and the command `RestoreRecordEntry` (named by 18) need adding to 03 §3.10. 19 also consumes `quality.challenge.submitted`, `quality.referee.qualified`, `staffing.placement.extended`, `staffing.panel_membership.admitted`, `standing.restriction.*`, `standing.remedy.retry_requested`, `profile.handle.claimed`, `profile.credential.*`, `pay.rate_method.published`, `labs.engagement.opened` (not in 03's consumes list).
- Q-5: no blueprint page for a lab approving Record descriptions (C11, Q-2.3); proposed L-01 Action-needed row + L-04 panel; 13 must expose `client_name_disclosure` through `GetEngagementTerms`.
- Q-6: signer time on reference letters needs a paid subject in 15/17 (C1).
- Q-15: M-09 copy says verify codes are case-sensitive; `00` §3.3 says case-insensitive. Fix M-09 copy (23).

## From 24 Support
- Help Scout Free reportedly has no API/webhooks and ~100 contacts/month (third-party 2026 summaries) — 02 row 10 omits this. 24 keeps Postgres as system of record with email-copy bridge (forwarding + Auto Bcc), unconfirmed on Free (Q-24-1). Re-evaluate helpdesk choice (Chatwoot Free / build-in-house).
- 03 §3.15 under-lists entities/consumed events; new PV- prefix for privacy requests in 00 §3.3.
- 20 tags LG-SUPPORT-SLA as C21 (press access) — likely wrong.
- 26 needs six new SLA clock codes + PreviewDueAt query; 18 needs PRIVACY reason family + GetConflictExclusions; 22 needs fixed inbound address; 23 needs help-drawer page tags, candid-question flag, lab help categories; 25/17/16 commands should echo originating ticket ref.
- Blueprint has no staff support desk or privacy desk page (D-66 candidates).
