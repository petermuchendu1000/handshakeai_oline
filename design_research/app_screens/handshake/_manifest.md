# Handshake AI: logged-in and onboarding screens (public sources)

Collected 2026-10-08. 65 images. Everything comes from public pages: the Handshake AI Help Center (live and Wayback snapshots), the App Store listing, YouTube thumbnails, and one third-party review blog (remowork.life). Nothing was fetched from behind a login.

HC = `https://support.joinhandshake.com/hc/en-us/articles/`. The live HC dates are each article's `updated_at`. WB = a Wayback Machine snapshot of the article, with the snapshot timestamp given.

Cleanup on this pass: I deleted `30_referral_scenarios_table.png` and `31_fraud_red_flags_table.png` because they are help-centre text tables, not UI. I deleted `71_yt_thumb_access_restricted_geo.jpg` because it is a clickbait thumbnail for getting around geo-restrictions. I added App Store screenshots 72–74 and a help-centre chatbot screenshot (75). Number 07 was never saved because it duplicated 05.

## Image table

| File | Screen / step in journey | Source URL | Date | What it shows |
|---|---|---|---|---|
| 01_apply_connect_school.png | Sign-up: connect school (optional) | HC 32244754462615-Apply-to-the-Handshake-AI-Fellowship | 2026-10 | Centred single-column card with a pale green-to-lime gradient header and the lime "H" app icon. "Students and alumni, connect to your school" with 4 check-circle benefits, a "Find school" search field, a disabled grey Continue button and a "Skip for now" text link. Friendly, low-pressure tone. |
| 02_apply_phone_verification.png | Sign-up: phone OTP | same | 2026-10 | Modal on a dimmed background: country-code select and mobile number field, then two optional SMS opt-in checkboxes (informational vs promotional, kept separate). TCPA legal copy and a full-width black "Verify with SMS" button. |
| 03_apply_confirm_work_authorization.png | Sign-up: work authorization | same | 2026-10 | 3-step tab stepper at the top ("Phone 1m · Work auth 1m · Expertise 2m") with a time estimate on each step. Purple "H" icon. Three dropdowns: US work authorization, CPT/OPT sponsorship, H1B sponsorship. Black Next button. |
| 04_apply_expertise_and_terms.png | Sign-up: expertise profile + ToS | same | 2026-10 | Long single form: résumé upload (50 MB max), field-of-background typeahead, current role, school, highest education, graduation date, LinkedIn URL, country, "how did you hear about us", optional referral code, and a ToS/Privacy/Contractor Agreement checkbox. Dense and small-type. |
| 05_apply_finish_setting_up_profile_checklist.png | Post-apply dashboard / waiting room | same | 2026-10 | Top tabs "AI work · Projects · Payments · Referrals". Hero "We're finding a project for you. While you wait, complete these steps…". Checklist card with "Required" pills: Verify identity, Set up payout method, Turn on text updates, Download app. Each row has a one-line benefit subtitle. |
| 06_idv_verify_identity_entry.png | Project onboarding card: Confirm identity | HC 42380125481495-Identity-Verification-How-It-Works | 2026-10 | "You're on the way to earning" card: 3-step horizontal progress (Complete onboarding → Start tasking, earn money → Do more tasks, earn more) with a 3D glass sparkle illustration. Below it, rows with time estimates (Confirm identity 2m, Payments and tax setup 5m, Project Terms 2m). Later rows are locked with padlocks; the Verify button is highlighted in red. |
| 08_idv_persona_begin_verifying.png | IDV: Persona consent | same | 2026-10 | Persona-hosted modal branded with the Handshake H. Illustration of ID cards, two blocks of biometric/consent legal text, a "Begin verifying" button, a language picker and a "Secured with Persona" footer. |
| 09_idv_persona_country.png | IDV: ID country | same | 2026-10 | Large heading "What country is your government ID from?", a country dropdown and a black Select button. |
| 10_idv_persona_upload_photo_id.png | IDV: ID type | same | 2026-10 | List picker with icons: Driver License / State ID / Passport / Permanent Resident Card. |
| 11_idv_persona_qr_code_handoff.png | IDV: desktop→mobile handoff | same | 2026-10 | "Continue on another device": a QR code plus a copyable perso.na short link, "No app download is required". |
| 12_idv_persona_front_of_id.png | IDV: capture front of ID | same | 2026-10 | Illustration placeholder and a full-width camera button. |
| 13_idv_persona_take_photo.png | IDV: camera capture review | same | 2026-10 | Mobile camera viewfinder with corner guides, a lighting tip toast, and "Use this photo" / "Retake photo" buttons. |
| 14_idv_persona_selfies.png | IDV: selfie intro | same | 2026-10 | "Take a couple photos… match them up to your ID". Face illustration, a Continue button and a "Continue on another device" link. |
| 15_idv_persona_done.png | IDV: success | same | 2026-10 | "Thanks, you're all set!" with a large lime check circle and a Done button. |
| 16_phone_verification_help.png | Phone verification (help-article version) | HC 38194045308695-Phone-number-verification-for-Handshake-AI | 2026-10 | Same OTP screen as 02, shown as a full page with the purple H icon instead of a modal. |
| 17_background_check_entry.png | Project page: background review step | HC 42342406385815-Understanding-the-Background-Check-Process | 2026-10 | Full desktop shell. Left nav (Explore, Jobs, Inbox, Feed, AI showcase, Events, People, Employers, AI work), top tabs, Support link, bell with badge. Project detail column: title, $XX/hr, joined date, "Not eligible for OPT/CPT", description, "How to onboard" / "Onboarding instructions" links, "Earn up to $300 per referral" card with copy-link. Right column has the "You're on the way to earning" card with a "Background review 2m · Verify" row. |
| 18_background_check_getting_started.png | Background check: Persona intro | same | 2026-10 | Persona "Getting started" with a collage illustration of an annotation tool and a "Begin verifying" pill button. |
| 19_background_check_email.png | Background check: email | same | 2026-10 | "What is your email address?" with a single field and a pill Continue button. |
| 20_background_check_just_the_basics.png | Background check: PII | same | 2026-10 | "Just the basics": first, middle and last name, birthdate (M/D/Y), SSN mask, address autocomplete. Casual copy ("Nothing fancy"). |
| 21_background_check_screening.png | Background check: FCRA consent | same | 2026-10 | "Background Screening – Consent Overview": stacked step accordions (Disclosure, State/Local notices, Authorization, Step 4…) and an agreement checkbox with Continue. |
| 22_background_check_submitted.png | Background check: done | same | 2026-10 | "Information Submitted" with a green check circle and Done. |
| 23_time_tracking_task_timer.png | Task submit: time confirmation | HC 32263198491031-Time-tracking-for-Handshake-AI-Fellowship-projects | 2026-10 (img from 2025) | "Task complete!" card: time this session 00:06:02, time remaining 02:53:58, and an "Your activity" bar (active/inactive segments). "Confirm time" button, "Edit time" link, and legal copy saying the confirmation is a formal work submission that sets hourly pay. |
| 24_time_tracking_adjust_time.png | Task submit: edit time | same | 2025–26 | Modal "Adjust the time spent for this submission only" with hours/minutes/seconds fields and Cancel/Update. |
| 25_payout_setup_payout_method.png | Payout: entry from checklist | HC 36935929970711-How-to-set-up-Stripe | 2026-10 | The waiting-room checklist (as 05) with "Set up payout method – Required" outlined in red. Completed items are struck through with grey checks. |
| 26_payout_lets_get_started.png | Payout: tax + payout steps | same | 2026-10 | "Let's get started": 2-row card (Tax details 5m with a "Set up tax details" button; Payout method 5m, locked). |
| 27_payout_tax_details.png | Payout: tax form (embedded) | same | 2026-10 | "Tax details – Set up your tax info securely through our tax partner without leaving Handshake AI". Legal name, email, country, address, state, postal code, country of tax residence. |
| 28_payout_start_payout_method.png | Payout: tax processing → payout | same | 2026-10 | Tax row shows a spinner ("Processing your verification…"); the Payout method row is now active with "Start setup", highlighted. |
| 29_payout_confirm_continue_to_stripe.png | Payout: Stripe handoff | same | 2026-10 | "Set up your payout": prefilled name and email, locked country, "Continue to Stripe setup". |
| 32_settings_personal_info_entry.png | Settings index | HC 44035272115607-Update-Personal-Information-on-Your-Profile | 2026-10 | Settings list of cards with icon, title and subtitle: Personal info, Account access, Privacy, Work authorization, Calendar export. Red annotation arrow. |
| 33_settings_personal_info_form.png | Settings: personal info | same | 2026-10 | Name fields, preferred name, language select, optional demographic info (gender, race chips) marked "Hidden from employers", "Save changes". |
| 34_ai_skills_studio_home.png | AI Skills Studio home (Handshake app overlap) | HC 43389121455255-What-is-AI-Skills-Studio | 2026-10 | Left nav with "AI Skills Studio" highlighted. Featured mission gradient cards (OpenAI/Notion), a partner grid (Clay, Figma, Google, Notion, OpenAI, Replit, Slack, SNHU) with mission counts, and an "Explore by topic" grid with 3D icons. |
| 35_ai_skills_studio_launch_instructor.png | AI Skills Studio: voice AI instructor | HC 43389166936599-How-do-I-complete-a-mission-in-AI-Skills-Studio | 2026-09 | Dark gradient hero "Build Your Daily Digest", a glass orb avatar, a "Launch AI Skills Instructor" button and the disclosure "Audio recorded and transcribed… deleted within 30 days". |
| 36_ai_skills_studio_submit_project.png | AI Skills Studio: submit project | HC 43389244796823-Submit-Your-Project-from-a-Mission | 2026-10 | "Share to your profile & stand out": project title, link/upload, preview image dropzone, description (0/500) with a reflective prompt, a "Share to Showcase" checkbox (earns badge), Publish / Previous step. |
| 37_ai_skills_studio_allow_microphone.png | AI Skills Studio: mic permission | HC 43389313430295-Troubleshooting-AI-Skills-Studio | 2026-09 | Chrome mic-permission prompt over the full-screen voice-agent canvas (orb, mute/pause controls). The URL shows `app.joinhandshake-staging.com/learn/...`. |
| 38_legacy2025_create_account_move.png | Legacy auth: MOVE Fellowship login | WB 20251016201321 of HC 32244754462615 | 2025-10 | Dark teal hero, "WELCOME TO THE MOVE FELLOWSHIP" in condensed lime type, "Log in or create account" glass card (Google / GitHub / email). |
| 39_legacy2025_enter_email.png | Legacy auth: email | same | 2025-10 | Same hero, "Continue with email" card with a lime Continue button. |
| 40_legacy2025_enter_code.png | Legacy auth: OTP | same | 2025-10 | "Code sent to your email" with 6 boxed digits and a lime Log in button. Passwordless. |
| 41_legacy2025_login_handshake_ai.png | Legacy auth (earlier, light) | WB 20250621052017 of HC 32244754462615-Apply-for-Handshake-s-MOVE-Program | 2025-06 | Light split layout: "Train AI. Get paid. Work remotely." with 5 checkmarks ("No AI experience needed", "Free AI Trainer certification"…) and a login card. |
| 42_legacy2025_enter_email_handshake_ai.png | Legacy auth: sign up with email | same | 2025-06 | Email step of the light flow. |
| 43_legacy2025_verification_code.png | Legacy auth: code | same | 2025-06 | 6-digit OTP step. |
| 44_legacy2025_whats_your_name.png | Legacy onboarding: name | same | 2025-06 | Bare "What's your name?" form. |
| 45_legacy2025_select_state.png | Legacy: profile gate | same | 2025-06 | "Please Complete Your Profile Before Beginning Onboarding": state code + last name, "Update Profile". |
| 46_legacy2025_personal_information.png | Legacy application wizard 1 | same | 2025-06 | Card form: legal first/last name, secondary email, state, "authorized to work in US?" Yes/No toggle chips. Back/Next. |
| 47_legacy2025_personal_info_v2.png | Legacy wizard 1 (v2) | WB 20251016201321 | 2025-10 | Same form, filled, with grey selected chips. |
| 48_legacy2025_education_details.png | Legacy wizard 2: education | WB 20250621052017 | 2025-06 | Highest education, currently pursuing (chips), university, core area of study, optional subdomain expertise, repeatable "Share your work" URL list. |
| 49_legacy2025_education_details_v2.png | Legacy wizard 2 (v2) | WB 20251016201321 | 2025-10 | Restyled version of 48. |
| 50_legacy2025_languages_availability.png | Legacy wizard 3: availability | WB 20250621052017 | 2025-06 | "Available 10–15 h/week?" Yes/No/Maybe, language + proficiency pair, free-text referrer name, Submit. |
| 51_legacy2025_upload_resume.png | Legacy: résumé upload | WB 20250621052017 and 20251016201321 | 2025 | Dashed dropzone "Drop your resume here or browse files – PDF only". |
| 52_legacy2025_referral_code.png | Legacy wizard 3 (v2) | WB 20251016201321 | 2025-10 | Availability form with a 6-character referral code field in place of the free-text referrer name. |
| 53_legacy2025_start_assessment.png | Legacy onboarding checklist | WB 20250621052017 | 2025-06 | "Your onboarding checklist": Assessment (active), then locked Interview, "Setup payments on Deel", "Verify your identity on Deel". Disabled "Complete Onboarding" button. |
| 54_legacy2025_your_application_status.png | Legacy application checklist | WB 20251016201321 | 2025-10 | "Your application to Handshake AI": Upload résumé (Get started, ~5 min), then locked "Record a video cover letter", "Verify your identity", "Setup payments". |
| 55_legacy2025_completed_application.png | Legacy post-submit status | WB 20251016193544 of HC 32244169079703-Next-Steps-After-Applying | 2025-10 | "Welcome to Handshake AI": 4 icon rows (How it works, rolling invites; Getting started, paid training exercise; Stay updated by email; Check spam). |
| 60_payments_dashboard_total_paid.png | Payments dashboard (mobile web) | https://remowork.life/blog/handshake-ai-review-pay-rates-legit-and-how-to-get-started | 2026 | ai.joinhandshake.com on mobile: "Payments" dropdown nav, KPI tiles (Awaiting payout $2,603.08, Total paid $10,200.48, Tasks this week 102, Hours 40:30) with info icons, project/month filters, earnings bar chart. |
| 61_projects_list_pay_rates_task_limit.png | Projects list | same | 2026 | Blue info banner "Pay shown here is an estimate. Final pay is based on time spent actively tasking in Multimango". Current/Past toggle. Project cards (Hedgehog – Evals $17/hr; Escher $20/hr + $120/accepted task with a "You have a task limit" strip and a 0:00 of 24:00 timer; Hedgehog with "Onboarded steps 3 of 4" progress). View project / Start task / Continue buttons. |
| 62_dashboard_open_opportunities_125hr.png | AI work dashboard: projects + open opportunities | Third party. The previous run did not record the URL; it is not on the remowork page. | 2026 | `ai.joinhandshake.com/fellow/projects`: Your projects (Project Touchstone $125/hr), "Open opportunities" (PhD Expertise; QGIS Specialists $125/hr) with avatar stacks ("4K more earning") and "Submit interest". Right rail: payout KPIs, Update your profile, "Spot suspicious activity" warning card, "Refer and earn up to $700". |
| 63_email_project_invite_lizard.png | Email: project invite | remowork.life (as 60) | 2026-02-04 | Gmail view of a notifications@m.ai.joinhandshake.com email "Join Project Lizard": $30/hr, a "View Project" button, a bullet summary and a warm tone. |
| 64_payout_deel_email.png | Email: Deel payout (legacy payroll) | remowork.life (as 60) | 2025-12-31 | Deel "You've been paid!" email: paid by HANDSHAKE AI SOLUTIONS LLC, funds in Handshake US Balance, "Withdraw now". |
| 65_account_under_review_transcript.png | Trust & safety: account under review | remowork.life (as 60) | 2026 | Modal "Your Handshake AI account is under review… irregular activity". Asks for an online profile, transcript, institution letter or portfolio by email to hai-policy@; may require re-verification. "Got it" button. |
| 68_yt_dashboard_projects_tab_invited_checklist.jpg | AI work dashboard: invited state | YouTube thumbnail https://www.youtube.com/watch?v=s2LkcvEeBLo | 2026 | Real desktop screen: "You've been invited" hero card (Project Hedgehog $17/hr, +113K avatars, View invite), Your projects (Manuscript-II $30/hr with "Task limit" pill; Vertex $85/task with "1 step left" progress). Right rail: $0.00 KPIs and a "Get more out of Handshake AI" checklist with struck-through completed items. |
| 69_yt_thumb_project_page_onboarding_checklist.jpg | Project page + onboarding (thumbnail) | https://www.youtube.com/watch?v=fmOv80oWBAo | 2026 | Creator thumbnail embedding the project page: description, session times, "Join onboarding session", FAQ / Assessment Hub / How to task links, onboarding card (Confidentiality agreement ✓, Confirm identity, Project Terms, Project assessment 10m). |
| 70_yt_thumb_assessment_passed.jpg | Assessment result (thumbnail) | https://www.youtube.com/watch?v=QCC4IB8AV0g | 2026 | Clickbait thumbnail with a laptop showing "You passed the assessment! This task type will now be available to you in the drop-down", with "Go to project" / "Go to dashboard". |
| 72_appstore_ios_ai_work_opportunities.jpg | Mobile app: AI work tab | App Store, https://apps.apple.com/us/app/handshake-jobs-new-careers/id1220620171 (listed as "Handshake: Jobs & AI work") | 2026 | "Earn through AI PROJECTS". AI work screen: hero card "Earn, learn & test the limits of AI" (up to $150/hr, 3 numbered benefits, Sign up), Opportunities list (Computer Science Expert up to $65/hr; Game Developer up to $125/hr). Bottom tab bar Jobs / AI Skills / Feed / Earn / Inbox. |
| 73_appstore_ios_ai_skills_studio.jpg | Mobile app: AI Skills Studio | same | 2026 | "This month's challenges" carousel, Featured Missions (Google, Slack), Explore by partner. |
| 74_appstore_ios_jobs_tab_bar.jpg | Mobile app: Jobs (shows the Earn tab) | same | 2026 | Jobs feed with filters. Included mainly for the 5-tab IA where AI work ("Earn") is a first-class tab. |
| 75_support_help_center_chatbot.png | Support: help-centre AI chatbot | WB 20250621045756 of HC 32047940747415-Best-Practices-Leveraging-the-Help-Center-Chatbot | 2025-06 | Chat transcript with the Handshake H bot avatar, timestamps, "Show 1 log entry" disclosures and a "read more" source link. This is the EDU-side example; Fellows reach the same widget through "Support". |

