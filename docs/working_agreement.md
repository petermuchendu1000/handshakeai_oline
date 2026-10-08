# Working agreement

*Set by the founder on 8 October 2026. Every session follows this. Where it conflicts with an older plan (`docs/architecture/90_roadmap.md`, `91_fast_track_plan.md`), this wins.*

## How we work

1. **Maximum concurrency.** Use as many agents as can run at once, for every stage: design, implementation, automated tests, review, approval and deployment. Use every tool available; if a needed tool is missing in a session, say so and propose starting a session that has it.
2. **Zero assumptions, zero guesswork.** Build from the architecture docs (`docs/architecture/`) and the blueprint (`design_research/blueprint/`). Where they do not answer a question, verify against the live service or the vendor's documentation, or ask the founder. Never invent values, statistics, copy claims or credentials.
3. **Target: the complete system, every feature, in one week** from 8 October 2026. No time or resources wasted.
4. **One item at a time where items depend on each other; many at once wherever they do not.**
5. **Every UI change comes with a screenshot** for the founder.
6. **Commit and push finished work continuously** on the session's feature branch; `main` is production.

## Business facts decided

| Decision | Answer | Register |
|---|---|---|
| Contracting entity and jurisdiction | Limited liability company in the United Kingdom (England and Wales private company limited by shares, "Ltd", is the UK form; the founder said "LLC, UK") | D-02, ADR-0015 |
| Product name and domain | Pantheons AI, `pantheonsai.com` | — |

## Services provided by the founder

Credentials are never stored in the repository. In a session they live only in a non-persisted, owner-only file in the session scratchpad and are loaded as environment variables; the long-term home is Doppler (`docs/architecture/02_stack_and_services.md`).

| Service | Purpose | Account owner email | Status on 8 Oct 2026 |
|---|---|---|---|
| Cloudflare (Workers, Workers AI, R2, DNS) | Hosting, AI inference, object storage, DNS for `pantheonsai.com` | mitasafi89@gmail.com | Verified: user token, Workers AI token, account token, global key, R2 S3 keys. Zone `pantheonsai.com` active on Cloudflare |
| Namecheap | Domain registrar | cosialm@gmail.com | API needs the caller's IP whitelisted; not needed day to day because DNS is on Cloudflare |
| Supabase | Postgres, Auth, Storage, Realtime (project `pantheonsai`, eu-west-1, Postgres 17) | petermuch@gmail.com | Verified through the Management API. The pooler hostname does not resolve from cloud sessions; SQL runs through the Management API |
| Resend | Email | — | Verified. Domain `pantheonsai.com`: DKIM and SPF verified, receiving MX failing |
| Sentry | Error monitoring (org `pantheonsai`, EU region) | — | Org token valid for releases and source maps (CI scope). A DSN is still needed |
| PostHog | Product analytics (EU Cloud, project 298862) | cosialm22@gmail.com | Verified. Autocapture and replay must be turned off (ADR-0008) |
| Better Stack | Uptime checks | cosialm22@gmail.com | Verified |
| Doppler | Secrets manager | — | Verified |
| Didit | Identity verification | cosialm22@gmail.com | Verified |
| Cal.com | Scheduling (lab scoping calls) | — | Verified |
| LiveKit Cloud | Live video (screening, counselling; v1) | — | Host reachable. The API secret is still needed |

## Still needed from the founder

- **Stripe** (UK account under the Ltd): secret key and webhook secret. No payouts can run without it.
- **Sentry DSN** for the browser and server SDKs.
- **LiveKit API secret** (v1 features only).
- **The Anthropic API key**, or confirmation that Cloudflare Workers AI replaces it for CV parsing and AI assist (ADR-0012).
- **Company registration details** once the Ltd is incorporated: company number and registered office, for legal pages and Stripe.
