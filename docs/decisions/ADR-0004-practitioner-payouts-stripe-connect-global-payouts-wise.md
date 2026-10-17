# ADR-0004: Practitioner payouts through Stripe Connect, Stripe Global Payouts and Wise; tax forms in-app

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off **and** Legal/Finance close D-02 (entity and jurisdiction) and D-29 (rails, tax-form timing).
- **Deciders:** Founder; Finance and Legal for D-02, D-25, D-28, D-29
- **Related:** E-33, E-34, A-16–A-20, M-10, M-13; C5 (paid in full, on time), C20 (classification); `01_system_overview.md` §3.3 ("payout and tax identifiers held by the provider as tokens"), K5; `02_stack_and_services.md` §1 rows 22–24, §2 trap 6, §6.3, §10.6

## Context

Practitioners are independent contractors in many countries, including Africa, South and Southeast Asia and Latin America. We need:

- country-appropriate payout rails;
- payee onboarding handled by a regulated provider, so we never store raw bank numbers;
- tax forms: W-9 and 1099-NEC for US persons, W-8BEN for others;
- no fixed monthly cost before revenue;
- per-payout fees we can publish on M-10.

Checked on 8 Oct 2026:

| Option | Coverage | Fixed cost | Variable cost | Tax forms |
|---|---|---|---|---|
| **Stripe Connect (Express)** | Self-serve cross-border payouts only among US, UK, EEA, Canada, Switzerland | None | $2 per monthly active account + 0.25% + $0.25 per payout; cross-border from 0.25% | 1099 e-file $2.99 IRS + $1.49 state; mailed $2.99 |
| **Stripe Global Payouts** | ~90 destination countries for US and UK senders. Includes India, Indonesia, Kenya, Philippines, South Africa, Mexico, Morocco, Turkey, Thailand. **Not** listed: Nigeria, Pakistan, Bangladesh, Brazil, Vietnam, Ghana | None | $1.50 per payout (US sender) + 0.25–1.25% cross-border + 1% FX (0.5% among USD/EUR/GBP) | None |
| **Wise Business** | Broad currency list | $31 one-time | From 0.23% per currency + fixed fee per payment | None |
| Trolley | 210+ countries and regions | Pay $49/month + Tax $150/month **[3P]** | 2% FX margin **[3P]** | W-9/W-8, 1099, 1042-S, DAC7 |
| Deel / Remote | Global, with contracts and invoices | $49 / $29 per contractor per month | FX | Included |
| Payoneer | Global | Fee page unreachable on 8 Oct 2026 | – | – |

## Decision

1. **Rail table as data (K5).** `pay.pay_rails(country, rail, currency, fee_formula, speed, status)` drives E-33, M-13 and M-10. No country logic in code. (Table renamed from `pay.rails` to match `17_pay_payouts.md`, because table names are unique across schemas (`00` §6); per `35_integration_resolutions.md` R-002.)
2. **Stripe Connect (Express accounts, platform-controlled pricing)** for practitioners resident in the **US, UK, EEA, Canada and Switzerland**.
   - Stripe hosts onboarding (identity, bank account, W-9/TIN for US persons).
   - We store only Stripe account IDs.
   - US practitioners get 1099-NEC through Stripe's tax reporting.
3. **Stripe Global Payouts** for practitioners in other countries on Stripe's destination list. Stripe collects the recipient's bank details; we store the recipient ID only. Requires a US or UK Stripe account (D-02).
4. **Wise Business batch payouts** as the **gap rail** for countries neither Stripe product covers. Opened only when the first practitioner in such a country is engaged. We store the Wise recipient ID only.
5. **W-8BEN in-app (E-33).**
   - Non-US practitioners complete an embedded W-8BEN rendered in our tokens and signed with the in-house typed signature (proposed ADR-0006).
   - Stored as an immutable PDF in Supabase Storage, with its SHA-256 in the pay ledger and validity tracked (expiry notices at 60 and 14 days, E-33).
   - Treaty claims, withholding and any 1042-S obligation are for Legal/Finance to confirm (D-29) before the first non-US payout.
6. **Pay-run mechanics.**
   - The `PayRunWorkflow` (ADR-0003) computes pay lines from the ledger, groups them by rail, sends via the rail adapters, and records each provider payout ID.
   - Rail webhooks reconcile status.
   - Late or failed payouts feed C5 late-pay compensation (D-28).
   - Our float is funded from the business bank account before the run.
   - Default cadence bi-weekly (recommendation to D-25), because weekly doubles fixed per-payout fees.
7. **Contractor-of-Record providers (Deel/Remote)** only where Legal decides a jurisdiction needs one for classification (C20, D-02). Never as the default.
8. **Port.** Modules use a `PayoutRail` interface (`onboard`, `status`, `send`, `reconcile`) with adapters `stripe-connect`, `stripe-global-payouts` and `wise`. Adding Trolley or Payoneer later is a new adapter.

## Consequences

**Positive**
- $0 fixed cost. Fees are incurred only when money moves, and are known in advance, so they can be published on M-10.
- No raw bank numbers or TINs in our database (`01` §3.3). Providers carry the KYC burden for payees.
- 1099s are automated for US persons.

**Negative**
- Three rails to integrate and reconcile, not one.
- Global Payouts fees (about 2–2.25% of a $1,200 month in India or the Philippines) are much higher than domestic Connect (0.46%). A margin item Finance must price in.
- Stripe's country lists change. Countries move between rails; the rail table and a 30-day notice flow (E-33 "rail changed by us") absorb that.
- Requires a US or UK Stripe account. D-02 is now a blocker for live payouts. Test mode works without it.
- W-8BEN handling is ours. If volume or treaty complexity grows, Trolley Tax becomes the trigger (`02` §1 row 23).

## Alternatives considered

- **Trolley for everything.** Strong tax-form coverage. Rejected for now because of about $199/month fixed **[3P]** before revenue. Runner-up once forms exceed ~200/year.
- **Deel or Remote for everyone.** Rejected: $29–49 per contractor per month is ruinous at panel scale. Reserved for CoR cases.
- **Payoneer.** Not evaluated (fees page unreachable). Revisit as a gap rail if Wise lacks a corridor.
- **PayPal.** Not evaluated in this pass. Alignerr's provider churn (Deel → Stripe → PayPal) is a cautionary pattern (E-33 spec).
