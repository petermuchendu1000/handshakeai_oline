# [Company] Product Design Blueprint, Part 9: Decision register

*Head of Product Design · 8 October 2026 · Internal working document*

**What this is.** This register gathers every open question and pending decision from Parts 1–8 into one place, with duplicates merged:
- the per-page "Open questions" blocks in `02`–`08`;
- the "Decisions that need an owner" list in `03`;
- the consolidated Q-list in `04` §8;
- the cross-page lists in `05`, `06` Appendix B and `08`;
- the brand checks in `01`.

When the same question came up on several pages, it appears once here and lists every page it affects. Page IDs follow the sitemap in `01` §2. Commitment IDs (C1–C22) follow the playbook's Commitment Register.

**Columns.**
- **Owner** is the function that must decide: Legal, Ops, Finance, Research, Design or Exec. Co-deciders are shown in brackets.
  - Security and compliance questions sit with Legal.
  - Procurement and Trust & Safety questions sit with Ops.
  - Commercial and Sales questions sit with Exec.
  - Product UX questions sit with Design.
- **Recommendation** is quoted or condensed from the specs. "—" means the specs give options but no recommendation.
- **Blocks MVP?** is "Yes" when an MVP page cannot have final copy or behaviour until the decision is made, and the specs either give no safe default or say explicitly that sign-off is needed first. "No" means one of three things: the affected pages are v1 or v2; the specs give a default that can ship; or the answer only tunes a value.

**How to use it.**
- Designers search for a page ID and draw the recommended option, labelled with the D-number.
- Decision owners work through the blocking rows first.
- When a decision is made, record the outcome and date in the row, and update the affected specs.
- A decision that makes a commitment true is also recorded in A-27 (Commitment Register status).

**Summary**

| Owner | Blocking | Non-blocking | Total |
|---|---|---|---|
| Legal | 16 | 8 | 24 |
| Finance | 11 | 3 | 14 |
| Ops | 8 | 13 | 21 |
| Research | 3 | 3 | 6 |
| Design | 1 | 5 | 6 |
| Exec | 4 | 8 | 12 |
| **Total** | **43** | **40** | **83** |

**Conflicts between parts.** Resolve these first, because the specs disagree with each other:
1. **Proctored briefs (D-72).** `02` M-05 proposes allowing them on the public board, flagged and filterable. `05` cross-page question 3 says the default answer should be no proctored engagements at MVP.
2. **Wind-down "expected hours" basis (D-27).** `04` E-40 recommends the higher of stated hours and the trailing 4-week average. `07` A-10 still lists "contracted vs trailing average" as open, and `03` E-17 asks what to use before hours stabilise.
3. **Individual time visible to labs (D-07).** `02` M-11 notes that `01` L-12 implies per-practitioner time in performance tables. `06` L-12 has since removed the time columns and proposes an audit-export-only route. M-11 copy must match whichever is chosen.

---

## Legal

