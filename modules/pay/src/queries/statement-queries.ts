/**
 * Practitioner statement queries (17 §5.2; E-29, E-30): ListStatements, GetStatement (published or the open cycle's
 * live derivation), GetLateCompensationLog (E-34), ListAnnualTaxDocuments (E-57). Read through RLS (own rows only).
 */
import { GetLateCompensationLog, GetStatement, ListAnnualTaxDocuments, ListStatements } from '@pantheons/contracts/pay';
import { defineQuery, ok } from '@pantheons/kernel';
import { statementStatus } from '../domain/statements';
import { LATE_PARAMETER_KEYS } from '../commands/_late';
import { q } from '../infra/db';
import { callerPractitionerId } from './_shared';

const STATEMENT_COLS = `s.id, s.ref, s.kind, s.cycle_id, s.pay_run_id, s.currency, s.gross_minor::text as gross, s.credits_minor::text as credits,
  s.held_minor::text as held, s.debits_minor::text as debits, s.net_minor::text as net, s.line_count, s.published_at,
  r.scheduled_pay_on, r.status as run_status, r.was_late,
  c.period_start_at, c.cutoff_at,
  (select coalesce(sum(coalesce(sl.paid_seconds,0)),0)::int from pay.statement_lines sl where sl.statement_id = s.id) as paid_seconds,
  (select i.status from pay.pay_run_items i where i.pay_run_id = s.pay_run_id and i.practitioner_id = s.practitioner_id and i.currency = s.currency limit 1) as item_status`;

function summary(r: Record<string, unknown>) {
  const status = statementStatus({ itemStatus: (r['item_status'] as string | null) ?? null, runStatus: r['run_status'] as string, wasLate: r['was_late'] as boolean });
  return {
    statementId: r['id'] as string, ref: r['ref'] as string, kind: r['kind'] as 'cycle' | 'supplementary' | 'correction', cycleId: (r['cycle_id'] as string | null) ?? null,
    periodStartAt: r['period_start_at'] ? (r['period_start_at'] as Date).toISOString() : null, cutoffAt: r['cutoff_at'] ? (r['cutoff_at'] as Date).toISOString() : null,
    scheduledPayOn: (r['scheduled_pay_on'] as Date).toISOString().slice(0, 10), publishedAt: (r['published_at'] as Date).toISOString(), currency: (r['currency'] as string).trim(),
    grossMinor: r['gross'] as string, creditsMinor: r['credits'] as string, heldMinor: r['held'] as string, debitsMinor: r['debits'] as string, netMinor: r['net'] as string,
    paidSeconds: r['paid_seconds'] as number, status,
  };
}

export const listStatementsQuery = defineQuery(ListStatements, {
  authorize: (actor) => actor.kind === 'practitioner',
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx).unsafe<Record<string, unknown>[]>(
      `select ${STATEMENT_COLS} from pay.statements s join pay.pay_runs r on r.id = s.pay_run_id left join pay.pay_cycles c on c.id = s.cycle_id
        where ($1::int is null or extract(year from s.published_at) = $1) order by s.published_at desc limit $2`,
      [input.year ?? null, input.limit] as never,
    );
    return ok(rows.map(summary));
  },
});

