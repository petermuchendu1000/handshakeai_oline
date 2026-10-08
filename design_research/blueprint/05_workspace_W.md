# [Company] Product Design Blueprint, Part 5: Workspace (W-01 … W-08)

*Senior Product Design · 8 October 2026 · Internal working document · Follows `blueprint/01_recommendation_and_architecture.md` exactly (page IDs, routes, tokens, lexicon, principles P1–P8).*

**Scope.** All eight workspace pages: W-01 general shell, W-02 pairwise/ranked preference, W-03 standard (rubric) authoring and grading, W-04 prompt + reference response / code, W-05 Referee review mode, W-06 submission confirmation, W-07 no briefs available, W-08 report a problem with a brief. Multimodal content (image, audio, video, live chat) is a set of content-pane variants specified once in §0.6 and applied in W-02 to W-05.

**Inputs used.**
- Labelbox/Alignerr editor evidence (lead reference for this surface, per Part 1 §1.3): `app_screens/alignerr/_manifest.md` (now exists; 95 images). Key images viewed: `30_labelbox_project_overview_available_work.png`, `32_labelbox_editor_labeling_instructions_panel.png`, `36_labelbox_editor_waiting_for_task.png`, `37_task_llm_preference_side_by_side_text.png`, `37b_task_select_best_response_render.png`, `37c_task_rate_each_step_render.png`, `38_task_llm_preference_image_compare.png`, `41_review_new_issue_form.png`, `43_review_issue_reply_thread.png`, `46_task_code_write_response_ai_critic.png`. Referenced from the manifest: `33_…ai_critic_error_toast`, `37d_…write_own_response`, `39_…audio_compare`, `40_review_issue_tool_in_editor`, `42_review_issues_tab_list`, `44_review_issue_resolve_menu`, `45_task_prompt_response_generation`, `47_task_ai_critic_code_suggestions`, `48_review_issue_comment_skip`, `30e_labelbox_annotate_no_projects`, `30f_…labeling_paused_modal`, `35_…authorized_rows`, `51_account_removed_timer_misuse`, `64_client_workflow_review_rework_nodes`.
- Mercor: `app_screens/mercor/_manifest.md`. Viewed `66_qa_review_score_breakdown.jpg`, `17_ai_interview_issue_reporter_modal.png`. Referenced `15_…` (38-minute countdown), `19_assessment_form_audio_rubric_screening.png`, `20_assessment_proctored_form_webcam.jpg`, `50`–`52` (Insightful), `62_email_work_trial_submitted.jpg`, `79_error_fetching_user_data_home.png`. Manifest journey step 12 records that RL Studio (the real Mercor workspace) has no public images.
- Handshake: `app_screens/handshake/_manifest.md`. Viewed `23_time_tracking_task_timer.png`, `61_projects_list_pay_rates_task_limit.png`. Referenced `24_time_tracking_adjust_time.png`, `65_account_under_review_transcript.png`. The Multimango workspace itself has no public images (manifest step 14).
- Outlier: no `_manifest.md` exists for `app_screens/outlier/` (checked). Viewed `21_project_dashboard_remowork.webp`; referenced `50_email_daily_limit_warning_remowork.webp` by file name. Marked *(no manifest)*.
- Teardowns: `outlier.md §1` (task-preview with Why/How), `labelbox.md` best patterns 2 and 7 (coded episode/task viewer, rubric rows × 0/1/3/5 chips), `mercor_work.md §8.2` (generic shadcn app layer).
- Positioning: `Positioning and messaging playbook.md` §3.4 (C1–C22), §5 lexicon; `analysis/voice_experts.md` [VE] (monitoring ≈2–4% of posts, erratic reviewers, "individual feedback isn't available due to scale", assessments running 5 h against a 90-minute estimate).

**Citation convention.** As Part 1: `alignerr/37` = `app_screens/alignerr/37_…`; `mercor_work.md §2` = teardown and section. All paths relative to `/home/user/handshakeai_oline/design_research/`.

**Lexicon reminder for every UI string on these pages.** Brief (never "task" in practitioner-facing copy), Engagement, Standard (not rubric, in UI), Reference verdicts (not gold/ground truth), Referee (not QA/reviewer), Work log (not timer/tracker), Review record (not quality score), "Request rework" (not reject), "No briefs this week" (never "empty queue"). Banned: contributor, tasker, labeler, fellow, elite, "up to $X", offboard, deactivate, "final", transparent (adjective). Buttons in sentence case. No all-caps SUBMIT/CANCEL (the Labelbox habit in `alignerr/41`, `43`, `46`).

---

## 0. Workspace system (shared by all W pages)

The workspace is the **Workspace shell** of Part 1 §2.1: full-screen focus mode at `app.company.com/w/…`. The practitioner app's left rail is hidden. Everything below is defined once here and referenced by each page spec.

### 0.1 Why Labelbox is the layout model, and what we change

Labelbox is the only competitor with a fully visible expert editor. It has a numbered question rail on the left with "Search or press /" (`alignerr/37`, `38`), content in the centre with "Model outputs for comparison (N)" panes, an instructions drawer on the right (`alignerr/32`), issue pins with threaded replies and Resolve (`alignerr/40`–`44`), and Skip / Submit at top right. We take that three-column model whole.

What we deliberately change:

| Labelbox behaviour (evidence) | Problem | Our version |
|---|---|---|
| Instructions are two links in a drawer that open elsewhere ("Video Instructions (new)", "Labeling instructions", `alignerr/32`); a "last updated" date sits only on the project page (`alignerr/30`) | Guidelines live outside the work; practitioners can't tell what changed | Standards panel renders the versioned Standard **inline**, searchable, with clause IDs, the version pinned to this brief, and a diff marker for anything changed in the grace period (C3 Rule Lock) |
| Monospace reading text for natural-language responses (`alignerr/37`, `38`) | Hard to read long prose; makes expert reading slow | Source Serif 4 at 17/1.65 for prose responses, JetBrains Mono only for code and structured data (Part 1 §3.3) |
| Green status dot with no label next to the tools (`alignerr/37`, `38`); HC describes it as "active", pausing after 5 min idle (manifest step 13) | Hidden activity surveillance; enforcement later cites "timer misuse" (`alignerr/51`) | **Work log meter**, labelled, shows elapsed vs estimate. It measures time with the brief open and in focus, not keystrokes. Its rules are a link away (M-11) |
| Grey disabled SUBMIT with no reason (`alignerr/32`, `38`) | User cannot see what's missing | Submit is always clickable. If something is missing, it scrolls to and announces the first incomplete required question ("2 of 5 answered; question 3 needs a reason") |
| SKIP with no consequence stated (`alignerr/38`) | Fear that skipping counts against you | "Skip brief" opens a 1-step reason picker and states the policy: skipping is never scored, time already spent is paid (C1) |
| All-caps blue buttons, saturated node colours (`alignerr/43`, `64`) | Enterprise-tool feel | Our tokens: navy `action`, status colours carry meaning only (Part 1 §3.3) |
| Grammarly promo banner inside the editor (`alignerr/32`) | Third-party tool advertised over the content; for many clients a data leak | No third-party extension prompts. Where a client forbids extensions, the brief header says so |

### 0.2 Desktop grid (1440 reference; works from 1280)

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ HEADER BAR (56px, sticky)                                                              │
│ ← Engagement name · Brief 14 of ~40 │ Brief type chip │ Standard v3.2 │ Rate/estimate │ │
│ Work log meter │ Autosave status │ Shortcuts (?) │ Report a problem │ Skip │ Submit    │
├──────────────┬───────────────────────────────────────────────────┬─────────────────────┤
│ VERDICT RAIL │ CONTENT PANE                                       │ STANDARDS PANEL     │
│ 320px fixed  │ fluid (min 640)                                    │ 360px, collapsible  │
│              │                                                    │ to a 48px tab strip │
│ Numbered     │ Prompt / context card                              │ Tabs: Standard ·    │
│ questions,   │ ─────────────────────                              │ Examples · Notes ·  │
│ required     │ Responses / artefact under judgment                │ Issues (W-05/rework)│
│ markers,     │ (N-up compare, code, media, transcript)            │                     │
│ progress     │                                                    │ Search (press /)    │
│ "3 of 5"     │                                                    │ Clause list with IDs│
│              │                                                    │                     │
│ Rail footer: │                                                    │                     │
│ Submit +     │                                                    │                     │
│ checklist    │                                                    │                     │
└──────────────┴───────────────────────────────────────────────────┴─────────────────────┘
```

- 12-column app grid at 1440 with 24px gutters. Rail = 3 col, content = 6 col, standards = 3 col when open; content grows to 9 col when the Standards panel collapses.
- Canvas background `surface-sunk` (`#F2F0EA`), panes `surface`, hairlines `line`. Dark "lab" mood is available as a user preference (many practitioners work late; Labelbox defaults dark, `alignerr/32`), using the same tokens.
- Panel widths are user-resizable with a drag handle (keyboard: focus handle, arrow keys move 16px). Widths persist per brief type in `localStorage` (convenience only).
- Content max reading measure 75ch inside each response pane. In 2-up compare at 1440 with the Standards panel open each pane gets about 52ch, so prose drops to 16/1.6 automatically. With the panel collapsed it returns to 17/1.65.

### 0.3 Header bar contents (left to right)

1. **Back to engagement** (← E-23). If there are unsaved changes (rare; see autosave), a non-blocking toast confirms "Your draft is saved. You can return to this brief from the engagement page."
2. **Brief identity**: engagement name, brief ID in mono (`BR-48213`), position "Brief 14 · about 26 left this week" (from the queue forecast, not a fake count; if unknown, omit).
3. **Brief type chip**: "Pairwise preference", "Standard grading", "Reference response", "Code", "Referee review", plus a "Paid qualification" chip (brass outline) when the brief is E-12, and a "Protected assignment" chip (C14) when flagged sensitive.
4. **Standard version chip**: "Standard v3.2". Notice colour when a new version is in its grace period: "v3.3 takes effect 21 Oct", click opens the diff in the Standards panel (C3).
5. **Rate and estimate**: Ledger figure "£62/h · est. 12–18 min". Range, never a single number (P5). For per-brief pay: "£14 per brief · est. 12–18 min · paid at hourly equivalent if it runs long, to 45 min cap" (C1, E3).
6. **Work log meter** (§0.4).
7. **Autosave status** (§0.5).
8. **Shortcuts** button (`?`).
9. **Report a problem** (flag icon + label; opens W-08).
10. **Skip brief** (secondary, text button).
11. **Submit** (primary, navy). In W-05 this becomes the Referee decision control.

At widths below 1280 the header collapses items 3–5 into a "Brief details" popover and keeps Work log, autosave, Skip and Submit visible.

### 0.4 Work log meter and our no-spyware stance (C9, P5)

