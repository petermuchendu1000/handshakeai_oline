/**
 * Fixtures the projects share.
 *
 *  - `traffic`  — every request the page made and the body of every text-ish response, which is what
 *                 the `privacy` project asserts over ("the HTML and every response body contain no
 *                 canary token"; "every network request goes to our hosts only", 33 §7.9).
 *  - `axe`      — an `@axe-core/playwright` run bound to the current page with the WCAG tags 01 §3.7
 *                 names, for the `a11y` project.
 *  - `as`       — signs a seeded persona in on the current page (33 §7.9).
 *
 * Response bodies are read as the responses arrive, not at assertion time: by then the page may have
 * navigated and the body is gone. Each read is a promise collected into a list and awaited once, so a
 * body that cannot be read (a redirect, a cached response) is recorded as unreadable rather than
 * silently dropped — a privacy scan that quietly skipped bodies would be the kind of gate this suite
 * exists to remove.
 */
import AxeBuilder from '@axe-core/playwright';
import { test as base, type Page } from 'playwright/test';
import { signIn } from './auth.js';
import type { PersonaKey } from './personas.js';
import { ourOrigins } from './surfaces.js';

/** WCAG tags of 01 §3.7 / 33 §7.9: WCAG 2.0, 2.1 and 2.2, levels A and AA. */
export const WCAG_TAGS: readonly string[] = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22a',
  'wcag22aa',
];

export interface ResponseBody {
  readonly url: string;
  readonly status: number;
  readonly contentType: string;
  /** The body, or null when the browser could not hand it over (redirects, 304s). */
  readonly body: string | null;
}

export interface Traffic {
  /** Every request URL the page issued, in order. */
  requests(): readonly string[];
  /** Request URLs whose origin is none of ours. */
  thirdParty(): readonly string[];
  /** Bodies of every text-ish response so far. Awaits the reads in flight. */
  bodies(): Promise<readonly ResponseBody[]>;
}

const TEXTUAL = /^(?:text\/|application\/(?:json|xml|javascript|x-ndjson))/;

function watch(page: Page): Traffic {
  const requests: string[] = [];
  const pending: Promise<ResponseBody>[] = [];
  const ours = ourOrigins();

  page.on('request', (request) => {
    requests.push(request.url());
  });
  page.on('response', (response) => {
    const contentType = response.headers()['content-type'] ?? '';
    if (!TEXTUAL.test(contentType)) return;
    pending.push(
      response
        .text()
        .then((body): ResponseBody => ({ url: response.url(), status: response.status(), contentType, body }))
        .catch((): ResponseBody => ({ url: response.url(), status: response.status(), contentType, body: null })),
    );
  });

  return {
    requests: () => [...requests],
    thirdParty: () =>
      requests.filter((candidate) => {
        // `data:`, `blob:` and `about:` are the page's own bytes, not a network hop.
        if (/^(?:data|blob|about):/.test(candidate)) return false;
        try {
          const { origin } = new URL(candidate);
          return !ours.includes(origin);
        } catch {
          return false;
        }
      }),
    bodies: async () => Promise.all(pending),
  };
}

interface Fixtures {
  traffic: Traffic;
  axe: () => AxeBuilder;
  as: (persona: PersonaKey) => Promise<void>;
}

export const test = base.extend<Fixtures>({
  traffic: async ({ page }, use) => {
    await use(watch(page));
  },
  axe: async ({ page }, use) => {
    await use(() => new AxeBuilder({ page }).withTags([...WCAG_TAGS]));
  },
  as: async ({ page }, use) => {
    await use((persona: PersonaKey) => signIn(page, persona));
  },
});

export { expect } from 'playwright/test';
