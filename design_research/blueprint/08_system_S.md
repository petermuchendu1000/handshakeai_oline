# [Company] Product Design Blueprint, Part 8: System pages (S-01 … S-30)

*Stage 2 page specifications · 8 October 2026 · Internal working document*

**Scope.** Every system page in sitemap §2.7 of `blueprint/01_recommendation_and_architecture.md` (hereafter **[01]**): authentication (S-01–S-05), errors and service states (S-06–S-12), legal and corporate utility pages (S-13–S-23), and email / notification systems (S-24–S-30). 30 pages: 21 MVP, 8 v1, 1 v2, as in [01] §2.8. Page IDs, routes and priorities are unchanged from [01].

**Citation convention** (as [01]): `mercor_work.md §3` = teardown file + section; `app_screens/mercor/71_…` = logged-in evidence image; `screenshots/mercor/<slug>` = public capture. Paths relative to `/home/user/handshakeai_oline/design_research/`. Playbook = `competitor_research/Positioning and messaging playbook.md`; [VE] = `analysis/voice_experts.md`; [VL] = `analysis/voice_labs.md`. Commitments are cited as C1–C22 (playbook §3.4).

**Copy rule.** Placeholder copy below is *direction*, not final strings. It uses the playbook lexicon (§5.1) and is linted against the avoid list (§5.2) and the counsel list in §10.2 (no "employee", "staff", "hiring", "promotion", "dismissal", "severance" in practitioner copy; "staff" is allowed only on S-22 Careers, which is about actual employees). Any line that states a commitment carries **[gated by C#]** until the Commitment Register (A-27) marks it live.

---

## 0. Shared system conventions (apply to all 30 pages)

These are defined once here so each spec below can reference them instead of repeating them.

### 0.1 Three system shells

| Shell | Used by | Chrome | Notes |
|---|---|---|---|
| **Auth card shell** | S-01–S-05, S-10 (re-auth), S-11 | Paper (`#FAF9F6`) full-viewport ground, no glow or gradient (contrast with Mercor's lavender radial glow, `screenshots/mercor/work_mercor_com_login__desktop.jpg`). Wordmark top-left (links to `company.com`), "Help" text link top-right. Centred card 440px wide, radius 8, 1px `line` border, no shadow. Footer strip: Terms · Privacy · Practitioner agreement · Status · language selector | One card component with an optional **context tab** attached to its top edge (the reusable "reason you're here" slot from `mercor_work.md §3` Adopt), re-skinned: `surface-sunk` fill, `ink-900` text, 1px `line`, not a tinted indigo tab |
| **Error / state shell** | S-06–S-09, S-11 | Global header of the domain the user is on (marketing nav on `company.com`, app rail on `app.`, client nav on `labs.`) so the user is never stranded (fixes `mercor_work.md §7` "no logo, no nav" dead end). Content block left-aligned in a 640px column, starting at the 2/12 column on desktop | Every state answers four things in this order: **what happened → is my work / pay safe → what to do now → who to ask**. Two exits minimum. No illustration (contrast with the isometric sailboat in `app_screens/alignerr/50_error_theres_been_a_glitch.png`); a 24px line icon in the relevant status colour |
| **Document shell** | S-13–S-21 (legal hub), S-22, S-23 | Marketing header (CTA *hidden* on legal routes; contrast with Outlier putting an orange conversion pill above legal text, `outlier.md §5`). 3/9 grid: left sticky **legal-hub nav** (pattern from `handshake_other.md §7`), right reading column 72ch, serif H1, Public Sans 17/1.65 body, left-aligned (never justified; Mercor's justified mobile text "rivers", `mercor_core_2.md §J1`) | See §0.3 |

### 0.2 State vocabulary (shared components)

- **Status line**: one line under every H1 on system pages, e.g. "Your work is saved · Work log paused at 00:41:12". Uses the four Good Standing colours from [01] §3.3 only for their meaning (`standing` = safe/paid, `notice` = pending/attention, `review` = informational, `restricted` = blocked/error).
- **Exit pair**: one primary button (Ledger Navy, rectangular, radius 6) + one secondary text link. Never two primaries.
- **Reference code**: every error and every email carries a short copyable reference (`ERR-7F3K`, `MSG-2210-…`) in JetBrains Mono, so support can trace it without the user describing the problem.
- **Human route**: "Contact a person" (E-53) with the current human response SLA shown as a Ledger figure (e.g. "Median first reply: 4 h, last 30 days"). AI assistance, where offered, is labelled as AI (`app_screens/mercor/80_email_melvin_ai_support_reply.png` precedent).

### 0.3 The legal document template (one template, S-13–S-21)

Fixes the three failures every competitor shares (no TOC, no plain summary, no change log; `mercor_core_2.md §J`, `outlier.md §5`, `alignerr.md §8`, `handshake_other.md §7`):

1. **Doc header**: eyebrow "Legal" (small caps) → serif H1 → meta row: *Effective date* · *Last updated* (ISO-unambiguous format "8 Oct 2026", one format sitewide; Mercor mixes MM/DD/YY and long form, `mercor_core_2.md §J1`) · *Version v3.2* · *Applies to* (audience chip: Practitioners / Labs / Everyone) · actions: Download PDF · Print · Compare with previous version.
2. **"In plain words" summary box** (`surface-sunk`, 1px `line`, max 8 bullets): what this document does, what you agree to, the three things most people want to know. Labelled "This summary helps you read the document; the full text below is what applies."
3. **What changed** strip (collapsible): last 3 versions with date + one-line change + link to the diff view.
4. **Body**: numbered H2 sections with stable anchors (`#s7-pay`), each optionally preceded by a one-paragraph **plain-language aside** in a left-ruled callout (2px `review` rule). Clause headings are bold, **never underlined** (underlined H2s read as links, `outlier.md §5`; bold-underline titles, `handshake_other.md §7`). Mandatory capitalised legal notices (arbitration, warranties) are rendered as a bordered callout in sentence case where counsel permits, or in caps at 15px with 1.6 leading inside the callout when counsel requires caps (contrast `mercor_core_2.md §J2` 12-line caps block). No check-mark bullets on clauses (`mercor_core_2.md §J1`).
5. **Right-hand (≥1280px) or inline (below) "On this page" TOC** with scroll-spy; on mobile, a sticky "Contents" button opening a bottom sheet.
6. **Contact block** at the end: a role address (legal@, privacy@, never a named person; `mercor_core_2.md §J1`), postal address, the legal entity name exactly as on contracts (Outlier's entity-name drift, `outlier.md §5`).
7. **Footer of doc**: "Previous versions" archive link (every version kept and linkable).

**Legal-hub nav groups** (left rail, same on every legal page): *For everyone* (S-13 Terms, S-14 Privacy, S-17 Cookies, S-19 Accessibility) · *For practitioners* (S-15 Practitioner agreement, Practitioner privacy (S-14 §2), M-11 Work log policy, S-20 Referral terms) · *For labs* (S-16 Client terms, S-16 DPA, S-18 Subprocessors) · *Security* (S-21 Responsible disclosure, M-32 Trust centre). Practitioner documents sit next to privacy, as `handshake_other.md §7` recommends.

**Build rules.** All legal pages are static, SSR, readable with JS off (P7). No CMS shortcodes can render raw (Outlier's visible `[cookie-preferences]`, `outlier.md §5`): the build fails on any unresolved `[...]` token or drafting placeholder such as "[ten]" (`mercor_core_2.md §J1`). Strings are linted for banned words.

### 0.4 Email and notification foundation (S-24–S-30)

Defined fully in S-24. The single rule from [01]: **every message points to an in-app page that holds the full facts; the message is a pointer plus a summary, never the only record.** This answers the abrupt email-only ending pattern (`app_screens/mercor/81_email_project_concluded_offboarding.png`) and the phishing exposure of email-dependent flows (`app_screens/handshake/_manifest.md` pain points).

### 0.5 Instrumentation defaults

Every system page emits `page_view` with `page_id` (S-xx), `referrer_page_id`, `auth_state`, `device_class`, and for states `error_code` + `reference_code`. Every exit is tracked as `exit_click{target}`. Dead-end rate (sessions that end on an S-page with no exit click and no back navigation within 30 s) is a top-line health metric reviewed weekly; target < 5% for S-03, S-06, S-07, S-11.

---
## A. Authentication (S-01 … S-05)

Flow position: `company.com` CTA / email link / deep link → **S-01** (or S-05 when gated) → S-02 → (S-03 if the link fails) → S-04 if MFA is on or required → destination (`next=` target, else E-15 Home for practitioners, L-01 for lab users, E-01/E-02 for new accounts).

---

### S-01 · Sign in / sign up (single entry)

| | |
|---|---|
| **Route** | `/auth` on `app.company.com` (lab users reach the same page from `labs.company.com/auth`, which pre-selects SSO discovery) |
| **Audience** | Everyone: new practitioners, returning practitioners, lab users, Referees, ops staff (ops is redirected to SSO-only on `ops.`) |
| **Priority** | MVP |
| **Entry points** | Header "Sign in" on all marketing pages; "Apply" on M-05 when the visitor has no session (E-01 form collects name + email inline, then hands off here for verification only); email links when the session is gone; S-05 gated routes; S-10 re-auth |
| **Exits** | S-02 (email sent) · Google OAuth → destination · SSO (SAML/OIDC) → IdP → destination · S-04 (if MFA) · back to `company.com` |

**Goal.** Get anyone into the right account in one step without making them decide whether they are "signing up" or "logging in". **Primary action:** "Continue" (with email).

**Layout (desktop, Auth card shell, card 440px centred on 12-col grid, top at 18vh).**
1. *(Optional)* **Context tab** attached to the card top. Empty on plain `/auth`; filled by S-05 or by the `reason` param (e.g. "Sign in to see your pay statement for 1–15 Oct").
2. **Card heading** (serif, 24px): direction "Continue to [Company]". Sub-line (ink-700, 16px): "We'll email you a sign-in link. No password to remember."
3. **Email field**: visible label "Email address", `autocomplete="email"`, `inputmode="email"`, placeholder empty (label is the label). Inline validation on blur only.
4. **Primary button** full-width "Continue". **One** button: the server decides new vs returning (fixes the Login/Sign up fork on a single field, `mercor_work.md §3`; `screenshots/mercor/work_mercor_com_verify_ip__desktop.jpg`). No shimmer or animated sheen.
5. Divider "or".
6. **Continue with Google** (outline, full width). **Single sign-on** text button ("Use your organisation's single sign-on") shown on every route and breakpoint (Mercor shows Okta only on some routes, `mercor_work.md §3`). Clicking it swaps the email field to "Work email" and runs domain discovery.
7. **Consent microcopy** below the card (14px, ink-700, wraps inside the 16px gutter on mobile; Mercor's edge-to-edge line, `mercor_work.md §3`): direction "By continuing you agree to the Terms and the Privacy notice. Applying to a brief? Read the Practitioner agreement first." All three are links to S-13 / S-14 / S-15 (C19: the agreement is visible before application).
8. **Reassurance strip** under the card (new; Mercor has "no why-Mercor reassurance, no support link, no route back", `mercor_work.md §3`): three short items in one row, ink-700, 14px: "Every qualification we ask for is paid [gated by C1]" · "Notice and reasons before any engagement ends [gated by C2, C4]" · "Need help? Contact a person". Hidden on lab (`labs.`) routes, replaced by "SSO and SCIM supported · Security overview →" (M-32).
9. Footer strip (shell).

**Server logic (designer must know).**
- Email known + magic-link → S-02. Email known + domain enforces SSO → redirect to IdP with a one-line interstitial "Your organisation signs you in with [IdP name]". Email unknown → S-02 with `new=true` copy (account is created only when the link is clicked, so no orphan accounts).
- Do not reveal whether an address has an account (enumeration protection): S-02 copy is identical for both, apart from the line "If this is your first time, the link will start your profile."
- Passkeys (v1): if the browser offers a passkey for this origin, show "Sign in with a passkey" as the first option above the email field.

**Components and states.**
| State | Behaviour |
|---|---|
| Default | As above; focus on email field on desktop only (not on mobile, to avoid keyboard jump) |
| Loading | Button shows inline spinner + "Sending link…"; field disabled; 10 s timeout → error state |
| Invalid email | Inline error under field, `restricted` text, icon + words ("Check the address: it needs an @ and a domain"); `aria-describedby` |
| Rate-limited | Inline notice: "We've sent several links in the last 10 minutes. Check your inbox or try again at 14:32." Shows the actual time, not a countdown (P5) |
| SSO not configured for domain | "We couldn't find single sign-on for example.org. Use email instead, or ask your admin to set it up." |
| Google OAuth cancelled / failed | Return to S-01 with a dismissible `notice` banner and the reference code |
| Region blocked at sign-up (IP or declared country) | Never at this step: eligibility is decided on country of residence later and routed to S-11, not inferred silently from IP |
| JS off | Plain form POST works; Google/SSO become links |

**Competitor patterns combined.**
- Take the passwordless email + Google card and the attachable context slot from Mercor (`mercor_work.md §3`; `screenshots/mercor/work_mercor_com_login__desktop.jpg`).
- Take enterprise SSO from Mercor `/verify-ip` (Google + Okta) but make it consistent across routes.
- Take 6-digit code fallback from Handshake's legacy passwordless flow (`app_screens/handshake/40_legacy2025_enter_code.png`) — see S-02.
- **Deliberately different:** one Continue button; no animated gradient; no glow background; reassurance + human route on the card; legal links include the practitioner agreement, not only ToS/Privacy.

**Differentiators surfaced (as commitments).** C19 Plain Contract (agreement linked before you start); C1 and C2/C4 in the reassurance strip [gated]; C15 implied by the "minimum data" sign-up (email only).

**Mobile (390px).** Card becomes full-width with 16px gutters, no border (sits on paper). Heading 22px. Card starts at 72px from top so Google and SSO stay above the fold on 390×844 (Mercor pushes Google below the fold, `mercor_work.md §3`). Reassurance strip stacks as three lines. Buttons 48px tall.

**Accessibility.** Single `<form>` with `<label for>`; error announced via `aria-live="polite"`; focus ring 2px `action` at 2px offset; Google button meets 4.5:1 text contrast; no reliance on colour for the SSO/email switch (button text changes). `lang` attribute follows the selected language. Respect `prefers-reduced-motion` (no motion anyway).

**Instrument.** `auth_start{method: email|google|sso|passkey}`, `auth_new_vs_returning`, time from S-01 view to authenticated session, drop-off per step, SSO discovery hit rate, OAuth failure codes, rate-limit hits, % of sign-ups arriving with `next=` (deep-link share).

**Open questions.**
1. Do we allow password accounts at all (some institutional users block magic links in corporate mail scanners that pre-click links)? Recommendation: no passwords; offer the 6-digit code and passkeys instead.
2. LinkedIn sign-in for practitioners (it pre-fills E-02)? Privacy and C15 minimal-data review needed.
3. Is Google allowed for lab users, or SSO-only per organisation policy (set in L-21)?

---

### S-02 · Magic link / code sent

| | |
|---|---|
| **Route** | `/auth/check-email` |
| **Audience** | All |
| **Priority** | MVP |
| **Entry** | S-01 Continue; S-03 "Send a new link"; S-10 re-auth |
| **Exits** | Link click in email → (S-04) → destination · code entry → destination · "Use a different email" → S-01 · "Resend" (same page) · Help → E-53 / M-16 |

**Goal.** Tell the user exactly where to look and give a fallback that works when the link fails or opens on another device. **Primary action:** enter the 6-digit code (the link is the passive path).

**Layout (Auth card shell).**
1. Icon (mail, 24px, `review`), serif H2 "Check your email".
2. Line: "We sent a sign-in link and a 6-digit code to **a••••@example.org**" (partially masked; "Not you? Use a different email" link inline).
3. **Code input**: 6 separate boxes acting as one field (`autocomplete="one-time-code"`, paste fills all; pattern from `app_screens/handshake/40_legacy2025_enter_code.png`). Auto-submits on the sixth digit; "Continue" button remains for explicitness.
4. **Helper list** (ink-700, 14px): "The link works for 15 minutes and only once" · "Opened the email on your phone? Enter the code here instead" (cross-device) · "Emails come only from **no-reply@mail.company.com**. We never ask for your password, bank details or ID by email." (phishing guard; Handshake's email-dependence creates phishing risk, `app_screens/handshake/_manifest.md` pain points).
5. **Resend** text button, disabled for 30 s with a static label "You can resend at 14:32" (no ticking countdown, P5).
6. "Didn't arrive?" disclosure: check spam / corporate filters / add sender; then "Contact a person" with SLA.

**States.** Waiting (default) · Code invalid (inline error, boxes keep digits, focus to first wrong box; after 5 wrong codes, invalidate and route to resend) · Code expired → inline "This code has expired. Send a new one" · Resent (toast "New link and code sent. The previous ones no longer work.") · Link clicked on another device while this tab is open → this tab polls (every 5 s, max 15 min) and shows "Signed in on another device. Continue here?" with a button (requires same-browser confirmation to avoid session-fixation) · Email provider deep links (v1): "Open Gmail / Outlook" buttons when the domain matches.

**Patterns combined.** Mercor magic link (`mercor_work.md §7` `/m/finishSignIn` confirms the flow) + Handshake 6-digit OTP (`app_screens/handshake/40_…`). **Different:** both paths offered at once; explicit sender address and anti-phishing line; masked address; no ticking timer.

**Differentiators.** C15 (minimum data; we never ask for sensitive data by email) stated as policy [gated by C15].

**Mobile.** Code boxes 44×52 px each; numeric keypad (`inputmode="numeric"`). "Open mail app" button (iOS/Android intent) shown above the code field on mobile only.

**Accessibility.** The 6 boxes are a single labelled group with one accessible name "6-digit code"; screen readers get one input (visually split via CSS), not six. Status changes announced politely. Do not auto-advance focus in a way that traps backspace.

**Instrument.** Link vs code completion share, cross-device completion rate, median time to complete, resend rate, invalid-code rate, "didn't arrive" opens by email domain (detect corporate filter problems).

**Open questions.** Link lifetime 15 min vs 60 min (institutional mail delay)? Should we support SMS codes as a fallback (cost, SIM-swap risk)? Recommendation: no SMS for auth; phone is for E-09 verification only.

---

### S-03 · Link expired or already used

| | |
|---|---|
| **Route** | `/auth/link-expired` (also handles malformed or missing tokens: `?reason=expired|used|invalid|missing`) |
| **Audience** | All |
| **Priority** | MVP |
| **Entry** | Clicking a stale magic link; clicking any tokenised email action (confirm, unsubscribe, verify) whose token is bad |
| **Exits** | Primary "Send a new link" (re-sends to the same address, no retyping) → S-02 · "Sign in with a different email" → S-01 · "Contact a person" → E-53 · if already signed in in this browser: "Go to Home" |

**Goal.** Recover the user in one click and say why it happened. **Primary action:** "Send a new link".

**Layout (Auth card shell, no context tab).**
1. Icon (`notice`), serif H2 that names the cause: "This sign-in link has expired" / "This link has already been used" / "This link is incomplete" (Mercor's generic "Something went wrong", `mercor_work.md §7`, and its dead-end "Confirmation link missing" with no button, `screenshots/mercor/work_mercor_com_shortlist_confirm__desktop.jpg`).
2. One-sentence cause + fix: "Links work for 15 minutes and once only, to keep your account safe. We can send a fresh one to a••••@example.org."
3. Primary button "Send a new link" (token carries the address hash, so no retyping). Secondary link "Use a different email".
4. If the reason is `used` and there is a live session in this browser: replace primary with "You're already signed in · Go to Home".
5. If the original link was an *action* link (e.g. accept an offer, confirm a standards change): a line "After you sign in we'll take you back to **Offer: Clinical review engagement**" so the action is not lost (`next` preserved).
6. Footer: reference code + "Contact a person".

**States.** expired · used · invalid/missing (copy: "Part of this link is missing. This sometimes happens when an email app breaks a long link. Send a new one or sign in."; primary still works if we can derive the address, else primary becomes "Sign in" → S-01) · too many attempts (send disabled until a stated time) · sent (inline confirmation then auto-navigate to S-02 after 1 s, with link).

**Patterns.** Cause + fix + two exits from Mercor `/m/finishSignIn` (`mercor_work.md §7`). **Different:** specific headline; one-click resend without retyping; the original destination is preserved; branded shell with nav (never a text-only dead end).

**Mobile.** Same as S-01. Primary is full-width, 48px.

**Accessibility.** H2 receives focus on load so screen readers hear the cause first.

**Instrument.** Reason distribution, resend-to-success rate, time since email sent at the moment of click (tunes link lifetime), share of action links (vs sign-in links) that hit S-03.

**Open questions.** Should action links (e.g. "Accept offer") ever perform the action without a session? Recommendation: never; they always go through auth and then a confirmation screen.

---

### S-04 · MFA setup and challenge

| | |
|---|---|
| **Route** | `/auth/mfa` (challenge) · `/auth/mfa/setup` (enrol) · `/auth/mfa/recovery` (use a recovery code) |
| **Audience** | All; **required** for lab users with data access, Referees with access to client content, all ops staff; optional (recommended) for practitioners, required when they hold an active engagement on a high-security client tier |
| **Priority** | MVP |
| **Entry** | After S-02 for enrolled accounts; E-50 Settings → Security "Turn on two-step sign-in"; forced enrolment interstitial when an org policy (L-21) or engagement tier requires it |
| **Exits** | Success → destination · "Use a recovery code" → recovery · "Lost access to your device and codes?" → identity-recovery request (E-53 category "account access", human-handled) · Cancel setup (only if not required) → destination |

**Goal.** Add a second factor without locking anyone out. **Primary action:** "Verify" (challenge) / "Turn on" (setup).

**Layout: setup (wizard in the Auth card, widened to 520px, 3-step mini rail at top: "1 Choose method · 2 Connect · 3 Save recovery codes", each with "about 1 min").**
1. **Choose method**: Passkey / security key (recommended, listed first) · Authenticator app · (no SMS). Each option is a radio card with one plain line on what it is.
2. **Connect**: for an app: QR (200px) + "Can't scan? Enter this key" disclosure showing the key in mono with a Copy button (pattern from `app_screens/alignerr/03_mfa_secure_account_qr.png`, which hides it behind "Trouble scanning?"), then a 6-digit code field to confirm. For a passkey: platform prompt, then name the device.
3. **Save recovery codes**: 10 single-use codes in a mono 2×5 grid; actions Copy all · Download .txt · Print. A checkbox "I've stored these somewhere safe" gates "Finish" (pattern from `app_screens/alignerr/04_mfa_recovery_code.png`, which shows one code in a truncated field; we show all ten, fully visible, and say each works once).
4. Done state: "Two-step sign-in is on" + list of methods + "Manage in Settings → Security".

**Layout: challenge.** Card heading "Confirm it's you"; 6-digit field or passkey button; "Remember this device for 30 days" checkbox (not offered on ops or where org policy forbids); links "Use a recovery code" · "Use another method".

**States.** Wrong code (inline, count not shown; lockout after 10 for 15 min with stated time) · clock drift tolerance handled server-side · last recovery code used → banner after sign-in "You have no recovery codes left. Create new ones" · forced enrolment interstitial: explains *why* ("The engagement you joined handles confidential client material, so two-step sign-in is required. It takes about 2 minutes.") and offers "Set up now"; work is not blocked mid-brief — the requirement applies from next sign-in · recovery request submitted: "A person will review this within 1 business day. For your security we'll ask you to verify your identity again." (SLA shown).

**Patterns.** Alignerr/Labelbox QR + code + recovery-code gate (`app_screens/alignerr/03`, `04`). **Different:** passkeys first, no SMS factor, all ten codes visible, time estimate per step, a human recovery path with SLA (lockout is a Standing-relevant harm: a practitioner locked out cannot be paid on time).

**Differentiators.** Pillar 5 "secure by structure" made visible to labs (MFA enforced on client-data roles) [gated by C16 where claimed as part of the security programme]. C5: "Locked out? Your pay keeps running on schedule while we restore access" [gated by C5].

**Mobile.** QR is pointless on the same phone: on mobile, the Connect step leads with "Open authenticator app" (otpauth:// link) and the key, QR hidden behind a disclosure.

**Accessibility.** QR always paired with a text key; codes grid is a list in reading order; download produces plain text; time-out not used on the challenge screen (WCAG 2.2.1).

**Instrument.** Enrolment rate by role, method mix, lockouts per 1k sign-ins, recovery-code usage, human recovery volume and resolution time, forced-enrolment abandonment.

**Open questions.** Require MFA for all practitioners at MVP? (Security vs friction; recommendation: required only for high-security engagements and all lab/ops roles, nudged elsewhere.) Hardware key policy for ops.

---

### S-05 · Gated route with context

| | |
|---|---|
| **Route** | `/auth?next=<path>&ctx=<context-id>` (rendered when any signed-in route is requested without a session) |
| **Audience** | All |
| **Priority** | MVP |
| **Entry** | Deep links from emails (S-25–S-28), marketing links into the app (e.g. "See your Practice Record"), shared links (Referee review link, lab invites), bookmarks after session expiry |
| **Exits** | Auth (S-01 → S-02) → `next`; "Learn about this first" → the matching public explainer page; back to `company.com` |

**Goal.** Explain what's behind the wall and why it's worth signing in, then sign in. **Primary action:** "Continue" (same card as S-01).

**Layout (desktop: two-column variant of the Auth shell; 5/12 card + 6/12 preview, 1px gutter rule between).**
- **Left: the S-01 card** with the **context tab** filled from a registry keyed by route, e.g.:
  - `/pay/statements/:cycle` → "Sign in to see your pay statement for 1–15 Oct"
  - `/offers/:id` → "Sign in to review your offer"
  - `/standing/notices/:id` → "Sign in to read a notice about your engagement" (neutral wording; no outcome in the tab, since it may be seen by others)
  - `/record` → "Sign in to open your Practice Record"
  - `labs.…/projects/:id/deliveries/:batch` → "Sign in to download delivery batch 14"
  - Unknown route → "Sign in to continue"
- **Right: preview panel** (new; Mercor's gated routes give "no preview or context", `mercor_work.md §3`): a static, non-personal illustration *made of our own components* (a greyed Pay statement table, an offer's Terms chip row, a Record entry with seal) with a 2-line caption and a link "How pay works →" (M-10) / "How Good Standing works →" (M-07) / "What the Practice Record is →" (M-09). Never shows personal data before auth.
- If the link carried an invite (lab member invite, Referee invite): the tab shows the inviter's organisation and role ("Northwind Labs invited you as a reviewer") and the email field is pre-filled and locked.

**States.** Known context · unknown context (generic) · invite (pre-filled) · invite expired (→ S-03 variant "Ask Northwind Labs' admin for a new invite") · already signed in as a different account ("You're signed in as a••@x.org. This link is for b••@y.org." → Switch account).

**Patterns.** Mercor's attached context banner (`screenshots/mercor/work_mercor_com_verify_ip__desktop.jpg`, "You need to be signed in to continue") made specific; preview concept is ours. **Different:** every gated route explains itself; no logged-out exposure of the real authenticated shell over skeletons (Mercor's `/refer/connections` shows the shell under a scrim to logged-out visitors, `mercor_work.md §4`).

**Differentiators.** The preview panels show Good Standing, Pay statement and Practice Record components, so the promise is visible at the wall [gated by C2, C5, C11 for any caption that states them].

**Mobile.** Preview panel collapses to a 1-line "What's this?" disclosure under the card (card first; never push the form below the fold).

**Accessibility.** Context tab text is part of the form's accessible description (`aria-describedby`), so screen-reader users hear why they are here. Preview image has alt text describing the feature, not decorative.

**Instrument.** Gated views by `ctx`, auth completion per `ctx`, "Learn first" clicks, invite acceptance rate, wrong-account switches.

**Open questions.** Should notices about ending an engagement ever be linked from email at all, or only "You have a new notice in [Company]" (privacy of shared inboxes)? See S-26.

---
## B. Errors and service states (S-06 … S-12)

All use the Error / state shell (§0.1): the domain's own chrome stays; content answers *what happened → is my work and pay safe → what now → who to ask*.

---

### S-06 · 404 (page not found)

| | |
|---|---|
| **Route** | `*` (any unmatched path on `company.com`, `app.`, `labs.`) |
| **Audience** | All |
| **Priority** | MVP |
| **Entry** | Broken or old links, retired brief slugs, mistyped URLs, links from press and forums |
| **Exits** | Search → results · "Open briefs" (M-04 / E-16) · "Help centre" (M-16 / E-52) · Home · "Report this broken link" |

**Goal.** Get the visitor to what they were most likely looking for. **Primary action:** search (field focused on desktop).

**Layout (12-col; content 2/12 → 8/12).**
1. Eyebrow "404"; serif H1 direction "We can't find that page".
2. One line naming the path ("`/briefs/clinical-rev-2025` isn't here.") and, when we know why, the reason: *retired brief* ("This brief closed on 3 Sept 2026. Its panel is still open." + link to the panel's notify page M-19); *moved page* (301s should handle it; if not, "This page moved to …"); *private Practice Record link revoked* ("The owner has stopped sharing this record").
3. **Search field** (site-wide: briefs, help, legal, Ledger) with 3 suggestions computed from the URL tokens (e.g. tokens "clinical", "review" → "Clinical Medicine briefs", "How reviews work").
4. **Three link cards** in a row (audience-aware by domain): Practitioners: Open briefs · How it works · Help. Labs (`labs.`/lab pages): Your projects · Security overview · Contact your account team. Each card: 20px icon, title, one line.
5. Footer row: "Report this broken link" (one click, sends referrer + path, then "Thanks, we'll fix it") · reference code.

**States.** Signed-in vs signed-out (app 404 keeps the rail; signed-out marketing 404 keeps the marketing nav) · retired-brief variant · revoked-record variant · lab 404 (never reveal whether a project ID exists in another org: same 404 for "not found" and "no access", wording "This page doesn't exist or you don't have access. Ask your organisation admin.").

**Patterns.** Alignerr/Labelbox error page "Helpful links" list (`app_screens/alignerr/50_error_theres_been_a_glitch.png`) as a pattern; Mercor's need for "cause + fix + two exits" (`mercor_work.md §7`). **Different:** no illustration; specific reasons for retired briefs (which is where most of our 404s will come from because briefs close); search first.

**Differentiators.** Retired-brief variant routes to the panel waitlist with the published expected wait (C7) [gated by C7].

**Mobile.** Single column; search full-width; cards stack; "Report" stays visible without scrolling at 390×844.

**Accessibility.** `<title>` "Page not found · [Company]"; H1 focused; HTTP 404 status (not soft-404) for SEO; search labelled.

**Instrument.** 404 by path pattern and referrer (fix top-20 weekly), search-from-404 success, retired-brief 404 → M-19 conversion, broken-link reports.

**Open questions.** Keep retired brief pages live as "closed" (410-style page with facts) instead of 404 for SEO and Ledger history? Recommendation: yes — closed briefs stay as read-only M-05 pages marked "Closed", which makes this 404 rarer.

---

### S-07 · 500 / something broke

| | |
|---|---|
| **Route** | Rendered in place for any 5xx or unhandled client error (no route change); full-page variant for server errors, inline/section variant for a failed module |
| **Audience** | All |
| **Priority** | MVP |
| **Entry** | Server error, upstream (payments, ID vendor) failure, client exception |
| **Exits** | Retry · Status page (S-12) · Contact a person (with the reference pre-attached) · Home |

**Goal.** Say honestly that it's our fault, protect the user's work and money, and offer a retry. **Primary action:** "Try again".

**Layout (full-page variant).**
1. 24px icon (`restricted` outline), serif H1 direction "Something broke on our side". (Mercor's toast "Error fetching user data, contact support" over a stuck skeleton, `app_screens/mercor/79_error_fetching_user_data_home.png`, gives no state of the user's data.)
2. **Safety line** (status line component, `standing` colour) — always present and always truthful, chosen by context:
   - Workspace: "Your draft was saved at 14:21. Your Work log is paused, not lost."
   - Pay pages: "This is a display problem. Your pay schedule is not affected."
   - Submission POST failed: "Your submission did **not** go through. Your answers are still here." (never claim safety we can't verify)
3. Primary "Try again" (re-runs the request; exponential back-off, button shows "Trying…"). Secondary "Check service status" → S-12 (and, if there's an open incident affecting this component, an inline incident card: title, started time, last update, "Follow updates").
4. "Still stuck? Contact a person" with reference code pre-filled in the message.
5. Technical detail disclosure (collapsed): reference code, time, component. No stack traces.

**Section variant.** A failed module (e.g. the earnings chart on E-29) renders a bordered box at the module's size: "We couldn't load your pay chart. Your statements below are unaffected." + Retry. Rest of the page keeps working (never blank the whole page for one module; P7).

**States.** First failure · repeated failure (after 3 retries: stop auto-retry, suggest status page) · known incident (incident card) · offline detected (hand over to S-09) · auth lost (hand over to S-10).

**Patterns.** Labelbox's status-page + support + home links (`app_screens/alignerr/50_…`). Alignerr's "Error loading interview / Try again" (`app_screens/alignerr/10_zara_interview_error_loading.png`) for retry. **Different:** the safety line about work and pay; incident linking; section-level degradation instead of full-page failure; no illustration.

**Differentiators.** C5 (pay is unaffected by display errors; payout runs are independent of the app) and C1 (time lost to our outages is paid Work log time) [gated by C1, C5].

**Mobile.** Same content; primary full-width; technical details hidden by default.

**Accessibility.** Errors announced via `role="alert"` once (not on every retry); retry button keeps focus; no colour-only meaning.

**Instrument.** Error rate by component, retry success rate, status-page click-through, contact-from-error volume, "safety line" variant shown (audit that it was true).

**Open questions.** Policy for paying Work log time lost to our outages: automatic credit (recommended, ties to C1) or on request?

---

### S-08 · Maintenance

| | |
|---|---|
| **Route** | Served by the edge for the affected host during planned maintenance; banner variant in-app before it starts |
| **Audience** | All |
| **Priority** | v1 |
| **Entry** | Any request during a maintenance window; advance banner from 72 h before |
| **Exits** | Status page (S-12) · Subscribe to updates · Public site (stays up; maintenance never takes down `company.com` legal/help pages) |

**Goal.** Tell people when it will be back and what it means for their work and pay. **Primary action:** "Get notified when we're back".

**Layout.** H1 direction "We're doing planned maintenance". Facts list (Ledger-figure style, mono times, user's time zone + UTC): *Started* · *Expected back* · *What's affected* (e.g. "Workspace and Pay pages. Help and public pages are available."). Safety line: "Work log time is not counted during maintenance, and no brief deadlines fall inside this window — we've moved them." Subscribe (email/push) · Status page link.

**Advance banner (in-app, 72 h → start).** `notice` banner at the top of app pages: "Planned maintenance Sat 11 Oct, 02:00–04:00 your time. Brief deadlines in that window move by 2 hours." Dismissible per session; repeated on the day. Also on W-01 before starting a brief that cannot finish before the window.

**States.** Upcoming (banner) · in progress · overrunning ("Taking longer than planned. New estimate 05:00.") · finished (banner "We're back" for 1 h).

**Patterns.** Status-page linking from Labelbox (`app_screens/alignerr/50_…`). No competitor evidence of maintenance UX; ours. **Different:** deadlines automatically shifted and said so; pay schedule protection stated.

**Differentiators.** C5 on-time pay ("payout runs never fall inside maintenance windows") [gated by C5]; C3 Rule Lock spirit — no deadline changes without notice.

**Mobile / a11y.** Banner is a `region` with label, not an `alert`; times in text, not only icons.

**Instrument.** Requests during windows, subscription rate, overruns, briefs auto-rescheduled.

**Open questions.** Who owns the "no payout run in a maintenance window" rule (Finance ops vs Engineering)?

---

### S-09 · Offline / poor connection (workspace)

| | |
|---|---|
| **Route** | No route: a state layer on W-01–W-05 (and, lighter, on any app page) |
| **Audience** | Practitioners and Referees in the workspace |
| **Priority** | v1 |
| **Entry** | `navigator.onLine=false`, failed autosave, or > 5 s request latency |
| **Exits** | Automatic recovery when online; "Keep working offline" (default); "Download a copy of my draft" |

**Goal.** Let the practitioner keep working with no fear of losing work or paid time. **Primary action:** none needed — "Keep working" is the default; the UI informs.

**Layout.**
1. **Connection pill** in the workspace header next to the Work log meter: states *Saved* (ink-500, check) → *Saving…* → *Offline: saved on this device* (`notice`) → *Reconnecting…* → *Synced* (`standing`, fades after 3 s). Never red, never flashing (P5).
2. **Inline bar** under the header after 10 s offline: "You're offline. Your answers are saved on this device and will sync when you reconnect. Your Work log is paused at 00:41:12 and resumes when you're back — the paused time is noted, not lost." Link "What counts as Work log time?" (M-11).
3. **Submit button** while offline: label changes to "Submit when online" — it queues the submission with a visible "Queued" chip; on reconnection we validate and submit, then show W-06. If the brief's deadline passes while offline, the queued submission is still accepted with its local timestamp (server checks plausibility).
4. **Conflict state** (same brief edited on two devices): side-by-side choice "Keep this device's version / Keep the other / Compare".

**States.** Online · flaky (slow saves: pill says "Saving is slow; we'll keep trying") · offline < 10 s (pill only) · offline ≥ 10 s (bar) · reconnecting · synced · conflict · storage full (rare: "Download a copy" becomes primary).

**Patterns.** None of the competitors show offline handling; Handshake's active/inactive bar (`app_screens/handshake/23_…`) and Mercor/Insightful timers (`app_screens/mercor/52_…`) are what we deliberately replace with the calm Work log meter ([01] §3.3). **Different:** paused-not-lost Work log; queued submission; no idle penalty.

**Differentiators.** C1 Whole-Time Pay and C9 Output, Not Keystrokes: offline time is not treated as idleness or misconduct [gated by C1, C9].

**Mobile.** Pill becomes an icon + short word in the compact header; bar sits above the verdict rail bottom sheet.

**Accessibility.** State changes announced politely ("Offline. Your work is saved on this device."); do not steal focus; queued state has text, not only an icon.

**Instrument.** Offline incidents per brief-hour, max offline duration, queued submissions and their success, conflicts, data-loss reports (target 0).

**Open questions.** Client confidentiality: may draft content be cached on device for high-security engagements? If not, the offline state for those briefs must say "This brief can't be stored on your device. Reconnect to continue; your time is paused." (needs security sign-off per client tier).

---

### S-10 · Session expired mid-brief

| | |
|---|---|
| **Route** | Modal over the current page (no navigation) |
| **Audience** | Practitioners, Referees (also lab users on long forms) |
| **Priority** | MVP |
| **Entry** | Session token expires or is revoked while a page with unsaved or in-progress state is open |
| **Exits** | Re-authenticate inline → same screen, same state · "Sign in as someone else" (discards local state after confirmation) |

**Goal.** Re-authenticate without losing work or time. **Primary action:** "Sign in to continue".

**Layout (modal 480px; page behind is dimmed but visible so the user sees their work is there).**
1. H2 direction "Please sign in again to keep going".
2. Safety line: "Your answers are saved. Your Work log paused at 00:41:12 and will resume after you sign in." (truthful variants as S-07).
3. Inline compact S-01: email pre-filled and locked; primary "Send sign-in code"; code field appears in the same modal (no tab switch); passkey button if enrolled; MFA challenge in-modal if required.
4. Why: "For your security we sign you out after 12 hours, or sooner on shared devices." (link to E-50 sessions).

**Pre-expiry warning.** 5 min before a scheduled expiry during an active brief: unobtrusive `notice` toast "You'll be asked to sign in again in about 5 minutes. Stay signed in" (one click extends if policy allows). No countdown digits.

**States.** Expired · revoked from another device ("You signed out of all devices from Settings at 14:02") · org policy forced re-auth (labs) · re-auth success (modal closes, toast "Welcome back. Everything is as you left it.") · re-auth as a different account (state discarded after a confirm dialog listing what will be lost).

**Patterns.** None captured among competitors (Mercor shows a toast + stuck skeleton, `app_screens/mercor/79_…`). **Different:** in-place re-auth, explicit time preservation.

**Differentiators.** C1 (time preserved) [gated by C1].

**Mobile.** Full-screen sheet instead of modal; code field uses `one-time-code` autofill.

**Accessibility.** Focus moves into the modal and is trapped; Escape does nothing destructive (modal stays until resolved or "Sign in as someone else"); WCAG 2.2.1 timing: the pre-expiry warning offers extension.

**Instrument.** Expiries during active briefs, re-auth success rate, work-loss reports, extension clicks.

**Open questions.** Session length for practitioners (12 h sliding vs 30 days with device trust)?

---

### S-11 · Region not supported

| | |
|---|---|
| **Route** | `/unavailable?country=XX&reason=…` |
| **Audience** | Visitors and applicants whose country of residence is not (yet) supported, or who are in a sanctioned location |
| **Priority** | MVP |
| **Entry** | M-13 eligibility checker "not yet"; E-01/E-02 when declared country of residence is unsupported; E-08 work-authorisation step; never inferred from IP alone (VPN/travel false positives) |
| **Exits** | Primary "Join the waitlist for [country]" → M-19 / M-13 waitlist · "Check another country" (M-13) · "I live somewhere else" (correct residence) → back to the step · "Why isn't my country supported?" (FAQ anchor) · Contact a person |

**Goal.** Turn a dead end into an honest "not yet" with a next step. **Primary action:** "Join the waitlist".

**Layout (Error shell on marketing chrome; 8/12 column).**
1. Serif H1 direction "We can't engage practitioners in [Country] yet".
2. **Reason, specifically** (one of): *We don't yet have a legal entity or payment rail there* (+ "We've had 412 requests from [Country]; we publish the list of countries we're working on" — Ledger figure, as-of date) · *Local rules on contractor classification are under review* (C20) · *Sanctions law prevents us from working there* (plain, non-negotiable; no waitlist offered; region named precisely, e.g. "Crimea, and the so-called DNR and LNR regions of Ukraine" — not the whole country, contrast `outlier.md §5` page notes).
3. **Waitlist card**: email (pre-filled if known), field of practice, "Tell me when [Country] opens" button; note "We'll email you once, when we open, plus at most one update a quarter." (C7 published expected timing where we have it: "Expected: Q2 2027" or "No date yet").
4. "Already moved, or travelling?" disclosure: we use country of *residence* for tax and contracts; working while travelling rules link to the practitioner agreement section.
5. List of currently supported countries (column-major A–Z, searchable) as a collapsed disclosure, linking to M-13 (fixes Mercor's row-major unsearchable list, `mercor_core_2.md §I`).

**States.** Not-yet (waitlist) · sanctioned (no waitlist; contact address for questions) · under classification review · already on waitlist ("You're on the list since 2 Sept. We'll email you.").

**Patterns.** Mercor supported-countries list (`mercor_core_2.md §I`) turned into search + branch, as `mercor_core_2.md` implications recommend; Outlier permitted-country table (`outlier.md §5`). **Different from Alignerr's "Location Denied… Sorry for the inconvenience" with no CTA** (`app_screens/alignerr/02_signup_location_denied.png`): reason, waitlist, correction path, and published demand count.

**Differentiators.** C7 Work-First Intake (published expected wait) [gated by C7]; C17 pay-setting method link ("When we open, pay in [Country] follows our published method") [gated by C17]; C20 classification review [gated by C20].

**Mobile.** Waitlist card directly below H1 and reason; supported list collapsed.

**Accessibility.** Country names in the page language; flags never used alone (no flags at all, to avoid political sensitivity); the combobox follows ARIA 1.2 combobox pattern.

**Instrument.** Unavailable views by country and entry point, waitlist conversion, residence-correction rate, demand by country (feeds expansion planning and the public count).

**Open questions.** Publish the request count per country (it's a commitment-like number; needs a Ledger definition)? Legal sign-off on sanction-region wording.

---

### S-12 · Status page

| | |
|---|---|
| **Route** | `status.company.com` (hosted separately from the app so it stays up when the app is down) |
| **Audience** | All: practitioners, lab users, press |
| **Priority** | v1 |
| **Entry** | S-07/S-08 links; footer "Status"; help centre; emails during incidents |
| **Exits** | Subscribe (email / RSS / webhook for labs) · incident detail · back to app · Contact |

**Goal.** One honest, current view of whether things work — **including whether pay runs are on time**. **Primary action:** "Subscribe to updates".

**Layout (Document shell variant, single column 880px, no marketing nav).**
1. **Overall banner**: "All systems working" (`standing`) / "Some systems affected" (`notice`) / "Major outage" (`restricted`), with last-checked time.
2. **Component list** grouped: *Practitioner app* (Sign-in, Briefs and workspace, Work log, Pay pages, Notifications) · *Pay runs* (see 3) · *Client portal* (Projects, Deliveries API, Data downloads) · *Public site*. Each row: name · status chip · 90-day uptime bar (daily cells, accessible as a table toggle) · uptime % (Ledger-figure style with definition).
3. **Pay runs panel** (new; no competitor publishes this; **signed-in only until A-27 marks C5 live**, then public, per `35_integration_resolutions.md` R-164): table of the next 2 and last 6 scheduled runs — *Run date* · *Covers period* · *Status* (Scheduled / Sent on time / Late by N hours / Partially late) · *Share paid on time* · *Late-payment compensation applied* (Yes/N/A). Note: "Arrival time depends on your bank or payout provider after we send." Links to M-10 pay method and E-34 late-payment log (signed-in).
4. **Active incidents** at top when present: title, affected components, timeline of updates (time-stamped, newest first), plain "What this means for you" line (e.g. "Pay is not affected" / "Work log time lost will be credited").
5. **Past incidents** (90 days) with post-incident summaries for anything over 30 min.
6. **Scheduled maintenance** list (feeds S-08 banner).

**States.** Normal · degraded · outage · maintenance · pay run late (pay row `notice`, incident auto-opened, links to compensation policy) · status provider itself down (static fallback page on a different CDN).

**Patterns.** Labelbox links a status page from errors (`app_screens/alignerr/50_…`); standard status-page IA. **Different:** Pay runs as a first-class component; "What this means for you" per incident; the on-time payment rate here uses the same definition as the Ledger (C6) so they cannot drift.

**Differentiators.** C5 Paid in Full, On Time (published schedule, late compensation shown) [gated by C5]; C6 Open Ledger (on-time payment rate definition shared) [gated by C6].

**Mobile.** Uptime bars become 30-day; pay runs table becomes cards.

**Accessibility.** Uptime bar has a data-table equivalent; status uses icon + text, not colour alone.

**Instrument.** Subscribers, incident MTTA/MTTR, traffic spikes vs support tickets, pay-run on-time rate (this *is* a Ledger metric).

**Open questions.** Is publishing aggregate pay-run timeliness publicly safe before C5 is live? **Resolved by `35_integration_resolutions.md` R-164:** the pay-runs panel is signed-in only until A-27 marks C5 live; it becomes public only then. Off-the-shelf status vendor vs our own (we need the custom Pay runs panel).

---
## C. Legal, policy and corporate utility pages (S-13 … S-23)

S-13–S-21 all use the **legal document template (§0.3)** inside the legal hub. Each spec lists only what is specific to that page; template behaviour (header meta, plain summary, What changed, TOC, anchors, PDF/print, versions, contact block, build lint) applies to all and is not repeated. Shared flow: footer "Legal" / S-01 consent line / checkout points in the app (E-01, E-17, E-18, L-03) → document → back to the originating step (a "Return to your application" pill appears when `from=` is set).

**Shared states for every legal page.** Default · *version view* (`?v=3.1`: amber `notice` banner "You're reading an older version, in force 2 Mar–7 Oct 2026. Read the current version") · *diff view* (insertions underlined in `standing` tint, deletions struck in `restricted` tint, each with a text label for screen readers) · *pending change* (banner "A new version takes effect on 1 Nov 2026. See what changes") · *translation* (courtesy translation banner naming which language governs) · print stylesheet (serif body, URLs printed after links, version + date in footer of every page).

**Shared accessibility.** Headings in strict order; TOC is a `<nav aria-label="On this page">`; plain-summary box is a labelled `<aside>`; reading level target for summaries ≈ grade 8; 17px body, 72ch max; PDF is tagged and generated from the same source.

**Shared instrumentation.** Scroll depth per section, TOC clicks (which clauses people look for), summary expand rate, PDF downloads, version-compare usage, "return to application" click-through, time on page from in-flow entries (E-01/E-17).

---

### S-13 · Terms of service

| | |
|---|---|
| **Route** | `/legal/terms` |
| **Audience** | Everyone using the website and app (role-specific terms live in S-15 and S-16 and take precedence for their audiences) |
| **Priority** | MVP |
| **Entry / exits** | S-01 consent line, footer, hub nav → S-14, S-15, S-16, S-17 via cross-links |

**Goal.** State the general rules of using [Company]'s site and app, readably. **Primary action:** none (reading); secondary "Download PDF".

**Page-specific layout.**
- **Plain summary** bullets (direction): who we are (legal entity); which document applies to you ("Practitioners: the Practitioner agreement also applies. Labs: the Client terms also apply" — two audience chips that link out); acceptable use; account security; how disputes are handled; how we tell you about changes ("At least 30 days before a change takes effect, by email and in-app notice" [gated: counsel]).
- **Order-of-precedence callout** near the top: Practitioner agreement / Client terms > these Terms > policies.
- **Dispute resolution section** rendered with a left-ruled callout and plain-language aside; if arbitration applies, an "Opt-out" sub-section with the exact steps and deadline, and the opt-out form linked (not buried in caps).
- **Changes section** mirrors the C3 spirit: no retroactive change; notice period stated.

**Patterns.** Mercor "Last updated" under H1 and anchored cross-references (`mercor_core_2.md §J2`; `screenshots/mercor/www_mercor_com_terms_of_service__desktop.jpg`); Handshake legal-hub sidebar (`handshake_other.md §7`); Alignerr contact-at-top (`alignerr.md §8`). **Different:** TOC, plain summary, precedence callout, separate documents per audience (Alignerr merges terms + privacy into `/privacy`, `alignerr.md §8`), no CTA above the text.

**Differentiators.** C19 Plain Contract tone carried into general terms; change-notice rule.

**Mobile.** "Contents" sticky button → bottom sheet TOC; summary box first; callouts full-width.

**Open questions.** Arbitration and class-waiver: does counsel want them at all given the playbook's trust positioning (and C12)? Governing law per region.

---

### S-14 · Privacy notice (+ practitioner privacy)

| | |
|---|---|
| **Route** | `/legal/privacy` (website and general) · `/legal/privacy/practitioners` (practitioner-specific; also linked from E-49) · `/legal/privacy/requests` (rights request form) |
| **Audience** | Everyone; practitioners and applicants for the practitioner notice |
| **Priority** | MVP |
| **Entry / exits** | S-01, S-17 banner, E-06 (ID verification), E-13 (screening conversation), E-49 settings → rights request form; E-49 "Download my data" |

**Goal.** Let a practitioner find, in under a minute, what we hold about them, why, for how long, and how to get it deleted. **Primary action:** "Make a privacy request" (access, correction, deletion, objection).

**Page-specific layout.**
- Two documents, cross-linked by a **segmented control at the top** "Website visitors | Practitioners and applicants" (separate notices, as Mercor does, but discoverable rather than an italic cross-reference, `mercor_core_2.md §J2`).
- **Data table** (the heart of the practitioner notice), sortable, also in the PDF: *Data* (e.g. ID document image, selfie biometrics, screening recording, verdicts you write, Work log entries, payout details, tax forms) · *Why* · *Legal basis* · *Who receives it* (named vendor categories, link to S-18) · *Kept for* (exact period, e.g. "Biometric template: deleted 30 days after verification"; Handshake states a 3-year biometric retention up front, `app_screens/handshake/_manifest.md` strengths) · *Used to train AI?* column with a plain "No" where true [gated by C15].
- **"What we never do"** box: never sell or license screening recordings or assessments; never use them to train models; no screen recording, audio or keystroke capture for routine work [gated by C9, C15].
- **Breach notification**: "We'll tell you within N hours of confirming a breach that affects you" [gated by C15].
- **Rights request form** (`/requests`): request type radio cards → identity check (signed-in users skip) → optional details → submit; confirmation shows the statutory deadline date and a reference.
- Region disclosures (GDPR, UK, CCPA/CPRA, BIPA) as accordion sections, each with the same structure.

**States.** Request submitted · in progress (tracked in E-49) · completed · deletion blocked by pay owed (explains: "We'll delete as soon as your final pay of €412 is sent on 15 Oct", mirroring E-51 and `mercor_work.md §5`).

**Patterns.** Mercor's separate website/expert notices (`mercor_core_2.md §J2`); Mercor's delete page pattern "what's deleted / kept and why / what blocks deletion" (`mercor_work.md §5`) applied to retention. Handshake's up-front biometric retention period. **Different:** data table with "used to train AI?" column; rights form built in; no merged terms/privacy.

**Differentiators.** C15 Your Data Stays Yours; C9 Output, Not Keystrokes; C5 (no deletion before pay is settled) [all gated].

**Mobile.** Data table becomes stacked cards per data type with the "Kept for" value emphasised.

**Open questions.** DPO contact and EU representative; whether Work log entries count as personal data under worker-monitoring rules in each jurisdiction (C20 interplay).

---

### S-15 · Practitioner agreement (legal copy)

| | |
|---|---|
| **Route** | `/legal/practitioner-agreement` (canonical legal text) — M-12 `/agreement` is the marketing-framed view of the same source |
| **Audience** | Prospective and active practitioners |
| **Priority** | MVP |
| **Entry / exits** | S-01 consent line, E-01 "Read the agreement" beside Apply, E-17/E-18 offer signing, E-20 onboarding Documents step; exits back to the step via "Return to your application" |

**Goal.** Publish the full agreement before anyone applies, with every key term readable in plain words. **Primary action:** "Download PDF" (outside a flow); inside a flow, "Return to your offer".

**Page-specific layout.**
- **Two-column reading mode** (≥1024px): legal text left (7/12 within the reading area), **plain-language column** right (5/12) aligned clause by clause (the M-12 pattern from [01]). Toggle "Show plain-language column" persists per viewer (localStorage, convenience only).
- **Key terms panel** at the top, as a Terms chip row + definition list: notice period and wind-down pay rule (C2) · rate lock / rule lock (C3) · reasons and review (C4) · paid in full, held-aside disputes, fraud exception stated next to it (C5) · paid qualifications (C1) · Work log policy (C9) · IP and likeness: "no perpetual likeness licence" (C19) · confidentiality that does not gag you about your own pay or treatment (playbook §10.2 NDA guidance). Each chip jumps to its clause.
- **Engagement-specific schedule** note: "Each engagement adds a short schedule (rate, hours, notice days, client sector). You'll see it on the offer before you sign." (links E-17).
- **What changed** strip is prominent here (not collapsed): changes to the agreement require notice and never apply retroactively to a running engagement (C3).

**States.** Signed-in practitioner sees "You signed v3.2 on 4 Sept 2026" chip + "Compare with current" if newer. Pending change banner with effective date and an in-app acknowledgement path (E-25).

**Patterns.** Mercor inline contract PDFs in onboarding (`app_screens/mercor/32_terms_of_work_signing.png`); Alignerr's scroll-to-accept contract viewer is the anti-pattern (Accept grey until scrolled, generated tickets; `app_screens/alignerr/16_contract_agreement_scroll_to_accept.png`) — we never gate acceptance on scroll; Handshake publishes the contractor agreement in its hub (`handshake_other.md §7`). **Different:** published before application, clause-aligned plain column, key-terms chips.

**Differentiators.** C19 Plain Contract, plus C1–C5, C9 as linked terms [all gated].

**Mobile.** Plain column becomes a per-clause "In plain words" disclosure under each clause, default open; key terms panel scrolls horizontally with a visible overflow cue (fade + "More").

**Open questions.** Counsel framing per playbook §10.2: terms of each engagement, not job benefits; wording for wind-down pay vs "severance" (must not be called severance).

---

### S-16 · Client terms and DPA

| | |
|---|---|
| **Route** | `/legal/client-terms` · `/legal/dpa` |
| **Audience** | Lab and enterprise legal, procurement, security |
| **Priority** | MVP |
| **Entry / exits** | M-32 Trust centre, M-43 scope form, L-03 SOW signing, L-20 Security, L-26 Diligence pack; exits: "Request a signed copy / redline" (contact form), S-18 Subprocessors |

**Goal.** Let a buyer's counsel evaluate our standard terms without a sales call. **Primary action:** "Download DPA (PDF / DOCX for redlines)".

**Page-specific layout.**
- Dark "lab" mood (P8), same template.
- **Summary for procurement** box: data ownership (client owns deliverables), segregation per client, no resale without consent, no training our own models on client data, breach notification SLA, audit rights, SCCs/UK addendum included, subprocessor change notice period — each line [gated by C16] where it states a commitment.
- DPA annexes (processing details, TOMs, subprocessors) as anchored sections; the TOMs annex links to M-32 controls with their *true status* ("SOC 2 Type II: in progress" if so; playbook §10.1).
- "Download formats" chip row: PDF · DOCX · plain text (pattern: Mercor brand-page format chips, `mercor_core_1.md §2`).

**States.** Signed-in lab user (from `labs.`) sees "Your organisation signed DPA v2.0 on 12 Aug 2026" and the countersigned copy link (L-20).

**Patterns.** Labelbox trust centre lists policy names with no access path (`labelbox.md §8`) — we give downloads and a request path; Outlier's DPA has no TOC (`outlier.md §5`). **Different:** procurement summary, DOCX for redlines, live link to true compliance status.

**Differentiators.** C16 Referee Standard (segregation, no resale, independence) [gated by C16].

**Mobile.** Same; downloads as full-width buttons.

**Open questions.** Do we publish standard pricing-independent client terms publicly, or only the DPA? (Recommendation: both; VL buyer criteria reward visible terms.)

---

### S-17 · Cookie policy and preferences (+ consent banner)

| | |
|---|---|
| **Route** | `/legal/cookies` (policy + preferences centre); the **consent banner** is a component on every page of `company.com` |
| **Audience** | All visitors |
| **Priority** | MVP |
| **Entry / exits** | First visit (banner); footer "Cookie preferences"; banner "Choose" → preferences |

**Goal.** Get a genuine choice recorded without blocking the page. **Primary action (banner):** two equal-weight buttons "Accept all" / "Reject non-essential", plus "Choose".

**Banner layout.**
- Desktop: a bottom-left card, 400px, 1px `line`, shadow level 1, sits *below* the hero CTA zone (never overlapping it; Mercor's cookie bar cuts across hero CTAs on desktop and owns the first mobile viewport, `mercor_core_1.md §12.4` #4, §7, §9; Outlier's OneTrust banner covers ~60% of the first mobile viewport, `outlier.md` caveats).
- Two lines of copy (direction: "We use essential cookies to run the site. With your OK we'd also measure which pages help people. No advertising cookies."), then three buttons: **Accept all** and **Reject non-essential** identical in size and style (both outline-navy; equal-weight choice, as Mercor's Reject All/Accept All, `mercor_work.md §4`), **Choose** as text link.
- Mobile: a bottom bar max 30% of a 390×844 viewport (≈ 250px), buttons side by side, page content padded so the hero CTA remains visible and tappable above it.
- No banner at all if we only use essential cookies on a page set (recommended for app domains: no analytics cookies in the app; first-party, cookieless analytics only).

**Preferences page layout.** Policy summary → **toggles per category** (Essential: always on, explained; Analytics; no Advertising category exists — say so) → table of each cookie (name, provider, purpose, duration) generated from the tag registry, never hand-maintained (Outlier's stale IE browser list and raw `[cookie-preferences]` shortcode, `outlier.md §5`) → "Save choices" → confirmation toast with what's now on.

**States.** No choice yet · choice saved (banner gone; "Cookie preferences" in footer) · GPC/DNT signal honoured (banner shows "We've applied your browser's privacy signal"), · consent expiry after 12 months.

**Patterns.** Equal-weight buttons from Mercor (`mercor_work.md §4`). **Different:** never covers hero CTA; no advertising cookies at all; registry-generated table; GPC respected.

**Differentiators.** C15 minimal data, applied to visitors [gated by C15].

**Mobile/a11y.** Banner is a non-modal `region` labelled "Cookie choices", reachable by keyboard right after the skip link; it does not trap focus; buttons ≥44px.

**Instrument.** Consent rates by choice (expect high reject; that's fine), banner interaction time, CTA clicks while banner is open (proves it doesn't block).

**Open questions.** Can we run marketing measurement fully cookieless and drop the banner entirely? (Recommendation: aim for it.)

---

### S-18 · Subprocessors

| | |
|---|---|
| **Route** | `/legal/subprocessors` |
| **Audience** | Lab security / procurement; privacy-conscious practitioners |
| **Priority** | MVP |
| **Entry / exits** | S-16 DPA, S-14 data table, M-32 Trust centre, L-20 → "Subscribe to changes" |

**Goal.** Show every subprocessor, what data it touches, and where. **Primary action:** "Get notified of changes" (email; webhook/RSS for labs).

**Layout.** Template header → **filterable table**: *Subprocessor* · *Purpose* (ID verification, payouts, email delivery, hosting…) · *Data categories* · *Whose data* (Practitioners / Client data / Both) · *Location(s)* · *Transfer mechanism* · *Added on*. Filters: whose data, purpose, region. Above the table: **"Client data" callout** — which subprocessors can ever touch client content (aim: hosting only) [gated by C16]. Below: change log (added/removed with dates) and the notice period before a new subprocessor gets client data.

**States.** Pending addition (row with `notice` chip "From 1 Nov 2026", objection window shown) · removed (struck, kept 12 months) · subscribed confirmation.

**Patterns.** Labelbox's text-only policy list (`labelbox.md §8`) improved into a structured, filterable table with change notices. **Different:** practitioner-data vendors named too (Persona/Stripe-type vendors appear in competitors' flows as embedded brands, `app_screens/mercor/_manifest.md` third parties), so practitioners see where their ID and pay data go.

**Differentiators.** C16 segregation; C15 for practitioner data [gated].

**Mobile.** Rows become cards; filters in a sheet. **A11y.** Real `<table>` with header scope on desktop; caption with as-of date.

**Instrument.** Subscribers by org, filter usage. **Open questions.** Do we name sub-subprocessors (e.g. the ID vendor's cloud)? Objection mechanism terms.

---

### S-19 · Accessibility statement

| | |
|---|---|
| **Route** | `/legal/accessibility` |
| **Audience** | All, including disabled practitioners who need accommodations |
| **Priority** | v1 |
| **Entry / exits** | Footer; E-13 screening conversation accommodation option; W-08 report-a-problem; exits → "Request an accommodation" form, E-53 |

**Goal.** State our conformance honestly and offer a working route to accommodations. **Primary action:** "Request an accommodation or report a barrier".

**Layout.** Template header → **Conformance status** (WCAG 2.2 AA target; current status per surface: Public site / Practitioner app / Workspace / Client portal, each "Conforms" / "Partially conforms" with last audit date and auditor) → **Known issues** table (issue, where, workaround, fix target date) → **Accommodations** (examples: extended time on qualifications at no penalty and paid at the same rate [gated by C1]; alternative to a voice/video screening conversation; screen-reader-friendly brief formats) → form (what you need, which step, preferred contact; response SLA stated) → assistive technology tested (NVDA, JAWS, VoiceOver, TalkBack) → enforcement/complaint route.

**States.** Form submitted → reference + SLA; tracked in E-54.

**Patterns.** None of the competitors publish one in the captures; accessibility gaps are a recurring finding (`labelbox.md` worst 4; `handshake_ai.md §12`). Mercor's interview issue grid includes accommodation (`app_screens/mercor/17_…`), which we link to.

**Differentiators.** C1 (accommodated time is paid); C8 (a person decides, so accommodation requests reach a person) [gated].

**Mobile/a11y.** This page must itself be the most accessible page on the site (audit first). **Instrument.** Requests by type, time to resolution, known-issue burn-down.

**Open questions.** Third-party audit vendor and cadence; legal exposure of publishing known issues (recommendation: publish — it's the credibility play).

---

### S-20 · Referral programme terms

| | |
|---|---|
| **Route** | `/legal/referrals` |
| **Audience** | Practitioners who refer, and referred visitors (from M-18) |
| **Priority** | v1 |
| **Entry / exits** | E-44 Referrals "Terms", M-18 invite landing footnote; exits back to E-44 |

**Goal.** Make the referral reward conditions exact and fair. **Primary action:** none (reading); "Back to referrals".

**Layout.** Template header → **"How the reward works" summary table** (one row per reward: *Trigger* e.g. "Referred practitioner completes 20 paid hours in their first engagement" · *Amount* · *Paid when* · *Paid how* (appears as a line on your pay statement E-30) · *Limits*) → eligibility → what doesn't count (self-referral, duplicate accounts) → changes: "We give 30 days' notice before changing rewards, and changes never affect referrals already made" (contrast Mercor's incentive terms that change "at any time without prior notice", `mercor_core_2.md §J1`) → disclosure rule: referrers must say they may receive a reward (FTC endorsement guides, playbook §10.2).

**States.** Programme paused (banner with date and what happens to pending rewards).

**Patterns.** Handshake labels bonus terms on invite landing (`handshake_ai.md §6`); Mercor program-rules template is the anti-pattern (check-mark bullets, unfilled "[ten]" placeholders, named personal email; `mercor_core_2.md §J1`). **Different:** reward table, notice before change, no placeholders (build lint), referral stays secondary in the product ([01] §1.4).

**Differentiators.** C3 spirit (no mid-stream changes); C5 (rewards appear on statements, never clawed back once earned except proven fraud) [gated].

**Mobile.** Table to cards. **Instrument.** Views from E-44, disputes about rewards. **Open questions.** Do referred practitioners also get anything? Tax treatment of rewards by country.

---

### S-21 · Responsible disclosure

| | |
|---|---|
| **Route** | `/security/disclosure` (+ `/.well-known/security.txt`) |
| **Audience** | Security researchers; lab security teams |
| **Priority** | MVP |
| **Entry / exits** | M-32 Trust centre, footer "Security", security.txt; exit → report form / PGP email |

**Goal.** Make it easy and safe to report a vulnerability. **Primary action:** "Report a vulnerability".

**Layout.** Template (dark lab mood) → **Safe harbour** statement in plain words → **Scope** table (in scope: `*.company.com`, API; out of scope: third-party vendors, social engineering, DoS) → **How to report** (form with fields: summary, affected asset, steps, impact; or encrypted email with PGP key fingerprint in mono + copy) → **What to expect** timeline: acknowledge within 2 business days, triage within 5, status updates every 14 days, fix targets by severity → **Recognition** (hall of thanks, opt-in; bounty if/when it exists, stated honestly: "We don't run a paid bounty yet") → **Client-data note**: never access client content beyond what's needed to prove an issue; stop and report.

**States.** Report submitted → reference + timeline; duplicate; resolved (researcher notified).

**Patterns.** Labelbox `security@` mailto only (`labelbox.md §8`); Outlier security contact buried in community guidelines (`outlier.md §5`). **Different:** structured form, safe harbour, published response times, security.txt.

**Differentiators.** Pillar 5 / C16 security programme [gated by C16]; voice_labs G2 recipe-security criterion ([VL] §G2: buyers judge security by process).

**Mobile/a11y.** Form labelled; PGP key downloadable. **Instrument.** Reports, time to acknowledge, time to fix by severity (internal). **Open questions.** Bounty platform (v1/v2)?

---

### S-22 · Careers (staff roles)

| | |
|---|---|
| **Route** | `/careers` (+ `/careers/:roleSlug` role detail, rendered from the ATS but server-side) |
| **Audience** | Job seekers for employee roles at [Company]; *mis-routed practitioners* |
| **Priority** | v1 |
| **Entry / exits** | Footer "Careers"; search; LinkedIn. Exits: role detail → ATS application; deflection bar → M-02 / M-04 |

**Goal.** Recruit employees, and send practitioners to the right place in one click. **Primary action:** "See open roles" (anchor).

**Layout (marketing light mood).**
1. **Practitioner-deflection bar** above the nav (`surface-sunk`, 14px): direction "Looking for paid expert work as a practitioner? That's not here — see open briefs →" (pattern from Mercor careers announcement bar, `mercor_core_1.md §3`; shortened on mobile as Mercor does). This is important for classification hygiene too: practitioner work is never presented as employment (playbook §10.2).
2. **Hero**: serif H1 about the mission in our own words (no superlatives; Mercor's unsourced "fastest-growing", `mercor_core_1.md §3`), lede, "See open roles".
3. **Why work here**: 3 short blocks tied to the playbook (we build the systems that make Good Standing true; we publish our numbers; we're independent) — framed for employees.
4. **How we hire**: numbered steps **with a one-line summary always visible** (Labelbox's collapsed accordion hides the process, `labelbox.md §5`), each with typical duration; "We reply to every applicant."
5. **Benefits**: real detail per tile (not label-only; `labelbox.md §5`, `handshake_other.md §3`).
6. **Open roles**: filters (Department, Location, Remote/Hybrid) with live counts; rows grouped by department: *Title · Department · Location · Type · Salary band* (Mercor's salary band on every row, `mercor_core_1.md §3`, with a rule that bands are no wider than ±25% of the midpoint) · *Posted date*. Server-rendered list (Handshake's careers page rendered blank on both viewports, `handshake_other.md §3`).
7. Closing band + footer.

**States.** No open roles in a filter ("No roles in Design right now. Get an email when one opens") · ATS down (SSR cache shows last known list with "as of" time) · role closed (role page stays with "This role is filled").

**Patterns.** Mercor deflection bar + salary bands (`mercor_core_1.md §3`; `screenshots/mercor/www_mercor_com_careers__desktop.jpg`); Handshake separates staff vs trainer roles with tabs (`handshake_other.md §3`) — we deliberately **don't** list practitioner briefs here, we deflect, so the two relationships never blur.

**Differentiators.** Ledger-style honesty (no superlatives); salary bands published.

**Mobile.** Deflection bar 1 line; filters in a sheet; rows as cards with salary band visible. **A11y.** Role list as a list of links with full context in the link name. **Instrument.** Deflection-bar clicks (measures mis-routing), applications per role, filter use. **Open questions.** Pay-band policy for non-US roles.

---

### S-23 · Brand / press kit

| | |
|---|---|
| **Route** | `/brand` |
| **Audience** | Press, partners, event organisers, labs' comms teams |
| **Priority** | v2 |
| **Entry / exits** | M-23 Press (press resources pair), footer; exits: downloads, press contact, Ledger fact sheet (M-20) |

**Goal.** Self-serve correct assets and facts. **Primary action:** "Download brand kit (.zip)".

**Layout.** Centred hero (H1, one-line lede, primary download + "Browse assets") → **label-rail + preview tile + format chips** rows (pattern from Mercor `/brand`, `mercor_core_1.md §2`): Wordmark (light/dark, assets exported on transparent backgrounds — Mercor's dark logo carries a baked-in square), Symbol, **Colours** (Ledger Navy, Brass, Paper, Ink with hex/RGB in mono and **one-click copy**, which Mercor lacks), **Type** (Source Serif 4, Public Sans, JetBrains Mono with licence links), **Usage** (clear space, minimum size, do/don't — shown, not promised; Mercor promises guidelines it doesn't show) → **Fact sheet**: 5 Ledger figures with definitions and as-of dates (from the Ledger API, never typed) → **Press contact** block (role address + response time; Mercor's brand page dead-ends without one).

**States.** Asset updated (version + date on each row). **Patterns** as cited; **different:** facts from the Ledger, copy buttons, real usage guidance, press contact.

**Differentiators.** C6 Open Ledger figures in the fact sheet [gated by C6]; C21 Open Door for press link [gated by C21].

**Mobile.** Rows become full-width tiles with chips below (Mercor's mobile works but takes 9 screens; we group logos into one carousel-free grid of 2 columns). **A11y.** Previews have alt text; colour swatches labelled with names and values. **Instrument.** Downloads by asset, press contact clicks. **Open questions.** Portrait photography release terms for press use.

---
## D. Email and notification systems (S-24 … S-30)

Flow position: an event in the product or ops console (A-08 offer, A-09 standards release, A-10 wind-down, A-16 pay run, A-22 case, A-25 appeal decision, L-15 delivery) → template from A-30 Notification template manager → channels per E-48 preferences → the user lands on the **in-app page that holds the facts** (E-xx / L-xx). Each email set below lists, per message: trigger, subject direction, body blocks, the one CTA and its destination, and channel rules.

---

### S-24 · Email: transactional template system

| | |
|---|---|
| **Route** | None (email); preview gallery at `ops.company.com/admin/templates` (A-30); public "How we email you" help article (M-16) |
| **Audience** | All recipients; built by Ops/Comms, approved by Legal for commitment-bearing templates |
| **Priority** | MVP |
| **Entry / exits** | Triggered by events; exits to in-app pages via one CTA |

**Goal.** One email shell that is calm, trustworthy, phishing-resistant and always points to the full facts in-app. **Primary action (per email):** one CTA button to the in-app page.

**Shell anatomy (600px max, single column, light by default with a proper dark-mode variant via `prefers-color-scheme`).**
1. **Preheader** (hidden preview text) = the one-sentence fact ("Your pay statement for 1–15 Oct is ready: €1,240.50").
2. **Header**: wordmark (SVG + PNG fallback, alt text "[Company]"), right-aligned **category label** in the Standing colours: *Action needed* (`notice`), *Pay* (`standing`), *Standing* (`review` for notices / reviews; never `restricted` red in an inbox — the content is serious, the chrome stays calm), *Engagement*, *Application*.
3. **Headline** (serif 24px): the fact, specific, never a thank-you headline (contrast "Thank your for your contributions to Project Nova", `app_screens/mercor/81_email_project_concluded_offboarding.png`).
4. **Facts box** (`surface-sunk`, 1px `line`): 2–5 label/value rows in mono numerals (e.g. *Engagement* · *Notice period* · *Last working day* · *Wind-down pay*). This is what makes the email useful offline and what in-app pages repeat identically.
5. **Body**: ≤ 120 words, plain sentences, lexicon only.
6. **One CTA button** (Ledger Navy, 44px tall, bulletproof HTML button) → in-app page; the full URL also printed below the button as text for anyone who prefers to type or verify it.
7. **"Is this email genuine?" line** (every email): "We'll never ask for your password, bank details or ID documents by email. You can always reach this information by signing in at app.company.com." (phishing pressure from email-dependent flows, `app_screens/handshake/_manifest.md` pain points).
8. **Human line**: "Questions? Reply to this email — a person reads replies" (if true; else "Contact a person" link with SLA). Signed by a role or a named person when the message is about the recipient's Standing (playbook: named humans).
9. **Footer**: reference code (`MSG-…`) · why you're receiving it ("Because you have an active engagement") · preferences link (E-48) · legal entity and address. **Transactional Standing and pay emails cannot be unsubscribed** (stated), but their channel can be changed; marketing emails are separate and opt-in.

**System rules.**
- Every template is linted in A-30 for banned words (playbook §5.2, §10.2) and for unresolved placeholders; any template stating a commitment shows its C# and A-27 status, and can't be activated until "live".
- **Consistency**: facts box values are rendered from the same API as the in-app page, never retyped; the email states the as-of time.
- **Suppression rules**: never send a nudge for a step already done (Alignerr's "final reminder" sent to people who'd finished, `app_screens/alignerr/58_email_final_reminder_onboarding.jpg`); dedupe across channels (if push was opened, skip the email reminder); quiet hours by recipient time zone for non-urgent messages.
- **Sender**: one sending domain (`mail.company.com`), DMARC enforced, BIMI logo (v1).
- **Localisation**: subject + body + facts in recipient language; numbers and dates in locale format with ISO date in the facts box.
- No emojis in subjects (contrast `app_screens/mercor/62_email_work_trial_submitted.jpg` 🎉), no fake urgency, no referral asks inside transactional emails (Mercor's instant-offer email ends with a referral ask, `app_screens/mercor/26_email_instant_work_offer.jpg`).

**States (deliverability).** Sent · delivered · bounced (then in-app banner "We couldn't reach your email. Check your address in Settings") · complaint · opened (tracked only via first-party click, no tracking pixels in Standing emails).

**Patterns.** Alignerr withdrawal email's facts summary (method, amount, estimated arrival + View details; `app_screens/alignerr/54_withdrawal_summary_email.jpg`); Handshake invite email with rate and summary (`app_screens/handshake/63_email_project_invite_lizard.png`). **Different:** facts box on every email, one CTA to in-app record, anti-phishing line, Standing-colour categories, lint and commitment gating.

**Differentiators.** P3 "a number is a promise" in the facts box; C4 (reasons are always in-app and in the email summary); C15 (no tracking pixels on sensitive messages) [gated].

**Mobile.** Single column by default; CTA full-width on < 480px; facts box rows stack label over value. Dark mode tested in Gmail, Apple Mail, Outlook (Mercor's dark emails show one style only, `app_screens/mercor/_manifest.md` visual language).

**Accessibility.** Semantic HTML email (`role="article"`, `lang`), real text (no text-in-images), 16px body, 4.5:1 contrast in both modes, meaningful link text, plain-text alternative part always sent.

**Instrument.** Delivery and bounce by domain, CTA click-through per template, time from send to in-app view, reply volume (human line), complaint rate, phishing reports referencing our brand.

**Open questions.** Do Standing emails show any reason detail, or only "You have a notice" (privacy of shared inboxes vs C4's "in writing")? Recommendation: reason *category* in the email, full reasons in-app, with a per-user setting to receive full text by email.

---

### S-25 · Email set: application (received, needs action, decision with reasons)

| | |
|---|---|
| **Audience** | Applicants |
| **Priority** | MVP |
| **Landing pages** | E-05 Application status, E-11/E-14 qualifications, E-06–E-10 verification steps, E-17 offer |

**Goal.** Keep applicants informed at every state with times and a named decider, and never leave a decision without reasons. **Primary action per email:** see table.

| # | Message | Trigger | Subject direction | Facts box | Body essentials | CTA → destination |
|---|---|---|---|---|---|---|
| 25.1 | Application received | E-01 submitted | "We've got your application for [Brief]" | Brief · Panel · Expected decision by (date) · Decided by (role, e.g. "Clinical Panel Lead") | Next steps with time and **paid/unpaid** per step [C1]; published expected wait [C7] | "See your application" → E-05 |
| 25.2 | Step needs action | A required step is open > 48 h | "One step left: [Step], about 10 min" | Step · Est. time · Paid at (rate) or "Takes under 2 minutes" | Why it's needed; deadline if any | "Continue" → step |
| 25.3 | Qualification ready | Panel invites to paid qualification | "Paid qualification for [Panel]: [time range], [rate]" | Rate · Estimate (range) · "If it takes longer we pay actual time, up to [cap]" [C1] · Window | What it tests; Work log on; no time pressure (P5) | "Start when ready" → E-11 |
| 25.4 | Waiting update | Every 14 days while pending, or when expected date moves | "Update on your application: decision now expected [date]" | Position in process · New expected date · Reason for delay | Honest; never "keep an eye on your inbox" filler | "See status" → E-05 |
| 25.5 | Decision: admitted | A-03 decision = admit | "You're on the [Panel] panel" | Score band · Decided by · Panel outlook (expected briefs/week, from Ledger) | What happens next; no promise of work beyond outlook [C7] | "See your panel" → E-19 / E-15 |
| 25.6 | Decision: not admitted | A-03 decision = decline | "Our decision on your [Panel] application" | **Score band** (e.g. "Band C of A–E") · Main reason category · Decided by (role) · Review route deadline | Specific reasons (from reason codes, ≥1 sentence of human-written text required by A-03), what would change the outcome, when you can reapply; "You can ask for a review" [C8, C4] | "See the reasons and ask for a review" → E-14 |
| 25.7 | Decision: waitlisted (capacity) | Qualified but panel at intake cap | "You qualified; the [Panel] panel is full this month" | Score band · Expected opening (date or "no date yet") | C7 language: we don't admit more than work supports | "See expected wait" → E-05 |
| 25.8 | Review of decision outcome | E-14 review resolved | "Outcome of your review" | Original band · Outcome · Reviewed by (role, not involved originally) | Reasoning verbatim from reviewer | "Read the outcome" → E-14 |

**Patterns combined.** Mercor "hear back within 4 weeks" explicit SLAs and the rejection email that re-engages with recommended roles (`app_screens/mercor/25_email_rejection_recommended_roles.jpg`) — we keep "other panels you qualify for" as a *secondary* link, but lead with reasons, not with flattery ("Your background suggests significant potential"). Alignerr approval email's numbered next steps (`app_screens/alignerr/57_email_application_approved.jpg`). **Different:** score band + reasons + named decider + review route in every decline (C8); paid/unpaid labels on every step (C1); no contradictory nudges (`alignerr/58`).

**Differentiators.** C1, C4, C7, C8 [all gated].

**Mobile / a11y / instrument.** Shell rules (S-24). Instrument: decline → review-request rate (healthy signal, not a failure), time-to-decision vs promised date (Ledger: time to first engagement), 25.2 completion uplift, unsubscribe attempts on transactional mail.

**Open questions.** Exact score-band scheme (A–E vs percent bands) shared with A-03 and E-14. Is a reapply cool-down allowed, and how long?

---

### S-26 · Email set: engagement (offer, standards change notice, ending notice)

| | |
|---|---|
| **Audience** | Practitioners |
| **Priority** | MVP |
| **Landing pages** | E-17 Offer, E-18 Sign, E-23 Engagement overview, E-24 Standards (diff), E-25 Notices, E-40 Ending notice |

**Goal.** Make every change to an engagement arrive with its days, its reason and its pay consequence. **Primary action:** see table.

| # | Message | Trigger | Subject direction | Facts box | Body essentials | CTA → destination |
|---|---|---|---|---|---|---|
| 26.1 | Offer | A-08 offer sent | "Offer: [Engagement], [rate]/h, about [N] weeks" | Rate (Rate Lock) [C3] · Hours/week · Length · **Notice days** · Wind-down pay rule [C2] · Client sector [C13] · Monitoring: output-only Work log [C9] · Respond by | Terms chip row as text; "Read the full terms before you accept" | "Review the offer" → E-17 |
| 26.2 | Offer reminder | 48 h before "respond by" if unopened | "Your offer for [Engagement] is open until [date]" | Same facts | No pressure language; declining has no effect on Standing | "Review the offer" → E-17 |
| 26.3 | Engagement starts | Onboarding complete | "[Engagement] starts [date]" | Start · First brief available · Contacts · Standards version | | "Open the engagement" → E-23 |
| 26.4 | **Standards change notice** | A-09 release | "Notice: [Engagement] standards change on [date]" | Effective date · **Grace period** · Reason · What changes (3 bullets) · Affects past work? ("No") [C3] | Changes never apply retroactively; old version applies until effective date | "See what changed" → E-24 diff |
| 26.5 | Rate or hours change | A-08 change (only upward rates mid-engagement; hours changes with notice) | "Change to your hours on [Engagement] from [date]" | Old → new · Effective date · Notice days · Reason | Rate reductions are not possible mid-engagement [C3]; if a *new* engagement pays less it's labelled as such | "See the notice" → E-25 |
| 26.6 | **Ending notice** | A-10 wind-down | "Notice: [Engagement] ends on [date]" | **Last working day** · **Notice: N days** · **Wind-down pay: amount, paid on [date]** · Reason category (scope ended / client paused / your review record — the last only with evidence) · Contact (named person) | If reason concerns the practitioner's work: link to evidence and "You can ask for a review" [C4]; Practice Record entry is written [C11] | "Read your notice" → E-40 |
| 26.7 | Engagement ended (on last day) | End date reached | "[Engagement] has ended: your final pay and record" | Final pay amount + date · Wind-down pay · Record entry added | No "thank you for your contributions" boilerplate; one sincere line from the Panel Lead allowed | "See your final statement" → E-30 |
| 26.8 | Brief availability change | Panel outlook changes materially | "No briefs on [Panel] this week; expected next: [date]" | Expected next · Ledger utilisation figure | Honest empty-state language (playbook §5.3) | "See panel outlook" → E-19 |

**Patterns combined.** Mercor offer email "expires in 14 days" + View offer (`app_screens/mercor/26_email_instant_work_offer.jpg`) — users called it vague, so we put the full terms in the facts box. Handshake invite email with rate and summary (`app_screens/handshake/63_…`). **Anti-pattern:** Mercor's conclusion email (`app_screens/mercor/81_…`): a thank-you headline, a vague list of possible reasons ("scope changes, shifting team needs, or performance-related…"), no days, no pay, no in-product page. 26.6 is its deliberate inverse.

**Differentiators.** C2 Notice and Wind-Down Pay, C3 Rate Lock and Rule Lock, C4, C9, C11, C13 [all gated]. Copy uses "ending an engagement", never "offboarding" or "concluding your involvement".

**Mobile / a11y / instrument.** Shell rules. Instrument: offer open → accept rate; notice-period compliance (Ledger C6 metric: days between 26.6 send and last day ≥ N); standards-change notices sent with grace ≥ policy; 26.6 → review request rate.

**Open questions.** Can a client-driven *immediate* stop happen (e.g. legal hold)? If so, 26.6 must state wind-down pay in lieu of notice [C2] — needs Finance sign-off on the formula. Should 26.6 be preceded by a call for long engagements?

---

### S-27 · Email set: pay (statement ready, paid, delayed + compensation)

| | |
|---|---|
| **Audience** | Practitioners |
| **Priority** | MVP |
| **Landing pages** | E-29 Pay overview, E-30 Statement, E-31 Work log, E-32 Disputes, E-33 Payout setup, E-34 Late-payment log, S-12 Status (pay runs) |

**Goal.** Every pay event arrives with amount, period, date and status; a delay arrives with the reason, the new date and the compensation. **Primary action:** see table.

| # | Message | Trigger | Subject direction | Facts box | Body essentials | CTA → destination |
|---|---|---|---|---|---|---|
| 27.1 | Statement ready | Cycle closes | "Your pay statement for [period]: [amount]" | Period · Total · Line-type subtotals (briefs, qualification, calibration, wind-down) [C1] · Pay date · Dispute window | Check your Work log; how to raise a dispute | "See your statement" → E-30 |
| 27.2 | Paid | A-16 run sent | "Paid: [amount] sent on [date]" | Amount · Method (bank, last 4) · Sent at · Expected arrival · Statement reference | "Arrival depends on your bank" | "View payment" → E-29 |
| 27.3 | **Delayed + compensation** | Run misses schedule | "Your pay for [period] is late. New date: [date]" | Original date · **New date** · **Reason** (specific: "Our payout provider's outage on 14 Oct") · **Late-payment compensation: [amount], added to this payment** [C5] · Status page link | Apology in one sentence; what we're doing; no action needed unless stated | "Track this payment" → E-34 / S-12 |
| 27.4 | Payout setup needed | Payout method missing before first pay date | "Add a payout method so we can pay you on [date]" | Amount waiting · Pay date · Est. setup time | Pay is held safely; nothing is forfeited | "Set up payout" → E-33 |
| 27.5 | Payout failed (method problem) | Bank rejects | "We couldn't pay into your account ending 1234" | Amount · Bank's reason · What to fix | Money stays with us, safe; resent next business day after fix | "Update payout method" → E-33 |
| 27.6 | Dispute update | E-32 status changes | "Update on your pay dispute [ref]" | Amount held aside [C5] · Status · Decided by (role) · Release date if won | Reasoning in-app | "See the dispute" → E-32 |
| 27.7 | Tax document ready | Year-end | "Your [year] tax document is ready" | Document type · Year · Total | | "Download" → E-33 |

**Patterns combined.** Alignerr's withdrawal summary facts (method, amount, estimated arrival; `app_screens/alignerr/54_withdrawal_summary_email.jpg`) and weekly "invoice pending" with hours and amount (`app_screens/alignerr/56_email_invoice_pending_track_payment.png` — but its "0 unit of work" string shows why facts must come from typed data, not templates). **Contrast with Mercor's delay email** (`app_screens/mercor/71_email_payout_delayed.jpg`): amount only, "an issue with our payment processor", "as soon as possible", "updates as appropriate", no new date, no compensation, no in-app page. 27.3 adds the new date, specific reason, compensation and a tracking page.

**Differentiators.** C5 Paid in Full, On Time (schedule, compensation, held-aside disputes); C1 line types on statements [gated].

**Mobile / a11y / instrument.** Shell rules; amounts in tabular mono with currency code. Instrument: on-time payment rate (C6 Ledger metric), delayed emails per run, compensation paid, payout failures by rail/country, 27.4 conversion before first pay date.

**Open questions.** Compensation formula for late pay (flat + per day?) — Finance; do we email for every payment or allow a "monthly digest" setting for small amounts (keep 27.3 and 27.5 always immediate)?

---

### S-28 · Email set: Standing (account review, review outcome)

| | |
|---|---|
| **Audience** | Practitioners |
| **Priority** | MVP |
| **Landing pages** | E-39 Standing centre, E-41 Account review notice, E-42 Request a review, E-43 Review outcome |

**Goal.** Deliver the most consequential messages we send with reasons, evidence route, what's restricted, what happens to pay, and the review path — calmly and in writing. **Primary action:** "Read the notice" (and from there, "Ask for a review").

| # | Message | Trigger | Subject direction | Facts box | Body essentials | CTA → destination |
|---|---|---|---|---|---|---|
| 28.1 | Account review opened | A-22 restriction or review created (requires reason + evidence + template, C4) | "Notice: a review of your account" (neutral; no accusation in subject) | **What's restricted** (e.g. "New briefs paused; current engagement continues") · **Pay**: "Pay owed (€820) will be paid on schedule" or "€140 held aside pending review" [C5] · **Reason category** · **Respond by** · Reviewer role | "Here's the specific reason and evidence" (in-app); "You can ask for a review; a person not involved in this decision will decide within N business days" [C4] | "Read the notice" → E-41 |
| 28.2 | Information requested | Reviewer needs documents | "We need [document] for your account review by [date]" | Exact items requested · Where to upload (in-app, never by email reply) · Deadline | Why each item is needed (contrast Handshake's "irregular activity" + email documents to a policy inbox, `app_screens/handshake/65_account_under_review_transcript.png`) | "Upload securely" → E-41 |
| 28.3 | Review request received | E-42 submitted | "We've received your review request" | Reference · Decided by (role, independent) · **Decision due by (date)** [C4] | What you submitted (list); you can add evidence until [date] | "See your request" → E-42 |
| 28.4 | Review outcome | A-25 decision | "Outcome of your account review" | **Outcome** (restriction lifted / changed / upheld) · Effective date · Pay released (amount, date) if applicable [C5] · Reviewed by (role) | Reasoning **verbatim** from the reviewer (A-25); if upheld: what remains possible (e.g. further review route if policy allows, data export, Practice Record stays yours [C11]); **never "final" or "no appeal"** (playbook §5.2) | "Read the outcome" → E-43 |
| 28.5 | Standing restored | Restriction lifted (any route) | "Your account is in Good Standing" | Effective date · Pay released | Short, specific | "Go to Standing" → E-39 |
| 28.6 | Due-date slip | Reviewer misses SLA | "Your review is taking longer than promised" | Original due date · New date · Reason | Our miss is recorded and reported in the Ledger [C6] | "See your request" → E-42 |

**Patterns combined.** Handshake's under-review modal lists acceptable documents (`app_screens/handshake/65_…`) — we keep the "what you can provide" list but add the specific reason, pay status, deadline and an in-app secure upload. **Anti-patterns:** Alignerr "account removed due to timer misuse or bad labeling" with only a support widget (`app_screens/alignerr/51_account_removed_timer_misuse.jpg`); the market's "decision is final" ([VE] §4 "Opaque offboarding", Key finding 1).

**Differentiators.** C4 Reasons and Review, C5 Paid in Full, C6 (removals, appeals and outcomes reported), C11 (record stays) [all gated]. Copy: "account review", never "deactivation", "suspension", "ban".

**Mobile / a11y / instrument.** Shell rules; category label colour `review` (not red). Instrument: time from 28.1 to E-41 view, review-request rate, decisions within SLA (C4 metric), outcome distribution (Ledger), pay held vs released, 28.6 count (target 0).

**Open questions.** Legal review of 28.1 wording under the EU Platform Work Directive transparency duties (playbook §10.2). Fraud exception wording (C5) in 28.1 when pay is held.

---

### S-29 · Push / SMS notification catalogue

| | |
|---|---|
| **Audience** | Practitioners (mobile web push / PWA, native app later; SMS/WhatsApp only where opted in at E-09) |
| **Priority** | v1 |
| **Landing pages** | Same as the email it mirrors; E-55 Notifications centre holds every notification |

**Goal.** Short, useful nudges for time-sensitive events, governed by the same facts and preferences as email. **Primary action:** tap → in-app page.

**Catalogue (channels: P = push, S = SMS/WhatsApp, E = email, I = in-app centre E-55; ● default on, ○ opt-in, — never).**

| Event (source set) | Example text direction (≤ 90 chars, no emoji) | P | S | E | I |
|---|---|---|---|---|---|
| Offer received (26.1) | "Offer: Clinical review, €95/h, 14-day notice. Open to review." | ● | ○ | ● | ● |
| Offer expiring in 24 h (26.2) | "Your offer is open until tomorrow 18:00." | ● | — | ● | ● |
| Standards change notice (26.4) | "Standards change on 1 Nov for Clinical review. See what changed." | ● | — | ● | ● |
| Ending notice (26.6) | "You have a notice about Clinical review. Open to read." (no details on lock screen) | ● | ○ | ● | ● |
| Briefs available on your panel | "New briefs on Clinical Medicine: est. 40 h this week." | ○ | ○ | — | ● |
| Paid (27.2) | "Paid: €1,240.50 sent today." (amount hideable via setting) | ● | ○ | ● | ● |
| Pay delayed (27.3) | "Your pay is late. New date: 17 Oct, with compensation." | ● | ○ | ● | ● |
| Payout method problem (27.5) | "We couldn't pay into your account. Update your details." | ● | ○ | ● | ● |
| Account review opened (28.1) | "You have a notice about your account. Open to read." | ● | ○ | ● | ● |
| Review outcome (28.4) | "The outcome of your review is ready." | ● | ○ | ● | ● |
| Review of your verdict challenged / resolved (E-28) | "Your challenge on brief #A12 has been decided." | ● | — | ○ | ● |
| Sign-in from a new device (security) | "New sign-in on Chrome, Lisbon. Not you? Secure your account." | ● | ● | ● | ● |
| Marketing / referrals | — (never by push or SMS) | — | — | ○ | — |

**Rules.**
- **Lock-screen privacy**: anything Standing- or notice-related says only "You have a notice" — details only after unlock and sign-in. Pay amounts can be hidden (setting).
- **Quiet hours**: default 21:00–08:00 local for everything except security alerts; never send "briefs available" pushes designed to create urgency (P5; no "first come, first served" framing).
- **Frequency cap**: max 3 non-security pushes/day; "briefs available" max 1/day per panel.
- **SMS/WhatsApp**: only the categories the user opted into at E-09, informational and promotional consents kept separate (`app_screens/handshake/02_apply_phone_verification.png`); sender ID registered; "Reply STOP" honoured; no links in SMS except to `app.company.com` (anti-phishing).
- Every notification is mirrored in E-55, grouped Action needed / Pay / Standing / Engagements ([01] E-55).
- Settings live in E-48 (channels × categories grid, plus pause looking for work: pattern from `app_screens/mercor/76_settings_communications_preferences.png`, `77_settings_pause_looking_for_work.png`).

**Patterns.** Mercor per-channel toggles and snooze (`mercor/76`, `77`); Handshake split SMS consents (`handshake/02`); Alignerr "We will notify you… via email or text" empty state (`app_screens/alignerr/30e_labelbox_annotate_no_projects.jpg`) shows notifications substituting for information — we always pair them with an in-app outlook. **Different:** lock-screen privacy for Standing; no urgency pushes; quiet hours default on.

**Differentiators.** P5 Unhurried; C2/C4/C5 messages always reach the user through at least two channels (email + in-app) [gated].

**Mobile / a11y.** Push text readable without the app name prefix; no emoji or symbols carrying meaning; actions labelled ("Review", "Later").

**Instrument.** Opt-in rates per channel, tap-through by event, disable-after-receive rate (signals spammy categories), SMS cost per active practitioner, quiet-hour suppressions.

**Open questions.** Native app timing (v2?) vs PWA push on iOS; WhatsApp Business costs per country.

---

### S-30 · Lab notifications (delivery ready, quality alert)

| | |
|---|---|
| **Audience** | Lab PMs, researchers, ML engineers, security admins (by role in L-21) |
| **Priority** | v1 |
| **Landing pages** | L-04 Project overview, L-11 Quality dashboard, L-13 Sample inspector, L-15/L-16 Deliveries, L-19 Audit log, L-20 Security, L-22 Billing |

**Goal.** Tell each lab role exactly what needs their attention, with the numbers, method and n, and route to the evidence. **Primary action:** "Open [object]" in the client portal.

**Channels.** Email (S-24 shell in the dark "lab" mood variant), in-portal notification centre, **webhooks** (JSON, signed) and **Slack/Teams** app (v1) for engineering roles. Per-user and per-project subscription matrix in `labs.…/settings/notifications`.

| # | Message | Trigger | Recipients (default) | Facts box | CTA → destination |
|---|---|---|---|---|---|
| 30.1 | **Delivery ready** | L-15 batch published | ML engineer, PM | Batch ID · Items · Schema version · Standards version · Checksum (SHA-256, mono) · Quality headline (IAA κ, n, gold accuracy) · Datasheet link | "Open delivery" → L-16; webhook payload includes signed download URL (short-lived) |
| 30.2 | **Quality alert** | Metric crosses client-set or default threshold (e.g. κ drops > 0.1 vs 7-day mean; gold accuracy < target) | Researcher, PM | Metric · Value vs threshold · Window · **n** · **Method** · Affected fields/brief types · What we're doing (e.g. "Referee recalibration started; affected items held from delivery") | "See the evidence" → L-11 filtered / L-13 |
| 30.3 | Authenticity flag summary | A-15 findings confirmed | Researcher | Items flagged · Confirmed by human finding · Excluded from delivery? | "Review flagged items" → L-13 |
| 30.4 | Pilot results ready | L-10 batch complete | Researcher, PM | Agreement vs client gold · Go/no-go recommendation | "Review pilot" → L-10 |
| 30.5 | Standards change effective | L-05 change reaches its effective date after practitioner notice | Researcher | Version · Effective date · Grace period applied (C3) · Items under old vs new version | "See changelog" → L-05 |
| 30.6 | Schedule risk | Forecast throughput < plan for 3 days | PM | Planned vs forecast · Cause (panel capacity, standards change) · Options | "See schedule" → L-04 |
| 30.7 | Security event | New admin, SSO change, export of > X items, API key created | Security admin | Actor · Action · Time · IP region | "View in audit log" → L-19 |
| 30.8 | Invoice ready | Billing cycle | Finance | Amount · Period · Practitioner pay share (VL §6 disclosure) | "View invoice" → L-22 |

**Rules.** Every quality number carries n, method and window (P3; L-11 conventions). Alerts are de-duplicated per metric per 24 h and include an "it recovered" follow-up. No practitioner PII in lab notifications (pseudonyms only; [01] L-07, L-08). Webhook payloads documented with a versioned schema and retries with idempotency keys.

**Patterns.** Labelbox project tabs include Notifications and its review/rework metrics (`app_screens/alignerr/30_labelbox_project_overview_available_work.png`, `60_…`); Labelbox client performance tables (Rework %, Approval %) feed the alert metrics ([01] L-12). **Different:** method + n on every alert; checksums and datasheet on delivery; security events as notifications.

**Differentiators.** C16 Referee Standard (IAA and gold accuracy reported per project, authenticity controls, segregation evidenced in audit events); C6 (project-level agreement) [gated].

**Mobile / a11y.** Email dark variant tested for contrast (≥ 4.5:1); Slack messages use text, not colour, for severity ("Alert", "Recovered").

**Instrument.** Alert precision (alerts followed by client action or our fix), time from alert to client view, delivery-to-download latency, webhook failure rate, notification mute rate per type.

**Open questions.** Should clients set their own thresholds at MVP or v1? Do quality alerts go to the client before or simultaneously with our internal QA response (recommendation: simultaneously — Pillar 1 and 4 credibility)?

---

## Coverage check

| Group | Pages | MVP | v1 | v2 |
|---|---|---|---|---|
| A. Authentication | S-01–S-05 (5) | 5 | 0 | 0 |
| B. Errors and service states | S-06–S-12 (7) | 4 (S-06, S-07, S-10, S-11) | 3 (S-08, S-09, S-12) | 0 |
| C. Legal and corporate | S-13–S-23 (11) | 7 (S-13–S-18, S-21) | 3 (S-19, S-20, S-22) | 1 (S-23) |
| D. Email and notifications | S-24–S-30 (7) | 5 (S-24–S-28) | 2 (S-29, S-30) | 0 |
| **Total** | **30** | **21** | **8** | **1** |

*Totals match [01] §2.8: 21 MVP / 8 v1 / 1 v2.*

## Cross-page open questions (for Product, Legal, Ops)

1. **Email detail level for Standing and ending notices** (S-05, S-24, S-26.6, S-28): category in email + full reasons in-app (recommended) vs full text by email. Needs Legal view on C4 "in writing".
2. **Paying time lost to our outages** (S-07, S-09, S-10): automatic Work log credit is the recommendation (C1).
3. **Publishing pay-run timeliness on the public status page** (S-12) before C5 sign-off: signed-in only until A-27 marks C5 live (resolved by `35_integration_resolutions.md` R-164).
4. **Arbitration / class waiver** in S-13 and S-15 vs the trust positioning.
5. **High-security engagements**: offline caching (S-09), MFA requirement (S-04) and lock-screen content (S-29) need one client-tier policy owned by Security.
6. **Cookieless analytics** to remove the consent banner on most pages (S-17).
