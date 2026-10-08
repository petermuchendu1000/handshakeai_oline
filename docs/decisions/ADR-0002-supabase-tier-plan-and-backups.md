# ADR-0002: Supabase tier plan, off-platform backups and no keep-alive

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off.
- **Superseded in part by:** ADR-0028 (8 Oct 2026) supersedes decision 4 (off-platform backups and restore tests); decisions 1–3 and 5–7 stand (`35_integration_resolutions.md` R-130).
- **Deciders:** Founder (architecture), with Claude
- **Related:** `01_system_overview.md` (K3, K9, §3.4, OI-4), `02_stack_and_services.md` §1 rows 5–8, §2 trap 4, §9 R1/R2/R15; CLAUDE.md principle 2 (append-only pay, standing and staff decisions)

## Context

Supabase (Postgres, Auth, Storage, Realtime, RLS) is the settled system of record (K3). This ADR does not revisit that. It decides **which Supabase plan, when, and how data is protected** on a zero budget.

Supabase plans, from the official pricing page and billing FAQ on 8 Oct 2026:

| | Free | Pro ($25/month) |
|---|---|---|
| Database | 500 MB, shared CPU, 500 MB RAM | 8 GB disk (+$0.125/GB), $10 compute credit (Micro, 1 GB RAM) |
| Egress | 5 GB | 250 GB |
| Projects | 2 active | First project included, more from $10/month |
| Pausing | **After 1 week of inactivity** | Never |
| Automatic backups | **None** | Daily, 7-day retention (PITR $100/month per 7 days) |
| Logs | 1 day | 7 days |
| Auth audit logs | 1 hour | 7 days |
| Auth extras | 50k MAU; no leaked-password protection; no SAML | 100k MAU; leaked-password protection; SAML (50 SSO MAU included) |
| Storage | 1 GB, 50 MB max upload | 100 GB, 500 GB max upload |

Supabase's default SMTP sends 2 emails/hour and is "not meant for production". Custom SMTP starts at 30/hour.

The platform stores **append-only ledgers** (pay, standing, staff decisions, the Decision Record chain) that cannot be recreated if lost. `01` §3.4 requires RPO ≤ 24 h and RTO ≤ 8 h with monthly restore tests.

**Keep-alive question.** Many free-tier projects run a scheduled ping to stop pausing. We read Supabase's Terms of Service and Acceptable Use Policy on 8 Oct 2026. Neither explicitly forbids it. The Terms do reserve the right to apply "usage caps, or throttling mechanisms" and to suspend accounts. Running a ping whose only purpose is to defeat a stated plan limit falls under that kind of fair-use clause.

## Decision

1. **Two projects:** `pantheons-staging` (Free, permanently) and `pantheons-prod`.
2. **`pantheons-prod` starts on Free** during build and the open-applications phase.
3. **It moves to Pro ($25/month) at the first of:**
   - the first signed SOW;
   - the first pay run being scheduled (money is owed);
   - DB size > 350 MB;
   - egress > 3.5 GB/month.

   On upgrade, turn on leaked-password protection.
4. **Off-platform backups from day one, kept after the move to Pro:**
   - **What:** a nightly `pg_dump` (custom format) of `pantheons-prod`, run by the `pantheons-jobs` Worker, or by a GitHub Actions scheduled workflow if the dump needs more than Worker limits allow. Encrypted with an `age` public key; the private key is held offline by the founder.
   - **Where:** R2 bucket `pantheons-backups`.
   - **Retention:** 30 daily and 12 monthly copies.
   - **Restore test:** monthly, into a scratch project, recorded in the ops log.
   - **Extra copy:** every production migration takes one extra dump first (`02` §5).
5. **No keep-alive pinger** on any project. Staging may pause and is restored by hand. Production does not depend on activity to stay up, because it is on Pro before anyone depends on it for money.
6. **Auth email** goes through Resend custom SMTP from the start. Raise the Supabase SMTP rate limit to fit the expected sign-up peak.
7. **PITR** ($100/month per 7 days) is added only when a lab contract requires RPO < 24 h. That needs its own ADR.

## Consequences

**Positive**
- $0 until there is a commercial commitment; $25/month after.
- The ledgers are protected by an independent copy on another provider from the first row written. That also serves the SOC 2 and diligence story (M-32, L-26).
- No grey-area automation against a vendor's plan limits.

**Negative**
- Between launch and the first SOW, production runs without Supabase-managed backups or the longer audit/log retention. RPO is 24 h via our own dumps.
- Restoring from a logical dump is slower than PITR. RTO ≤ 8 h is achievable only if the monthly restore drill is actually run.
- Two free projects are the hard cap. Previews share staging (`02` §4), so PRs with migrations are tested on an ephemeral CI database instead.

## Alternatives considered

- **Pro from day one ($25/month).** Simplest. Rejected only because nothing is at stake before a SOW. The trigger above moves us the moment that changes.
- **Free + keep-alive ping.** Rejected: defeats a stated plan limit, and still leaves no backups.
- **Neon Free (1 GB/project, scale-to-zero, 6-hour restore window) + Better Auth.** Rejected: reverses the settled direction for a small gain. It would also need separate Realtime and storage.
- **Supabase branching for previews.** Rejected: Pro-only and billed per branch-hour ($0.01344).