export const getStatementQuery = defineQuery(GetStatement, {
  authorize: (actor) => actor.kind === 'practitioner',
  handler: async (ctx, input) => {
    const where = input.statementId ? `s.id = $1` : input.cycleId ? `s.cycle_id = $1` : `s.published_at = (select max(published_at) from pay.statements)`;
    const param = input.statementId ?? input.cycleId ?? null;
    const rows = await q(ctx.tx).unsafe<Record<string, unknown>[]>(`select ${STATEMENT_COLS} from pay.statements s join pay.pay_runs r on r.id = s.pay_run_id left join pay.pay_cycles c on c.id = s.cycle_id where ${where} order by s.published_at desc limit 1`, param ? [param] as never : []);
    const row = rows[0];
    if (!row) {
      // No published statement: show the open cycle, with no lines (E-30 "pay will wait").
      const cyc = await q(ctx.tx)<{ id: string; period_start_at: Date; cutoff_at: Date; scheduled_pay_on: Date; send_not_before_at: Date; status: string }[]>`select id, period_start_at, cutoff_at, scheduled_pay_on, send_not_before_at, status from pay.pay_cycles where status = 'open'`;
      const c = cyc[0];
      return ok({ mode: 'none' as const, statement: null, cycle: c ? { cycleId: c.id, periodStartAt: c.period_start_at.toISOString(), cutoffAt: c.cutoff_at.toISOString(), scheduledPayOn: c.scheduled_pay_on.toISOString().slice(0, 10), sendNotBeforeAt: c.send_not_before_at.toISOString(), status: c.status as 'open' } : null, lines: [], rules: [], previousCycleId: null, nextCycleId: null });
    }
    const s = summary(row);
    const extra = await q(ctx.tx)<{ document_sha256: string; payout_display_hint: string | null; rate_method_version_id: string; tax_profile_id: string | null; contracting_entity_id: string }[]>`select document_sha256, payout_display_hint, rate_method_version_id, tax_profile_id, contracting_entity_id from pay.statements where id = ${row['id'] as string}`;
    const e = extra[0]!;
    const entity = await q(ctx.tx)<{ legal_name: string; registered_address: string; statement_legal_text_key: string }[]>`select legal_name, registered_address, statement_legal_text_key from pay.contracting_entities where id = ${e.contracting_entity_id}`;
    const ver = await q(ctx.tx)<{ version_no: number }[]>`select version_no from pay.rate_method_versions where id = ${e.rate_method_version_id}`;
    const lines = await q(ctx.tx)<Record<string, unknown>[]>`select line_no, pay_line_id, presentation_group, line_type, status_at_publication, amount_minor::text as amount, direction, logged_seconds, paid_seconds, cap_seconds, estimate_min_seconds, estimate_max_seconds, rate_minor::text as rate, rate_unit, explanation_code, related_statement_id from pay.statement_lines where statement_id = ${row['id'] as string} order by line_no`;
    const docs = await q(ctx.tx)<{ format: 'pdf' | 'csv'; renderer_version: string }[]>`select format, renderer_version from pay.statement_documents where statement_id = ${row['id'] as string}`;
    const paid = await q(ctx.tx)<{ paid_at: Date | null; provider_transfer_ref: string | null }[]>`select a.paid_at, a.provider_transfer_ref from pay.payout_attempts a join pay.pay_run_items i on i.id = a.pay_run_item_id where i.pay_run_id = ${row['pay_run_id'] as string} and i.practitioner_id = (select practitioner_id from pay.statements where id = ${row['id'] as string}) and a.status = 'paid' order by a.paid_at desc limit 1`;
    return ok({
      mode: 'published' as const,
      statement: { ...s, documentSha256: e.document_sha256, payoutDisplayHint: e.payout_display_hint, contractingEntity: { legalName: entity[0]?.legal_name ?? '', registeredAddress: entity[0]?.registered_address ?? '', statementLegalTextKey: entity[0]?.statement_legal_text_key ?? '' }, rateMethodVersionNo: ver[0]?.version_no ?? 0, taxFormType: null, taxValidUntilOn: null, fx: null, documents: docs.map((d) => ({ format: d.format, rendererVersion: d.renderer_version })), paidAt: paid[0]?.paid_at ? paid[0].paid_at.toISOString() : null, providerTransferRef: paid[0]?.provider_transfer_ref ?? null, wasLate: row['was_late'] as boolean },
      cycle: null,
      lines: lines.map((l) => ({ lineNo: l['line_no'] as number, payLineId: l['pay_line_id'] as string, presentationGroup: l['presentation_group'] as string, engagementId: null, briefId: null, workDateOn: '1970-01-01', lineType: l['line_type'] as never, status: l['status_at_publication'] as never, direction: l['direction'] as 'credit' | 'debit', amountMinor: l['amount'] as string, loggedSeconds: l['logged_seconds'] as number | null, paidSeconds: l['paid_seconds'] as number | null, capSeconds: l['cap_seconds'] as number | null, estimateMinSeconds: l['estimate_min_seconds'] as number | null, estimateMaxSeconds: l['estimate_max_seconds'] as number | null, rateMinor: (l['rate'] as string | null) ?? null, rateUnit: (l['rate_unit'] as string | null) ?? null, explanationCode: (l['explanation_code'] as string | null) ?? null, holdId: null, relatedStatementId: (l['related_statement_id'] as string | null) ?? null, adjustmentReasonCode: null, revision: 0 })),
      rules: [], previousCycleId: null, nextCycleId: null,
    });
  },
});

