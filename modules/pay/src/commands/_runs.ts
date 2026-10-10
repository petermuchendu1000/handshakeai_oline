/**
 * Shared pay-run plumbing (17 §4.3): selecting payable lines, grouping them into items, naming exclusions and
 * exceptions, computing the funding needs and the inputs hash. PreparePayRun and CreateAdHocPayRun both call
 * `prepareRun`; the result is written to the draft run (items, exceptions, checks, funding, inputs_sha256).
 */
import { ok, type CommandContext, type Result } from '@pantheons/kernel';
import { runInputsCanonical } from '../domain/canonical';
import {
  exceptionForExclusion, fundingNeeds, groupItems, isBlocking, overMedianMultiple,
  type MethodView, type PayableLine, type PayeeView, type ProposedItem,
} from '../domain/runs';
import type { ExceptionType } from '../domain/types';
import { sha256Hex, type Tx } from '../infra/db';
import { payableLinesForCutoff, trailingMedianNet } from '../infra/lines';
import { currentTaxProfile, methodsOf, taxProfilesOf, type MethodRow } from '../infra/payees';
import { taxReady } from '../domain/methods-tax';
import { numberParam, numberParams } from './_shared';
import { q } from '../infra/db';

export interface RunPlan {
  readonly items: ProposedItem[];
  readonly exceptions: { exceptionType: ExceptionType; severity: 'blocking' | 'warning'; payRunItemIndex: number | null; payLineId: string | null }[];
  readonly funding: { providerAccountId: string; currency: string; requiredMinor: string; availableMinor: string | null; covered: boolean | null }[];
  readonly inputsSha256: string;
  readonly totals: { currency: string; amountMinor: string }[];
  readonly checks: Record<string, unknown>;
}

function payeeStatusOf(status: string): PayeeView['status'] {
  return status === 'closed' ? 'closed' : status === 'closure_pending' ? 'closure_pending' : 'active';
}

function methodView(m: MethodRow): MethodView {
  return { id: m.id, priority: m.priority, status: m.status, eligibleFromAt: m.eligibleFromAt, frozen: m.frozenByLockId !== null, providerAccountId: m.providerAccountId, sourceCurrency: m.payoutCurrency };
}

/**
 * Builds the run plan from payable lines, payees, methods, tax and provider balances. `available` maps a provider
 * account id to its available balance minor (unknown accounts are not covered). Pure selection + the domain grouping.
 */
