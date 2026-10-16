# ADR-0043: The Walden brand theme supersedes blueprint §3.3, and a token name nobody defines is a build failure

- **Status:** Accepted (16 Oct 2026). Implemented in `packages/ui/src/tokens/` and proved by
  `packages/ui/test/tokens.test.ts` and `apps/web/test/design-tokens.test.ts`.
- **Deciders:** the founder (instruction: _"We need to follow the walden brand theme — everywhere —
  end to end"_, with the brand source named as _"go to walden university website - check for dom,
  and all stylings and typography"_), recorded for everyone who touches a colour afterwards
- **Related:** `packages/ui/src/tokens/color.ts`, `packages/ui/src/tokens/scales.ts`,
  `packages/ui/src/tokens/contrast.ts`, `packages/ui/src/styles/base.css`,
  `packages/ui/src/styles/components.css`, `packages/ui/src/styles/index.css`,
  `apps/web/src/fonts.ts`, `apps/web/app/fonts.css`,
  `design_research/blueprint/01_recommendation_and_architecture.md` §3.3 (superseded)

## Context

Blueprint 01 §3.3 proposed a foundation of its own: Source Serif 4 + Public Sans, "Ledger Navy"
`#1F3355`, "Brass" `#8A6A1E`, a warm `#FAF9F6` paper. Every colour and face token was built from
that table, and `01 §3.3` is cited in the token files as their source.

The founder's instruction replaces that source. The brand to follow is Walden University's, and the
source of truth for it is Walden's own site rather than any description of it.

## Decision

**1. The brand source is Walden's served CSS, not a style guide about it.**

The theme was read from `waldenu.edu`: the live `wal_base_2024` theme, 1.41 MB + 56.8 KB of
stylesheets, plus the rendered DOM.

The published alternative was checked and rejected on the evidence. The two Walden LibGuides
branding pages — [waldenadminguide/branding](https://academicguides.waldenu.edu/waldenadminguide/branding)
and [waldenstyleguide/branding](https://academicguides.waldenu.edu/waldenstyleguide/branding) —
are **library page-styling guides, not the university palette**. Both state the same short list:
Brown `#574319` for H2 box headers, Grey `#DDDDDD` for box borders, White `#FFF`, Black `#000`,
Red `#FF0000`, and `#ECDBAC` for footer links. For the actual colour requirements both point at an
image (`styleguide_colors.jpg`), which is not machine-readable, so neither page can serve as a
source at all. Measured against the live theme: `#574319` appears **0 times**, `#ECDBAC` 0 times,
`#DDDDDD` once. The one value these pages and the live CSS share in spirit is the teal — `#00657c`
occurs twice in the current theme — and it is the brand teal we take as `review`.

So the served CSS is not merely preferred over a style guide; for colour it is the only source
that exists in a readable form. Where the two could differ, **the served CSS wins** — it is what
the brand looks like today.

**2. Every token is a literal or a measured derivation, and says which it is.**

A token either quotes the Walden rule it came from, or is marked `[derived]` and names the Walden
colour it came from, the requirement that forced the change, and the ratio it reaches. The
derivation is mechanical: same HSL hue and saturation, lightness walked in 0.002 steps until the
pairing it has to carry reaches WCAG 2.2 AA. There is no third category — nothing in the palette is
a judgement call about what "looks Walden".

**3. Where Walden fails WCAG 2.2 AA, accessibility wins and the departure is recorded.**

Walden's own CSS fails AA in three places, and this is not a defect in Walden's taste — it is what
a marketing site can get away with and a product that pays people cannot:

| Walden's value                                                | Measured        | Requirement     | What we ship                                                                                                           |
| ------------------------------------------------------------- | --------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------- |
| every button's hover `background-color:#00a887;color:#ffffff` | 3.02:1          | 4.5 (text)      | the same green darkened to `#007E65`, white at 5.03:1                                                                  |
| `input{border:1px solid #b0aeb0}`, hairline `#aaaaaa`         | 2.2:1, 2.09:1   | 3 (WCAG 1.4.11) | `#aaaaaa` darkened to `#8C8C8C`, 3.03:1                                                                                |
| Walden Gold `#fdb71a` as text                                 | 1.76:1 on white | 4.5 (text)      | gold stays a FILL carrying navy, as `.e-btn--primary` already does (7.58:1); `seal` and `notice` are the gold darkened |

The alternative — shipping Walden's literal hover green — would have put 3.02:1 text on every
primary action in the product. For a platform whose product is trust, and whose practitioners
include people using assistive technology, that is not a trade we can make silently. 134/134 pairs
now pass in both moods; the lowest text ratio is 4.50:1.

**4. Walden has no dark mode, so the dark scale is ours and admits it.**

There is no `prefers-color-scheme` block anywhere in Walden's CSS. The dark "lab" mood is therefore
derived end to end: Walden navy `#00334c` taken down to a near-black ground, and every other value a
Walden hue lightened until it clears that ground. Every dark token carries `[derived]`.

**5. `heading` is a new token, because Walden's headings are not its body ink.**

Walden sets one rule for all six levels — `h1,h2,h3,h4,h5,h6,.h1..{color:#00334c}` — and then gives
each level a named serif face. Reproducing that needs a heading colour distinct from the ink ramp,
which the 25-token set did not have. Collapsing the two (making `ink-900` navy) would have turned
every paragraph in the product navy, which is not what Walden does.

**6. Muli is Mulish.** Walden self-hosts the named cuts `"Muli Regular"`, `"Muli Semibold"`,
`"Muli Bold"` and `"Noto Serif Regular"`, `"Noto Serif Semibold"`, `"Noto Serif Bold"`. Muli was
renamed Mulish upstream and is the same typeface. We load one variable file per style rather than
six static cuts: all three weights, fewer bytes, and `font-src 'self'` keeps working because
`@fontsource-variable` files are served from our own origin. 700 joins the weight scale because it
is what Walden's headings and buttons are. 500 stays, and is marked as not a Walden weight: the
app's dense tables and 12px meta rows need a step Walden, a marketing site, never had to provide.

**7. A `var(--pa-*)` name that nothing defines fails the build.**

This is the half of the decision that is not about Walden at all. Eight custom-property names in the
web app were names the token generator has never emitted — `--pa-color-surface`,
`--pa-color-surface-sunk`, `--pa-color-line`, `--pa-color-ink-700`, `--pa-color-ink-500`,
`--pa-color-review-surface`, `--pa-border` and `--pa-font-meta` (the generator emits `--pa-surface`,
`--pa-line`, `--pa-ink-700`: there is no `color` segment). CSS cannot report a misspelt custom
property; it renders the `var()` fallback. So the entire workspace surface and both Good Standing
pages were painted from hardcoded hex of a palette that had already been replaced, and
`[data-theme='dark']` could not reach any of them, because the names it sets were never the names
they read. **Nothing failed. The colours were simply wrong, everywhere, and had been for the whole
life of those files.** This is the same shape as the gates of PR #1: a wiring that looks connected
and does nothing.

`apps/web/test/design-tokens.test.ts` now collects every `--pa-*` definition and every `var(--pa-*)`
reference across the app and the ui styles, and fails on any reference with no definition. It also
fails on any hex in an app stylesheet, which is what let the wrong names hide. One exemption exists
and has to be argued in the declaration's own block with the marker `theme-independent`: the MFA QR
quiet zone, which must stay white in both moods or authenticator apps cannot read the code.

## Consequences

- Blueprint 01 §3.3's colour table and face choices are **superseded**. The blueprint stays as the
  product spec it is; its §3.3 foundation is history, and `packages/ui/src/tokens/` no longer cites
  it as a source. Its _rules_ survive where they are about use rather than value: status colours
  carry the four Good Standing meanings, no gradients on UI, meta never below 12, tabular numerals
  wherever money or time appears, no all-caps headings.
- Two assertions in `packages/ui/test/tokens.test.ts` that pinned blueprint ratios (navy on paper
  "about 12:1", brass on white "5.1:1") now pin the Walden values (12.56:1 and 4.78:1), and one
  also pins Walden Gold's 1.76:1 on white — the measurement that makes it a fill and never text.
- The button system changes shape as well as colour: Walden's `border-radius:3rem` makes every
  button a pill, `input{border-radius:0}` makes every field square, and `--primary` is now the gold
  fill with a navy label while `--secondary` is the navy fill with a white one. Both raise to
  Walden's `0 .25rem .5rem 0 rgba(0,0,0,.16)` on hover.
- Heading line-heights go from 1.25 to Walden's 1.5, so pages are taller. There are no visual
  snapshot tests to update; the a11y suite is what guards the change.
- Anyone adding a colour has two jobs, not one: quote the Walden rule or record the derivation and
  its measurement, and add the pairing to `contrastRequirements` so it is proved rather than assumed.
