# [Company] Product Design Blueprint: README

*Head of Product Design · 8 October 2026 · Internal working document · Start here*

## 1. What this blueprint is

This folder is the complete page-level design blueprint for [Company], a new expert AI-training-data platform. It covers every surface: the public site for practitioners and for AI labs, the signed-in practitioner app, the brief workspace, the lab (client) portal, the internal ops console, and system pages (auth, errors, legal, email).

It sets out:
- which competitor is the reference system for each surface, and how we must look different from all of them;
- a sitemap of **189 numbered pages**, each with an ID, route, audience and priority (MVP, v1 or v2);
- a full spec for every page: goal, layout, components and states, competitor patterns combined, commitments it surfaces (C1–C22), mobile, accessibility, instrumentation and open questions;
- one register of the decisions that are still open, with owners (`09_decision_register.md`).

It is not a visual design. It is the brief a designer, or a design agent, works from to draw one page at a time.

## 2. How it was produced

1. **Public-page captures of all four competitors** (Mercor, Handshake AI, Outlier, Alignerr/Labelbox) at desktop and mobile widths: 308 images in `../screenshots/` (Mercor 129, Alignerr 94, Handshake 71, Outlier 14), with `_capture_log.json`.
2. **Nine page-by-page UX teardowns** in `../teardowns/`: `mercor_core_1.md`, `mercor_core_2.md`, `mercor_content.md`, `mercor_work.md`, `handshake_ai.md`, `handshake_other.md`, `alignerr.md`, `labelbox.md`, `outlier.md`. Each page is scored on Clarity, Credibility, Conversion, Visual craft and Mobile, with best and worst patterns.
3. **Logged-in screen evidence** in `../app_screens/`, gathered from public sources (help centres, docs, app-store listings, user posts): Mercor 85, Handshake 65, Alignerr/Labelbox 95 and Outlier 28 images. Mercor, Handshake and Alignerr each have a `_manifest.md`. The Alignerr manifest was added after Part 1 was written (see the note in `01` §Inputs). Outlier still has no manifest, so its images are cited by file name and marked *(no manifest)*.
4. **Design tokens** in `../design_tokens/computed_styles.json`: computed typefaces, sizes, colours, radii and elevation from competitor URLs. The Labelbox entry is empty because a bot-check page was captured.
5. **Positioning inputs**: the messaging playbook (`competitor_research/Positioning and messaging playbook.md`, commitments C1–C22 and the lexicon), plus `analysis/voice_experts.md` and `analysis/voice_labs.md`.
6. Part 1 set the verdict, sitemap and design direction. Parts 2–8 specified every page against that sitemap without changing IDs, routes or priorities. A final consistency pass checked that every sitemap ID has exactly one spec block (189 of 189, none missing, none orphaned) and consolidated the open questions into Part 9.

## 3. The verdict in one paragraph

Mercor is the primary reference system (weighted score 73.6/100, against Handshake AI 68.9, Alignerr/Labelbox 66.0 and Outlier 50.3), because it is the only competitor whose whole expert lifecycle is visible end to end and uses one interaction grammar (step rail + single-task card + Back/Next). We take its lifecycle skeleton: app shell, wizards, contracts and earnings. Other surfaces have their own lead reference. Labelbox leads the task workspace and the client portal. Handshake's research kit leads research and Open Ledger content. Outlier and Alignerr lead the marketing devices that "show the work". We adopt structure only. The visual identity (Source Serif 4 + Public Sans, Ledger Navy and Brass on a paper ground, rectangular controls, no gradients or 3D art) is deliberately unlike all four. We beat every competitor on credibility, the one dimension where all of them score 3 or below: every number is a Ledger figure, every verdict carries its evidence, terms sit beside pay, and everything renders server-side.

## 4. Files

