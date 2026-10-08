# ADR-0005: Identity verification with Didit behind a vendor-neutral port

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off **and** the D-43 vendor review (DPA, biometric retention, no-training) passes.
- **Amended by:** ADR-0025 (8 Oct 2026): no identity-document images or raw sensitive webhook payloads are stored; manual review uses vendor flows or an unrecorded video check (`35_integration_resolutions.md` R-091, R-092).
- **Deciders:** Founder; Ops (procurement) and Legal for D-08, D-43, D-51
- **Related:** E-06 (identity verification), E-05 checklist, A-21 (T&S cases); C1 (paid or < 2 min steps, D-01), C15 (data use and retention); `02_stack_and_services.md` §1 row 21, §2 trap 7, §10.5

## Context

Every practitioner must be a verified person: labs require it, and it prevents impersonation and account sharing (E-06, A-21). The E-06 spec wants:

- an embedded flow skinned to our tokens;
- QR hand-off to a phone;
- a time estimate;
- the biometric retention period stated up front.

We need document capture + liveness + face match, at zero fixed cost, with per-check cost known before launch (`01` §3.6).

Checked on 8 Oct 2026:

| Vendor | Free | After free | Minimum | Notes |
|---|---|---|---|---|
| **Didit** | **500 full KYC per month, permanently** (ID + liveness + face match + device and IP) | $0.33 per full KYC; à la carte ID $0.15, liveness $0.10, face match $0.05; AML from $0.07 | None, no contracts | Workflow builder; public prices |
| Persona | Startup programme: 500/month for up to 12 months, then deactivated unless on a paid plan | $1 per verification **[3P]** | Essential from $250/month, 12-month term **[3P]** | Used by Mercor and Handshake (E-06 references); mature |
| Stripe Identity | First 50 | $1.50 | None | Same vendor as payouts |
| Veriff | 15-day trial | $0.80 | $49/month | |
| Sumsub | 14-day trial, 50 checks | $1.35 | $149/month | |

## Decision

1. **Didit** is the identity-verification provider for E-06, starting in sandbox and going live after the D-43 review. The review confirms:
   - a DPA;
   - its subprocessors;
   - biometric retention configurable to our D-08 period;
   - no use of our users' images to train models (C15).
2. **Port and adapter.**
   - Modules call `IdentityVerification` (`startSession`, `getResult`, `handleWebhook`, `deleteSubjectData`) and never the Didit SDK directly.
   - Results are stored as our own normalised record: status, document country and type, checks passed, vendor reference and timestamps. No document images are stored on our side.
   - Raw webhook payloads are appended to the webhook log (ADR-0003).
3. **Flow.**
   - E-06 opens a Didit session with QR hand-off.
   - We show the time estimate and the retention statement taken from configuration (the same source as the privacy notice, S-14).
   - A failed check opens a manual-review path (A-21) and never auto-rejects silently (C8).
   - Verification happens once per practitioner unless D-51 decides per-client re-verification.
4. **Budget and trigger.** The first 500 checks a month are free. Above that, $0.33 per check is charged pay-as-you-go and metered, with an alert at 350 checks/month. At the `02` §6 assumptions this is $0 up to roughly 1,000 practitioners and about $230/month at 10,000.
5. **Fallback.** If Didit fails the D-43 review or the spike (QR hand-off, theming, pass rates in target countries), switch the adapter to **Persona** through its startup programme, accepting the 12-month horizon. Stripe Identity ($1.50) is the no-commitment fallback.

## Consequences

**Positive**
- $0 at launch and through the first ~1,000 practitioners, with no minimums or annual contract.
- The port makes a vendor switch an adapter change, not a product change.
- Practitioners see the retention period and vendor before they start, which supports C15 and the M-06 "tools you'll touch" row.

**Negative**
- Didit is a younger vendor than Persona. Pass rates and document coverage in our target countries are unproven until the spike measures them.
- Pricing could change. Mitigated by the port and the pre-chosen fallback.
- Identity verification takes about 3 minutes, against C1's 2-minute unpaid threshold (D-01). That is a policy decision, not a vendor one.

## Alternatives considered

- **Persona.** Runner-up. The free access is time-limited, and the paid entry point ($250/month on 12 months **[3P]**) breaks the zero-fixed-cost rule.
- **Stripe Identity.** Simple and on the same vendor as payouts. Rejected on cost: $1.50 per check from the 51st.
- **Veriff / Sumsub.** Rejected: monthly minimums of $49 and $149.
- **Manual ID review by staff.** Rejected: no liveness, slow, and it creates a pile of sensitive images on our side.
