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
