/**
 * `standing.AnchorChainDay`, step 1 (18 §3.6, §4.7; 31 §6.4): picks the sealed days that still need an anchor,
 * moves each to `anchor_pending` and records one `requested` anchor row per provider attempt. The provider calls
 * happen after this transaction commits (flow `runChainAnchoring`, 00 §10); step 2 is `RecordChainAnchorResults`.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { anchorsFor, chainDaysByStatus, insertAnchor, setDayStatus } from '../infra/chain-repo';
import { readNumber } from '../infra/parameters';

export const ANCHOR_CHAIN_DAY_JOB = 'standing.anchor_chain_day';
export const ANCHOR_PROVIDERS = ['freetsa_rfc3161', 'opentimestamps'] as const;
export type AnchorProvider = (typeof ANCHOR_PROVIDERS)[number];

/** A stuck `anchor_pending` day (a run that died after step 1) is re-requested after this long. */
const STALE_PENDING_MS = 60 * 60 * 1000;

const requestSchema = z.object({ chainDay: z.string(), chainDayId: z.uuid(), dayRootSha256: z.string(), attempts: z.array(z.object({ provider: z.enum(ANCHOR_PROVIDERS), attemptNo: z.number().int() })) });
export type AnchorRequest = z.infer<typeof requestSchema>;

export const RequestChainAnchors = defineCommand({
  name: 'standing.RequestChainAnchors',
  consequential: false,
  input: z.object({ maxDays: z.number().int().min(1).max(31).default(7) }),
  output: z.object({ requests: z.array(requestSchema) }),
  authorize: (actor) => isSystem(actor, ANCHOR_CHAIN_DAY_JOB),
  handler: async (ctx, input) => {
    const max = await readNumber(ctx, 'standing.anchor_max_attempts');
    if (!max.ok) return max;
    const days = await chainDaysByStatus(ctx.tx, ['sealed', 'anchor_failed', 'anchor_pending'], input.maxDays);
    const requests: AnchorRequest[] = [];
    for (const day of days) {
      const anchors = await anchorsFor(ctx.tx, day.id);
      if (day.status === 'anchor_pending') {
        const last = anchors.at(-1);
        if (last && Date.parse(ctx.now) - Date.parse(last.recorded_at) < STALE_PENDING_MS) continue;
      }
      const attempts = ANCHOR_PROVIDERS.flatMap((provider) => {
        const mine = anchors.filter((a) => a.provider === provider);
        if (mine.some((a) => a.status !== 'requested' && a.status !== 'failed')) return []; // this provider already answered
        // Only answered attempts count: a `requested` row whose call never happened (a crashed run, or the door running
        // step 1 alone) is reused, so re-running this step never burns attempts.
        const attemptNo = mine.filter((a) => a.status === 'failed').reduce((n, a) => Math.max(n, a.attempt_no), 0) + 1;
        const alreadyRequested = mine.some((a) => a.status === 'requested' && a.attempt_no === attemptNo);
        return attemptNo <= max.value ? [{ provider, attemptNo, alreadyRequested }] : [];
      });
      if (attempts.length === 0) continue;
      await ctx.asWriter('standing', async (w) => {
        if (day.status !== 'anchor_pending') await setDayStatus(w, day.id, day.status, 'anchor_pending');
        for (const a of attempts.filter((x) => !x.alreadyRequested)) {
          await insertAnchor(w, { chainDayId: day.id, provider: a.provider, attemptNo: a.attemptNo, status: 'requested', receiptSha256: null, providerTime: null, failureReason: null, recordedBy: null });
        }
      });
      requests.push({ chainDay: day.chain_day, chainDayId: day.id, dayRootSha256: day.day_root_sha256, attempts: attempts.map(({ provider, attemptNo }) => ({ provider, attemptNo })) });
    }
    return ok({ requests });
  },
});