| # | Decision | Pages affected | Owner | Options | Recommendation | Blocks MVP? |
|---|---|---|---|---|---|---|
| D-01 | **C1 threshold for unpaid required steps.** `01` §1.4 says every required step is paid or takes under 2 minutes, but identity verification takes about 3. Also: is pay setup "required time"? | E-06, E-08, E-09, E-20, E-33, M-06 | Legal (+Finance) | (a) Pay identity time inside qualification time and keep the 2-minute threshold. (b) Publish a 5-minute threshold. Pay setup: paid or unpaid | — (row labels must match the choice) | **Yes** |
| D-02 | **Jurisdictions and contracting model at MVP (C20).** Contracting entity per country (EOR or contractor); one agreement per jurisdiction or one with schedules; proof of right to work or declaration only; wet or witness signatures; sub-national eligibility rules; professional-conduct notes per jurisdiction | E-08, E-18, E-30, M-03, M-12, M-13, S-15 | Legal | Per-country entity vs single entity; per-jurisdiction agreements vs schedules | — (M-13: sub-national rules could wait for v1) | **Yes** |
| D-03 | **What counts as an ending or a notice-triggering change (C2, C3).** Hours reductions; client scope cuts; client pauses (maximum length before wind-down starts); immediate stops such as a legal hold | E-25, E-40, A-07, A-08, A-10, S-26 | Legal (+Ops, Finance) | Rate-only changes vs any material change | A reduction above a published threshold needs notice. A scope cut is a partial ending, with notice and wind-down pay on the lost hours. Maximum pause is 10 business days, published in the agreement. An immediate stop pays wind-down in lieu of notice | **Yes** |
| D-04 | **Interim restrictions and investigation disclosure (C4).** Which restrictions are allowed before review; when a practitioner is told an investigation exists; whether restricted practitioners keep access to Pay, Standing, Help and Data | E-39, E-41, E-43, A-21, A-22 | Legal (+Ops T&S) | Tell at opening vs after a finding; list of permitted interim restrictions | Restricted practitioners always keep Pay and Standing access (limited-access shell, see D-66) | **Yes** |
| D-05 | **Fraud exception to C5.** Standard of proof for "proven fraud"; who signs it; the exception wording in "Paid in full" and Standing emails | A-19, A-22, E-27, E-43, M-07, S-28 | Legal | Balance of probabilities vs a higher standard | A fraud finding is a separate two-person decision, required before any deduction (A-22) | **Yes** |
| D-06 | **C9 monitoring disclosure.** How pauses are detected; whether paste-event logging is kept; whether "Add time" after a hold needs a note; what process telemetry authenticity checks may use; whether Work log entries are personal data under worker-monitoring rules | W-01, W-04, E-31, M-11, A-15, S-14 | Legal | Explicit pause only / explicit pause plus auto-pause after N idle minutes / tab visibility. Paste logging kept (listed in M-11) or dropped (authenticity by Referee review only) | Explicit pause plus auto-pause after N minutes with no input, disclosed in M-11. Decide on paste logging before M-11 is published | **Yes** |
| D-07 | **Individual time per brief visible to labs?** | M-11, L-12, L-19, E-31 | Legal (C20) | Never / per-pseudonym hours in an audit export only / in performance tables | No time columns in L-12. An auditor role gets per-pseudonym hours in an audit export only, logged in L-19, with Legal sign-off | **Yes** (M-11 copy must be true) |
| D-08 | **Retention schedule per data category (C15).** Biometrics (vendor), evidence on applicants who were not accepted, screening recordings, pay records (tax law) vs the deletion schedule, reference-letter verification after account deletion (GDPR erasure) | E-06, E-14, E-36, E-49, A-18, M-06, M-11, S-14 | Legal | Per-category periods | Letters still verify after deletion as "issued [date], valid at issue" | **Yes** (E-49 values pending) |
| D-09 | **May qualification answers become reference verdicts or gold items?** C15 says no training use. Does internal calibration count? | E-12, A-13 | Legal | Never / internal calibration only, disclosed | — (the intro copy must state the answer exactly) | **Yes** |
| D-10 | **How much Standing and ending-notice emails say.** C4 requires reasons "in writing"; shared inboxes need privacy. Also: should ending notices be linked from email at all? Review wording against the EU Platform Work Directive | S-05, S-24, S-26, S-28 | Legal | Full text by email / reason category only / "You have a notice" only | Reason category in the email, full reasons in the app, and a per-user setting to receive the full text by email | **Yes** |
| D-11 | **Agreement and terms drafting.** Arbitration and class waiver (in tension with the trust positioning and C12); governing law per region; wind-down pay must never be called "severance"; frame terms as "terms of each engagement", not job benefits; disclaimer wording for plain-language summaries | S-13, S-15, M-07, M-12 | Legal | Include or omit arbitration/class waiver | — | **Yes** |
| D-12 | **Authentication and security-tier policy.** MFA requirement; session length (12 h sliding vs 30 days with device trust); passwords, passkeys, SMS codes, Google sign-in for lab users; ops hardware keys; offline caching and lock-screen content for high-security engagements; whether action links can act without a session; magic-link lifetime (15 vs 60 min) | S-01–S-04, S-09, S-10, S-29, L-21 | Legal (Security) | One client-tier policy, owned by Security | No passwords: 6-digit code and passkeys. No SMS for auth. MFA required for high-security engagements and for all lab and ops roles, nudged elsewhere. Action links always go through auth and then a confirmation screen | **Yes** |
| D-13 | **When the account is created on E-01.** At submit, so the reused checklist renders at once, or only after the magic link is confirmed? | E-01, S-01, S-02 | Legal (Security) | At submit vs after confirmation | — | **Yes** |
| D-14 | **Security attestations at launch.** Which attestations exist on day one (SOC 2 status); audit firm and timeline; self-hosted or vendor trust portal; SOC 2 control mapping per staff permission | M-32, L-20, A-27, A-29 | Legal (Security) | Self-host vs trust-portal vendor | Copy must match A-27 status on day one, for example "SOC 2 Type II: in progress" | **Yes** |
| D-15 | **Sanction-region wording** on the region-not-supported page | S-11, M-13 | Legal | — | — | **Yes** |
| D-16 | **Commitment copy that needs counsel's wording.** The "Paid in full" exception on the Good Standing page; employment-indicator risk of level pay steps (C18/C20) where M-02 mentions levels | M-02, M-07 | Legal | — | Gated copy renders its pre-live variant until signed off | **Yes** |
| D-17 | **C20 classification review of pay structures and lab controls.** Level pay steps; Panel Lead as a staff or practitioner role in each jurisdiction; referral bonuses; lab-facing controls designed so labs direct work, not people | M-08, E-38, E-44, L-06, L-12, L-14, L-19, S-20 | Legal | — | Confirm before v1 (`06` Appendix B 1) | No |
| D-18 | **Practice Record rules.** Can a practitioner hide a verified credential from the public record but keep it for matching? Do lapsed licences show "was active until"? How is an early ending worded? What SOW clause lets clients approve Record descriptions? Is the public page indexable? PDF signatures cryptographic or hosted verification? Default visibility of levels and review summaries | E-03, E-07, E-35, E-36, M-09, L-03 | Legal (+Ops) | — | Neutral facts only ("ended by client, notice given"). Public page not indexed by default (opt-in). Hours hidden by default (owner opt-in) | No (the Record is v1; MVP is a basic list) |
| D-19 | **Lab access to practitioner-level data (C15, C20).** Calibration results; rationales whose verdict was overturned; item views in the audit log; churn by reason; profile-view notices to practitioners; raw W-08 report text; whether screening data is ever shown to clients | E-22, E-35, L-04, L-09, L-10, L-13, L-19, W-08 | Legal | Aggregate vs pseudonymous vs named | Aggregates by default. Suppress churn categories with n < 5. Show overturned rationales labelled "not accepted". Pseudonymous item detail only inside an incident, with Legal sign-off. Raw report text only with consent. Never show screening recordings. Show aggregated profile views in E-35 | No (defaults ship) |
| D-20 | **Background checks.** Who pays the provider fee (and is that disclosed)? Can a check be reused across clients? | E-10 | Legal (+Finance) | — | — | No (v1) |
| D-21 | **LinkedIn sign-in for practitioners** under C15 minimal-data review | S-01, E-02 | Legal | — | — | No |
| D-22 | **Cookieless marketing measurement**, so the consent banner can be dropped | S-17 | Legal | — | Aim for it | No |
| D-23 | **Cooling-off period before account deletion** | E-51 | Legal | 7 days (Mercor precedent) or other | — | No (placeholder value) |
| D-24 | **Claims language on regulated topics.** EU AI Act Art. 10 wording; litigation disclosure in the diligence pack; legal exposure of publishing known accessibility issues; investor consent and notification before a funding round closes | M-38, L-26, S-19, M-31 | Legal | — | We provide documentation that supports compliance; we never certify compliance. Publish known accessibility issues | No (v1) |