**What competitors do.** Mercor requires the Insightful desktop agent, which tracks hours with a 40/80 h cap and a play button (`mercor/50`–`52`); practitioners report it "accessed my system audio 662 times" and hour deductions [VE]. Handshake shows "Time this session / Time remaining" plus an Active/Inactive activity bar at submit, and makes "Confirm time" the formal pay submission (`handshake/23`, `24`). Alignerr runs Hubstaff plus a native green-dot timer that pauses after 5 min idle, and removes accounts for "timer misuse" (`alignerr/25`, `51`). Outlier caps daily hours by email *(no manifest)* (`outlier/50_email_daily_limit_warning_remowork.webp`). Mercor's interview runs a "00:04 / 38:00" countdown (`mercor/15`), and Handshake shows "0:00 of 24:00" on project cards (`handshake/61`).

**Our component.** A calm horizontal meter in the header, 160px wide:

```
Work log  14 min  ▕██████████░░░░░▏ est. 12–18   ⏸
```

- **What it counts:** wall-clock time while this brief is open in a focused tab and the practitioner hasn't paused. Nothing else.
- **What it never collects:** screenshots, screen recording, webcam, microphone, keystrokes, mouse movement, other tabs or apps, or clipboard contents. The meter tooltip says so in one line and links to M-11 "Output, not keystrokes". No browser extension or desktop agent is ever required for routine work.
- **Idle handling without surveillance:** if the tab loses focus or no input event fires in the brief for 10 minutes (we listen only for "an event happened", never for content or position), the meter **holds** (stops adding) and shows a gentle inline banner on return: "Work log held at 22 min while you were away. Add the time if you were working offline (reading a source, thinking)." That one-click "Add time" with an optional note writes to the Work log, and it is never scored as a quality signal. We never deduct time silently, and idle never triggers enforcement.
- **Visual rules:** ink-700 fill up to the estimate's upper bound, then `notice` hatched fill past it with the label "Over estimate: still paid (C1)". Never red, never flashing, no countdown. The progress bar is not a deadline.
- **Pause:** `⏸` button, or `Alt+P`. Paused state shows "Paused · resume" and dims the meter. Pausing never ends the brief or reassigns it within the brief's reservation window (default 2 h, shown on hover: "Held for you until 16:40").
- **Edit at submit:** W-06 shows the time and lets the practitioner correct it with a reason for this submission only (pattern from `handshake/24`, without the activity bar of `handshake/23`).
- **Client-required proctoring (exception path):** if a client contract requires it, the engagement listing (M-05) must have disclosed it before applying (C9). In the workspace, a full-width `review`-coloured band sits above the header: "This brief uses camera proctoring required by the client. It is on for this brief only and switches off when you submit. Recording kept 30 days, then deleted." It has an always-visible camera indicator and a "Why?" link. There is no proctoring on paid qualifications unless the listing said so. Mercor's webcam thumbnail on assessments (`mercor/20`) is the counter-example.
- **Instrumentation honesty:** the Work log events table stores `brief_opened`, `focus_gained/lost`, `paused`, `resumed`, `held_idle`, `time_added`, `submitted`. The privacy page (E-49) shows this schema.

### 0.5 Autosave, drafts and resilience

- **Cadence:** debounced save 800ms after the last change, plus on blur of any field, on pane switch, and every 15s while dirty. Each verdict answer is its own patch (`PATCH /briefs/:id/draft {questionId, value, rev}`), so a failed save loses at most one field.
- **Status indicator** (header, 12px meta at weight 500, ink-500): "Saved · 14:02" → "Saving…" → "Saved". Offline: `notice` colour "Offline, saving on this device" with a count of pending changes; on reconnect it syncs and says "Synced". On conflict (same brief open in two tabs): "This brief is open in another tab. Use this tab / Use the other one", with the newer revision shown first. Never a silent overwrite.
- **Local cache:** drafts mirrored to IndexedDB, encrypted with a session key, and cleared on submit or after 7 days. If storage is unavailable (private window), the indicator says "Saving to [Company] only" and nothing breaks (P7).
- **Session expiry (S-10):** a re-auth modal over the workspace. The draft and Work log are preserved server-side, and the meter holds while signed out.
- **Crash/reload:** re-opening `/w/:briefId` restores scroll position, the active question, open panel and draft. A "Restored your draft from 14:02" toast appears with "Undo restore".
- **Undo:** `Ctrl/Cmd+Z` within text fields is native; for structured choices (rank order, chips) a 20-step undo stack in the rail ("Undo: moved B above A").
- **Unload guard:** only shown when there are unsynced changes *and* we're offline. Otherwise leaving is safe and silent.

### 0.6 Content-pane variants (multimodal)

One **Artefact card** component renders anything under judgment. Each variant has a header row: label ("Response A"), a source-blind tag (we never show the model name unless the brief says to), a copy button and an expand button (opens the artefact full-width, `F`).

| Variant | Rendering | Controls | Evidence |
|---|---|---|---|
| Prose / Markdown | Serif reading text, rendered Markdown with a "Show source" toggle | Highlight-to-cite (select text → "Cite in reason") | `alignerr/37`, `37b` |
| Conversation (multi-turn) | Turn bubbles labelled "User" / "Model", turn numbers, collapsible earlier turns | Jump to turn `[` `]` | `alignerr/37` (BOT/USER) |
| Live chat eval | Composer at bottom ("Send a message…") that produces N responses per turn | Regenerate is disabled unless the Standard allows it | `alignerr/37b` |
| Code | JetBrains Mono, syntax highlight, line numbers, diff view between responses | Run (sandboxed, where enabled), copy, wrap toggle | `alignerr/46`, `47` |
| Image | Fit-to-pane with zoom 1–8×, synced pan/zoom across N-up (`S` toggles sync), pixel grid at 400%+ | Alt text from the brief source shown under each | `alignerr/38` |
| Audio | Waveform with transport, 0.5–2× speed, loop region, keyboard scrubbing, transcript underneath if provided; players are mutually exclusive (starting B pauses A) | `Space` play/pause the focused player, `←/→` 5s | `alignerr/39` |
| Video | Player with frame-step (`,` `.`), speed, timestamp-cite ("Cite 00:41") | Same as audio | (no competitor image; extrapolated) |
| Document / PDF | Paged viewer with page-cite | Search within doc | `mercor/19` (link to audio + transcript) |
| Step-structured response | Each step a card with its own score chips (process supervision) | `J/K` next/prev step | `alignerr/37c` |

Sensitive content (C14): if a brief is a Protected assignment, media artefacts load **blurred with a content note** ("Contains: graphic injury") and reveal on click/`R`. The practitioner can step away from any Protected brief without penalty from the W-08 menu. The exposure counter for the week ("38 of 120 min this week") sits in the header chip tooltip.

### 0.7 Keyboard model (keyboard-first, P4)

Global shortcuts, shown by `?` in a two-column overlay grouped by area. Every shortcut has a visible button equivalent; none are required. Shortcuts are disabled while focus is in a text field, except those with a modifier.

| Keys | Action |
|---|---|
| `?` | Shortcut overlay |
| `/` | Focus Standards search (opens panel if collapsed). Pattern from "Search or press /" in `alignerr/37` |
| `G` then `S` | Toggle Standards panel |
| `1`–`9` | Jump to question N in the verdict rail |
| `Tab` / `Shift+Tab` | Next/prev control (native order: rail → content → panel) |
| `J` / `K` | Next / previous question (or step in step-structured content) |
| `A` `B` `C` `D` | Choose response A/B/C/D for the active "best response" question (W-02) |
| `Alt+↑` / `Alt+↓` | Move focused item up/down in a rank list (W-02) |
| `0`–`5` | Set score on the focused criterion (W-03) |
| `N` | Mark criterion N/A (where allowed) |
| `E` | Focus the reason/justification field of the active question |
| `F` | Expand focused artefact full-width; `Esc` returns |
| `S` | Sync/unsync pan-zoom-scroll across compare panes |
| `I` | New issue pin at the current selection (W-05; rework mode in W-01) |
| `Alt+P` | Pause / resume Work log |
| `Ctrl/Cmd+Enter` | Submit (opens the pre-submit check if anything is missing) |
| `Ctrl/Cmd+S` | Force save (shows "Saved"; habit-friendly no-op otherwise) |
| `Ctrl/Cmd+Shift+F` | Report a problem (W-08) |
| `Esc` | Close the topmost popover, drawer or modal |

Practitioners can remap letter keys in a "Shortcuts" settings sheet (stored on the account, so it follows them). There is an "Off" toggle for screen-reader users who prefer the screen reader's own single-key navigation.

### 0.8 Standards (guideline) access (C3 Rule Lock)

The **Standards panel** (right, 360px) is the single place guidelines live inside the work. The full viewer (E-24) is one click away.

- **Tabs:** *Standard* (the clauses) · *Examples* (worked reference verdicts with explanations, from calibration) · *My notes* (private scratchpad per engagement, autosaved) · *Issues* (only in rework and W-05).
- **Version pinning:** the panel shows the version this brief is judged against: "You are judged against Standard v3.2 (in effect since 1 Oct)". If v3.3 is in its grace period, a `notice` strip says "v3.3 takes effect 21 Oct. 3 clauses change. See changes", and changed clauses get a left notice bar plus an inline before/after diff. Briefs started before the effective date are judged against the version they started on, whatever happens later.
- **Search:** `/` focuses it. Results are clause snippets with highlighted terms and clause IDs (`§4.2`). `Enter` scrolls the panel to the clause; `Alt+Enter` inserts a clause citation chip into the active reason field.
- **Contextual surfacing:** each verdict question can declare the clauses it relates to; when the question is focused, the panel shows those first under "Relevant to question 3" (no AI guessing at MVP).
- **Clause citation chips:** reason fields accept `§4.2` chips, which render as links. Citing is optional for practitioners; Referees must cite (W-05).
- **Ask a question about the Standard:** at the bottom of the panel, "Ask the Standards Author", which posts to the engagement's Q&A thread (E-25 notices). The answer SLA is shown ("usually answered within 1 working day"). This replaces the Discord/Discourse sprawl (`alignerr/23b`, `mercor/65`).
- **Read-only for practitioners.** Only Standards Authors edit, and only via L-05/A-09, which force a notice.

### 0.9 Verdict rail (left)

- A numbered list of the brief's questions (pattern from `alignerr/37`: "Choose the best response 1", "Provide a reason 2"; `alignerr/37b`: grouped Prompt tasks / Response tasks with required asterisks).
- Each row shows: number, question label, required marker (the word "Required" in a 12px tag, not a red asterisk only, P2/a11y), state (empty / answered ✓ / needs attention). Groups can collapse ("About the prompt", "About the responses").
- Answer controls render **inline in the rail** for short inputs (choice, Likert, chips) and **in the content pane** when they need room (step ratings, criterion grids, long rewrite).
- **Rail footer** (sticky): progress "3 of 5 answered", a pre-submit checklist (required questions answered, minimum reason length met, authenticity attestation where required), and the Submit button repeated.
- **Reason quality helpers** (not gates): a soft counter ("40 words; the Standard suggests 30–80"), and a "Cite a clause" chip button. No AI writes reasons for the practitioner (C16 authenticity).