## Reconstructed end-to-end Fellow journey (current, 2026)

1. **Discover**: marketing page or opportunity listing (see `/screenshots/`). The mobile app's Earn/AI work tab also shows "Opportunities" (72).
2. **Create account**: passwordless email OTP or Google/GitHub SSO. Only the 2025 legacy versions have images (38–43); the current 2026 login screen has none.
3. **Connect school** (optional, skippable) (01).
4. **Phone OTP** with separate SMS opt-ins (02, 16).
5. **Work authorization** (CPT/OPT/H1B) (03).
6. **Expertise + résumé + ToS** in one long form (04). In 2025 this was a 3-card wizard plus a résumé dropzone (46–52).
7. **Application status / waiting room**: "We're finding a project for you" checklist (05; legacy 53–55). *Gap: no image of a rejection or waitlist state.*
8. **Video cover letter / AI interview** (2025 flow, locked step in 54). *Gap: no image. The help-centre attachments were not archived.*
9. **Identity verification** via Persona: consent → country → ID type → QR handoff → ID capture → selfie → success (06, 08–15). Account-review escalation (65).
10. **Payout + tax**: embedded tax form → Stripe Connect handoff (25–29). Legacy Deel payroll (53, 64).
11. **Project invite**: email (63) → dashboard "You've been invited" (68) → open opportunities with "Submit interest" (62).
12. **Project onboarding**: "You're on the way to earning" stepper with confidentiality, ID, background check, terms and assessment (06, 17, 69). Background check via Persona with FCRA consent (17–22).
13. **Training / guidelines / assessment**: onboarding instructions link, Assessment Hub, live onboarding session (69), pass screen (70). *Gap: no guidelines viewer, training module or assessment question UI.*
14. **Task workspace** (tasks run in a separate tool, "Multimango", per 61). *Biggest gap: no annotation, RLHF, side-by-side or rubric UI images are public.*
15. **Time tracking / submission**: per-task timer with active/inactive bar, confirm or edit time (23–24). Task limits and timers on project cards (61).
16. **Reviewer / QA feedback and disputes**. *Gap: no images.*
17. **Earnings / payments dashboard**: KPI tiles + chart (60, plus the right rail in 62 and 68).
18. **Referrals**: "Refer and earn up to $300/$700" cards with a copy-link button (17, 62). *Gap: no dedicated Referrals tab image.*
19. **Settings / profile** (32–33). **Support**: chatbot (75) and Support link in the header (17).
20. **Upskilling (Handshake overlap)**: AI Skills Studio missions with a voice AI instructor, project submission and a Showcase badge (34–37, 73).
21. **Offboarding / project removal**. *Gap: no images.*
22. **Client / lab side** (data delivery, eval reports). *Gap: nothing public.*

