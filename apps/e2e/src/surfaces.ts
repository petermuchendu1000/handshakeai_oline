/**
 * Surfaces, their origins, and the MVP page inventory the projects walk.
 *
 * Host → surface routing is the product's own (`apps/web/src/server/surface.ts`, 01 §1.2, 33 §3.4):
 * `localhost` is marketing, `app.` / `labs.` / `ops.` are the three signed-in shells. Chromium
 * resolves any `*.localhost` name to the loopback address without a hosts-file entry, which is why
 * the suite addresses the shells by host rather than through the `pa_surface` chooser cookie.
 *
 * 33 §7.11 gates E2E on "100% of MVP pages visited by `smoke` or `js-off` at least weekly; list
 * derived from `pageId` exports with priority MVP". That list is 90-odd pages and nearly all of them
 * need a signed-in persona and a seeded world. The inventory below is therefore split by what it
 * actually takes to open the page, so the gap is countable instead of invisible:
 *
 *   ANONYMOUS_READ_PAGES  — open to anybody, render with no database. Covered today.
 *   DATABASE_READ_PAGES   — open to anybody, but 500 without `DATABASE_URL`. Need local Supabase.
 *   PERSONA_PAGES         — need a signed-in persona from the `e2e` seed profile, which does not
 *                           exist yet (33 §3.5 defines it; `tooling/seed` has `minimal` and `slice`).
 *
 * Page IDs and routes are the blueprint's (`design_research/blueprint/00_README.md` §5); every
 * `fact` below was read off the page as it renders, not copied from a spec.
 */
import { BASE_URL } from './config.js';

export const SURFACES = ['marketing', 'app', 'labs', 'ops'] as const;
export type Surface = (typeof SURFACES)[number];

/** Host prefix per surface, matching `HOSTS` in `apps/web/src/server/surface.ts`. */
const HOST_PREFIX: Readonly<Record<Surface, string>> = {
  marketing: '',
  app: 'app.',
  labs: 'labs.',
  ops: 'ops.',
};

/** Origin of a surface, derived from `BASE_URL` so one variable moves the whole suite. */
export function origin(surface: Surface): string {
  const base = new URL(BASE_URL);
  const url = new URL(base.toString());
  url.hostname = `${HOST_PREFIX[surface]}${base.hostname}`;
  url.pathname = '/';
  return url.toString().replace(/\/$/, '');
}

/** Absolute URL of a path on a surface. */
export function url(surface: Surface, path: string): string {
  return `${origin(surface)}${path}`;
}

/** Every origin this product serves, for the third-party request checks of the `privacy` project. */
export function ourOrigins(): readonly string[] {
  return SURFACES.map((s) => origin(s));
}

export interface MvpPage {
  /** Blueprint page ID, which the page also renders as `data-page-id` where it has a wrapper. */
  readonly pageId: string;
  readonly surface: Surface;
  readonly path: string;
  /** The `<h1>` the page renders. A read page that renders no facts fails AP8 (01 §3.5). */
  readonly heading: string;
}

/**
 * MVP read pages that render with no session and no database. These are the `js-off` and `a11y`
 * corpus today, and the part of §7.11's gate that can be honestly claimed.
 */
export const ANONYMOUS_READ_PAGES: readonly MvpPage[] = [
  { pageId: 'M-01', surface: 'marketing', path: '/', heading: 'Judgment, held to a standard.' },
  {
    pageId: 'M-02',
    surface: 'marketing',
    path: '/practitioners',
    heading: 'Your judgment is the work. These are the terms we are writing so it is treated that way.',
  },
  { pageId: 'M-04', surface: 'marketing', path: '/briefs', heading: 'Open briefs' },
  { pageId: 'M-06', surface: 'marketing', path: '/how-it-works', heading: 'From application to your first paid brief' },
  { pageId: 'M-07', surface: 'marketing', path: '/good-standing', heading: 'Good Standing: how it will work' },
  {
    pageId: 'M-11',
    surface: 'marketing',
    path: '/work-log-policy',
    heading: 'Output, not keystrokes: the Work log policy we will apply',
  },
  { pageId: 'M-12', surface: 'marketing', path: '/agreement', heading: 'Practitioner agreement' },
  { pageId: 'M-19', surface: 'marketing', path: '/panels/clinical-medicine/notify', heading: 'Notify me' },
  {
    pageId: 'M-24',
    surface: 'marketing',
    path: '/about',
    heading: "The expert network that treats human judgment as a profession's work",
  },
  { pageId: 'M-30', surface: 'marketing', path: '/labs', heading: 'Answers are abundant. Trustworthy verdicts are scarce.' },
  { pageId: 'S-13', surface: 'marketing', path: '/legal/terms', heading: 'Terms of service' },
  { pageId: 'S-14', surface: 'marketing', path: '/legal/privacy', heading: 'Privacy notice' },
  { pageId: 'S-21', surface: 'marketing', path: '/security/disclosure', heading: 'Responsible disclosure' },
];

/**
 * MVP read pages that are open to anybody but read the database, and answer 500 without it. They are
 * not in the corpus above because there is no local Supabase in every environment this suite runs in;
 * `js-off` covers them as soon as the stack is up (see the fixme in `tests/js-off`).
 */
export const DATABASE_READ_PAGES: readonly MvpPage[] = [
  { pageId: 'M-10', surface: 'marketing', path: '/pay', heading: 'Pay sheet' },
  { pageId: 'M-13', surface: 'marketing', path: '/eligibility', heading: 'Can I work from where I live?' },
  { pageId: 'M-32', surface: 'marketing', path: '/trust', heading: 'Security and trust' },
  { pageId: 'M-20', surface: 'marketing', path: '/ledger', heading: 'Open Ledger' },
  { pageId: 'S-12', surface: 'marketing', path: '/status', heading: 'Status' },
];

/** The sign-in page of each shell (S-01), which is the one page on each surface that needs no session. */
export const SIGN_IN_PAGES: readonly MvpPage[] = [
  { pageId: 'S-01', surface: 'app', path: '/auth', heading: 'Continue to Pantheons AI' },
  { pageId: 'S-01', surface: 'labs', path: '/auth', heading: 'Continue to Pantheons AI' },
  { pageId: 'S-01', surface: 'ops', path: '/auth', heading: 'Continue to Pantheons AI' },
];