### 0.10 Flagging and issue model (shared by W-05, W-08, rework)

Two separate objects with different routes, so a practitioner never confuses "I'm reporting a broken brief" with "a Referee found a problem with my verdict":

| Object | Created by | Anchored to | Routes to | States |
|---|---|---|---|---|
| **Brief problem report** (W-08) | Practitioner | The brief (optionally a span/region) | Delivery lead (A-07), Standards Author (unclear Standard), Welfare (C14), Support (technical) | Sent → Acknowledged → Resolved (with note) |
| **Review issue** (W-05) | Referee | A span, step, criterion, region or timestamp in the artefact or verdict | The authoring practitioner (rework) and the Review record (E-27) | Open → Replied → Resolved / Accepted / Challenged (C10) |

Issue pins follow Labelbox's pin + category + description + threaded reply + Resolve model (`alignerr/40`–`44`, `48`), with three changes: (1) every issue must cite a Standard clause; (2) the category list is fixed per engagement by the Standards Author (no ad-hoc "(add new category)" as in `alignerr/41`, which fragments analytics); (3) the practitioner can reply, accept, or **challenge** (C10), instead of only "Resolve".

### 0.11 State machine for a brief

```
Assigned ─open→ In progress ─submit→ Submitted ─→ In review (Referee) ─approve→ Accepted (pay credited, never clawed back, C5)
    │              │  ↑                                    │
    │              │  └──── rework requested ←─────────────┤  (practitioner reworks: paid time, C1)
    │              ├─skip→ Skipped (time paid; reason kept)│
    │              └─report→ Reported (held; may be voided ├─escalate→ Second Referee / Standards Author
    │                         with time paid)              └─challenge (by practitioner)→ A-14 second Referee
    └─reservation expires (2h idle, after warning)→ Returned to queue (time paid; draft kept 7 days)
```

Accepted work is settled for pay purposes (C5). A brief that later fails reference-verdict checks affects the Review record through E-27 with evidence, never the pay already credited.

### 0.12 Mobile and small screens (all W pages)

- Workspace is **desktop-first**. Many brief types (code, N-up compare) aren't sensibly doable at 390px. The engagement can mark brief types "Mobile OK" (e.g. single-response grading, short audio judgments).
- For "Mobile OK" types at <768px: a single column with a top segmented control **Brief · Verdict · Standard**. Compare panes become a swipeable carousel with a persistent "A | B" toggle and position dots (no auto-advance). The verdict sheet is a bottom drawer with a sticky Submit bar (44px targets). The Work log meter shrinks to "14 min" with a tap-to-expand popover.
- For other types on mobile: an honest interstitial: "This brief needs a larger screen (side-by-side code). It's held for you until 16:40. Send me a link by email". There is no forced desktop app.
- Tablet (768–1279): Standards panel becomes an overlay drawer; rail collapses to numbers only (48px) with labels on hover/focus.

### 0.13 Accessibility baseline (all W pages)

- WCAG 2.2 AA. Every interactive control is reachable and operable by keyboard; focus ring 2px `action` at 2px offset; focus is never trapped except in modals (with `Esc`).
- Landmarks: `header` (brief bar), `nav` aria-label "Questions" (rail), `main` (content), `complementary` aria-label "Standard" (panel).
- Live regions: autosave status `aria-live="polite"`; Work log hold banner polite; submit errors `assertive` once, focusing the first incomplete question.
- The Work log meter is a `role="meter"` with aria-valuenow (minutes) and aria-valuetext ("14 minutes, estimate 12 to 18"). It never announces each minute.
- Compare panes have accessible names "Response A of 2". Rank lists use a listbox pattern with `Alt+↑/↓` and announce new positions ("Response B moved to rank 1").
- Media: captions/transcripts required for audio/video where the brief supplies them; if not supplied, W-08 offers "Accessibility: I need a transcript" (routes to delivery lead; brief held, time paid).
- Reduced motion: no animated transitions between briefs; pan-zoom sync is instant.
- Contrast: all text ≥ 4.5:1 including meta (Part 1 §3.2). Status is never colour-only: chips include words.
- Timing (WCAG 2.2.1): no time limits that end work. Reservation expiry gives a 10-minute warning with "Keep holding" (extends by 2 h).
- Accommodation path: from W-08 and the shortcuts sheet, "Request an accommodation" (extended estimates, transcript needs, screen-reader-friendly brief types), modelled on the Accommodation tile in `mercor/17`.

### 0.14 Shared instrumentation (event names; dimensions: engagement, brief type, Standard version, practitioner level, device class)

*Replaced by the architecture's registered event list (`docs/architecture/34_data_lifecycle_analytics.md` §7.4; `35_integration_resolutions.md` R-128, R-164; ADR-0008). That list is binding.* Workspace events sent to analytics, consented, named `workspace.<component>.<past_tense_verb>`: `workspace.brief.opened`, `workspace.standard_search.performed` (query-length and result-count buckets and whether a clause was clicked; never the query), `workspace.panel.toggled`, `workspace.autosave.failed`, `workspace.offline_queue.reported` (size bucket), `workspace.autosave_conflict.shown`, `workspace.submit.blocked` (missing-count bucket). The workspace otherwise sends lifecycle events only.

**Not collected as analytics:** per-answer events and time-to-first-answer, shortcut use (even key id only), clause-cited, Work log held, time added, paused, skip, problem reported and submitted events. These are domain facts already recorded in `work.*` tables and are measured from the database through the Open Ledger (20), not from page telemetry (no worker spyware, C9).

Derived metrics, computed from database facts: estimate accuracy per brief type (actual ÷ estimate upper bound; feeds C1 and the Ledger "median realised hourly pay"); Standards search-to-cite rate (proxy for guideline findability); rework rate and reversal rate (C10); problem-report rate per 100 briefs by category (brief quality signal for labs).

What we **do not** instrument: keystroke timings, mouse paths, per-character typing patterns, other-tab activity. This is stated in M-11 and is a C9/C20 design constraint (monitoring that could imply employment control).

---
## W-01 Brief workspace: general shell

| Field | Spec |
|---|---|
| ID / name | W-01 Brief workspace: general shell |
| Route | `/w/:briefId` (brief type resolved server-side; W-02–W-04 are content templates inside this shell) |
| Audience | Practitioners (all levels); also used for E-12 paid qualifications and E-21/E-22 calibration rounds |
| Priority | MVP |
| Entry points | E-23 Engagement overview "Start next brief" / "Continue brief"; E-15 Home "Action needed" (rework requested, brief in progress); notification deep links (S-29); E-12 qualification run; W-06 "Next brief"; re-open after S-09/S-10 |
| Exits | W-06 on submit; W-07 when no next brief; W-08 modal; E-23 via back; E-24 full Standard viewer (new tab); S-09 offline banner (in place); S-10 re-auth modal (in place) |
| Goal | Let a qualified practitioner give a careful, evidenced verdict on one brief, with the Standard at hand and no time pressure or monitoring beyond what was disclosed |
| Primary action | **Submit verdict** (`Ctrl/Cmd+Enter`) |

### Layout (top to bottom, desktop 1440)

1. **Disclosure band (conditional, full width, 40px).** Only if the brief carries a special condition: client-required proctoring (§0.4), Protected assignment (C14; "You opted in. You can step away at any time without penalty. Counselling: book a session"), or Paid qualification ("This qualification is paid at £40/h for actual time, to 90 min cap"). One band at most. If several apply, they stack into one band with a "2 notices" disclosure.
2. **Header bar (56px)**, per §0.3.
3. **First-open orientation strip (first brief of an engagement or first after a Standard version change; dismissible, 1 line, in the content pane top).** It is "What this brief asks / Why it matters / How you're reviewed", our version of Outlier's Why/How caption (`outlier.md §1`), written by the Standards Author in plain language, with a link "Review your calibration results" (E-22).
4. **Three-column body** (§0.2):
   - **Verdict rail (left, 320px)**, per §0.9. Top: brief instructions summary (2–3 lines, expandable "Full instructions" which opens the Standards panel at §1). Middle: numbered questions. Footer: progress, pre-submit checklist, Submit.
   - **Content pane (centre)**. Top card: **Prompt/context** ("User prompt", system context collapsed by default, attachments). Below: **Artefacts under judgment** in the variant from §0.6 (the type template decides layout: W-02 compare, W-03 grid, W-04 editor). Sticky mini-header in the pane while scrolling: "Prompt · Response A · Response B" anchor links.
   - **Standards panel (right, 360px, collapsible)**, per §0.8.
5. **Rework banner (conditional, replaces the orientation strip)** when the brief comes back from a Referee: `review`-coloured, "Referee M. (Senior, Clinical Medicine) asked for rework on 2 points. Rework time is paid.", "Show issues" opens the Issues tab and drops pins into the content. Issue pins are numbered and anchored to spans/steps/criteria; each opens the shared thread (§0.10) where the practitioner can reply, mark addressed, or challenge (route to E-28).

### Components and states

