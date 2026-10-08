# ADR-0015: Contracting entity is a UK limited company

- **Status:** Accepted (8 Oct 2026), founder decision.
- **Deciders:** Founder
- **Related:** `09_decision_register.md` D-02; `02_stack_and_services.md` §7 rows 13, 14, 16; ADR-0004 (payouts); `docs/working_agreement.md`

## Context

D-02 (contracting entity and jurisdiction) blocked live payouts, the Stripe account country, legal pages S-13 to S-16 and eligibility copy on M-12 and M-13.

## Decision

1. Pantheons AI contracts through **one limited liability company registered in the United Kingdom**. The founder's instruction was "LLC, UK"; the UK form is a private company limited by shares ("Ltd") registered at Companies House. If a limited liability partnership (LLP) was meant instead, this ADR is amended.
2. **One entity for all countries at MVP.** Practitioners contract with it as independent contractors under one practitioner agreement with country schedules (D-02's "one agreement with schedules" option). An employer of record (EOR) is a v1 option per country only if counsel requires one.
3. **Money:** the Stripe account country is the United Kingdom (GBP settlement); practitioner payouts use Stripe Connect from the UK platform (ADR-0004), with Wise as the gap rail.
4. **Law and data:** English law governs the agreements; the UK GDPR and the Data Protection Act 2018 apply in addition to the EU GDPR for EU residents. Our data stays in eu-west-1 (Supabase) and Cloudflare, as `30` already assumes.

## Consequences

- Stripe live, the bank account and legal pages are unblocked once the company number and registered office exist.
- UK-specific items move to the launch checklist: ICO registration (data protection fee), VAT registration when the threshold applies, and IR35 assessment of the contractor model.
- Counsel still reviews the practitioner agreement and the country schedules (D-11, D-16).

## Alternatives considered

- **US LLC (Delaware or Wyoming):** easier Stripe Atlas onboarding, but the founder chose the UK.
- **Per-country entities:** too costly for a solo founder at MVP.