| File | Scope | Pages | MVP | v1 | v2 |
|---|---|---|---|---|---|
| `01_recommendation_and_architecture.md` | Competitor scoring and verdict, surface ownership, risks; complete sitemap with page IDs (§2); design principles P1–P8, tokens, signature components (§3); first-10 design order (§4) | 189 (sitemap) | 132 | 50 | 7 |
| `02_marketing_pages_M.md` | Public site: practitioner side M-01–M-25, lab side M-30–M-44 | 40 | 23 | 15 | 2 |
| `03_practitioner_app_E01-E28.md` | Sign-up, verification, paid qualification, home, briefs, offers, onboarding, engagement, review record | 28 | 24 | 4 | 0 |
| `04_practitioner_app_E29-E56.md` | Pay, Practice Record, Good Standing and appeals, Grow, settings and support; §7 lists six unnumbered candidate pages | 28 | 18 | 9 | 1 |
| `05_workspace_W.md` | Brief workspace shell, brief types, Referee review, submission, empty state, problem report | 8 | 7 | 1 | 0 |
| `06_lab_portal_L.md` | Lab / client portal: projects, standards, panels, quality, deliveries, security, billing | 26 | 16 | 8 | 2 |
| `07_ops_admin_A.md` | Internal ops console: vetting, projects, QA, pay, T&S, appeals, governance | 30 | 24 | 5 | 1 |
| `08_system_S.md` | Auth, errors and service states, legal pages, email and notification systems | 30 | 21 | 8 | 1 |
| `09_decision_register.md` | Every open question from 01–08, deduplicated, with owner, options, recommendation and MVP blocking flag | – | – | – | – |
| **Total (02–08)** | | **189** | **132** | **50** | **7** |

Notes:
- Templates (M-03, M-05, M-15, M-21, M-34, M-40, M-42, W-02–W-04) count as one page each.
- Two pages have split priorities and are counted under their first-listed priority: M-03 (MVP for 3 fields, v1 for all) as MVP, and E-35 (v1; MVP is a basic engagement list) as v1.
- Six more pages were proposed in `04` §7 but have no ID yet: Settings index, Public Practice Record, Record verification page, Reference letter document view, Limited-access shell, and Annual tax documents. See `09_decision_register.md` D-66.

## 5. Master page index

Hosts: M- pages and most S- pages live on `company.com` (S-12 on `status.company.com`; S-24–S-30 are emails and notifications with no route); E- and W- pages on `app.company.com`; L- pages on `labs.company.com`; A- pages on `ops.company.com` (SSO only). Routes are as in `01` §2. Each spec block is the heading `## <ID>` or `### <ID>` in the named file. Four provisional IDs adopted by the architecture (`docs/architecture/35_integration_resolutions.md` R-158, decision D-85) are listed with the spec file "–": E-57, L-27, A-31 and A-32. They are not counted in the totals of §4 until D-66 confirms them.

