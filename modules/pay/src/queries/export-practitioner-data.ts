/**
 * pay.ExportPractitionerData (17 §5.2; E-56/D-08 self-serve export): the caller's pay facts as JSON parts — payee,
 * lines, statements, holds, disputes, late incidents, methods (masked), tax profiles (no file contents). Read via RLS.
 */
import { ExportPractitionerData } from '@pantheons/contracts/pay';
import { defineQuery, ok } from '@pantheons/kernel';
import { anyRole, isPaySystem } from '../domain/authz';
import { q } from '../infra/db';

export const exportPractitionerDataQuery = defineQuery(ExportPractitionerData, {
  authorize: (actor, input) => isPaySystem(actor) || anyRole(actor, ['finance_approver']) || (actor.kind === 'practitioner' && actor.practitionerId === input.practitionerId),
  handler: async (ctx, input) => {
    const p = input.practitionerId;
    const rows = async (sql: string): Promise<Record<string, unknown>[]> => q(ctx.tx).unsafe<Record<string, unknown>[]>(sql, [p] as never);
    const parts: Record<string, Record<string, unknown>[]> = {
      payee: await rows(`select country_code, contract_currency, status, created_at from pay.payees where practitioner_id = $1`),
      lines: await rows(`select l.id, l.line_type, l.direction, l.amount_minor::text as amount_minor, l.currency, l.work_date_on, coalesce(s.status,'submitted') as status from pay.pay_lines l left join pay.pay_line_states s on s.pay_line_id = l.id where l.practitioner_id = $1 order by l.work_date_on`),
      statements: await rows(`select ref, kind, currency, net_minor::text as net_minor, published_at from pay.statements where practitioner_id = $1 order by published_at`),
      holds: await rows(`select id, reason_code, basis_type, held_amount_minor::text as held_amount_minor, currency, status, created_at from pay.holds where practitioner_id = $1`),
      disputes: await rows(`select ref, category, status, outcome, created_at from pay.pay_disputes where practitioner_id = $1`),
      late_incidents: await rows(`select scheduled_pay_on, business_days_late, affected_amount_minor::text as affected_amount_minor, currency, cause, status from pay.late_pay_incidents where practitioner_id = $1`),
      payout_methods: await rows(`select display_hint, payout_currency, status, priority, changed_at from pay.payout_methods where practitioner_id = $1 and status <> 'removed'`),
      tax_profiles: await rows(`select form_type, collected_via, status, signed_at, valid_until_on from pay.tax_profiles where practitioner_id = $1`),
    };
    return ok({ parts });
  },
});
