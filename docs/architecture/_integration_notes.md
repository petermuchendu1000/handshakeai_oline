# Integration notes (cross-module conflicts reported by module writers; resolved by the integrator)

## From 12 Vetting & Qualification
- Admission emails: 22 sends from `vetting.application.decided`; 14 Q-1 wants them from panel-membership events. 12 sided with 14 (avoids "admitted" then "waitlisted" on a capacity race). 22's consumer table needs updating. BLOCKS MVP.
- 18's reason-code families need: APP-ADMIT, APP-WAITLIST, APP-INFO, QUAL-RESULT, QUAL-DEF, ELIGIBILITY.
- `pay.GetRateCard` missing from 17 (stop-gap `GetRateTables`).
- Several events marked † are not in 03; consumed `labs.engagement.requirements_changed` not in 13.