export const getLateCompensationLogQuery = defineQuery(GetLateCompensationLog, {
  authorize: (actor) => actor.kind === 'practitioner',
  handler: async (ctx, input) => {
    void input;
    const rows = await q(ctx.tx)<Record<string, unknown>[]>`
      select i.id, i.subject_type, i.scheduled_pay_on, i.paid_on, i.business_days_late, i.affected_amount_minor::text as affected, i.currency, i.cause, i.compensable, i.status, i.accrued_credit_minor::text as accrued, i.credit_line_id, i.practitioner_id,
             (select st.ref from pay.statement_lines sl join pay.statements st on st.id = sl.statement_id where sl.pay_line_id = i.credit_line_id limit 1) as statement_ref,
             (select st.cycle_id from pay.statement_lines sl join pay.statements st on st.id = sl.statement_id where sl.pay_line_id = i.credit_line_id limit 1) as statement_cycle_id
        from pay.late_pay_incidents i order by i.scheduled_pay_on desc`;
    const params = await q(ctx.tx).unsafe<{ key: string; val: string }[]>(
      `select p.key, v.value::text as val from platform.config_parameters p join platform.config_parameter_versions v on v.parameter_id = p.id
        where p.key = any($1) and v.effective_from <= $2::timestamptz order by v.effective_from desc`, [LATE_PARAMETER_KEYS as unknown as string[], ctx.now] as never);
    const byKey = new Map(params.map((p) => [p.key, p.val]));
    const num = (k: string) => { const v = byKey.get(k); return v == null ? null : Number(JSON.parse(v)); };
    const boolv = (k: string) => { const v = byKey.get(k); return v == null ? null : JSON.parse(v) === true; };
    return ok({
      incidents: rows.map((r) => ({ incidentId: r['id'] as string, subjectType: r['subject_type'] as 'pay_run_item' | 'hold_release', scheduledPayOn: (r['scheduled_pay_on'] as Date).toISOString().slice(0, 10), paidOn: r['paid_on'] ? (r['paid_on'] as Date).toISOString().slice(0, 10) : null, businessDaysLate: r['business_days_late'] as number, affectedAmountMinor: r['affected'] as string, currency: (r['currency'] as string).trim(), cause: r['cause'] as never, compensable: r['compensable'] as boolean, status: r['status'] as never, accruedCreditMinor: r['accrued'] as string, creditMinor: r['credit_line_id'] ? (r['accrued'] as string) : null, statementRef: (r['statement_ref'] as string | null) ?? null, statementCycleId: (r['statement_cycle_id'] as string | null) ?? null, practitionerId: r['practitioner_id'] as string })),
      rule: { formulaVersion: 'lc_v1' as const, bpsPerBusinessDay: num('C5.late_credit_bps_per_business_day'), minimumMinor: byKey.get('C5.late_credit_minimum_minor') == null ? null : String(JSON.parse(byKey.get('C5.late_credit_minimum_minor') as string)), capBps: num('C5.late_credit_cap_bps'), appliesToReleasedHolds: boolv('C5.late_credit_applies_to_released_holds') },
    });
  },
});

export const listAnnualTaxDocumentsQuery = defineQuery(ListAnnualTaxDocuments, {
  authorize: (actor) => actor.kind === 'practitioner',
  handler: async (ctx) => {
    void (await callerPractitionerId(ctx.tx));
    const rows = await q(ctx.tx)<{ id: string; tax_year: number; form: string; issued_at: Date; file_id: string; corrects_id: string | null }[]>`select id, tax_year, form, issued_at, file_id, corrects_id from pay.tax_documents order by tax_year desc, form`;
    return ok(rows.map((r) => ({ taxDocumentId: r.id, taxYear: r.tax_year, form: r.form as '1099_nec' | 'annual_pay_summary', issuedAt: r.issued_at.toISOString(), fileId: r.file_id, correctsId: r.corrects_id })));
  },
});