| ID | Page | Route | Priority | Spec file |
|---|---|---|---|---|
| M-01 | Home (audience fork) | `/` | MVP | `02_marketing_pages_M.md` |
| M-02 | For practitioners (hub) | `/practitioners` | MVP | `02_marketing_pages_M.md` |
| M-03 | Field landing (template) | `/practitioners/fields/:field` | MVP (3 fields), v1 (all) | `02_marketing_pages_M.md` |
| M-04 | Open briefs board (public) | `/briefs` | MVP | `02_marketing_pages_M.md` |
| M-05 | Engagement listing (public) | `/briefs/:slug` | MVP | `02_marketing_pages_M.md` |
| M-06 | How it works (process) | `/how-it-works` | MVP | `02_marketing_pages_M.md` |
| M-07 | Good Standing | `/good-standing` | MVP | `02_marketing_pages_M.md` |
| M-08 | Levels and Referees | `/levels` | v1 | `02_marketing_pages_M.md` |
| M-09 | The Practice Record | `/practice-record` | v1 | `02_marketing_pages_M.md` |
| M-10 | Pay sheet and method | `/pay` | MVP | `02_marketing_pages_M.md` |
| M-11 | Monitoring policy ("Output, not keystrokes") | `/work-log-policy` | MVP | `02_marketing_pages_M.md` |
| M-12 | Practitioner agreement (plain contract) | `/agreement` | MVP | `02_marketing_pages_M.md` |
| M-13 | Eligibility / "Can I work from…?" | `/eligibility` | MVP | `02_marketing_pages_M.md` |
| M-14 | Practitioner stories | `/stories` | v1 | `02_marketing_pages_M.md` |
| M-15 | Story detail | `/stories/:slug` | v1 | `02_marketing_pages_M.md` |
| M-16 | FAQ (practitioners) | `/help/practitioners` | MVP | `02_marketing_pages_M.md` |
| M-17 | Open Floor (community) | `/floor` | v2 | `02_marketing_pages_M.md` |
| M-18 | Referral invite landing | `/invite/:code` | v1 | `02_marketing_pages_M.md` |
| M-19 | Panel waitlist / notify me | `/panels/:field/notify` | MVP | `02_marketing_pages_M.md` |
| M-20 | Open Ledger (public report) | `/ledger` | v1 (first quarterly) | `02_marketing_pages_M.md` |
| M-21 | Ledger figure detail | `/ledger/:metric` | v1 | `02_marketing_pages_M.md` |
| M-22 | Guides for practitioners | `/guides`, `/guides/:slug` | v1 | `02_marketing_pages_M.md` |
| M-23 | Press / newsroom | `/press` | v1 | `02_marketing_pages_M.md` |
| M-24 | About / independence | `/about` | MVP | `02_marketing_pages_M.md` |
| M-25 | Photograph credits | `/credits` | MVP | `02_marketing_pages_M.md` |
| M-30 | For AI labs (hub) | `/labs` | MVP | `02_marketing_pages_M.md` |
| M-31 | Independence and ownership | `/labs/independence` | MVP | `02_marketing_pages_M.md` |
| M-32 | Security and trust centre | `/trust` | MVP | `02_marketing_pages_M.md` |
| M-33 | The Referee Standard (quality method) | `/labs/quality` | MVP | `02_marketing_pages_M.md` |
| M-34 | Services: Evaluations and rubrics | `/labs/evaluations` | MVP | `02_marketing_pages_M.md` |
| M-35 | Services: Expert preference and SFT data | `/labs/expert-data` | MVP | `02_marketing_pages_M.md` |
| M-36 | Services: Environments and verifiers | `/labs/environments` | v1 | `02_marketing_pages_M.md` |
| M-37 | Practitioner network (credential mix) | `/labs/network` | MVP | `02_marketing_pages_M.md` |
| M-38 | Enterprise (regulated industries) | `/enterprise` | v1 | `02_marketing_pages_M.md` |
| M-39 | Case studies index | `/labs/cases` | v1 | `02_marketing_pages_M.md` |
| M-40 | Case study detail | `/labs/cases/:slug` | v1 | `02_marketing_pages_M.md` |
| M-41 | Research hub | `/research` | v1 | `02_marketing_pages_M.md` |
| M-42 | Research article | `/research/:slug` | v1 | `02_marketing_pages_M.md` |
| M-43 | Scope a project (lead form) | `/labs/scope` | MVP | `02_marketing_pages_M.md` |
| M-44 | Blind ablation request | `/labs/ablation` | v2 | `02_marketing_pages_M.md` |
| E-01 | Start application (from a brief or a panel) | `/apply/:engagementId` | MVP | `03_practitioner_app_E01-E28.md` |
| E-02 | Profile builder: CV import | `/onboarding/profile` | MVP | `03_practitioner_app_E01-E28.md` |
| E-03 | Profile: fields and credentials | `/onboarding/credentials` | MVP | `03_practitioner_app_E01-E28.md` |
| E-04 | Profile: availability and preferences | `/onboarding/availability` | MVP | `03_practitioner_app_E01-E28.md` |
| E-05 | Application status (waiting room) | `/applications/:id` | MVP | `03_practitioner_app_E01-E28.md` |
| E-06 | Identity verification | `/verify/identity` | MVP | `03_practitioner_app_E01-E28.md` |
| E-07 | Credential verification status | `/verify/credentials` | MVP | `03_practitioner_app_E01-E28.md` |
| E-08 | Work authorisation and tax residency | `/verify/work-authorisation` | MVP | `03_practitioner_app_E01-E28.md` |
| E-09 | Phone verification | `/verify/phone` | MVP | `03_practitioner_app_E01-E28.md` |
| E-10 | Background check (if client-required) | `/verify/background` | v1 | `03_practitioner_app_E01-E28.md` |
| E-11 | Qualification hub | `/qualifications` | MVP | `03_practitioner_app_E01-E28.md` |
| E-12 | Qualification brief (in workspace) | `/qualifications/:id/run` | MVP | `03_practitioner_app_E01-E28.md` |
| E-13 | Screening conversation | `/qualifications/:id/conversation` | v1 | `03_practitioner_app_E01-E28.md` |
| E-14 | Qualification result | `/qualifications/:id/result` | MVP | `03_practitioner_app_E01-E28.md` |
| E-15 | Home (dashboard) | `/home` | MVP | `03_practitioner_app_E01-E28.md` |
| E-16 | Briefs board (signed-in) | `/briefs` | MVP | `03_practitioner_app_E01-E28.md` |
| E-17 | Engagement offer | `/offers/:id` | MVP | `03_practitioner_app_E01-E28.md` |
| E-18 | Sign documents | `/offers/:id/sign` | MVP | `03_practitioner_app_E01-E28.md` |
| E-19 | Panel outlook | `/panels` | v1 | `03_practitioner_app_E01-E28.md` |
| E-20 | Engagement onboarding wizard | `/engagements/:id/onboarding` | MVP | `03_practitioner_app_E01-E28.md` |
| E-21 | Standards training module | `/engagements/:id/training/:module` | MVP | `03_practitioner_app_E01-E28.md` |
| E-22 | Calibration round results | `/engagements/:id/calibration` | v1 | `03_practitioner_app_E01-E28.md` |
| E-23 | Engagement overview | `/engagements/:id` | MVP | `03_practitioner_app_E01-E28.md` |
| E-24 | Standards and guidelines viewer | `/engagements/:id/standards` | MVP | `03_practitioner_app_E01-E28.md` |
| E-25 | Engagement changelog and notices | `/engagements/:id/notices` | MVP | `03_practitioner_app_E01-E28.md` |
| E-26 | Review record | `/record/reviews` | MVP | `03_practitioner_app_E01-E28.md` |
| E-27 | Review detail and evidence | `/record/reviews/:id` | MVP | `03_practitioner_app_E01-E28.md` |
| E-28 | Challenge a review | `/record/reviews/:id/challenge` | MVP | `03_practitioner_app_E01-E28.md` |
| E-29 | Pay overview | `/pay` | MVP | `04_practitioner_app_E29-E56.md` |
| E-30 | Pay statements (per cycle) | `/pay/statements/:cycle` | MVP | `04_practitioner_app_E29-E56.md` |
| E-31 | Work log | `/pay/work-log` | MVP | `04_practitioner_app_E29-E56.md` |
| E-32 | Pay disputes | `/pay/disputes`, `/pay/disputes/:id` | MVP | `04_practitioner_app_E29-E56.md` |
| E-33 | Payout methods and tax | `/pay/setup` | MVP | `04_practitioner_app_E29-E56.md` |
| E-34 | Late-payment compensation log | `/pay/late` | v1 | `04_practitioner_app_E29-E56.md` |
| E-35 | My Practice Record | `/record` | v1 (MVP: basic engagement list) | `04_practitioner_app_E29-E56.md` |
| E-36 | Record sharing and verification | `/record/share` | v1 | `04_practitioner_app_E29-E56.md` |
| E-37 | Reference letter request | `/record/references` | v1 | `04_practitioner_app_E29-E56.md` |
| E-38 | Levels and progress | `/record/level` | v1 | `04_practitioner_app_E29-E56.md` |
| E-39 | Standing centre | `/standing` | MVP | `04_practitioner_app_E29-E56.md` |
| E-40 | Engagement ending notice | `/standing/notices/:id` | MVP | `04_practitioner_app_E29-E56.md` |
| E-41 | Account review notice | `/standing/reviews/:id` | MVP | `04_practitioner_app_E29-E56.md` |
| E-42 | Request a review (appeal) | `/standing/reviews/:id/appeal` | MVP | `04_practitioner_app_E29-E56.md` |
| E-43 | Review outcome | `/standing/reviews/:id/outcome` | MVP | `04_practitioner_app_E29-E56.md` |
| E-44 | Referrals | `/referrals` | v1 | `04_practitioner_app_E29-E56.md` |
| E-45 | Referee workspace entry (level-gated) | `/referee` | v1 | `04_practitioner_app_E29-E56.md` |
| E-46 | Standards authoring (level-gated) | `/standards-author` | v2 | `04_practitioner_app_E29-E56.md` |
| E-47 | Settings: profile | `/settings/profile` | MVP | `04_practitioner_app_E29-E56.md` |
| E-48 | Settings: notifications | `/settings/notifications` | MVP | `04_practitioner_app_E29-E56.md` |
| E-49 | Settings: privacy and data | `/settings/privacy` | MVP | `04_practitioner_app_E29-E56.md` |
| E-50 | Settings: security (MFA, sessions) | `/settings/security` | MVP | `04_practitioner_app_E29-E56.md` |
| E-51 | Delete account | `/settings/delete` | MVP | `04_practitioner_app_E29-E56.md` |
| E-52 | Help centre (in app) | `/help` | MVP | `04_practitioner_app_E29-E56.md` |
| E-53 | Contact a person | `/help/contact` | MVP | `04_practitioner_app_E29-E56.md` |
| E-54 | Support tickets | `/help/tickets`, `/help/tickets/:id` | v1 | `04_practitioner_app_E29-E56.md` |
| E-55 | Notifications centre | `/notifications` | MVP | `04_practitioner_app_E29-E56.md` |
| E-56 | Protected Assignments settings | `/settings/protected` | v1 | `04_practitioner_app_E29-E56.md` |
| E-57 | Annual tax documents | `/pay/tax-documents` | v1 |, (provisional ID, D-85; no spec block yet: `docs/architecture/35_integration_resolutions.md` R-158) |
| W-01 | Brief workspace: general shell | `/w/:briefId` | MVP | `05_workspace_W.md` |
| W-02 | Brief type: pairwise / ranked preference | `/w/:briefId` (type) | MVP | `05_workspace_W.md` |
| W-03 | Brief type: rubric authoring and grading | `/w/:briefId` (type) | MVP | `05_workspace_W.md` |
| W-04 | Brief type: prompt + reference response / code | `/w/:briefId` (type) | v1 | `05_workspace_W.md` |
| W-05 | Referee review mode | `/w/:briefId/review` | MVP | `05_workspace_W.md` |
| W-06 | Submission confirmation | `/w/:briefId/submitted` | MVP | `05_workspace_W.md` |
| W-07 | No briefs available state | `/w/empty` | MVP | `05_workspace_W.md` |
| W-08 | Report a problem with a brief | modal on W-01 | MVP | `05_workspace_W.md` |
| L-01 | Organisation home | `/` | MVP | `06_lab_portal_L.md` |
| L-02 | New project: scoping wizard | `/projects/new` | MVP | `06_lab_portal_L.md` |
| L-03 | Statement of work and approval | `/projects/:id/sow` | MVP | `06_lab_portal_L.md` |
| L-04 | Project overview | `/projects/:id` | MVP | `06_lab_portal_L.md` |
| L-05 | Standards (rubric) editor | `/projects/:id/standards` | MVP | `06_lab_portal_L.md` |
| L-06 | Workflow designer | `/projects/:id/workflow` | v1 | `06_lab_portal_L.md` |
| L-07 | Expert sourcing: panel builder | `/projects/:id/panel` | MVP | `06_lab_portal_L.md` |
| L-08 | Practitioner directory (anonymised) | `/network` | v1 | `06_lab_portal_L.md` |
| L-09 | Practitioner profile (client view) | `/network/:pseudonym` | v1 | `06_lab_portal_L.md` |
| L-10 | Pilot / calibration batch | `/projects/:id/pilot` | MVP | `06_lab_portal_L.md` |
| L-11 | Quality dashboard | `/projects/:id/quality` | MVP | `06_lab_portal_L.md` |
| L-12 | Performance tables | `/projects/:id/quality/practitioners` | v1 | `06_lab_portal_L.md` |
| L-13 | Sample inspector | `/projects/:id/samples/:itemId` | MVP | `06_lab_portal_L.md` |
| L-14 | Issues and feedback to practitioners | `/projects/:id/issues` | v1 | `06_lab_portal_L.md` |
| L-15 | Data deliveries | `/projects/:id/deliveries` | MVP | `06_lab_portal_L.md` |
| L-16 | Delivery detail and datasheet | `/projects/:id/deliveries/:batchId` | MVP | `06_lab_portal_L.md` |
| L-17 | API keys and integrations | `/settings/api` | v1 | `06_lab_portal_L.md` |
| L-18 | Open Ledger: project view (audit) | `/projects/:id/ledger` | v1 | `06_lab_portal_L.md` |
| L-19 | Audit log | `/audit` | MVP | `06_lab_portal_L.md` |
| L-20 | Security and data handling | `/security` | MVP | `06_lab_portal_L.md` |
| L-21 | Access control (users, roles, SSO) | `/settings/members` | MVP | `06_lab_portal_L.md` |
| L-22 | Billing and invoices | `/billing` | MVP | `06_lab_portal_L.md` |
| L-23 | Ablation results | `/projects/:id/ablation` | v2 | `06_lab_portal_L.md` |
| L-24 | Model-error findings ("where models agree and are wrong") | `/projects/:id/findings` | v2 | `06_lab_portal_L.md` |
| L-25 | Support and account team | `/support` | MVP | `06_lab_portal_L.md` |
| L-26 | Diligence pack | `/diligence` | v1 | `06_lab_portal_L.md` |
| L-27 | Lab notification settings (a section of L-21 until v1) | `/settings/notifications` | v1 |, (provisional ID, D-85; no spec block yet: `docs/architecture/35_integration_resolutions.md` R-158) |
| A-01 | Ops home (queues overview) | `/` | MVP | `07_ops_admin_A.md` |
| A-02 | Applicant queue | `/vetting` | MVP | `07_ops_admin_A.md` |
| A-03 | Applicant review | `/vetting/:applicantId` | MVP | `07_ops_admin_A.md` |
| A-04 | Credential verification desk | `/vetting/credentials` | MVP | `07_ops_admin_A.md` |
| A-05 | Panel capacity planner | `/panels` | MVP | `07_ops_admin_A.md` |
| A-06 | Projects list | `/projects` | MVP | `07_ops_admin_A.md` |
| A-07 | Project control room | `/projects/:id` | MVP | `07_ops_admin_A.md` |
| A-08 | Staffing and offers | `/projects/:id/staffing` | MVP | `07_ops_admin_A.md` |
| A-09 | Standards release manager | `/projects/:id/standards` | MVP | `07_ops_admin_A.md` |
| A-10 | Engagement wind-down planner | `/projects/:id/wind-down` | MVP | `07_ops_admin_A.md` |
| A-11 | QA overview | `/qa` | MVP | `07_ops_admin_A.md` |
| A-12 | Referee management | `/qa/referees` | v1 | `07_ops_admin_A.md` |
| A-13 | Gold set manager | `/qa/gold` | MVP | `07_ops_admin_A.md` |
| A-14 | Review challenges queue | `/qa/challenges` | MVP | `07_ops_admin_A.md` |
| A-15 | Authenticity investigations | `/qa/authenticity` | v1 | `07_ops_admin_A.md` |
| A-16 | Pay runs | `/pay/runs` | MVP | `07_ops_admin_A.md` |
| A-17 | Pay run detail | `/pay/runs/:id` | MVP | `07_ops_admin_A.md` |
| A-18 | Practitioner pay ledger | `/pay/practitioners/:id` | MVP | `07_ops_admin_A.md` |
| A-19 | Disputes and holds | `/pay/disputes` | MVP | `07_ops_admin_A.md` |
| A-20 | Rate tables and pay method | `/pay/rates` | v1 | `07_ops_admin_A.md` |
| A-21 | T&S cases | `/trust-safety` | MVP | `07_ops_admin_A.md` |
| A-22 | Case detail | `/trust-safety/:caseId` | MVP | `07_ops_admin_A.md` |
| A-23 | Protected Assignments welfare | `/welfare` | v1 | `07_ops_admin_A.md` |
| A-24 | Appeals queue | `/appeals` | MVP | `07_ops_admin_A.md` |
| A-25 | Appeal decision | `/appeals/:id` | MVP | `07_ops_admin_A.md` |
| A-26 | Ledger metrics console | `/ledger` | v1 | `07_ops_admin_A.md` |
| A-27 | Commitment Register status | `/commitments` | MVP | `07_ops_admin_A.md` |
| A-28 | Community moderation log | `/floor/moderation` | v2 | `07_ops_admin_A.md` |
| A-29 | Staff access and audit | `/admin/access` | MVP | `07_ops_admin_A.md` |
| A-30 | Notification template manager | `/admin/templates` | MVP | `07_ops_admin_A.md` |
| A-31 | Support desk | `/support`, `/support/:ref` | MVP |, (provisional ID, D-85; no spec block yet: `docs/architecture/35_integration_resolutions.md` R-158) |
| A-32 | Privacy desk | `/privacy-requests` | MVP |, (provisional ID, D-85; no spec block yet: `docs/architecture/35_integration_resolutions.md` R-158) |
| S-01 | Sign in / sign up (single entry) | `/auth` | MVP | `08_system_S.md` |
| S-02 | Magic link / code sent | `/auth/check-email` | MVP | `08_system_S.md` |
| S-03 | Link expired or used | `/auth/link-expired` | MVP | `08_system_S.md` |
| S-04 | MFA setup and challenge | `/auth/mfa` | MVP | `08_system_S.md` |
| S-05 | Gated route with context | `/auth?next=…` | MVP | `08_system_S.md` |
| S-06 | 404 | `*` | MVP | `08_system_S.md` |
| S-07 | 500 / something broke | – | MVP | `08_system_S.md` |
| S-08 | Maintenance | – | v1 | `08_system_S.md` |
| S-09 | Offline / poor connection (workspace) | – | v1 | `08_system_S.md` |
| S-10 | Session expired mid-brief | – | MVP | `08_system_S.md` |
| S-11 | Region not supported | `/unavailable` | MVP | `08_system_S.md` |
| S-12 | Status page | `status.company.com` | v1 | `08_system_S.md` |
| S-13 | Terms of service | `/legal/terms` | MVP | `08_system_S.md` |
| S-14 | Privacy notice (+ practitioner privacy) | `/legal/privacy` | MVP | `08_system_S.md` |
| S-15 | Practitioner agreement (legal copy) | `/legal/practitioner-agreement` | MVP | `08_system_S.md` |
| S-16 | Client terms and DPA | `/legal/client-terms`, `/legal/dpa` | MVP | `08_system_S.md` |
| S-17 | Cookie policy and preferences | `/legal/cookies` | MVP | `08_system_S.md` |
| S-18 | Subprocessors | `/legal/subprocessors` | MVP | `08_system_S.md` |
| S-19 | Accessibility statement | `/legal/accessibility` | v1 | `08_system_S.md` |
| S-20 | Referral programme terms | `/legal/referrals` | v1 | `08_system_S.md` |
| S-21 | Responsible disclosure | `/security/disclosure` | MVP | `08_system_S.md` |
| S-22 | Careers (staff roles) | `/careers` | v1 | `08_system_S.md` |
| S-23 | Brand / press kit | `/brand` | v2 | `08_system_S.md` |
| S-24 | Email: transactional template system | – | MVP | `08_system_S.md` |
| S-25 | Email set: application (received, needs action, decision with reasons) | – | MVP | `08_system_S.md` |
| S-26 | Email set: engagement (offer, standards change notice, ending notice) | – | MVP | `08_system_S.md` |
| S-27 | Email set: pay (statement ready, paid, delayed + compensation) | – | MVP | `08_system_S.md` |
| S-28 | Email set: Standing (account review, review outcome) | – | MVP | `08_system_S.md` |
| S-29 | Push / SMS notification catalogue | – | v1 | `08_system_S.md` |
| S-30 | Lab notifications (delivery ready, quality alert) | – | v1 | `08_system_S.md` |