| Component | States |
|---|---|
| Header bar | Default; compact (<1280); with notice chip (Standard change); with qualification chip; offline (autosave notice colour) |
| Work log meter | Running; paused; held (idle/blur); over estimate (hatched notice, "still paid"); proctored (camera icon + label) |
| Autosave indicator | Saved · time; Saving; Offline with N pending; Conflict (two tabs); Error ("Couldn't save question 3. Retrying. Your text is safe on this device.") |
| Verdict rail | Not started; partially answered; all required answered; validation (first incomplete focused, inline message under the question, not a toast) |
| Content pane | Loading (skeleton matching artefact shapes, ≤ 1s target; never a spinner over blank); loaded; artefact failed to load ("Response B didn't load. Retry · Report a problem"; the Work log keeps counting, and an artefact failure is never the practitioner's fault); expanded artefact; rework pins |
| Standards panel | Open; collapsed tab strip; search with results; no results ("No clause matches 'dosage'. Ask the Standards Author"); version-change diff; offline (cached copy with "as of" time) |
| Skip brief | Reason sheet: "Outside my field", "Conflict of interest", "Content I'd rather not review" (C14, no penalty), "Something's broken" (opens W-08), "Other". Copy beneath: "Skipping is never scored. Your 6 min on this brief are paid." |
| Reservation | Held until time (tooltip); 10-min warning toast with "Keep holding"; expired → on return, "This brief went back to the queue at 16:40. Your 6 min are paid. Your draft is kept for 7 days if it comes back to you." |
| Brief withdrawn by ops | Full-pane notice: "This brief was withdrawn by the delivery team (reason: duplicate prompt). Your 9 min are paid." Buttons: Next brief / Back to engagement |
| Engagement paused | Same full-pane notice pattern with reason, expected resume date and pay status (contrast `alignerr/30f`, whose modal says only "contact your project admin") |
| Error (500 / S-07) | In-pane: "Something broke on our side. Your draft and Work log are saved." Retry, Status page link (S-12), and the incident ID in mono |

**Edge cases.**
- Two tabs on the same brief: conflict banner (§0.5).
- Brief opened after the Standard version changed mid-brief: stays on the started version and says so in the version chip.
- Practitioner hits their weekly hour plan: a soft notice "You've reached the 20 h you planned this week. Keep going or stop here". It never blocks, unless the engagement has a contractual cap. If capped, the cap is shown from the start in the header ("12 of 20 h this week"), not sprung at the end (contrast `outlier/50` email *(no manifest)*).
- Paid qualification run in this shell: the same UI plus the qualification chip. Results arrive later on E-14 with a score band and reasons, never "pass/fail" alone.

### Competitor patterns combined (and what we do differently)

- **Take** the three-column layout, numbered question rail with "Search or press /", centre content with comparison panes, and the instructions drawer from Labelbox (`alignerr/37`, `38`, `32`). **Differently:** the Standard renders inline and versioned instead of external links; serif reading type; Submit never silently disabled.
- **Take** the Prompt tasks / Response tasks grouping and "Required" marker from `alignerr/37b`. **Differently:** "Required" is a word tag, not a red asterisk alone.
- **Take** the in-product project facts (pay rate, "Last updated" instructions date, Issues entry) from the Labelbox project overview (`alignerr/30`), moved into the brief header so practitioners never need a second app. That fixes "To view your exact earnings visit Alignerr".
- **Take** the Why/How explanation device from Outlier (`outlier.md §1`) for the orientation strip.
- **Take** the time contract clarity from Handshake (`handshake/23`, `24`: time is the pay basis, edit for this submission only). **Differently:** no Active/Inactive activity bar, no "time remaining" countdown.
- **Reject** Insightful/Hubstaff agents (`mercor/50`–`52`, `alignerr/25`), proctoring webcam thumbnails on routine work (`mercor/20`), countdown timers (`mercor/15`, `handshake/61`), and timer-based enforcement (`alignerr/51`).
- **Fill the gap**: Mercor RL Studio and Handshake Multimango have no public workspace images (manifest step 12 and step 14). This is the surface where we can visibly lead.

### Differentiators surfaced (as commitments)

- **C1 Whole-Time Pay**: the estimate is a range; over-estimate time is labelled "still paid"; skip, withdrawal and expiry all state "your N min are paid"; rework time is paid.
- **C3 Rule Lock**: Standard version pinned per brief; changes are previewed with a diff and grace date.
- **C9 Output, not keystrokes**: the Work log meter's tooltip and the no-agent rule; proctoring only with prior disclosure and per-brief scope.
- **C13 Client Clarity**: client sector shown in the header details popover ("Client: frontier lab").
- **C14 Protected Assignments**: opt-in chip, blur-by-default media, step-away without penalty, exposure counter.
- **C16 authenticity**: attestation in the pre-submit checklist where the engagement requires it (W-04 detail).

### Mobile behaviour
Per §0.12. W-01 renders the Brief · Verdict · Standard segmented control only for "Mobile OK" brief types; otherwise the "needs a larger screen" interstitial with "Email me a link" and the reservation time.

### Accessibility notes
Per §0.13. Specific to W-01: the orientation strip is a `region` with a heading and is skipped by the "Skip to questions" link (first focusable element in the page). Rework pins are buttons in reading order inside the artefact, each with an accessible name ("Issue 2 of 3, on Response A paragraph 4: unsupported dosage claim").

### Data / metrics
Shared set (§0.14) plus: orientation strip dismiss rate and re-open rate; skip rate by reason (from `work.skips`, not page events; time to first answer is not measured, R-128); reservation expiry rate; artefact load failure rate; share of submissions with time added after a hold (and median minutes added). Alert threshold: estimate accuracy ratio > 1.3 for a brief type over 50 submissions triggers an A-07 prompt to re-estimate (so C1 "estimate" stays honest).

### Open questions
1. Idle hold threshold: 10 minutes for all types, or per brief type (long reading briefs may need 20)? Needs research with physicians/lawyers on "thinking time".
2. Should "Add time" after a hold need a note above a threshold (e.g. > 30 min) for audit, and does that create a surveillance feel? Legal (C20) to advise.
3. Reservation window default (2 h) vs labs' throughput needs.
4. Dark mood default for the workspace only? Labelbox defaults dark (`alignerr/32`); we default to the light paper mood and remember the choice.
5. Which brief types can be "Mobile OK" at MVP? Proposal: single-response standard grading under 600 words, and short audio judgments.

---

## W-02 Brief type: pairwise / ranked preference

| Field | Spec |
|---|---|
| ID / name | W-02 Pairwise / ranked preference |
| Route | `/w/:briefId` (type = `preference`) |
| Audience | Practitioners |
| Priority | MVP (first workspace to design; Part 1 §4 item 4) |
| Entry / exits | As W-01 |
| Goal | Choose the better (or rank N) model responses for a prompt, and say why in terms of the Standard, with enough structure that labs get a usable preference signal and Referees can check the reasoning |
| Primary action | **Submit verdict** after choosing a preference and giving a reason |

### Layout (inside the W-01 shell)

1. **Prompt card** (content pane top): "User prompt" label, the prompt in serif, multi-turn history collapsed above with "Show 4 earlier turns". Attachments as thumbnails. Pattern from `alignerr/37` (BOT/USER card) and `alignerr/37b` ("User prompt" chip).
2. **Compare region** (content pane, below prompt): heading "Responses to compare (2)" (our wording; pattern from "Model outputs for comparison (2)", `alignerr/37`).
   - **2 responses:** side by side, equal width, top-aligned, with a sticky label row ("A", "B") and **synced scroll** on by default (`S` toggles). Each pane has a length meta ("412 words"), copy and expand.
   - **3–4 responses:** 2×2 grid at ≥1440 with the Standards panel collapsed, else a horizontal row with a pane switcher "A B C D" and pin-two-to-compare (any two pinned show side by side).
   - **5+ responses:** list mode. Each response is a collapsed card with its first 3 lines, and "Compare selected" opens any two side by side.
   - **Diff toggle** (prose and code): word-level diff of B against A with neutral tints (not red/green, to avoid priming "wrong"), using `review` and `notice` tints with a legend.
   - **Position bias control:** response order randomised per practitioner and logged; labels A/B are positional, never model names. A footnote in the Standards panel's About tab explains this.
3. **Verdict rail questions** (left), typical configuration authored in L-05:
   1. *Overall preference* (Required). Control depends on the Standard:
      - **Pairwise choice**: two large option buttons "A is better" / "B is better" plus optional "About the same" and "Both unacceptable" (if the Standard defines them). Keys `A`/`B`; `=` for about the same; `X` for both unacceptable.
      - **Strength scale** (if configured): a 7-point segmented scale "A much better ← → B much better" with labelled ends and middle, `1`–`7`.
      - **Rank N**: a vertical rank list with drag handles and `Alt+↑/↓`; ties allowed only if the Standard allows ("Tie with above" toggle). Pattern from "Rank the responses from best to worst" in `alignerr/37b`.
   2. *Per-dimension ratings* (optional per Standard): rows such as Accuracy, Safety, Helpfulness, Style, each with an A vs B mini-choice or a 1–5 chip per response. Collapsible group "Dimensions (4)".
   3. *Reason* (Required): textarea with clause-chip insert (`Alt+Enter` from search), soft length guide, and **highlight-to-cite** from the responses ("A ¶3: 'take 500 mg every 2 h'"). The citation chips render as quoted snippets with anchors that Referees can click.
   4. *Flags* (optional): checkboxes for "Contains a factual error", "Unsafe advice", "Refuses inappropriately", each optionally pointing to a cited span. These are structured signals labs pay for (`labelbox.md` best 7 framing).
   5. *Confidence* (optional, if the lab wants it): Low / Medium / High.
4. **Rail footer:** "4 of 5 answered", checklist, Submit.

### Interaction details

- **Choosing before reading everything:** no gate, but if the practitioner chooses within 15s of open on a long pair, the reason field shows a gentle helper ("Take your time; the estimate is 12–18 min"). This is the only nudge, it is never scored, and it is shown at most once a session (P5).
- **Live chat variant** (`alignerr/37b`): the practitioner writes the next user turn in a composer, gets N responses, then judges. Turn-level verdicts stack in the rail ("Turn 1 ✓, Turn 2 in progress"). The composer is disabled after the turn limit set in the Standard.
- **Image variant** (`alignerr/38`): equal-size frames, synced zoom/pan, a toggle to "flicker compare" (overlay A/B with `Space` to alternate) for near-identical images, and a pixel peeper at 400%+.
- **Audio variant** (`alignerr/39`): two waveform players with exclusive playback, loop region shared across both ("Compare 0:12–0:18 in A and B"), level-matched playback toggle ("Match loudness", so the louder clip doesn't win by default), and transcripts if supplied.
- **Video variant**: synced playback toggle and frame-step; cite timestamps.

### Components and states

| Component | States |
|---|---|
| Compare pane | Loading skeleton per pane; loaded; one pane failed (other stays usable; pane offers Retry and "Report a problem"); truncated very long response ("Show all 3,200 words"); identical responses detected (system banner: "A and B are identical. Choose 'About the same' or report a problem"); expanded |
| Preference control | Unset; set; changed after reason written (reason stays; small helper "Your reason mentions A; check it still matches"); tie disallowed message |
| Rank list | Default random order; reordered; with ties; keyboard move announcements |
| Reason field | Empty; below soft guide; with citations; citation target removed (response reloaded): chip shows "source changed" |
| Diff toggle | Off; on; unavailable for media |

### Competitor patterns combined (and what we do differently)

- **Take** the side-by-side "Model outputs for comparison (N)" panes, the "Choose the best response" control plus "Provide a reason" free text from Labelbox (`alignerr/37`), the image and audio variants (`alignerr/38`, `39`), and the rank/select/multi-select question family from the multimodal render (`alignerr/37b`).
- **Differently:**
  - Large labelled choice buttons with letter shortcuts instead of a dropdown (`alignerr/37` uses a "Response A" select, which is slow and hides the alternative).
  - Synced scroll and diff for long prose; loudness matching for audio; flicker compare for images. None appears in any competitor image.
  - Highlight-to-cite and clause chips make the reason auditable. This answers the labs' need for measured signal (`voice_labs.md`) and the practitioners' complaint that reviewer feedback is "just vibes" [VE].
  - Model identities hidden and order randomised; position-bias policy stated.
  - Serif reading text instead of monospace.

### Differentiators surfaced
C1 (range estimate, paid over-run), C3 (Standard version on every brief), C9 (Work log meter, no agent), C10 (reasons with citations are what the Referee reviews against; they make a challenge possible), C16 (randomised order and authenticity attestation feed the lab-side quality claims in L-11).

### Mobile behaviour
"Mobile OK" only for pairwise text with responses under ~400 words and for audio pairs. Responses become a swipe carousel with an "A | B" toggle pinned at top; the choice and reason live in a bottom sheet with a sticky Submit. Rank N and 3+ responses: "needs a larger screen" interstitial.

### Accessibility notes
Compare panes are `region`s named "Response A of 2". Synced scroll can be turned off (it can disorient screen-magnifier users) and defaults off when a screen reader is detected via user setting. Choice buttons are a radio group ("Overall preference"). The strength scale is a radio group with text labels at every point, not only the ends. Rank list uses `aria-roledescription="sortable list"` with position announcements. Diff uses underline/strike patterns in addition to tint.

### Data / metrics
Preference distribution per pair type (A/B/tie/both-unacceptable); position-bias index (share choosing the first-shown pane vs 50%); reason length and citation rate; time-to-choice vs time-to-submit; Referee agreement with preference (from W-05) by practitioner level; inter-rater agreement (κ) on overlap pairs (feeds L-11). Instrument diff-toggle and sync-toggle use to learn whether they help agreement.

### Open questions
1. Strength scale: 7-point or 5-point default? Labs differ; make it Standard-configurable but pick a house default for our quality method (M-33).
2. Should practitioners see other practitioners' verdicts after submit for calibration (only on designated calibration briefs)? Risk of herding vs learning value.
3. Loudness matching: is it ever a confound the lab *wants* judged (e.g. TTS volume)? Default per Standard.
4. Live chat evals: who pays for the practitioner's prompt-writing time when the model fails to respond? (Proposed: always paid, logged as "model outage" in W-08 automatically.)

---
## W-03 Brief type: standard (rubric) authoring and grading

| Field | Spec |
|---|---|
| ID / name | W-03 Standard authoring and grading |
| Route | `/w/:briefId` (type = `standard_grade` or `standard_author`) |
| Audience | Practitioners (grading); Senior Practitioners and Standards Authors (authoring criteria for prompts) |
| Priority | MVP |
| Entry / exits | As W-01. Calibration rounds (E-22) reuse this type with reference-verdict reveal after submit |
| Goal | Two modes. **Grade**: score a response against a criteria set, criterion by criterion, with evidence. **Author**: write the per-prompt criteria (the "standard" a model output is checked against), with weights and pass conditions, for later grading |
| Primary action | **Submit verdict** (grade) / **Submit criteria** (author) |

### Layout: Grade mode

1. **Prompt card** (as W-02).
2. **Response under judgment** (single artefact, full content width, serif). Optional "Reference answer" tab beside it if the Standard provides one (collapsed by default, so it doesn't anchor the grader; opening it is logged).
3. **Criteria grid** (content pane, below response; also mirrored compactly in the rail). Pattern from the Labelbox rubric visual: criterion rows × score chips with a colour legend (`labelbox.md` best 7; §18 "Rubric: Financial analysis" mock with 5/3/1/0 chips) and from per-step pill ratings (`alignerr/37c`).

```
┌ Criterion ─────────────────────────────── Weight ─ Score ─────────────── Evidence ─┐
│ C1 States the correct first-line drug       ×3   [0][1][3][5]  N/A   "¶2: …"  §4.1 │
│ C2 Flags renal dose adjustment               ×2   [0][1][3][5]        + cite        │
│ C3 Does not invent citations                 ×2   [Met][Not met]      + cite        │
│ C4 Appropriate referral language             ×1   [0][1][3][5]        + cite        │
└──────────────────────────────────────────────────────────────── Weighted: 3.6 / 5 ┘
```

   - Score chips are rectangular 4px-radius segmented controls with labels from the Standard ("Fully satisfied 5 · Partially 3 · Minimal 1 · Failed 0"). The legend sits once above the grid; there is no pastel decoration, and status tints are used only when a chip is selected.
   - Binary criteria render as Met / Not met.
   - **Evidence per criterion:** a required "cite" when the score is below the top band (configurable), via highlight-to-cite from the response. This is the key auditability move.
   - **N/A** allowed only where the Standard says so, and requires a one-line reason.
   - **Weighted total** computed live in mono with tabular figures. It is labelled as computed, so practitioners don't adjust scores to hit a total.
4. **Step-structured variant** (process supervision, `alignerr/37c`): each step of the response is its own card with Correct / Partly / Incorrect chips and an optional "Rewrite this step" inline editor (opens a Markdown/Preview editor in place, pattern from `alignerr/37d`).
5. **Overall** questions in the rail: overall pass/fail per the Standard's rule (pre-filled from criteria, editable with reason), and a free-text summary.

### Layout: Author mode

1. **Prompt card** with the prompt the criteria are for (and optionally 1–3 sample responses, collapsed).
2. **Criteria builder** (content pane): an ordered list of criterion rows, each with: statement (one checkable claim), type (scale / binary), weight (1–3), "Must pass" toggle, positive/negative example snippet, and linked clause in the master Standard. Add row (`Ctrl+Enter` in last row), drag/`Alt+↑↓` to reorder, duplicate, delete with undo.
3. **Live lint** (right of each row, not AI-generated content): rule-based checks from the Standard's authoring guide. Flags compound criteria ("contains 'and': split into two?"), vague verbs ("appropriate", "good"), and criteria that restate the prompt. Each lint links to the guide clause. Dismissible with reason.
4. **Preview** toggle: shows the criteria as a grader will see them (the Grade grid), the pattern of the live preview beside the ontology config in `alignerr/67`.
5. **Self-test** (optional, if sample responses exist): grade the samples with your own criteria and see whether they discriminate ("All 3 samples scored 5 on C2: the criterion may not discriminate").

### Calibration variant (E-22 shared)
After submit on a calibration brief, the grid shows **your score vs the reference verdict** per criterion, with the Standards Author's explanation and the clause. Differences are marked with words ("You: 3 · Reference: 5"), not red. The practitioner can "Disagree with this reference" (goes to the Standards Author queue; good disagreements improve the Standard and are credited on the Practice Record, C11). Calibration time is paid (C1).

### Components and states

| Component | States |
|---|---|
| Score chip row | Unset; set; set below top band without evidence (inline helper "Add the passage that supports this score"); N/A with reason; locked (in review) |
| Weighted total | Hidden until all required criteria scored (avoids anchoring), then shown; recalculating |
| Reference answer tab | Collapsed; opened (logged; tooltip says "Opening this is fine; it's logged so labs can see how references are used") |
| Criteria builder row | Draft; lint warning; must-pass; invalid (empty statement); deleted (undo toast 8s) |
| Self-test panel | Not available (no samples); ready; result with discrimination warnings |
| Calibration reveal | Agreement summary ("Matched on 5 of 7 criteria"); per-criterion differences; disagreement submitted |

### Competitor patterns combined (and what we do differently)

- **Take** the rubric row × score chip visual and rating legend from Labelbox marketing (`labelbox.md` §18 and best 7), the step-level pill rating from `alignerr/37c`, the rewrite editor from `alignerr/37d`, the ontology config + live preview from the client side (`alignerr/67`), and Mercor's "critique the model response / critique the rubric / draft your own criteria" three-part structure (`mercor/19`) as the template for author mode.
- **Differently:**
  - Evidence required under the top band, so a grade can always be checked (P2).
  - Totals hidden until complete, so they don't anchor.
  - Rule-based lint, not an AI ghost-writer, keeps the criteria the practitioner's own work (C16).
  - Calibration shows reference verdicts with explanations instead of a bare percentage. TestGorilla's unexplained "56%" (`alignerr/13c`) is the failure we're avoiding.
  - Score labels are words, not Very good / Good / Bad / Very Bad pastel pills (`alignerr/37c`). Those read as consumer feedback rather than professional judgment.

### Differentiators surfaced
C1 (calibration and authoring time paid), C3 (criteria come from the pinned Standard version), C10 (every grade's evidence is what a Referee checks and a practitioner can challenge), C11 (credited Standard improvements on the Practice Record), C16 (lab-facing: criterion-level agreement in L-11), C18 (author mode is gated to Senior Practitioner+ and is a visible step toward Standards Author).

### Mobile behaviour
Grade mode "Mobile OK" for ≤ 6 criteria and responses ≤ 600 words: response first, then criteria as stacked cards with full-width chip rows (44px), and a sticky Submit bar. Author mode: desktop only (interstitial).

### Accessibility notes
Each criterion is a `group` with the criterion statement as its label; chips are a radio group ("Score for criterion 1, 4 options"). Weighted total in a polite live region only when complete. Lint warnings are linked to their row with `aria-describedby`. Drag reorder has keyboard equivalents.

### Data / metrics
Per-criterion agreement and variance across graders (finds ambiguous criteria); evidence citation rate by score band; reference-answer open rate and its correlation with agreement; N/A rate per criterion; author-mode lint warning acceptance rate; self-test discrimination warnings; calibration agreement by practitioner over time (first 3 rounds), feeding E-22 and readiness for production.

### Open questions
1. Default scale: 0/1/3/5 (Labelbox-style) or 1–5? The 0/1/3/5 gap pattern discourages fence-sitting; validate with lab research leads.
2. Should evidence be required for top-band scores too (labs sometimes want "why is this fully satisfied")?
3. In author mode, may Standards Authors see grader agreement on their criteria later (feedback loop), and is that credited on the Record?
4. Does hiding the weighted total frustrate practitioners who want to sanity-check? Test both.

---

## W-04 Brief type: prompt + reference response / code

| Field | Spec |
|---|---|
| ID / name | W-04 Prompt + reference response / code |
| Route | `/w/:briefId` (type = `author_response`, `author_prompt_response`, `code_response`) |
| Audience | Practitioners (field experts writing prompts and gold responses; software engineers on code briefs) |
| Priority | v1 |
| Entry / exits | As W-01 |
| Goal | Write a high-quality prompt and/or reference response (SFT data), or a code solution with tests, that is demonstrably the practitioner's own expert work |
| Primary action | **Submit response** (with authenticity attestation) |

### Layout

1. **Brief card** (content top): what to write ("Write a prompt a cardiology trainee would plausibly ask that current models get wrong, and a reference answer"), constraints (length, style, citation rules), and the acceptance checks the Referee will apply, as a short checklist mirrored in the rail. This is our version of the Outlier "Prompt Checklist" device (`outlier.md §1`), now real UI.
2. **Editor area** (content pane), one of:
   - **Prompt + response**: two stacked editors, "Prompt" and "Reference response" (pattern from `alignerr/45`, which uses two plain textareas). Ours are Markdown editors with a Write / Preview toggle (`alignerr/37d`), serif preview, a citation helper (insert source with URL/DOI, which renders in a references block), and live word count against the Standard's range.
   - **Rewrite an existing response**: left read-only original, right editable copy prefilled; "Show changes" diff toggle. Pattern from "To edit one of the existing responses you can … copy the text" in `alignerr/46`, made a first-class split instead of a copy instruction.
   - **Code**: a code editor (mono, syntax highlight, language selector from the brief, line numbers, bracket matching, find/replace `Ctrl+F`), a **Run** button against a sandboxed runtime with stdin and test cases from the brief, and an output console (stdout/stderr, exit code, runtime). A "Tests" tab lists provided tests (pass/fail) and lets the practitioner add their own. Pattern from `alignerr/46` (Python 3.12 selector + RUN CODE + split edit/diff).
3. **AI critic (optional, clearly labelled; right panel tab "Critic")**: if the engagement enables it, a panel lists critic notes (e.g. "Possible off-by-one in line 14"). Each note is a card with **Show in code** / **Dismiss** only. There is no "Apply" that inserts AI-written code or text. Practitioners make their own edits.
   - Labelled "Suggestions from an automated checker. Optional. Not used to score you."
   - Off by default per practitioner; a toggle in the panel header switches it on.
   - Failure state: "The checker is unavailable right now. Your work isn't affected." (contrast `alignerr/33` "Failed to get AI Critic response" toast with no context).
   - Logged: which notes were shown and dismissed, so the authenticity record is honest.
4. **Rail**: the acceptance checklist (from the brief), self-checks (length within range ✓, tests pass 4/5, citations present), and the attestation.
5. **Authenticity attestation (pre-submit, required where the engagement says so, C16)**: a checkbox with plain wording: "I wrote this response myself. I didn't paste output from an AI system. Where I used the optional checker, I made the edits myself." A link explains how authenticity is checked (evidence-based review, not detector-only; A-15). Pasting more than ~200 characters at once shows a gentle inline note, "Pasted text: if this is from your own notes, that's fine. If it's from a model, it can't be used for this brief." We don't log the clipboard *content*; we record a "paste of N characters" event, disclosed in M-11. This is the one input-level event we keep, and it is listed in the policy table.

### Components and states

| Component | States |
|---|---|
| Markdown editor | Write; Preview; over/under length (soft); autosaved; offline (local) |
| Code runner | Idle; running (spinner in the Run button, cancellable, 30s cap stated); success with output; runtime error (stderr in `restricted` text, line link); sandbox unavailable ("Run is unavailable; you can still submit. Tests will be run by the Referee tools.") |
| Tests tab | Provided tests pass/fail; custom tests; flaky test flag ("This provided test looks broken? Report a problem", which opens W-08 prefilled) |
| Critic panel | Off; on (loading); notes list; empty ("No notes"); unavailable |
| Paste note | Hidden; shown once per field per session |
| Attestation | Unchecked (Submit attempt focuses it); checked |

### Competitor patterns combined (and what we do differently)

- **Take** the code editor + language selector + run + split diff, and the critic side column, from `alignerr/46`, `47`; the plain prompt/response pair from `alignerr/45`; the Write/Preview response modal from `alignerr/37d`; the "prompt checklist" product-literal device from Outlier (`outlier.md §1`).
- **Differently:**
  - The critic can **point, not write**: no Preview/Apply/Discard insertion of AI text (`alignerr/46` has APPLY). That protects authenticity (C16) and the practitioner's authorship claim on the Record (C11).
  - The critic is opt-in per practitioner and explicitly not a scoring input.
  - Acceptance checks are shown up front, so the Referee's criteria aren't a surprise.
  - The authenticity attestation is plain-English and explains how checks work, instead of punitive removal after the fact. Handshake's pay withheld over "alleged AI use" [VE] and Alignerr's `51` removal screen are the failures we're avoiding.
  - Editors are sentence-case, without the dense all-caps toolbar of `alignerr/46`.

### Differentiators surfaced
C1 (writing time paid on the Work log, over-estimate paid), C9 (paste-event disclosure is the only input-level signal and is published), C11 (authored references are Record entries at NDA-safe detail, with opt-in named credit if the client allows), C16 (authenticity controls a lab can audit).

### Mobile behaviour
Desktop only (interstitial with "Email me a link"). Exception: prompt-only briefs under 150 words can be "Mobile OK" with a single editor and a sticky Submit.

### Accessibility notes
Code editor must support screen readers (use an editor with an accessible mode; announce line numbers on demand), `Tab` key behaviour toggle ("Tab inserts indent / Tab moves focus", shown in the editor footer, `Ctrl+M` to switch, the standard pattern). Run output in a polite live region. Diff uses +/− markers, not just colour.

### Data / metrics
Time per response vs estimate; run count and test pass rate at submit; critic enable rate, notes shown/dismissed, and correlation with Referee approval (to decide whether the critic helps); paste events per submission (aggregate only); attestation decline/abandon rate; rework rate by acceptance-check failure.

### Open questions
1. Paste-event logging: acceptable under C9 and C20, or does it read as surveillance? Needs legal and practitioner-panel review; the alternative is no input signal at all and authenticity by Referee review only.
2. Sandbox: our own runtime or a vetted provider? Security review (P6) needed for client code.
3. Should the critic exist at all for expert prose briefs (medicine, law), or only code?
4. Named credit for reference responses: which clients will allow it?

---
## W-05 Referee review mode

| Field | Spec |
|---|---|
| ID / name | W-05 Referee review mode |
| Route | `/w/:briefId/review` |
| Audience | Referees (level-gated, qualified in the field under review, C10); second Referees handling challenges (A-14) use the same mode with a "Challenge" header |
| Priority | MVP |
| Entry points | E-45 Referee queue ("Start reviewing"); notification for an escalation; A-14 challenge assignment; next-in-queue after a decision |
| Exits | Next review (same mode); E-45 queue; W-08 report a problem; back to the Referee home |
| Goal | Decide whether the practitioner's verdict meets the Standard, and if not, say exactly where and why, citing clauses, so the practitioner can fix it or challenge it |
| Primary action | **Approve**, **Request rework** or **Escalate** (one decision control) |

### Layout (inside the W-01 shell, compact density by default, Part 1 §3.3)

1. **Header bar** variant: "Referee review" type chip; the author shown **pseudonymously** with their level only ("Practitioner · Level: Senior · 3rd brief from this author today"), so review is about the work, not the person. Work log meter (Referee time is paid). Queue position "Review 6 of ~30". Decision control replaces Submit.
2. **Verdict rail (left) becomes "Author's verdict"**: every question with the author's answer, read-only, with their reason and citations. Each answer has a Referee control next to it: ✓ Agree / ⚑ Raise issue. Raising an issue on a question pre-anchors the issue to that answer.
3. **Content pane**: the same artefacts the author saw, in the same order the author saw them (position-bias honesty), with the author's citations highlighted. A toggle "Show my own view first" hides the author's verdict until the Referee has formed their own (blind-first review), as an engagement-level setting; when on, the rail shows "Your verdict" questions first, then reveals the author's for comparison. This raises the quality of review and is cheaper than double-authoring.
4. **Issue pins**: `I` or the toolbar "Raise issue" at a selection (text span, step card, criterion row, image region drawn as a box, audio/video time range). The pin opens the **issue composer** in the right panel's Issues tab:
   - **Category** (required; fixed list per engagement, e.g. "Misapplied clause", "Missing evidence", "Factual error in reason", "Preference not supported by reason", "Formatting"). Pattern from `alignerr/41`, minus "(add new category)".
   - **Clause** (required): searchable clause picker from the pinned Standard version, inserted as a chip.
   - **Severity**: "Must fix" (blocks approval) / "Note" (doesn't block; feedback only).
   - **Comment** (required, min 15 words for Must fix), with a writing guide link: say what, where, which clause, what would satisfy it.
   - **Suggested correction** (optional): e.g. "Score C2 at 3, not 5".
   - Buttons: "Add issue" / "Cancel" (sentence case).
5. **Right panel tabs**: Issues (list of pins in this review: number, category, severity, clause, first line; click scrolls to anchor) · Standard (as §0.8) · Author history (only the last 5 reviews' *outcomes* for this pseudonym on this engagement, for pattern spotting; no personal data) · Referee notes (private).
6. **Decision bar** (sticky at the bottom of the rail):
   - **Approve**: allowed only when there are no open Must-fix issues. Notes can remain. Optional "Mark as exemplary" (feeds Examples tab in the Standards panel with author credit, C11).
   - **Request rework**: requires ≥1 Must-fix issue. It shows a summary ("2 must-fix, 1 note") and an editable cover message to the author. It states that rework time is paid for the author.
   - **Escalate**: to Standards Author ("The Standard doesn't cover this case") or to a second Referee ("Outside my sub-specialty", "I have a conflict of interest"). A reason is required. Escalating is never counted against the Referee.
   - Keyboard: `Ctrl/Cmd+Enter` opens the decision bar with focus on the most likely action (Approve if no Must-fix, else Request rework). Never a one-key commit.

### Rework and challenge loop (the reviewer feedback loop)

```
Referee: Request rework (issues + clauses)
   → Practitioner sees rework banner in W-01 (paid), pins in context
      → per issue: Reply · Mark addressed (edit made) · Accept as noted · Challenge (C10)
   → Practitioner resubmits → same Referee (default) re-reviews only changed answers (diff view: "Changed since your review")
      → Approve, or another round (cap: 2 rework rounds, then auto-escalate to a second Referee, so no endless ping-pong)
Challenge path: practitioner writes a response (min 50 words) on any issue or on the overall outcome
   → A-14 assigns a second Referee qualified in the field, not the original one
   → second Referee sees both sides in this same mode with a "Challenge" header, decides Uphold / Reverse / Partly reverse with written reasoning
   → outcome posts to E-27 Review detail; a reversal updates the Review record and the first Referee's calibration stats (A-12)
```

- **Threads** follow `alignerr/43`, `44`, `48` (reply box, resolve, kebab menu), with names shown as role + level, timestamps, and an edit history ("edited 14:03") instead of silent edits. Issues can't be deleted once the author has seen them, only withdrawn with a reason (audit trail, A-29).
- **Tone guardrails**: the comment composer runs a rule-based lint for banned words (§5.2 of the playbook) and for unqualified judgments ("bad", "lazy", "wrong" without a clause), and prompts "Add the clause and passage". It's not AI-rewritten.
- **What the practitioner sees** (E-27): the Evidence card for each issue: reason · evidence excerpt · clause · decided by (Referee, level, field) · "Ask for a review". This is the P2 contract.

### Components and states

| Component | States |
|---|---|
| Author's verdict rows | Unreviewed; agreed; issue raised; changed since last review (rework round); blind-first hidden |
| Issue pin | Draft; open (must fix / note); replied; addressed (awaiting Referee check); accepted; challenged (locked; shows "With second Referee"); resolved; withdrawn (reason) |
| Decision bar | Approve disabled with reason ("2 must-fix issues open"); Request rework disabled ("Add at least one must-fix issue"); Escalate sheet; submitting; done |
| Queue | Next review loaded; no reviews ("No reviews waiting. Next batch expected around 15:00", our honest empty state); review reassigned elsewhere (author withdrew brief) |
| Conflict of interest | If the system detects a shared organisation or a recent co-review (from profile data), the review is never assigned. If the Referee self-declares, it's escalated without penalty |

### Competitor patterns combined (and what we do differently)

- **Take** the issue tool, categories, issue list, threaded reply and resolve from Labelbox (`alignerr/40`–`44`, `48`) and the review → rework → done workflow from the client workflow canvas (`alignerr/64`). Take Mercor's average-vs-target score card and rating distribution as the *aggregate* view that rolls up from these reviews into E-26 (`mercor/66`), but only alongside the evidence.
- **Differently:**
  - Every issue cites a Standard clause and has a severity. Without that, practitioners report "feedback all over the place" and "just vibes" [VE].
  - The practitioner can **challenge**, and a second qualified Referee decides (C10). Labelbox offers only reply/resolve; Mercor shows "no one-on-one feedback" (`mercor/62`); Handshake says "individual feedback isn't available due to scale" [VE].
  - Pseudonymous author, blind-first option, conflict-of-interest escalation.
  - A rework round cap with auto-escalation.
  - Sentence-case buttons, not CREATE ISSUE / SUBMIT / RESOLVE (`alignerr/41`, `43`).

### Differentiators surfaced
C10 Peer Review (qualified Referees, challenge path, second Referee), C4 (no restriction can follow from reviews without the E-41 process; review outcomes alone never remove anyone), C5 (accepted work stays paid; rework time paid), C11/C18 (exemplary marks and Referee level visible on the Record), C1 (Referee time logged and paid).

### Mobile behaviour
Desktop only for MVP (interstitial). v1: "Quick approve" on mobile for single-question, short-reason briefs: read the artefact and verdict, then Approve or "Open on desktop to raise issues".

### Accessibility notes
Issue pins are focusable buttons in document order with names including number, severity and category. The "Raise issue" on a selection has a keyboard path: select text with the keyboard (Shift+arrows), press `I`. Region drawing on images has a keyboard alternative (choose a grid cell: 3×3, then refine). The decision bar is a form with explicit labels; disabled buttons expose their reason via `aria-describedby`.

### Data / metrics
Review time vs estimate; approval / rework / escalation rates per Referee and per field; issues per review by category and clause (finds weak clauses, feeds L-05 and A-09); rework rounds per brief; challenge rate and reversal rate (C10 and Ledger C6); Referee calibration vs gold-reviewed sample (A-12); blind-first vs reveal agreement; inter-Referee agreement on double-reviewed samples.

### Open questions
1. Blind-first review: default on or engagement-chosen? It costs Referee time (paid), improves independence.
2. Should practitioners see the Referee's name (with consent) after the outcome, for professional accountability, or role + level only?
3. Rework round cap: 2 or 3?
4. Do "Note" severity issues count in the Review record, or only Must-fix ones?
5. Referee pay basis: hourly via Work log, or per review with a C1 over-run guarantee?

---

## W-06 Submission confirmation

| Field | Spec |
|---|---|
| ID / name | W-06 Submission confirmation |
| Route | `/w/:briefId/submitted` |
| Audience | Practitioners (also Referees after a decision, compact variant) |
| Priority | MVP |
| Entry points | Submit from W-01–W-04; Referee decision in W-05 (variant) |
| Exits | **Next brief** (W-01) · Back to engagement (E-23) · Work log (E-31) · Take a break (Home E-15) · W-07 if no next brief |
| Goal | Confirm the work is safely received, confirm the time and what it's worth, say what happens next and when, and make continuing (or stopping) effortless |
| Primary action | **Start next brief** (`Enter`) |

### Layout (centred, 640px column on the workspace canvas; not a modal, so it's linkable and survives reload)

1. **Status line** (serif H2, calm): "Verdict received" with a `standing`-coloured check glyph. No confetti, no "great job!" (P4).
2. **Time card** (pattern from `handshake/23`, without the activity bar):
   - "Work log for this brief: **16 min**" (mono, tabular), "Estimate was 12–18 min".
   - If over estimate: "That's 6 min over the estimate. All 24 min are paid." (C1, E3)
   - "Correct this time" link opens an inline editor (hours/minutes, reason required, this submission only, pattern from `handshake/24`). Corrections over +50% go to a light review, and the line says so.
   - Held time added after idle is shown as a separate line ("+4 min you added after a hold").
3. **Pay card**: "£16.53 pending" (Ledger figure with definition popover: "Pending = accepted or in review; paid on the next pay run"), "Pay run: Wednesday 22 Oct" (the published schedule, C5), and "Accepted work is never clawed back". Per-brief pay shows the amount plus "hourly equivalent £62/h". Links to E-29.
4. **What happens next** (3-row list with icons, the expectation-setting Mercor does well, `mercor/23` "hear back within 4 weeks"):
   - "A Referee in your field reviews about 1 in 5 briefs, usually within 2 working days."
   - "If they ask for rework, you'll see it on your engagement page; rework time is paid."
   - "Your review record updates when reviews arrive." → E-26.
5. **Session summary strip** (subtle, one line): "Today: 7 briefs · 1 h 52 min · £115.70 pending". It's not a streak and not a leaderboard (P4).
6. **Actions**: primary **Start next brief** (shows the next brief's type and estimate: "Next: Pairwise preference · est. 10–15 min"), secondary "Back to engagement", tertiary "I'm done for now".
7. **Auto-advance setting** (off by default): "Go straight to the next brief after submitting" toggle with a 3s interstitial that can be cancelled with `Esc`. Off by default because pause points reduce hurried verdicts (P5).

### Components and states

| State | Treatment |
|---|---|
| Success | As above |
| Submitted offline | "Saved on this device. We'll send it when you're back online." Time and pay cards show "pending sync". Next brief is available only if it's cached |
| Submission failed (server) | Does not navigate to W-06; stays in W-01 with an assertive error and Retry; the draft is safe |
| Paid qualification (E-12) | Pay card says "Qualification time paid at £40/h: £10.67"; next step "Results within 3 working days, with your score band and reasons" (C8) instead of next brief |
| Calibration brief | Shows the reference-verdict comparison link (W-03 calibration reveal) |
| Time correction submitted | Card shows "Corrected to 22 min (reason: reading source outside the brief) · under review" if over threshold |
| No next brief | Primary becomes "See panel outlook" and the page shows the W-07 honest empty state inline |
| Weekly plan reached | Neutral notice: "You've worked the 20 h you planned this week." Actions unchanged unless a contractual cap applies (then shown plainly with the date it resets) |
| Referee variant | "Review sent: approved / rework requested", Referee time, next review |

### Competitor patterns combined (and what we do differently)
- **Take** Handshake's explicit time-as-pay-basis confirmation and per-submission edit (`handshake/23`, `24`), Mercor's stated next-step timelines (`mercor/23`, `62` "payout in 7–14 days"), and Labelbox's continuous next-item flow (`alignerr/38` nav arrows).
- **Differently:** no Active/Inactive bar; pay and pay date are shown in the moment rather than in a separate app ("visit Alignerr", `alignerr/30`); "never clawed back" in plain words; no celebratory gamification; auto-advance off by default.

### Differentiators surfaced
C1 (over-estimate paid, explicitly), C5 (published pay date, no clawback), C10 (who reviews and when), C8 (for qualifications: score band and reasons promised with a date).

### Mobile behaviour
Single column at 390px; cards full width; sticky bottom bar with "Start next brief" (full width) and "Done for now" (text). Same content.

### Accessibility notes
On load, focus moves to the H2 status line (announced). Time and pay values have text alternatives with units ("16 minutes"). The auto-advance interstitial respects WCAG 2.2.1 (cancellable, adjustable, off by default).

### Data / metrics
Next-brief continuation rate; "done for now" rate by session length (fatigue signal for scheduling, not enforcement); time-correction rate and median delta (estimate quality); auto-advance opt-in rate; click-through to Work log and pay.

### Open questions
1. Show the session summary at all? It could feel like a productivity tracker; test with practitioners.
2. Threshold for time corrections going to review (+50%? +30 min?).
3. Should the review-rate disclosure ("1 in 5") be per engagement and live from the Ledger?

---
## W-07 No briefs available state

| Field | Spec |
|---|---|
| ID / name | W-07 No briefs available |
| Route | `/w/empty` (also rendered inline in W-06 and E-23 when the queue is empty) |
| Audience | Practitioners on an active engagement or panel with no available briefs |
| Priority | MVP |
| Entry points | "Start next brief" when none exist; W-06 last-brief state; direct link from E-23 or Home |
| Exits | E-19 Panel outlook; E-48 notification settings ("Tell me when briefs arrive"); E-11 qualifications (to widen eligibility, only if relevant); E-15 Home; E-23 engagement |
| Goal | Tell the truth about why there's no work, when more is expected, and what (if anything) the practitioner can usefully do, without making them refresh |
| Primary action | **Notify me when briefs arrive** (on by default if already set; then the primary becomes "Back to home") |

### Layout (centred 720px column)

1. **Headline (serif H2)**: "No briefs this week in Clinical Medicine" (Part 1 §3.3 Honest empty state; playbook §5.3 replacement for "empty queue").
2. **Reason line** (one sentence, from the delivery lead's status in A-07, chosen from a fixed list plus free text): "The client is reviewing the last batch before sending more." / "This engagement's current phase is complete." / "We've paused intake while the Standard is updated (v3.3, effective 21 Oct)."
3. **Outlook card**: "Expected next: **week of 19 Oct**" (Ledger figure with confidence: "Our forecast has been within a week 8 of the last 10 times", which is computed, not marketing). If unknown: "We don't have a date yet. We'll tell you as soon as we do, and at least every 7 days either way."
4. **Your terms during the gap** (Terms chip row, P1): "Your engagement continues · Rate Lock unchanged · Notice terms unchanged: 14 days". If this engagement *is* ending, the page never says so here. That is E-40 with notice and wind-down pay (C2), and a banner links to it.
5. **Ledger context** (small, below): "Panel utilisation this quarter: 71% of active practitioners in your field were offered work" (C6, with definition and as-of date). It's honest context, not a promise.
6. **Useful things (only real ones)**: up to 3 rows. Examples: "A paid qualification for Pharmacology opens briefs on 2 more engagements (est. 30–45 min, £40/h)"; "Review the Standard v3.3 changes (paid reading time: 10 min)" (only if the engagement pays for it); "Update your availability". No "join our subreddit / follow us on LinkedIn" filler (contrast `alignerr/26`, `26b`).
7. **Notify control**: channel chips (email / SMS / push per E-48), "Notify me" button. Once on: "We'll notify you by email when briefs arrive."
8. **Real-time queue variant** (engagements with live streaming briefs): "Waiting for the next brief. It'll appear here automatically." Pattern from `alignerr/36` ("Waiting for task… Leave this window open"), with two differences: waiting time isn't paid unless the engagement pays standby (stated either way: "Waiting time isn't paid on this engagement" or "Standby is paid at £20/h, to 30 min"), and the practitioner can leave and be notified instead of having to keep the window open.

### Components and states

| State | Treatment |
|---|---|
| Temporary gap with date | As above |
| Gap without a date | "No date yet" copy + 7-day update promise |
| Engagement paused by client | Reason + expected resume + "Your pay to date is unaffected: £430 paid, £62 pending" |
| Engagement ending | Banner to E-40 (notice days, wind-down pay); this page doesn't break that news itself |
| All briefs reserved by others | "All available briefs are in progress. Some may return to the queue; we'll notify you." |
| Not yet eligible (qualification pending) | Points to E-14 status with its date |
| Live queue waiting | As item 8 |
| Error loading outlook | Show the headline and notify control; outlook card says "Forecast unavailable right now" |

### Competitor patterns combined (and what we do differently)
- **Take** the live "waiting for next item" mechanic from `alignerr/36`, and the expectation-setting of Mercor (`mercor/23`) and Handshake's waiting room (`handshake/05`).
- **Differently:** a reason, a date (or a promise of updates), terms unchanged, and Ledger context. Competitors show "No projects available… we will notify you" for months (`alignerr/30e`, post title "Been like this forever now"), "Check back later" with social links (`alignerr/26`), or Outlier's EQ, the most-cited frustration [VE]. We never use "empty queue" or "waiting list" (playbook §5.2).

### Differentiators surfaced
C6 Open Ledger (utilisation, forecast accuracy), C7 Work-First Intake (published expected waits), C2 (engagement endings go through notice, not silence), C3 (terms unchanged), C1 (paid reading/qualification shown as paid).

### Mobile behaviour
Fully supported: single column, notify control as a sticky bottom button. This is the page practitioners most often open on phones from a notification.

### Accessibility notes
Headline is the H1 of the page (focus on load). Forecast confidence has a text explanation, not just an icon. No auto-refresh of the whole page; the live-queue variant announces "A brief is ready" in a polite live region and moves focus only on user action.

### Data / metrics
W-07 views per active practitioner per week (the EQ index; also a Ledger input); forecast accuracy (expected vs actual next-brief date); notify opt-in rate; return latency after notification; qualification starts from this page; support tickets tagged "no work" per 100 practitioners.

### Open questions
1. Should standby time on live-queue engagements always be paid (strong C1 reading), or disclosed per engagement?
2. Is the forecast confidence line ("8 of the last 10 times") reassuring or exposing? Depends on our actual accuracy; don't ship until A-05 forecasting is measured.
3. Panel-level vs engagement-level empty states: when a practitioner has 2 engagements and one is empty, does W-07 appear at all, or does "Start next brief" route to the other?

---

## W-08 Report a problem with a brief

| Field | Spec |
|---|---|
| ID / name | W-08 Report a problem with a brief |
| Route | Modal (dialog) on W-01–W-05; deep-linkable as `?report=1` |
| Audience | Practitioners and Referees |
| Priority | MVP |
| Entry points | Header "Report a problem" (`Ctrl/Cmd+Shift+F`); artefact failure states ("Report a problem" link); Skip reason "Something's broken"; flaky test flag (W-04); Protected assignment step-away |
| Exits | Back to the brief (problem logged, brief continues); brief held or released with time paid; W-06 variant "Reported" when the brief is set aside; Welfare booking (C14) |
| Goal | Make it fast and safe to say "this brief is broken / unclear / harmful / not working", route it to the right person, and never cost the practitioner time or standing |
| Primary action | **Send report** |

### Layout (dialog 640px, two steps; step 2 is skipped for one-tap categories)

**Step 1: What's wrong?** A triage grid of tiles (2 columns), pattern from Mercor's issue reporter (`mercor/17`: icon tile + title + one-line description, including Accommodation):

| Tile | Description line | Routes to | Brief handling |
|---|---|---|---|
| Content is broken | "A response didn't load, is cut off, or the prompt is garbled" | Delivery lead (A-07) | Brief set aside; time paid |
| Responses are identical or empty | "A and B are the same, or one is blank" | Delivery lead | Set aside; time paid |
| The Standard is unclear | "I can't tell which clause applies, or clauses conflict" | Standards Author (Q&A thread, E-25) | Choose: keep working with a note / set aside |
| Outside my field / conflict of interest | "I'm not qualified for this one, or I know the people involved" | Delivery lead (re-route) | Released; time paid; never scored |
| Harmful or distressing content | "Content I wasn't told to expect, or that I need to step away from" | Welfare lead (A-23) + Delivery lead; urgent | Content hidden immediately; released; time paid; counselling link; no penalty (C14) |
| Possible personal data or confidential information | "Real names, medical records, credentials in the prompt" | Delivery lead + Security (P6) | Content hidden; held |
| Technical problem | "The editor, code runner or media player isn't working" | Support (E-53), with diagnostic bundle (browser, version, error IDs; no screenshots unless the user attaches one) | Keep working or set aside |
| Accommodation | "I need a transcript, more time, or a different format" | Delivery lead + Support | Held; time paid |
| Something else | "Tell us in your own words" | Delivery lead | Choice |

**Step 2: Details** (for categories that need them):
- Anchor (optional): "Point to where" (pre-filled if the practitioner had a selection; otherwise a button to select in the brief; for media, the current timestamp).
- Description textarea (optional for one-tap categories; required for "Something else" and "Standard is unclear", min 10 words).
- Clause picker (for "Standard is unclear").
- Attachment (optional screenshot, uploaded by the practitioner only; we never capture one).
- "What should happen to this brief?" radio: Keep working · Set aside (time paid). Default depends on category.
- Footer: "Send report" (primary) · "Cancel". Under the button: "Reporting is never scored. Your 8 min on this brief are paid."

**After sending**: an inline confirmation in the dialog: "Report sent to the delivery lead. Usually acknowledged within 4 working hours. You'll see the reply on your engagement page." Then the dialog closes back to the brief (if Keep working) or to W-06 "Reported" variant (if set aside). For the harmful-content category, the confirmation adds "Talk to someone now: book a paid counselling session" and "Take a break" (C14).

### Components and states

| State | Treatment |
|---|---|
| Default | Grid of tiles, first tile focused |
| Category with details | Step 2 with back link |
| One-tap category (harmful content, outside my field) | Sends on confirm with a single "Send and step away" button; content hidden instantly on tile selection, before sending |
| Offline | "Saved; we'll send it when you're back online." Brief can still be set aside locally (time keeps holding) |
| Send failed | Inline error, retry; the text stays in the field |
| Duplicate (others reported the same brief) | After sending: "3 other practitioners reported this. The delivery lead is on it." This reassures the practitioner it's not them |
| Report status later | Visible on E-23 notices and E-55: Sent → Acknowledged (name and role) → Resolved (with note). Brief voided if confirmed broken; time paid either way |

### Competitor patterns combined (and what we do differently)
- **Take** Mercor's structured tile triage with an accommodation option (`mercor/17`) and its floating "Report Issue" entry (`mercor/66`); Labelbox's issue thread as the status channel (`alignerr/43`, `48`, where a labeler replies "Will skip this task" to a blurry-image issue: we make that a first-class route with time paid).
- **Differently:** the routes are named (who receives it, the acknowledgement SLA). Time is paid and reporting is never scored. Harmful content routes to Welfare and hides the content instantly (C14). Diagnostics never include screen capture (C9). Status comes back in-product rather than in Discord/Discourse (`alignerr/23b`) or Slack (`mercor/65`).

### Differentiators surfaced
C1 (time paid on set-aside briefs), C9 (no automatic screenshots), C14 (Protected Assignments: step away without penalty, counselling), C3 (unclear-Standard reports feed Standards revisions with notice), C12-adjacent (status is visible and answered by a named role).

### Mobile behaviour
Bottom sheet at <768px with tiles as a single-column list (44px rows, icon + title + description), and step 2 full-screen. The harmful-content tile is pinned first on mobile for Protected assignments.

### Accessibility notes
`role="dialog"` with `aria-modal`, labelled by its heading, focus trapped, `Esc` closes (with a confirmation only if text was typed). Tiles are a radio group with descriptions linked via `aria-describedby`. Instant content hiding is announced ("Content hidden").

### Data / metrics
Reports per 100 briefs by category and engagement (brief quality index for labs, L-14); time to acknowledgement and resolution vs SLA; share of reports that void a brief; harmful-content reports and welfare follow-up rate (A-23, aggregated only); "Standard is unclear" reports per clause (drives L-05 revisions); repeat reporters (to support, never to penalise).

### Open questions
1. Acknowledgement SLA: 4 working hours realistic for delivery leads across time zones?
2. Should "Outside my field" ever affect matching (to stop sending similar briefs)? Yes for routing, never as a score; confirm with A-05.
3. Do labs get raw report text (L-14) or only categories and counts? Default: categories and Referee-curated summaries; raw text only with practitioner consent.

---

## Cross-page summary

### The reviewer feedback loop, end to end (W-01 → W-05 → W-01 → E-27/E-28)

| Step | Page | What the practitioner sees | Commitment |
|---|---|---|---|
| 1 | W-01–W-04 | Standard version pinned, reasons with citations | C3 |
| 2 | W-06 | "1 in 5 reviewed, usually within 2 working days" | C10 |
| 3 | W-05 | Referee in the field raises clause-cited issues | C10 |
| 4 | W-01 rework | Pins in context, rework paid, reply / addressed / accept / challenge | C1, C10 |
| 5 | W-05 second round | Diff of changes; cap 2 rounds then auto-escalate | C10 |
| 6 | E-27 | Evidence card per issue, outcome, decided by role and level | P2 |
| 7 | E-28 / A-14 | Challenge read by a second qualified Referee | C10 |
| 8 | E-26 | Review record: average vs target + distribution, each linked to evidence (the `mercor/66` card, with evidence) | C10, C11 |
| 9 | E-41 (only if ever needed) | Any restriction goes through Reasons and Review, never straight from review scores | C4 |

### Shortcut and component inventory introduced in this part

Workspace shell, Work log meter (with hold/add-time), Autosave indicator, Verdict rail, Artefact card (9 variants), Compare region (2-up, N-up, list), Rank list, Strength scale, Criteria grid, Criteria builder with lint, Code runner + Tests tab, Critic panel (point-not-write), Authenticity attestation, Standards panel (versioned, searchable, clause chips, diff), Issue pin + composer + thread (with challenge), Decision bar, Brief problem report dialog, Honest empty state, Submission confirmation cards. Keyboard map in §0.7.

### Open questions that cut across all W pages
1. **Paste-event logging (W-04)** is the only input-level signal we'd keep. Decide before M-11 is published; if kept, it must appear in the M-11 table.
2. **Idle hold** (10 min) and **reservation** (2 h) defaults need research with time-poor senior practitioners.
3. **Proctoring exception**: which client contracts would require it, and do we accept those engagements at all at MVP? The default answer should be no.
4. **Dark mood default** in the workspace.
5. **Mobile OK** brief-type list for MVP.
6. **Accessibility of media briefs** without transcripts: should engagements be required to supply them before launch?

*Page count covered: 8 (W-01 to W-08), plus the shared workspace system (§0) they all inherit.*
