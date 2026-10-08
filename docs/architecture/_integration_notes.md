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