## Finance

| # | Decision | Pages affected | Owner | Options | Recommendation | Blocks MVP? |
|---|---|---|---|---|---|---|
| D-25 | **Pay schedule.** Cadence, cutoff day and time zone (Q-1.1). Calendar year or tax year for "Paid this year" (Q-1.3) | M-10, E-29, E-30, A-16, S-27 | Finance | Weekly vs bi-weekly | — (must be published before M-10 copy) | **Yes** |
| D-26 | **Pay for submitted briefs that are not accepted, and what "Pending" means** (C1 vs C5) | E-27, E-28, E-29, E-30, W-06 | Finance (+Legal) | Pay accepted work only vs pay all submitted time | Pay all submitted brief time except proven fraud, and say so. Pending has two sub-states, "Submitted (awaiting review)" and "Accepted (will be paid)". Only Accepted counts in the KPI | **Yes** |
| D-27 | **Basis of "expected hours" for wind-down pay**, including before hours stabilise | E-17, E-23, E-25, E-40, A-10, M-07 | Finance (+Legal, Ops) | Offer's stated hours / trailing 4-week average / the higher of the two / stated availability | The higher of the offer's stated hours and the trailing 4-week average (E-40) | **Yes** |
| D-28 | **Late-pay compensation (C5).** Formula and cap; whether rail-side delays count as late; whether it applies to holds that are later released | E-34, A-16, A-19, S-27, M-10 | Finance | Flat amount, % per day, or both | Rail delays count if the published date was missed. Apply the formula to released holds | **Yes** |
| D-29 | **Pay rails and pay-method rules.** Rails per country at MVP; backup methods; minimum pay threshold and carry-over; tax-form timing; a 48-hour hold after a pay-method change | E-33, E-50, A-16, A-17, M-10 | Finance | — | Tax form before the first pay date, never before work starts. 48-hour hold: yes, if stated in the Pay sheet. No threshold may delay pay owed at account closure | **Yes** |
| D-30 | **Pay-setting method (C17, C18).** Global parity or a location method; overrun cap; level pay steps as absolute amounts or percentages; medians by level as well as by field; Protected Assignments premium (fixed % or per engagement) | M-02, M-08, M-10, A-20, E-04, E-56 | Finance (+Legal) | Parity vs location table | The playbook recommends parity. A cost model is needed | **Yes** |
| D-31 | **Is C5 ("practitioner pay independent of client payment timing") financially safe at launch?** | L-22, M-07, M-10 | Finance | — | — (confirm before the line appears in UI) | **Yes** |
| D-32 | **Pay-share disclosure.** Per project as a value, a band, or Ledger-only; shown to practitioners; shown to delivery leads | L-03, L-18, E-23, E-30, A-06 | Finance (+Exec) | Value / band / Ledger range only | Practitioners see it from v1 on E-23 once the L-03 policy is set. Delivery leads see it | **Yes** (L-03 SOW is MVP) |
| D-33 | **Who pays wind-down pay: billed to the lab at cost, or absorbed in our margin?** | L-03, A-10 | Finance (+Exec) | Billed vs absorbed | — (the product shows whichever is true) | **Yes** |
| D-34 | **Referee pay basis and review caps** | W-05, A-12, E-45 | Finance | Hourly through the Work log vs per review with a C1 overrun guarantee; reviews per day per brief type | — | **Yes** |
| D-35 | **Standby and outage time.** Paid standby during a client pause; standby on live-queue engagements; prompt-writing time lost when a model fails to respond; Work log time lost to our own outages | A-07, W-02, W-07, S-07, S-09, S-10 | Finance (+Legal) | Always paid vs disclosed per engagement; automatic credit vs on request | Model outages always paid (logged through W-08). Automatic Work log credit for our outages | **Yes** |
| D-36 | **Optional qualifications** not tied to an open engagement: paid? Do bands expire? | E-11 | Finance | — | Pay them even when optional | No |
| D-37 | **Pay for contributed content.** Story interviews, practitioner-written guides, press interviews | M-14, M-22, M-23 | Finance | — | Pay press interviews at the practitioner's rate, disclosed | No |
| D-38 | **Who owns the probability weights for pipeline deals** in capacity planning (Sales or Finance)? | A-05 | Finance | Sales vs Finance | — | No |

