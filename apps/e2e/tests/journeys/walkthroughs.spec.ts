/**
 * `journeys` — weekly and before releases that touch them. 33 §7.9: "One browser walk-through per
 * journey of 32 (practitioner lifecycle, lab lifecycle, money flow, Good Standing, wind-down, deletion
 * and export, pay-run incident) on the screens a person sees."
 *
 * These are the BROWSER walk-throughs. The suites named `e2e.j1_…`–`e2e.j7_…` in 32 §12.3 run below
 * the browser in `apps/web/test/journeys/` on the L5 harness and are not this package's; `main.yml`
 * runs them through `@pantheons/web`'s own `test:journeys` script.
 *
 * Each walk-through is a sequence over several personas and several surfaces, so every one of them
 * waits on the same deepest blocker — `staffing.ComposeOffer` answering
 * `STAFFING.DEPENDENCY_UNAVAILABLE {"cause":"offer_facts_unsourced"}`, which stops any practitioner
 * being placed and so stops every journey past its first step — and on the screens it walks. They are
 * listed here as one `test.fixme` apiece, named for the journey, so the `journeys` project reports
 * seven outstanding walk-throughs rather than reporting nothing at all.
 */
import { test } from '../../src/fixtures.js';

const JOURNEYS: readonly { readonly id: string; readonly name: string; readonly surfaces: string }[] = [
  { id: 'e2e.j1', name: 'practitioner lifecycle', surfaces: 'marketing → app → workspace' },
  { id: 'e2e.j2', name: 'lab lifecycle', surfaces: 'marketing → labs → ops' },
  { id: 'e2e.j3', name: 'money flow', surfaces: 'workspace → ops → app' },
  { id: 'e2e.j4', name: 'Good Standing', surfaces: 'ops → app' },
  { id: 'e2e.j5', name: 'wind-down', surfaces: 'ops → labs → app' },
  { id: 'e2e.j6', name: 'deletion and export', surfaces: 'app → ops' },
  { id: 'e2e.j7', name: 'pay-run incident', surfaces: 'ops' },
];

for (const journey of JOURNEYS) {
  test.fixme(
    `${journey.id}_browser_walkthrough: ${journey.name} (${journey.surfaces}) [blocked: staffing.ComposeOffer offer_facts_unsourced; below-browser suite is apps/web/test/journeys]`,
    async () => {
      throw new Error(`${journey.id} browser walk-through is not written yet`);
    },
  );
}
