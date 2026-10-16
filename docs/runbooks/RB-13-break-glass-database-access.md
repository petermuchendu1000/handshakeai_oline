# RB-13 · Break-glass database access

*Structure per `33` §13; the rules are `30` §4.9. Verified against the repository on 16 October 2026.*

| | |
|---|---|
| Trigger | A fix that is impossible through module commands — in practice a failed migration or a corrupt row that blocks every application path |
| Severity | P1 while open; use of break-glass itself raises AL-17 |
| Commitments at risk | All of them: this bypasses every domain rule, RLS and actor check that the commitments rest on |
| Who | Founder only (Supabase dashboard SQL editor, hardware key or TOTP, `30` §4.9) |

**Two hard limits.** (1) Never `update` or `delete` a ledger table — the append-only triggers fire for
`postgres` too, and **disabling a trigger is itself a SEV-1 event**. (2) This is not the application
break-glass: `iam.InvokeBreakGlass` (a time-boxed grant) is the only application path (`35` R-074).

## 1. Before you open the SQL editor

1. Exhaust the ordinary paths: a module command, a forward-fix migration (`33` §11.4), a feature flag,
   a job re-run (RB-02). Break-glass is for when the application cannot run at all.
2. Open the incident **first**: `platform.DeclareIncident`, and record the intent in
   `platform.incidents` — what you are about to do, why, and what you expect to change.
3. Write the script. Every statement you will run, reviewed before it runs, saved with the incident.
   No ad-hoc typing in the editor.
4. Take a dump first if the change is destructive and time allows: dispatch `backup.yml`
   (`workflow_dispatch`, `mode: predeploy`, `sha:` the serving SHA) so there is a restore point
   (RB-06).

## 2. Diagnosis — is this really break-glass?

| Situation | Right path |
|---|---|
| Failed migration left the schema half-applied | Break-glass, then a forward-fix migration so the path is never needed again |
| A ledger row is wrong | **Not** break-glass: a correction row through the module command (RB-12) |
| A flag or parameter is wrong | `platform.SetFeatureFlag` / `SetConfigParameter` from A-29 |
| RLS is blocking a staff query | Fix the grant or the policy in a migration; do not read around it |
| Data needed for an urgent answer | `33` §6.7 (data fixes in production) and the module's own query |

## 3. The procedure

1. Supabase dashboard → SQL editor against production.
2. Run **only** the reviewed script, statement by statement, inside an explicit transaction where the
   statements belong together. Read the row counts each statement reports and stop if one surprises you.
3. Touch no ledger table. If the script needs to, stop and re-plan: the answer is a correction row or a
   restore, not a bypass.
4. Close the editor session when done.
5. **Record the Decision Record within 24 h:** action `ACCESS/db_break_glass` (seeded in 18's `ACCESS`
   family, `35` R-112), with the script, the incident reference and what changed.
6. Open the S-12 internal incident entry if one is not already open, and keep it until the follow-up
   change is merged.

## 4. Verification

- The application path that was blocked now works end to end, through the normal commands.
- `/api/health/deep` all true; the jobs that were failing succeed.
- Append-only tables untouched: the triggers are still enabled, and the row counts of every ledger table
  are what they were (compare with the latest backup manifest's `row_counts`, `33` §10.2).
- `standing.verify_chain` passes on its next run (RB-05 if not).

## 5. Communication

- The incident record, with the window and what was changed.
- Users are told if the blocked path affected them. Break-glass use is not something to hide: AL-17
  pages on it deliberately.
- A lab whose tenant data was touched is told through L-20 and its security contact.

## 6. Record

- DR `ACCESS/db_break_glass` within 24 h — non-negotiable.
- The reviewed script, attached to the incident as evidence.
- **The follow-up is part of the runbook:** add the regression test or the migration that makes this
  path unnecessary, in the next PR (`33` §13 RB-13). An incident that closes without it is not closed.
- Doppler, Cloudflare and Supabase audit logs are the external evidence; Doppler's activity log keeps
  only 3 days on the free plan (`30` §4.9), so copy anything relevant into the incident now.