## Ops

| # | Decision | Pages affected | Owner | Options | Recommendation | Blocks MVP? |
|---|---|---|---|---|---|---|
| D-39 | **N values for every promise clock.** Applicant decision SLA; notice days by engagement length; review response window and decision time; appeal SLA; challenge SLA; pay-dispute SLA and who does the second review; whether to show the SLA as a number before we have volume | M-06, M-07, E-01, E-05, E-14, E-28, E-32, E-40, E-41, E-42, A-24 | Ops (+Legal, Finance) | — | Notice of at least 7 days for engagements over 4 weeks (playbook C2). 7-day response window. 10 business days for review decisions and appeals. Challenge SLA 5 business days (placeholder). Dispute review by second-line Finance, escalating to the A-24 pool | **Yes** |
| D-40 | **Naming policy for decision-makers and Referees.** Does the original Referee learn who challenged? Do practitioners see the Referee's name after the outcome? Is a named Referee shown on listings? | E-05, E-14, E-26, E-27, E-28, E-41, W-05, M-05 | Ops (+T&S) | Name / role and level / stable pseudonymous ID | Role, level and a stable pseudonymous Referee ID. Names for non-T&S decisions; T&S names withheld for safety. Listings show level and field only | **Yes** |
| D-41 | **Forecast policy.** Minimum data before any forecast is shown; briefs or hours; whether forecast accuracy is published; the confidence line ("8 of the last 10 times"); how far ahead forecasts are credible; notifying waitlisted applicants when the expected wait slips | E-15, E-19, W-07, M-19, A-05 | Ops | — | Show only forecasts up to 8 weeks out. Notify automatically when the wait slips by more than 7 days. Don't ship the confidence line until A-05 accuracy is measured | **Yes** |
| D-42 | **Credential verification.** Registries per field and country, and which need paid API contracts; what counts as a credential in software; whether employer letters count; licence re-check cadence; how a lapse is shown without reading as an account review | E-03, E-07, A-04 | Ops | — | Employer letters are secondary evidence, labelled as such | **Yes** |
| D-43 | **Vendor contracts that make C15 and other copy true.** CV parser (no training on CVs), identity provider and biometric retention, background-check provider, e-signature provider (can it render our HTML?), status-page vendor | E-02, E-06, E-10, E-18, M-06, S-12 | Ops (procurement) | — | — (procurement gate; the copy cannot ship without contracted numbers) | **Yes** |
| D-44 | **Governance of standards changes (C3).** Minimum grace period (one value, or by change category); who approves an urgent change; who picks the standards version during a grace period; whether labs can edit or publish directly | E-24, E-46, L-05, A-09 | Ops (+Legal) | Practitioner chooses vs default with opt-in; lab publishes vs lab drafts | Labs edit drafts. Publishing needs one lab approver and one [Company] Standards Author, so practitioner notice always comes from us. Clients never publish directly | **Yes** |
| D-45 | **Engagement onboarding content.** Is calibration always required? Who writes training at MVP (Ops, or Standards Authors from v2)? Are refreshers for minor changes paid? Can pay setup happen before acceptance? | E-20, E-21, E-22 | Ops | — | Refreshers are paid when required (C1) | **Yes** |
| D-46 | **Owner of the shared field and credential taxonomy** | L-02, E-03, A-04 | Ops | — | — | **Yes** |
| D-47 | **Vetting workflow.** Are "panel at capacity" declines made by a rule or by a human? Second reviewer for declines in high-stakes fields? Show the AI summary by default, or collapse it? | A-02, A-03 | Ops | — | The rule proposes and a human confirms in bulk, one decision record each. Second reviewer for medicine and law at MVP. A/B the AI-summary default, measured by overturn rate | No |
| D-48 | **Workspace operating defaults.** Idle hold (10 min for all, or per brief type); reservation window (2 h); threshold for sending time corrections to review; rework round cap (2 or 3); W-08 acknowledgement SLA (4 working hours) | W-01, W-05, W-06, W-08 | Ops (+Research) | — | — (placeholders ship; research thinking time with senior practitioners) | No |
| D-49 | **A named Practitioner Advocate role**, separate from the decision-maker | E-39, E-53 | Ops | — | Yes for MVP, even as 1 FTE | No |
| D-50 | **Further routes after a challenge.** Can a challenge outcome be escalated to an appeal? Can a practitioner ask for a third look? | E-28, A-14 | Ops | — | Only when the review led to a restriction or ending (C4). No third-Referee layer; patterns go to the QA lead | No |
| D-51 | **Identity re-verification**: per client or once per practitioner? | E-06 | Ops | — | — | No |
| D-52 | **Phone and WhatsApp.** Is phone ever required at MVP? WhatsApp at MVP or v1, and its cost per country | E-04, E-09, E-48, S-29 | Ops | — | Phone is not used for auth (E-09 verification only) | No |
| D-53 | **Support model.** Live chat at MVP? Do Standing items also appear as tickets? One CMS for the FAQ and in-app help? Who staffs the press-desk SLA? | E-52, E-53, E-54, M-16, M-23 | Ops | — | No live chat at MVP (async tickets, chat in v1). Standing items live only on Standing pages. One CMS with two templates | No |
| D-54 | **Protected Assignments welfare.** Counselling provider and confidentiality terms; clinical sign-off on caps and categories; whether welfare data is ever visible to delivery leads | E-04, E-56, A-23 | Ops | — | Welfare data is never visible to delivery leads individually | No (v1) |
| D-55 | **Can Referees take briefs as practitioners in the same engagement?** | E-45, W-05 | Ops | — | Yes, but never review their own work (enforced exclusion) | No |
| D-56 | **Referral programme.** Eligibility (by tenure or by Standing); whether invitees see the bonus amount; programme cap | E-44, M-18, S-20 | Ops | — | Show invitees the exact bonus amount | No (v1) |
| D-57 | **Levels and references.** Is promotion automatic or by application? Who may sign a reference letter? | E-37, E-38, M-08 | Ops | — | Automatic for Senior Practitioner; application plus calibration for Referee and above. The signer is a Panel Lead or Referee in the same field and may rely on Referee records | No (v1) |
| D-58 | **Ops console housekeeping.** Who owns cross-queue rebalancing? Do all staff see the commitment strip? Who owns the rule against pay runs in maintenance windows? What is the localisation workflow? | A-01, A-30, S-08 | Ops | — | All staff see the strip. Human-reviewed translations of C2/C4/C5 templates before any locale launches | No |
| D-59 | **Lab delivery and integrations.** Streaming or batch-only delivery; a machine-readable datasheet schema; OAuth client credentials; shared Slack or Teams channels | L-15, L-16, L-17, L-25 | Ops | — | Datasheet schema in v1. OAuth in v1. Shared channels opt-in, with a warning about where content lives | No |