export async function prepareRun(
  ctx: CommandContext,
  args: { cutoffAt: string; sendAt: string; practitionerIds: readonly string[] | null; available: ReadonlyMap<string, bigint>; isClosureFinal?: boolean },
): Promise<Result<RunPlan>> {
  const params = await numberParams(ctx, ['pay.minimum_payout_minor', 'pay.minimum_payout_max_carry_cycles', 'pay.exception_time_edit_threshold_seconds', 'pay.exception_amount_median_multiple_bps'] as const);
  if (!params.ok) return params;
  const raw = await payableLinesForCutoff(ctx.tx, args.cutoffAt, args.practitionerIds);
  const lines: PayableLine[] = raw.map((r) => ({ payLineId: r.payLineId, practitionerId: r.practitionerId, currency: r.currency, direction: r.direction, amountMinor: r.amountMinor, lineType: r.lineType as PayableLine['lineType'], ageCycles: r.ageCycles }));
  const practitionerIds = [...new Set(lines.map((l) => l.practitionerId))];

  const methods = await methodsOf(ctx.tx, practitionerIds);
  const methodsByP = new Map<string, MethodRow[]>();
  for (const m of methods) (methodsByP.get(m.practitionerId) ?? methodsByP.set(m.practitionerId, []).get(m.practitionerId)!).push(m);
  const payees = new Map<string, PayeeView>();
  for (const practitionerId of practitionerIds) {
    const prow = await q(ctx.tx)<{ status: string }[]>`select status from pay.payees where practitioner_id = ${practitionerId}`;
    const tax = currentTaxProfile(await taxProfilesOf(ctx.tx, practitionerId));
    payees.set(practitionerId, {
      practitionerId,
      status: prow[0] ? payeeStatusOf(prow[0].status) : 'active',
      taxReady: taxReady(tax),
      methods: (methodsByP.get(practitionerId) ?? []).map(methodView),
    });
  }

  const items = groupItems(lines, payees, {
    sendAt: args.sendAt,
    minimumPayoutMinor: BigInt(params.value['pay.minimum_payout_minor']),
    minimumPayoutMaxCarryCycles: params.value['pay.minimum_payout_max_carry_cycles'],
  });

  const exceptions: RunPlan['exceptions'] = [];
  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx] as ProposedItem;
    if (item.status === 'excluded' && item.exclusionReason) {
      const type = exceptionForExclusion(item.exclusionReason);
      if (type) exceptions.push({ exceptionType: type, severity: isBlocking(type) ? 'blocking' : 'warning', payRunItemIndex: idx, payLineId: null });
      continue;
    }
    // Amount rule: item net above the median multiple (A-17).
    const median = await trailingMedianNet(ctx.tx, item.practitionerId, item.currency);
    if (overMedianMultiple(item.netMinor, median, params.value['pay.exception_amount_median_multiple_bps'])) {
      exceptions.push({ exceptionType: 'amount_over_median_multiple', severity: 'blocking', payRunItemIndex: idx, payLineId: null });
    }
    // rate_below_lock: a line priced at the lock because the card was lower (explanation_code priced_at_lock).
    const below = await q(ctx.tx)<{ id: string }[]>`
      select l.id from pay.pay_lines l where l.id = any(${item.lines.map((x) => x.payLineId) as never}::uuid[]) and l.explanation_code = 'priced_at_lock' limit 1`;
    if (below[0]) exceptions.push({ exceptionType: 'rate_below_lock', severity: 'blocking', payRunItemIndex: idx, payLineId: below[0].id });
  }

  const proposed = items.filter((i) => i.status === 'proposed');
  const funding = fundingNeeds(proposed, args.available).map((f) => ({ providerAccountId: f.providerAccountId, currency: f.currency, requiredMinor: f.requiredMinor.toString(), availableMinor: f.availableMinor?.toString() ?? null, covered: f.covered }));
  for (const f of funding) if (f.covered !== true) exceptions.push({ exceptionType: 'funding_shortfall', severity: 'blocking', payRunItemIndex: null, payLineId: null });

  const totalsMap = new Map<string, bigint>();
  for (const i of proposed) totalsMap.set(i.currency, (totalsMap.get(i.currency) ?? 0n) + i.netMinor);
  const totals = [...totalsMap.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([currency, amountMinor]) => ({ currency, amountMinor: amountMinor.toString() }));

  const inputsSha256 = await sha256Hex(runInputsCanonical(proposed.map((i) => ({ practitionerId: i.practitionerId, currency: i.currency, payoutMethodId: i.payoutMethodId, lines: i.lines.map((l) => ({ payLineId: l.payLineId, amountMinor: l.amountMinor, direction: l.direction })) }))));

  const checks = {
    payees: practitionerIds.length,
    proposedItems: proposed.length,
    excludedItems: items.length - proposed.length,
    blockingExceptions: exceptions.filter((e) => e.severity === 'blocking').length,
    warningExceptions: exceptions.filter((e) => e.severity === 'warning').length,
    fundingCovered: funding.every((f) => f.covered === true),
  };
  return ok({ items, exceptions, funding, inputsSha256, totals, checks });
}

export function nilIfNull(v: string | null): string {
  return v ?? '00000000-0000-0000-0000-000000000000';
}

/** The median helper is also used when no prior items exist; keep the import graph small. */
export { trailingMedianNet };
export { numberParam };
export type { Tx };
