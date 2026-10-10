/**
 * Statement building and publication inside ApprovePayRun (17 §4.4; C5, C6). For each practitioner × currency in the
 * run, the lines paid in this run plus the lines held at publication (shown aside) plus pending lines (information)
 * become one statement; `pay.publish_statement` inserts header and lines and re-derives `document_sha256`.
 */
import { formatTypedId, newRefCode, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { PayStatementPublished } from '@pantheons/contracts/pay';
import { statementLines, statementTotals, type StatementSourceLine } from '../domain/statements';
import { newId, q, type Tx } from '../infra/db';
import { getLines, type LineRow } from '../infra/lines';
import { currentTaxProfile, taxProfilesOf } from '../infra/payees';
import { publishedVersion } from './_shared';
import type { ItemRow } from '../infra/runs';

function sourceLine(l: LineRow, opts: { inRun: boolean; wasReleased: boolean; statusOutsideRun: 'held' | 'pending' | null }): StatementSourceLine {
  return {
    payLineId: l.id, lineType: l.lineType, direction: l.direction, amountMinor: l.amountMinor, workDateOn: l.workDateOn,
    engagementId: l.engagementId, rateSource: l.rateSource, rateMinor: l.rateMinor, rateUnit: l.rateUnit,
    loggedSeconds: l.loggedSeconds, paidSeconds: l.paidSeconds, capSeconds: l.capSeconds,
    estimateMinSeconds: l.estimateMinSeconds, estimateMaxSeconds: l.estimateMaxSeconds, explanationCode: l.explanationCode,
    inRun: opts.inRun, wasReleased: opts.wasReleased, relatedStatementId: null, statusOutsideRun: opts.statusOutsideRun,
  };
}

/** Publishes one cycle statement per proposed item (practitioner × currency) in the run. Returns the statement ids. */
export async function publishStatementsForRun(
  ctx: CommandContext, w: Tx,
  run: { id: string; kind: 'scheduled' | 'ad_hoc'; cycleId: string | null; scheduledPayOn: string },
  items: readonly ItemRow[],
  itemLineIds: ReadonlyMap<string, string[]>,
): Promise<Result<{ statementIds: string[] }>> {
  const version = await publishedVersion(w);
  if (version === null) return { ok: false, error: { code: 'PAY.METHOD_NOT_PUBLISHED', category: 'precondition', refCode: 'PAY.METHOD_NOT_PUBLISHED' } };
  const statementIds: string[] = [];
  for (const item of items) {
    if (item.status !== 'included') continue;
    const inRunIds = itemLineIds.get(item.id) ?? [];
    const inRunLines = await getLines(w, inRunIds);
    // Held and pending lines of the same practitioner & currency, for information (not paid in this statement).
    const others = await q(w)<{ id: string; status: string }[]>`
      select s.pay_line_id as id, s.status from pay.pay_line_states s
       where s.practitioner_id = ${item.practitionerId} and s.currency = ${item.currency}
         and s.status in ('held','accepted') and s.pay_line_id <> all(${inRunIds as never}::uuid[])`;
    const otherLines = await getLines(w, others.map((o) => o.id));
    const statusById = new Map(others.map((o) => [o.id, o.status]));
    const source: StatementSourceLine[] = [
      ...inRunLines.map((l) => sourceLine(l, { inRun: true, wasReleased: l.status === 'released', statusOutsideRun: null })),
      ...otherLines.map((l) => sourceLine(l, { inRun: false, wasReleased: false, statusOutsideRun: statusById.get(l.id) === 'held' ? 'held' : 'pending' })),
    ];
    const totals = statementTotals(source);
    const lines = statementLines(source);
    const payeeRow = await q(w)<{ contracting_entity_id: string }[]>`select contracting_entity_id from pay.payees where practitioner_id = ${item.practitionerId}`;
    const contractingEntityId = payeeRow[0]?.contracting_entity_id;
    if (!contractingEntityId) return { ok: false, error: { code: 'PAY.NO_CONTRACTING_ENTITY', category: 'precondition', refCode: 'PAY.NO_CONTRACTING_ENTITY' } };
    const tax = currentTaxProfile(await taxProfilesOf(w, item.practitionerId));
    const ref = newRefCode('ST');
    const header = {
      ref, practitioner_id: item.practitionerId, kind: run.kind === 'scheduled' ? 'cycle' : 'supplementary',
      cycle_id: run.cycleId, pay_run_id: run.id, contracting_entity_id: contractingEntityId,
      rate_method_version_id: version.id, payout_method_id: item.payoutMethodId, tax_profile_id: tax?.id ?? null,
      currency: item.currency, gross_minor: totals.grossMinor.toString(), credits_minor: totals.creditsMinor.toString(),
      held_minor: totals.heldMinor.toString(), debits_minor: totals.debitsMinor.toString(), net_minor: totals.netMinor.toString(),
      line_count: lines.length, content_schema_version: 1,
    };
    const rows = await q(w)<{ id: string }[]>`select pay.publish_statement(${q(w).json(header as never)}, ${q(w).json(lines as never)}) as id`;
    const statementId = (rows[0] as { id: string }).id;
    statementIds.push(statementId);
    const e = await ctx.emit(PayStatementPublished, { statement_id: formatTypedId('stm', statementId), ref, ...(run.cycleId ? { cycle_id: formatTypedId('cyc', run.cycleId) } : {}), net: { amount_minor: totals.netMinor.toString(), currency: item.currency }, scheduled_pay_on: run.scheduledPayOn }, { aggregateId: statementId, subjectPractitionerId: item.practitionerId });
    if (!e.ok) return e;
  }
  return ok({ statementIds });
}

export { newId };