## Research

| # | Decision | Pages affected | Owner | Options | Recommendation | Blocks MVP? |
|---|---|---|---|---|---|---|
| D-60 | **Agreement statistic and expert-ceiling method.** κ statistic per brief type; ceiling per project or pooled; ceiling reference per domain; aggregation rules for publishing κ across clients; whether lab κ appears on the home page before 3 projects | A-11, L-10, L-11, M-01, M-33 | Research | Cohen / Fleiss / Krippendorff; per project vs pooled | Both ceiling types, labelled. Home page shows a pre-live state until n ≥ 3 projects | **Yes** |
| D-61 | **Score-band scheme.** A–E or percent bands; whether a band shows when n is small; per-criterion bands for conversations; band expiry; reapply cool-down | E-11, E-13, E-14, E-26, A-03, S-25 | Research (+Ops) | A–E vs percent bands | — | **Yes** |
| D-62 | **House defaults for verdict scales and review.** Preference strength 7- or 5-point; rubric 0/1/3/5 or 1–5; evidence required for top-band scores; weighted total hidden from graders; blind-first Referee review on by default; whether "Note" issues count in the Review record | W-02, W-03, W-05, E-26 | Research | — | Configurable per Standard with one house default. 0/1/3/5 to be validated with lab research leads. A/B test hiding the weighted total | **Yes** |
| D-63 | **Pilots and adjudication.** Standard pilot size by brief type; who owns the realism review panel; minimum adjudicator count by field; whether clients see our adjudication rationale | L-10, A-13 | Research | — | — | No |
| D-64 | **Open Ledger publication.** Year-two audit partner; whether realised hourly pay includes Referee time; per-client agreement figures; embargo process; anonymised reasoning samples; a public Commitment Register; credential-verification turnaround; region-request counts; a public metric API | M-20, M-21, A-26, A-27, E-07, E-43, S-11 | Research (+Exec) | — | Reasoning samples from v1, with consent and redaction. Register public in v1. Metric API in v2. Per-client figures aggregated only, unless the client consents | No (v1) |
| D-65 | **Calibration learning vs herding.** May practitioners see others' verdicts after submitting, on calibration briefs only? | W-02, E-22 | Research | — | — | No |

