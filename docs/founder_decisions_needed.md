# Founder decisions and inputs needed

*Updated 9 October 2026. Everything here blocks a live feature or claim, not the build: the system ships with these switched off, pending or labelled "will be published" until each is answered.*

## 1. Credentials

| Needed | For | Where to find it |
|---|---|---|
| Stripe secret key, webhook signing secret (UK account under the Ltd) | Payouts, lab invoicing | Stripe Dashboard → Developers → API keys / Webhooks |
| Wise API token (when the first practitioner is outside Stripe's payout countries) | Gap payout rail | Wise Business → Settings → API tokens |
| Sentry DSN, or a token with `project:write` | Error monitoring | Sentry → Project → Settings → Client Keys |
| LiveKit API secret | Screening and counselling video (v1) | LiveKit Cloud → Settings → Keys |
| Documenso API key (or accept the in-app typed signature for lab SOWs) | Lab contract signing | Documenso → Settings → API tokens |
| Anthropic API key, or confirm Cloudflare Workers AI replaces it | CV parsing, AI assist | — |

## 2. Infrastructure plan (`docs/architecture/36_infrastructure_setup_plan.md`)

Reply "approve the infra plan" with these answers:

1. Production Supabase project and region (recommended: a second free project in eu-west-1).
2. R2 backup bucket location hint (recommended: Western Europe; cannot be changed later).
3. When to switch `pantheonsai.com` away from the current Fly.io site.
4. Zoho mailboxes for `privacy@`, `security@` and your own addresses: yes or no.
5. Sharing the Cloudflare account with `nostrel`: acceptable or move to a new account.
6. Rotate the exposed staging Supabase legacy JWT secret (recommended: yes).
7. Staff emails allowed through Cloudflare Access to staging and the ops console.
8. Workers Paid ($5/month) before outside traffic (recommended: yes).

## 3. Company details (ADR-0015)

- Registered name, company number, registered office of the UK Ltd.
- Confirm Ltd (private company limited by shares), not an LLP.

## 4. Policy values the docs leave open

The database holds these as named parameters with no value; the pages say "will be published" until they are set, and each needs two people to approve.

| Commitment | Missing values |
|---|---|
| C2 Notice before an ending | Minimum notice days for short engagements; minimum notice for changes |
| C3 Rule Lock | Grace days for criterion changes and scope changes |
| C4 Reasons and review | Maximum appeal extension; appeal decision on-time target |
| C5 Paid in full and on time | Fraud standard of proof and who may sign a fraud finding; hold review and release deadlines; dispute deadlines; late-pay compensation amounts; notice before a payout-rail change |
| C7 Work-First Intake | Maximum forecast age; share of places offered from pipeline forecasts |
| C10 Challenges | Challenge decision deadline |
| C14 Protected work | Weekly caps; counselling sessions offered |
| C15 Privacy | Identity-vendor retention days |
| C16 Security | Security-document review deadline |

Three keys have two competing names in the docs; the owner picks one: notice days minimum, maximum client pause, account-review response window.

Also from the marketing build: notice periods, review time limit, breach-notice window, retention periods and pay schedule to publish on the public pages.

## 5. People

- A second eligible human for every two-person control (pay-run approval, restrictions, fraud findings, commitment sign-off). Until then those commitments stay pre-live (R-087).
- Counsel review of every legal draft (S-13 to S-16) and of commitment wording (D-16).
- The first lab.
