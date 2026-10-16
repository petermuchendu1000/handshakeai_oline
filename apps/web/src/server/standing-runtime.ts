/**
 * Module 18's runtime (standing flows/runtime.ts) assembled from configuration (37 §5, §8), for the one flow 18
 * has: `standing.anchor_chain_day` (18 §4.7 steps 1–4, 31 §6.4). Until this file existed, job-dispatch's header
 * said it plainly — "Standing's and vetting's are not here: their runtimes are still pending" — so the job was
 * refused as `workflow_flow_missing`, no Decision Record chain day was ever anchored, and `standing.verify_chain`,
 * `VerifyChainDay` and the restore-drill check `standing.drill_verify_chain()` had nothing external to verify
 * against (C6 reproducibility, C21).
 *
 * There is NO SECRET here to fail closed on: both anchors are free and keyless (02 row 31 — "OpenTimestamps needs
 * no registration or API key"; FreeTSA needs none either), which is why no `STANDING_*` variable is read and none
 * is owed to Doppler. What fails closed instead is the ENVIRONMENT (decided in build): the real providers are bound
 * only in staging and production, so neither a developer's machine nor CI nor a preview Worker posts a day root to
 * freetsa.org or the public OpenTimestamps calendars. Everywhere else both ports answer `provider_not_configured`
 * (18's own `unavailableAnchor`), `RecordChainAnchorResults` leaves the day `anchor_failed`, and the next run
 * retries — a chain is never reported as anchored without a receipt (C21).
 *
 * A provider that is bound and unreachable behaves the same way by construction: `FreeTsaAnchor` and
 * `OpenTimestampsAnchor` turn every network error into `{ ok: false, failureReason }` rather than throwing, and
 * 18 §4.7 item 2 accepts OpenTimestamps alone for `anchored` when FreeTSA is down.
 */
import 'server-only';
import {
  configureStanding,
  FreeTsaAnchor,
  OpenTimestampsAnchor,
  unavailableAnchor,
  webSha256,
  type StandingRuntime,
} from '@pantheons/standing';
import { webCryptoRandom } from '@pantheons/kernel';
import { runCommand, runQuery } from './composition';
import { getServerEnv } from './env';

/** The environments allowed to call a third-party timestamp authority (see the note above). */
const ANCHORING_ENVIRONMENTS: readonly string[] = ['staging', 'production'];

function anchors(): StandingRuntime['anchors'] {
  if (!ANCHORING_ENVIRONMENTS.includes(getServerEnv().ENVIRONMENT)) {
    return { freetsa: unavailableAnchor('freetsa_rfc3161'), opentimestamps: unavailableAnchor('opentimestamps') };
  }
  const fetchFn = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: Uint8Array; signal?: AbortSignal }) => globalThis.fetch(input, init as RequestInit);
  return {
    // RFC 3161 needs a per-request nonce, which the port takes rather than generates (18 §8).
    freetsa: new FreeTsaAnchor(fetchFn, (n) => webCryptoRandom.bytes(n)),
    // The calendar list and the SHA-256 implementation are the adapter's documented defaults (DEFAULT_OTS_CALENDARS).
    opentimestamps: new OpenTimestampsAnchor(fetchFn, webSha256),
  };
}

let runtime: StandingRuntime | undefined;

export function standingRuntime(): StandingRuntime {
  if (runtime) return runtime;
  runtime = configureStanding({ command: runCommand, query: runQuery, anchors: anchors() });
  return runtime;
}