## Notable UX patterns

- **Checklist-driven onboarding everywhere.** The waiting room, project onboarding and payout setup all use a vertical checklist. Each row has a title, a one-line benefit and a time estimate ("2m", "5m"). Future steps are padlocked, finished ones are struck through, and mandatory ones carry a "Required" pill. This is the core pattern of the product.
- **Earning-oriented framing.** "You're on the way to earning" uses a 3-step progress bar (Complete onboarding → Start tasking → Do more tasks, earn more) with a 3D glass sparkle illustration. Pay sits on every project card ($/hr, $/task, bonuses).
- **Vendor flows feel native.** Persona (IDV and background check) is skinned with the Handshake H and lime accents. Tax collection is embedded ("without leaving Handshake AI"); only the final payout step hands off to Stripe, with a confirmation screen in between.
- **Desktop-to-mobile handoff** for camera steps: a QR code plus a short link, "no app download required".
- **The time-tracking contract is explicit.** Confirming time is described as the formal work submission. An activity bar shows active vs inactive time, and edits are scoped "for this submission only".
- **Visual system.** Black primary buttons, white cards with 1px borders, lime (#D9F56B-ish) brand accent, purple H for the AI program, condensed display type for marketing moments, and generous whitespace.
- **Social proof in the marketplace.** Avatar stacks with "+22K more earning" on opportunity cards.
- **Trust & safety is surfaced in the UI.** A "Spot suspicious activity" card on the dashboard and help-centre red-flag guidance, because there are many fraud/impersonation problems (account sales on Reddit).
- **Integrated with the Handshake career network.** The AI work tab sits inside the main Handshake app nav (Jobs, Feed, Inbox, Events) and the mobile 5-tab bar has "Earn". Fellows' work can be showcased on their profile.

## Strengths

- Very clear "what's next" at every stage, with time estimates that make the effort feel small.
- Phone, work-auth and expertise steps are short and cheap to fill in. The stepper shows minutes per step.
- Consent and legal copy is placed at the right moment: SMS opt-ins split informational vs promotional, FCRA steps listed, and a biometric retention period (3 years) stated.
- Pay transparency on cards (rate, per-task bonus, task limits, session timer), plus a banner that sets expectations ("pay shown is an estimate").

## Pain points

- **Fragmented tooling.** Tasking happens in a separate tool (Multimango), payments moved from Deel (2025) to Stripe (2026), and IDV and background checks run through Persona. Users see many brands and handoffs.
- **Heavy verification stack** (phone + Persona ID + selfie + background check with SSN + possible manual document review, 65). That is a lot of friction before any pay, and "account under review" messages are vague ("irregular activity").
- **Long waiting room.** "We're finding a project for you" gives no ETA or queue position. Legacy copy tells users to check spam for invites.
- The expertise form (04) is long and small-type, with résumé upload buried at the top. It mixes required and marketing fields ("how did you hear about us").
- Many states depend on email (invites, payouts), which creates phishing risk and explains the heavy anti-scam messaging.
- Rate volatility (the dashboard says it overrides emails) and task limits can frustrate earners.

## Biggest gaps (no public images found)

Task/annotation workspace (Multimango), guidelines and training viewer, assessment question UI, AI interview / video cover letter recorder, reviewer/QA feedback and dispute flow, dedicated Referrals tab, notifications centre, offboarding, and any client/lab-side screens.