## 6. Design order: the first 10 pages

From `01` §4. Design the pages that define the component system first, then the pages where commitments become visible, and only then the marketing pages that describe them. Alternate dense and calm surfaces.

| Order | Page(s) | Spec file | What it establishes |
|---|---|---|---|
| 1 | M-05 Engagement listing (with E-17 Offer as its signed-in variant) | 02, 03 | Facts header, Terms chip row, application checklist, sticky mobile apply bar |
| 2 | E-05 Application status + the Step rail wizard shell (E-02 as the first filled step) | 03 | Wizard grammar reused by about 15 pages; paid/time label on every step (C1); named decision-maker and SLA (C8) |
| 3 | E-15 Home (dashboard) | 03 | App shell, rail and mobile tabs, the four Standing colours, honest panel outlook |
| 4 | W-01 + W-02 Workspace: pairwise / ranked preference | 05 | Verdict rail, compare panes, standards panel, Work log meter, reading type |
| 5 | E-27 Review detail + E-28 Challenge (shares components with W-05) | 03, 05 | Evidence card, issue thread, challenge path (C10) |
| 6 | E-29 Pay overview + E-30 Pay statement | 04 | Chart and table styles; C1 and C5 as line items |
| 7 | E-41 Account review notice + E-42 Request a review + E-43 Outcome | 04 | Standing timeline; C4 in product terms |
| 8 | E-35 Practice Record (and its public view `/r/:handle`) | 04 | Record entry, Brass seal, print/PDF style |
| 9 | M-02 For practitioners (hub) | 02 | Light marketing mood, serif display, real screens from items 1–8 |
| 10 | L-11 Quality dashboard | 06 | Dark "lab" mood, Ledger figure in charts; seeds M-20 and M-33 |

