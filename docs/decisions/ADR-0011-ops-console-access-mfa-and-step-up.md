# ADR-0011: Ops console access, MFA requirements and step-up

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off and D-12 confirms the role list.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `01_system_overview.md` §3.1, OI-3; `02_stack_and_services.md` row 4, §11; `10_identity_access.md` §2.2, §4.8, §8, Q-10-6, Q-10-11; `30_security_privacy_compliance.md` §4.2, §4.7, §4.11, C-8, C-9, C-17, C-18; `35_integration_resolutions.md` R-080 to R-084; D-12

## Context

The blueprint asks for an SSO-only ops console with hardware keys. A solo founder has no IdP. MFA scope differed across documents, step-up windows were 10 or 15 minutes, and 10 trusted the presence of the Cloudflare Access header.

## Decision

1. **Ops host.** Cloudflare Access (Zero Trust Free, allowlisted staff and reviewer addresses) in front of `ops.` and previews, plus Supabase Auth with mandatory TOTP. The middleware verifies the `Cf-Access-Jwt-Assertion` signature against the team JWKS, audience, issuer and expiry, and binds the Access email to the staff user; any mismatch revokes the session.
2. **Hardware keys** become mandatory for staff when the second staff member joins; a Google Workspace IdP replaces Access one-time PINs at the first hire.
3. **MFA required** for all staff roles and for `lab_admin`, `lab_signer`, `lab_security_reviewer`, `lab_project_manager`, `lab_engineer`, `lab_researcher`, `lab_auditor`; for `lab_guest` only with `content:read`; for practitioners on Restricted-tier engagements and for Referees. `lab_finance` and other practitioners are nudged.
4. **Step-up:** one parameter `iam.step_up_max_age_seconds = 600`, checked by `iam.RequireRecentMfa`; module parameters may only be shorter.
5. **Session defaults** (D-12 owns values): OTP 900 s; practitioner 12 h sliding / 30 days absolute; lab default 12 h; ops 8 h absolute; passkeys v1.

## Consequences

**Positive**
- Two independent identity checks on `ops.` at $0; every content-reading role has MFA.

**Negative**
- One-time PINs are weaker than an IdP; accepted until the first hire.

## Alternatives considered

- **Google Workspace OAuth now.** Rejected: the only paid line it would add for one user.
- **Header-presence check.** Rejected: forgeable on any path that bypasses Access.
