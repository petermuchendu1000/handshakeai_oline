# Founder decisions and inputs needed

*Updated 10 October 2026. Everything here blocks a live feature or claim, not the build: the system ships with these switched off, pending or labelled "will be published" until each is answered.*

## 1. Credentials

| Needed | For | Where to find it |
|---|---|---|
| Stripe secret key, webhook signing secret (UK account under the Ltd) | Payouts, lab invoicing | Stripe Dashboard → Developers → API keys / Webhooks |
| Wise API token (when the first practitioner is outside Stripe's payout countries) | Gap payout rail | Wise Business → Settings → API tokens |

### 1a. Exact payout credentials (pay module, built 10 Oct)

The pay module runs today on a fake rail: nothing can leave a bank account. Each live
rail needs, stored in the secrets manager under `provider_accounts.secrets_ref` and
never in the repo, with `PAY_RAILS=live` set to switch off the fake rail:

| Rail | Fields |
|---|---|
| Stripe Connect | `api_key` — a **restricted** key with Transfers write, Connect accounts write, Balance read, Balance transactions read; `webhook_secret` (`whsec_…`) subscribed to `account.*`, `transfer.*`, `payout.*` |
| Stripe Global Payouts | `api_key`, `webhook_secret`, `financial_account` id; the account also needs Stripe-Version preview access for money-management |
| Wise Business | `api_token` (transfers scope), `profile_id`, `public_key_pem` (Wise's webhook RSA public key). Wise's strong-customer-authentication steps for balance statements and funding stay manual — runbook 33 |

### 1b. Reference data only you can supply

Nothing prices work or pays anyone until these exist, and none of it may be invented:

- **Contracting entity:** registered legal name and address of the UK Ltd, currency GBP (ADR-0015).
- **Provider accounts and the active rail** once the credentials above exist.
- **A published rate method version and rate cards** — the posted rates. The commands to
  draft, submit and publish these are built and need two people to approve.
| Sentry DSN, or a token with `project:write` | Error monitoring | Sentry → Project → Settings → Client Keys |
| LiveKit API secret | Screening and counselling video (v1) | LiveKit Cloud → Settings → Keys |
| Documenso API key (or accept the in-app typed signature for lab SOWs) | Lab contract signing | Documenso → Settings → API tokens |
| Anthropic API key, or confirm Cloudflare Workers AI replaces it | CV parsing, AI assist | — |
| **Cloudflare Turnstile site key and secret key** | **Every public form.** Without it the bot check fails closed and the waitlist, research-updates and lab-contact forms refuse every submission — verified: 0 rows stored | Cloudflare dashboard → Turnstile → Add site |

### 1c. Two secrets with no value anywhere yet (platform wiring, 11 Oct)

Both are **generated, not obtained**: 32 bytes of randomness each
(`openssl rand -base64 32`), stored in Doppler under the config each environment
deploys from (ADR-0031), never in the repository. Both bindings are wired and both fail
closed without a value, so nothing is half-configured — but one of them stops the
platform dead:

| Secret | What stops without it | How to supply it |
|---|---|---|
| **`JOB_TOKEN_SECRET`** | **Everything scheduled in Pantheons.** The jobs Worker's minute tick mints a job token with it; without a value every tick logs `dispatch.not_configured` and throws, so no pay run, no SLA clock sweep, no retention, no email delivery, no heartbeat. The binding is declared in `apps/jobs/wrangler.jsonc` for all three environments and in `tooling/ops/worker-secrets/jobs.txt`; the same value must be set for the web Worker, which verifies the token | Doppler → the environment's config → `JOB_TOKEN_SECRET` (the same value for web and jobs in one environment; a different value per environment) |
| `ANALYTICS_ID_PEPPER` | Erasing a deleted account's analytics rows. `distinct_sha256 = HMAC(ANALYTICS_ID_PEPPER, user_id)` is the only identifier analytics carries, so without the pepper `platform.on_account_deletion_completed` refuses with `PLATFORM.DEPENDENCY_UNAVAILABLE` and retries — the erasure is deferred, never silently skipped, and the ops dead-letter list shows it (30 §6.2 rotates this one yearly on purpose) | Doppler → `ANALYTICS_ID_PEPPER` (web Worker; already optional in `tooling/ops/worker-secrets/web.txt`) |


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
| C5 — exact consequences today | Without `C5.hold_review_sla_business_days` a pay hold **cannot be activated** at all; without `C5.late_credit_*` a late payment is recorded as an incident but no credit is issued; without the dispute deadline the "decide by" clock on a pay query is best-effort rather than published |
| C7 Work-First Intake | Maximum forecast age; share of places offered from pipeline forecasts |
| C10 Challenges | Challenge decision deadline |
| C14 Protected work | Weekly caps; counselling sessions offered |
| C15 Privacy | Identity-vendor retention days |
| C16 Security | Security-document review deadline |

Three keys have two competing names in the docs; the owner picks one: notice days minimum, maximum client pause, account-review response window.

Also from the marketing build: notice periods, review time limit, breach-notice window, retention periods and pay schedule to publish on the public pages.

## 4b. Commitment parameters awaiting two-person approval — these block live features now

All 39 rows in `ops.commitment_parameters` are `status = 'proposed'`, and the reader returns only `approved` rows. Approving one is a two-person Ops decision (`COMMIT/parameter`). Until then:

| Parameter | Proposed | What stays broken |
|---|---|---|
| `C6.freeze_settle_business_days` | 10 | **No Open Ledger quarter can be opened at all** |
| `C6.freeze_due_business_days` | 20 | Same |
| `C6.public_min_n` | 30 | **Every public Open Ledger figure is suppressed** |
| `C6.public_min_projects` | 3 | Same |
| `C5.hold_review_sla_business_days` | — | A pay hold cannot be activated |

**Three things block approval itself, found by running the control for the first time:**

1. **Every commitment ships with no owner** (`owner_staff_id = NULL`), and the approval guard fails closed on a null owner — so **no parameter is approvable by anyone** until each commitment has a named owner. That is a people decision, not a code one: C1–C22 each need an accountable human.
2. **All 39 parameters carry `effective_from = 2026-10-24`**, so even approved as shipped they resolve to nothing before that date. Either the date moves or the first approvals must set their own.
3. **The Open Ledger's owner must hold the `research` sign-off function specifically.** Each commitment
   carries an accountable function (`ops`, `legal`, `finance`, `research` or `exec`), and the approval guard
   wants the owner or another function's sign-off holder. Counting the 39 parameters by function:
   `ops` 15, `finance` 15, `legal` 4, **`research` 5 — all five of them C6's**. C6 is the only commitment
   with parameters in that function (C22 is also `research` but has no parameters), so a `research` owner
   unlocks exactly one thing, the Open Ledger, and nothing else waits on it. The other 34 parameters need
   only the `ops`, `legal` and `finance` owners. The second approver must come from a different function, so
   they can be any of the other three.

   This is why the seeded demonstration world cannot model C6 at all: it seeds no `research` persona, so
   01b skips C6 and the Open Ledger stays unpublishable even in a world built to show the system working.

This is the second human for two-person controls (§5) becoming a hard blocker rather than a future one: the Open Ledger is one of the three things we point at as proof the company is honest, and it cannot publish anything until these are approved.

## 4g. Two gates that stop an engagement existing at all (measured by running the seeded journey)

Both were found by driving the whole journey of 90 §7 through the real commands from a reset database. Neither is
a code defect; each is a decision with no answer yet, and each one is total — not a degraded page, but no
engagement, so no listing, no application, no placement, no brief and no pay line.

1. **`C2.min_notice_days.short` — the notice period for a short engagement.** §4 already lists it as missing.
   What was not known is the size of the hole: `labs.DefineEngagement` read both halves of C2's minimum
   (`.long` and `.short`) before looking at the engagement's length, so the unset one refused **every**
   engagement, long or short, with `PLATFORM.PARAMETER_MISSING`. The command now reads only the half the
   engagement's own length selects (`C2.long_engagement_threshold_days`, approved at 28 days), so an engagement
   **longer than 28 days works today** and one of 28 days or less still fails closed — correctly, because we
   have not said what notice it carries. Until the value is set we can offer no short engagement at all.
   The documents state no number: 13 §10.3 and 14 Q-10 give 7 days for "over 4 weeks" and nothing for under.

   **Re-measured 16 October 2026: the same defect was still in `labs.SendSow`, one command earlier in the
   journey, and it was larger.** `SendSow` read both halves before looking at the SOW's planned length, so the
   unset one refused **every** statement of work of every length. The project phase machine moves
   `scoping → contracting` only inside `SendSow` and `contracting → panel_forming` only when the SOW is fully
   executed (13 §3.4), and `labs.OpenEngagement` requires a phase of `panel_forming` or later **and** a signed
   SOW (13 §4.8 item 2) — so no project could ever reach a phase in which an engagement may be opened, and the
   whole contracting path was closed. `SendSow` now reads only the half the planned length selects, and reads
   `.long` when the SOW states no planned dates (D-39 sets `.long` for engagements over four weeks and says
   nothing about shorter ones, so an unknown length is read as the longer case). A SOW planned at 28 days or
   less still fails closed on `.short`. **The decision, in one line: what is the minimum notice a practitioner
   gets on an engagement of 28 days or less, in calendar days?**

2. **No jurisdiction is eligible until a legal approver lists one.** `vetting.jurisdiction_eligibility` is
   empty on a fresh database, and an unlisted country resolves to `not_yet` (correctly — nothing has been
   published about it), so `labs.DefineEngagement` refuses `LABS.COUNTRY_NOT_ELIGIBLE` for every country.
   No migration seeds a country and none should (90 §M4: M-13 answers "from `vetting.jurisdiction_eligibility`
   and the rail table, never hard-coded countries"). The first real row needs the **C20 worker-classification
   opinion for that jurisdiction** plus a payout rail that reaches it, and it is set by a `legal_approver`
   through `vetting.SetJurisdictionEligibility` with a Decision Record. The obvious first jurisdiction is the
   United Kingdom, where the entity is incorporated (D-02, ADR-0015) — but it is your decision and counsel's,
   not the build's.
   The local seeded world lists the United Kingdom through that same command as a **synthetic** staff persona,
   purely so the demonstration journey can run; that is not a sign-off and nothing in production reads it.

## 4h. Six engagement terms an offer must state and nothing records (measured 16 October 2026)

`staffing.ComposeOffer` builds `OfferTerms` v1 (14 §4.7) from `labs.GetEngagementTerms`. Twelve of its fields have
no source; six of those are module contract gaps (17, 12, 23, 24 owe a query — named in
`modules/staffing/src/infra/external.ts` `OWED_BY`, which the refusal now reports), and the six below are
decisions nobody has made. Each is a term the offer prints, so an offer cannot be composed until they are
answered — no offer, no placement, no work. None may be guessed: a default either over-promises to the
practitioner or quietly drops a bar the lab stated (C20).

| Decision, in one line | Where it would live | Consequence of the gap |
|---|---|---|
| Which documents does a practitioner sign to accept an engagement, and do `engagement_terms`, `confidentiality` and `ip_assignment` become published legal documents like the practitioner agreement? | 23 `content.legal_documents` (`LEGAL_DOCUMENT_KEYS` today holds `practitioner_agreement` and `client_terms` only); 14 §4.7 `documents` | `OfferTerms.documents` requires at least one document with a version, a hash, a plain summary and a page count. C19 forbids inventing one, so no offer is composable. |
| Is a practitioner's identity verified for every engagement, or only when the engagement says so? | an engagement setting in 13, or a platform rule in 11 | The placement onboarding step of 14 §4.8 exists; nothing says whether this engagement needs it. |
| Is a paid calibration round required before production on every engagement, or only for the levels whose criteria require one? | 13 (per engagement) or 19 `record.level_criteria_versions.requires_calibration` (per level, which is what exists) | Same: the onboarding step exists, the trigger does not. |
| Do lab-required background checks exist as an engagement setting at MVP, and who pays for the time? | 13 (per engagement), with the pay subject `background_check` that 17 already prices | 14 §4.7 starts "client-required checks if any" on acceptance and has no way to know whether there are any. |
| Does an engagement declare a **task family**, and may a practitioner hold a live placement on the same task family for a different lab in the same sector? | 13 `labs.engagements` (two columns); gate G13 of 14 §4.5.3 already reads them | G13 is written and cannot run. The blueprint L-07 calls neutrality the default; "default" is not a value. |
| May an engagement be offered to practitioners on the **parent** field's panel, or only its own? | 13 (per engagement) or a 14 matching-policy parameter | The pool rule of 14 §4.5 asks the question and no table answers it. |

## 4i. Work-First Intake: what the forecast cannot say yet (measured 16 October 2026)

No panel could open intake at all until today: `SetPanelIntake` to `open` needs a current demand forecast
(14 §3.1), the forecast job failed closed on four parameters it did not need on the live branch, and it threw
away the signed-SOW hours 13 publishes. Both are fixed and the forecast now computes. What is left is the part
that needs a decision rather than a fix.

**1. How many practitioners does an hour of work need? (`h_med`)** 14 §4.2 scales the recommendation by
`h_med`, "median worked weekly hours per active member, trailing 8 weeks (fallback α × median declared)".
A panel with no worked history and no declared member hours — every panel on the day it is created — has
neither, so `h_med` is undefined and `N(w) = (D(w) − C(w)) ÷ h_med` cannot be computed. The code used to
substitute one second, which made the recommendation the demand gap expressed in seconds: measured, 20 hours a
week of signed demand on a new panel recommended **72,000 places**, and A-05 would have shown supply ops that
number as the recommendation. It now recommends **0** and records `h_med` as unknown, so the first intake on any
new panel goes through the second approver 14 §3.1 already requires above the recommendation. That is safe, and
it is also a permanent two-person step on every new panel.

- **The decision, in one line: for a panel with no worked history, what weekly hours per practitioner should the
  forecast assume — or is a zero recommendation plus a second approver the behaviour you want?**
- There is a fix that needs no decision at all, and it belongs to module 13: `labs.ListDemandSchedule` computes
  each week's seconds as `places_count × hours_per_week_min × 3600`
  (`modules/labs/src/domain/demand.ts`) and then publishes only the product. If its `demandWeek` also carried
  `hours_per_week_min` (or the places count), 14 could convert a gap into places from the hours the lab actually
  signed for — the exact right answer, from a fact 13 already holds. **Owed by 13**, not by the founder.

**2. Two C7 commitment parameters with no value.** Both are correctly unseeded (migration `20261009000600`
lists them) and both are now read only on the branch that needs them, so neither blocks a forecast today.

| Decision, in one line | Where it bites |
|---|---|
| How old may a demand forecast be before intake closes to waitlist only? (`C7.forecast_max_age_days`, in days) | 14 §3.3 `current → stale`. Until it is set, a forecast run that cannot reach 13 fails loudly rather than deciding on its own when an open panel has gone stale. |
| What fraction of unweighted pipeline hours may support places when no SOW is signed? (`C7.pipeline_only_places_fraction`, in bps) | 14 §4.2 P(w), §9. It cannot bite until **D-38** sets the pipeline probability weights, because 13 publishes `pipelineWeighting = 'weights_not_decided'` until then and 14 forecasts on signed hours only. Answer it with D-38. |

**3. Two operational parameters module 14 still owes a value** (`staffing.availability_factor_floor_bps` and
`staffing.availability_factor_min_n`, reported to 14 by migration `20261010400300`). Both act only on a
*measured* availability factor α, and nothing measures one yet: `ComputeDemandForecasts` passes
`actualOverDeclaredBps: null` for every member because no source computes actual ÷ declared weekly hours
(15 actuals ÷ 11 declared, 14 §4.2 α). So α is always the default, which is now seeded at 10000 bps — declared
hours at face value, the top of 14 §4.2's own clamp and the conservative end for C7. These are config
parameters, not commitments: `platform.SetConfigParameter` changes either with an audit row and no sign-off.
**Owed by 14** (wire the α measurement, then set the floor and the cohort size), not by the founder.

**4. Module 14's offer, placement, ending, referral and matching Decision Records are still refused.**
`35` R-112 makes each module seed its own actions in `standing.decision_action_types`; 14 had seeded none, so
every consequential staffing command raised `STANDING.UNKNOWN_ACTION`. The supply half (INTAKE, PANEL) is now
seeded. The rest — `PLACEMENT/start`, `PLACEMENT/rate_raise`, `PLACEMENT/extend`, `MATCH-POLICY/publish`,
`REFERRAL/qualify`, `REFERRAL/disqualify`, `SIGN/engagement_document` and the `ENG-END/*` additions
(`amend`, `approve_batch`, `hours_reduced`, `practitioner_agreement`, `withdraw`, plus the per-reason notice
actions) — were deliberately left out because each needs a C2 or C4 judgement that decides whether a
practitioner gets an appeal route and what evidence a staff member must attach.

- **The decision, in one line: does an ending notice, and in particular a quality-based ending, create an
  appealable adverse decision with an evidence minimum (C4), or is the notice itself the whole C2 remedy?**
  C4 in the playbook routes quality-based endings through an account review, which argues for adverse and C4
  with evidence; 14 §4.9 treats the notice as the C2 path. Until this is settled no offer can be composed, no
  placement started and no ending notice issued, each failing `STANDING.UNKNOWN_ACTION`.

## 4a. Decisions that block a public page

| Decision | Register | Why it is blocking |
|---|---|---|
| **Environments: build the sandbox runtime ourselves, or run on a partner's?** And which domains come first? | D-83 (open) | Both change what the service is. M-36 `/labs/environments` is built and live, and names **no date**, because naming one would invent two commitments rather than one. The page takes a date the moment there is one. |

## 4f. Engagement requirements v2: what happens to existing rows? (ADR-0034)

An engagement's credential and language requirements are currently stored as the lab's own free text, which **cannot be gated on at all** — not loosely, not approximately. Matching therefore refuses rather than matching people against a bar we have stopped checking. That refusal is correct but blocks any engagement stating a credential or language bar, which is most real ones.

v2 fixes the schema. The question is the existing rows, and it cannot be answered by machine — free text does not map to taxonomy ids:

- **Option A (recommended in the ADR):** a human pass per live engagement, now while there are few. v1 then stops existing.
- **Option B:** v1 rows stay, explicitly advisory and ungateable.

Two sub-questions if B: may matching use the three gateable members while naming the ungated ones, or refuse outright as now? And who does the pass — a dropped requirement needs the **lab's** agreement, not ours.

## 4e. May more than one rate method be active at once? (silent mispricing risk)

`pay.get_rate_card` takes the in-force version of **every** active method, and nothing limits `pay.rate_methods` to one active row — the unique index is on `key` alone. Two active methods with cards on the same dimensions both match, and the precedence chain ends in `(rate_unit, id)`, so **which rate applies depends on uuid ordering**. The publish lint cannot catch it: it only sees the version being submitted, not other active methods.

Nothing is mispriced today (one method is active), and no pricing semantics were changed pending your answer.

- **"At most one active method"** → a partial unique index. Simple, and probably what is intended.
- **"Several may be active"** → the lint must be extended across all active methods, and the precedence needs a defined tiebreak that is not uuid order.

This was found because a test fixture and a reference seed planted cards on identical dimensions and the test silently priced against the wrong one.

## 4d. Must every offerable engagement carry a place cap?

A lab may publish a listing **without** a number of places — "Limited intake" is a supported shape (D-70), and the public listing page is built for it. But an offer needs a cap to know how many to send.

- **If yes:** the guard belongs at `OpenEngagement`, and a lab could no longer open an engagement without stating a cap.
- **If no:** the offer path correctly refuses on an engagement with no stated cap, and that refusal will surface on the first real engagement that has none.

Nothing is broken either way; the system currently fails closed, which is the safe default. Found while fixing a related privacy leak (below).

## 4c. One pricing question (ADR-0036)

Does a published **rate-card change apply to an engagement already scoped against the previous card**?

- If **no** (C3 Rule Lock reading): the current behaviour is correct and permanent — an offer's floor comes from the engagement's own card-backed rate.
- If **yes**: module 14 must re-ask module 17 at offer time, which also needs module 13 to publish the engagement's field.

Either answer is implementable; the code works today. Found because the old path refused **every** offer with "rate below rate card" while pay had never been asked.

## 4g. The referral bonus has never been priced, so none has ever been paid (D-56)

`pay.on_referral_qualified` was reading an `amount` off `staffing.referral.qualified`. That event does not
carry one and never did: module 14 publishes `bonus_terms_version_ref` — the S-20 terms version — deliberately
rather than a figure, because the amount belongs to the published terms and not to an event payload.

So the handler has always read `undefined`. **No referral bonus has ever accrued, and nothing recorded that one
was skipped.** The read now uses the declared key, and `AccrueReferralBonus` fails closed rather than inventing
a figure, which is correct under principle 5 — but it stays failing closed until two things exist:

- **D-56 answered** — the referral bonus amount and the conditions under which it qualifies.
- the amount readable from the published S-20 terms, which needs module 23's legal-document query wired to the
  terms version the event names.

Until then anyone who referred a practitioner who qualified has earned nothing and has not been told. That is
the part worth deciding quickly even if the figure takes longer: a referral page that offers a bonus the system
cannot pay is the kind of claim the positioning playbook forbids, so either D-56 gets an answer or the offer
comes off the page.

## 5. People

- A second eligible human for every two-person control (pay-run approval, restrictions, fraud findings, commitment sign-off). Until then those commitments stay pre-live (R-087).
- Counsel review of every legal draft (S-13 to S-16) and of commitment wording (D-16).
- The first lab.