Next in the queue (11–15): M-01 Home · M-20 Open Ledger · E-20 Engagement onboarding wizard · L-02 Project scoping wizard · A-03 Applicant review.

## 7. How to use the blueprint to visualise one page at a time

1. **Pick the page** from the master index (§5), normally the next one in the design order (§6). Note its ID, route, priority and spec file.
2. **Load the foundation once per session**: `01` §3 (principles P1–P8, typography, colour tokens, spacing, signature components) and §3.4 (how we differ from each competitor). These apply to every page.
3. **Read the shared conventions of the spec file** (its §0: shell, shared components, state vocabulary, instrumentation). Every page in that file inherits them, and the per-page spec does not repeat them.
4. **Read the page's spec block** (search the file for `## <ID>` or `### <ID>`): goal, primary action, layout top to bottom, components and states, mobile, accessibility, data and open questions.
5. **Check the decision register** (`09_decision_register.md`, search for the page ID). For any open decision that touches the page, draw the recommended option, or a clearly labelled placeholder, and annotate it with the decision number (D-xx).
6. **Open the cited evidence**, and only that. Citations such as `mercor/31` mean `../app_screens/mercor/31_…`; `mercor_work.md §2` means a teardown section; `screenshots/<company>/<slug>` means a public capture. Take the pattern, never the look, copy or names.
7. **Draw it**:
   - at 390px and 1440px;
   - with every state the spec lists (empty, loading, error, pre-live variant for gated commitments);
   - with the light "paper" mood for practitioner and marketing pages, and the dark "lab" mood for lab, research and Ledger pages.
8. **Annotate**: every number with its Ledger metric ID; every commitment line with "gated by C#"; every decision point with its D-number.
9. **Check before sign-off**:
   - strings linted against the playbook lexicon and banned-word list;
   - text contrast at least 4.5:1, including meta text;
   - the page works with JS off;
   - one primary CTA verb per audience;
   - the trade-dress question: "could this be mistaken for Mercor, Handshake, Outlier or Labelbox?"

**Prompt template for a design agent** (one page per run):

> Visualise page `<ID> <name>` of the [Company] blueprint. Use the foundation in `blueprint/01_recommendation_and_architecture.md` §3, the shared conventions (§0) and the `<ID>` spec block in `blueprint/<file>`, and the open decisions for `<ID>` in `blueprint/09_decision_register.md` (use the recommended option and label it). Produce desktop (1440) and mobile (390) frames for the default state, plus the states the spec lists. Use placeholder copy from the playbook lexicon only. Do not reproduce any competitor's colours, type, art or copy.