## Design

| # | Decision | Pages affected | Owner | Options | Recommendation | Blocks MVP? |
|---|---|---|---|---|---|---|
| D-66 | **Assign IDs to the six unnumbered candidate pages** in `04` §7: Settings index; Public Practice Record; Record verification page; Reference letter document view; Limited-access shell; Annual tax documents | E-30, E-36, E-37, E-43, settings; `01` §2.4 | Design (architecture owner) | Number them E-57 onward, or keep them as states of existing pages | — (the Limited-access shell is needed at MVP to keep the D-04 promise) | **Yes** (Limited-access shell) |
| D-67 | **Which five tabs go in the mobile tab bar** (Q-0.1) | E-15 and every app page | Design (+Exec) | — | Home · Briefs · Pay · Record · Standing | No |
| D-68 | **Workspace presentation.** Dark mood as the workspace default? Which brief types are "Mobile OK" at MVP? Show a session summary? What W-07 does when only one of two engagements is empty? Require transcripts for media briefs? Show the review rate live per engagement? | W-01–W-07 | Design | — | Light paper mood by default, choice remembered. Mobile OK: single-response grading under 600 words and short audio judgements. Test the session summary with practitioners | No |
| D-69 | **Practitioner app display choices.** Queue position or expected date; "how reviewers see you" preview; years in practice computed or declared; "show me everything" below the private minimum; privacy toggle for the pay card; how the "Best match" rule is published; peers on an engagement; professional names on the Record; a pay-email digest | E-02, E-04, E-05, E-15, E-16, E-23, E-47, S-27 | Design | — | Show the expected date, not the position. Publish the match factors and their order, not the weights. Show a count of peers only at MVP. Allow verified professional names. Statement and paid emails are always sent immediately | No |
| D-70 | **Marketing display choices.** Default audience segment; a line for student panels; a "Highest rate" sort; client sector shown on the card; indexing of limited-intake briefs; public "places left" counts; closed briefs kept as pages instead of 404s; fixed practitioner figures shown even when unflattering | M-01, M-02, M-04, M-05, S-06 | Design (+Exec) | — | Infer the segment, falling back to practitioner. Keep the sort and test it. Show the sector as a Terms chip. Index limited-intake briefs with honest status. Show "Limited intake" with no number if a client objects. Keep closed briefs as read-only pages. Fix the figure set by policy | No |
| D-71 | **Brand foundation checks.** Confirm font licences in brand review; run a trade-dress review at wireframe → visual; validate the dataviz palette | `01` §1.4, §3.3; all pages | Design | — | Complete before visual design starts | No |

