/**
 * The figure queries (20 §5.2): GetLedgerFigure, GetLedgerFigures (batch for strips and grids) and the
 * GetCommitmentHealthTiles for A-01/A-27. All public callers resolve through the same `resolveFigure`.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetCommitmentHealthTiles, GetLedgerFigure, GetLedgerFigures } from '@pantheons/contracts/ledger';
import { meetsTarget } from '../domain/figure';
import { previousWeeks } from '../domain/periods';
import { listAudienceFigures } from '../infra/computations';
import { findDefinitionByKey } from '../infra/registry';
import { audienceOf, resolveFigure } from './_resolve';

export const getLedgerFigure = defineQuery(GetLedgerFigure, {
  authorize: () => true,
  handler: async (ctx, input) => ok(await resolveFigure(ctx, input, audienceOf(ctx.actor))),
});

export const getLedgerFigures = defineQuery(GetLedgerFigures, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const audience = audienceOf(ctx.actor);
    const out = [];
    for (const req of input.figures) out.push(await resolveFigure(ctx, req, audience));
    return ok(out);
  },
});

/** The six A-01 tiles (20 §5.2): rolling 30 d with target, n, as-of and an 8-week checkpoint sparkline. */
const TILES: { key: string; component?: string }[] = [
  { key: 'LG-APP-SLA' },
  { key: 'LG-APPEALS', component: 'decided_in_sla' },
  { key: 'LG-NOTICE' },
  { key: 'LG-ONTIME' },
  { key: 'LG-HOLD-AGED' },
  { key: 'LG-CHAL-SLA' },
];

export const getCommitmentHealthTiles = defineQuery(GetCommitmentHealthTiles, {
  authorize: (actor) => actor.kind === 'staff',
  handler: async (ctx) => {
    const weeks = previousWeeks(ctx.now.slice(0, 10), 8);
    const out = [];
    for (const t of TILES) {
      const figure = await resolveFigure(ctx, { key: t.key as `LG-${string}`, scopeType: 'network', scopeKey: 'all', ...(t.component ? { component: t.component } : {}) }, 'staff');
      const def = await findDefinitionByKey(ctx.tx, t.key);
      const sparkline = [];
      if (def) {
        const checkpoints = await listAudienceFigures(ctx.tx, { audience: 'staff', metricId: def.id, scopeType: 'network', scopeKey: 'all', component: figure.component, periodType: 'week' });
        for (const w of weeks) {
          const cp = checkpoints.find((c) => c.period_start === w.start && c.state === 'live');
          sparkline.push({ weekStart: w.start, value: cp ? (cp.value_int ?? cp.value_dec ?? null) : null });
        }
      }
      const value = figure.value?.int ?? figure.value?.dec ?? null;
      out.push({
        figure,
        commitmentIds: [],
        sparkline,
        meetsTarget: figure.target ? meetsTarget(figure.target.direction, figure.target.value, value) : null,
      });
    }
    return ok(out);
  },
});
