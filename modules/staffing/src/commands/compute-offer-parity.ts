/**
 * staffing.ComputeOfferParity, job `staffing.compute_offer_parity` (weekly, 14 §4.5.6 F10): per panel and cohort
 * (country group, level, admission month, primary language), the offer rate among eligible candidates of the last
 * week's runs. A cohort below `staffing.parity_ratio_floor_bps` of the panel rate with at least
 * `staffing.parity_min_n` eligible candidates is flagged to 25 as a governance signal; never an automatic correction.
 */
import { defineCommand, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingOfferParityFlagged } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { readNumbers, sql } from '../infra/db';

export const ComputeOfferParity = defineCommand({
  name: 'staffing.ComputeOfferParity',
  input: z.object({}),
  output: z.object({ flagged: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) => {
    const p = await readNumbers(ctx, ['staffing.parity_ratio_floor_bps', 'staffing.parity_min_n']);
    if (!p.ok) return p;
    const rows = await sql(ctx.tx)<{ panel_id: string; dimension: string; cohort: string; eligible_n: number; offered_n: number; panel_eligible: number; panel_offered: number }[]>`
      with cand as (
        select pm.panel_id, c.status, f.level, coalesce(f.country_code, 'unknown') as country, to_char(f.first_admitted_at, 'YYYY-MM') as admitted_month,
               coalesce(f.languages -> 0 ->> 'language', 'unknown') as language
          from staffing.match_candidates c
          join staffing.match_runs r on r.id = c.match_run_id and r.started_at >= ${ctx.now}::timestamptz - interval '7 days'
          join staffing.candidate_features f on f.practitioner_id = c.practitioner_id
          join staffing.panel_memberships pm on pm.practitioner_id = c.practitioner_id and pm.status = 'admitted'
         where c.eligibility = 'eligible'),
      cohorts as (
        select panel_id, 'level' as dimension, level as cohort, status from cand
        union all select panel_id, 'country', country, status from cand
        union all select panel_id, 'admission_month', admitted_month, status from cand
        union all select panel_id, 'language', language, status from cand),
      panel as (select panel_id, count(*)::int as panel_eligible, count(*) filter (where status = 'offered')::int as panel_offered from cand group by panel_id)
      select c.panel_id, c.dimension, c.cohort, count(*)::int as eligible_n, count(*) filter (where c.status = 'offered')::int as offered_n, p.panel_eligible, p.panel_offered
        from cohorts c join panel p on p.panel_id = c.panel_id group by c.panel_id, c.dimension, c.cohort, p.panel_eligible, p.panel_offered`;
    let flagged = 0;
    for (const r of rows) {
      if (r.eligible_n < p.value['staffing.parity_min_n'] || r.panel_eligible === 0 || r.panel_offered === 0) continue;
      const panelRate = Math.floor((r.panel_offered * 10_000) / r.panel_eligible);
      const cohortRate = Math.floor((r.offered_n * 10_000) / r.eligible_n);
      if (cohortRate * 10_000 >= panelRate * p.value['staffing.parity_ratio_floor_bps']) continue;
      const e = await ctx.emit(
        StaffingOfferParityFlagged,
        { panel_id: formatTypedId('pnl', r.panel_id), cohort_dimension: r.dimension, cohort_key: r.cohort, eligible_n: r.eligible_n, offered_n: r.offered_n, panel_rate_bps: panelRate, cohort_rate_bps: cohortRate, period: ctx.now.slice(0, 10) },
        { aggregateId: r.panel_id },
      );
      if (!e.ok) return e;
      flagged += 1;
    }
    return ok({ flagged });
  },
});