## Exec

| # | Decision | Pages affected | Owner | Options | Recommendation | Blocks MVP? |
|---|---|---|---|---|---|---|
| D-72 | **Proctoring.** Do we accept client-required proctored engagements at MVP, and list them on the public board? *(Conflict, see top.)* | M-05, M-11, W-01, E-10 | Exec | No proctored work at MVP / allow, flagged and filterable | `05`: default no. `02`: allow, flagged in the facts header and filterable | **Yes** |
| D-73 | **Which commitments are live at launch.** Sign-off of C1–C5 in the Commitment Register (A-27), which switches gated copy from pre-live to live | M-07, M-10, E-39–E-43, A-27; all gated copy | Exec (+Legal, Ops, Finance) | — | Gated copy renders its pre-live variant until A-27 marks the commitment live | **Yes** |
| D-74 | **Client disclosure (C13).** Name clients at launch; client name at offer stage under NDA; client sectors on field pages (with an n threshold); permission workflow for case studies; who signs off case numbers | M-03, M-04, M-05, E-17, M-30, M-39, M-40 | Exec (+Legal) | — | Sector only, as a Terms chip. Name clients only with written permission | **Yes** |
| D-75 | **How detailed the ownership disclosure is (C16).** Cap table in bands or exact; naming investors before a round closes | M-24, M-31, L-26 | Exec | Bands vs exact | — (pre-live: state only what is true now, e.g. "No lab holds equity") | **Yes** |
| D-76 | **Screening conversation scope.** Build the AI-assisted format at all? | E-13 | Exec (+Legal) | Person + written only / add AI-assisted | Launch with person + written. Add AI-assisted only after an audit of score parity | No (v1) |
| D-77 | **Neutrality exclusions requested by labs.** Can labs exclude practitioners who worked for a named rival lab in the last N months? | L-07 | Exec | — | Interim: "no concurrent work for another frontier lab on the same task family", enforced by us and invisible at the individual level | No |
| D-78 | **Browsable practitioner directory for labs** | L-08, L-09 | Exec | Directory vs aggregates only | Aggregates in MVP (inside L-07). Gate the card grid behind contracts that include named panels | No (v1) |
| D-79 | **Pricing and commercial terms.** Price bands in-product and on marketing pages; pilots priced or bundled; ablation key-holder, pricing and compute; CRM routing; instant booking for frontier labs; volume tiers per field within C7 | L-02, L-10, L-23, M-30, M-34, M-35, M-43, M-44 | Exec | — | No price on the hub; "pricing per scoped project" in the FAQ | No |
| D-80 | **Content, community and research policy.** Open Floor NDA risk, indexability and volunteer moderators; withdrawing stories; showing practitioners' own pay in stories; open-sourcing datasets; peer review before publishing; a lab-internal reviewer node | M-14, M-15, M-17, M-41, M-42, A-28, L-06, L-11 | Exec | — | No volunteer moderators before v2+, and paid clearly if added. Never open-source data built with client data without consent. Report lab-internal reviewers separately in L-11 | No (v1/v2) |
| D-81 | **Native app timing**, or PWA push on iOS | S-29 | Exec | Native in v2 vs PWA | — | No |
| D-82 | **Lab-side product scope.** Client-set quality-alert thresholds (MVP or v1); timing of client alerts against our QA response; guest-link diligence for prospects; whether labs see [Company] staff on their tenant; spend shown only to the Finance role | S-30, L-01, L-21, L-26 | Exec | — | Alerts go to clients at the same time as our QA response. Labs see staff accounts read-only | No |
| D-83 | **Services scope.** Environments build vs partner; sandbox runtime; whether the AI critic covers prose briefs; named credit for reference responses; consenting authors for sample domains; country distribution on the network page | M-34, M-36, M-37, W-04 | Exec | — | — | No |

### Added by the architecture integration (8 Oct 2026, `docs/architecture/35_integration_resolutions.md`)

| # | Decision | Pages affected | Owner | Options | Recommendation | Blocks MVP? |
|---|---|---|---|---|---|---|
| D-84 | **Personal-data breach notice windows (C15, C16).** Hours within which practitioners (`C15.breach_notice_hours`) and labs (`C16.lab_breach_notice_hours`) are told of a breach that affects them; authority notice period per regime | S-12, L-20, S-14, E-49 | Legal | Statutory minimum only; a shorter published promise; per-lab DPA value | A published promise no longer than any signed DPA, with the 72-hour authority period as the default (architecture R-131, ADR-0019) | Yes (C15/C16 copy) |
| D-85 | **Provisional IDs for architecture-required pages** (extends D-66): A-31 Support desk, A-32 Privacy desk, E-57 Annual tax documents, L-27 Lab notification settings | A-01, E-29, E-33, L-21, S-30 | Design | Confirm; renumber; fold into existing pages | Confirm as listed (architecture R-158) | Yes (A-31) |
