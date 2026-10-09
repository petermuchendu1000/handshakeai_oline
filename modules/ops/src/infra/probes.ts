/**
 * Production control probes (25 §4.10): each probe attempts a deliberately forbidden write inside a SAVEPOINT that
 * always rolls back, and passes only when the control refuses it with the expected code. A probe that succeeds in
 * writing counts as `fail` and nothing persists either way ("impossible by construction"). Probes use synthetic,
 * random identifiers, never real practitioners.
 */
import { setLocalRoleStatement, sqlOf, type TransactionSql } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import { SEEDED_FORBIDDEN_INPUTS } from '../domain/c9';

class ProbeRollback extends Error {}

export type ProbeOutcome = 'pass' | 'fail' | 'error';

interface Probe {
  /** The guard's error code (or SQLSTATE for a check constraint) that proves the control. */
  readonly expect: string;
  run(sql: TransactionSql): Promise<void>;
}

const rnd = () => crypto.randomUUID();
const hex = (n: number) => Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');

async function syntheticCase(sql: TransactionSql): Promise<string> {
  const id = rnd();
  await sql`insert into ops.ts_cases (id, ref, case_type, stage, subject_practitioner_id, origin, origin_ref, opened_dr_id)
            values (${id}::uuid, app.new_ref('TS'), 'fraud', 'investigating', ${rnd()}::uuid, 'staff', 'control_probe', ${rnd()}::uuid)`;
  return id;
}

async function text(sql: TransactionSql, body: string): Promise<string> {
  const rows = await sql<{ h: string }[]>`insert into ops.case_texts (sha256, body) values (encode(sha256(convert_to(${body}, 'UTF8')), 'hex'), ${body})
    on conflict (sha256) do update set sha256 = excluded.sha256 returning sha256 as h`;
  return rows[0]?.h as string;
}

/** Probes by canonical test name (the `ops.enforcement_controls.test_name` they prove). */
export const PROBES: Readonly<Record<string, Probe>> = {
  'ops.c9.rule_inputs_allowed_only': {
    expect: 'OPS.RULE_INPUT_FORBIDDEN',
    async run(sql) {
      const rows = await sql<{ id: string }[]>`insert into ops.ts_rules (rule_key, version_no, status, signal_type, severity_default, detector_kind, description_key, params, params_schema_version, evaluation_mode)
        values (${`probe_${hex(8)}`}, 1, 'draft', 'other_report', 'low', 'heuristic', 'ops.rule.probe', '{}'::jsonb, 1, 'batch') returning id`;
      const id = rows[0]?.id as string;
      await sql`insert into ops.ts_rule_inputs (rule_id, input_key) values (${id}::uuid, 'input.keystrokes')`;
      await sql`update ops.ts_rules set status = 'active', activated_at = now(), activated_by = ${rnd()}::uuid where id = ${id}::uuid`;
    },
  },
  'ops.c9.forbidden_inputs_seeded': {
    expect: 'OPS.RULE_INPUT_FORBIDDEN',
    async run(sql) {
      const rows = await sql<{ n: number }[]>`select count(*)::int as n from ops.signal_input_catalogue where input_key = any (${[...SEEDED_FORBIDDEN_INPUTS]}::text[]) and c9_class = 'forbidden' and is_active`;
      if ((rows[0]?.n ?? 0) !== SEEDED_FORBIDDEN_INPUTS.length) return; // missing seed: the probe "succeeds" → fail
      await sql`update ops.signal_input_catalogue set c9_class = 'allowed', source_module = 'ops' where input_key = 'input.keystrokes'`;
    },
  },
  'ops.c4.two_person_restriction': {
    expect: 'OPS.SECOND_APPROVER_REQUIRED',
    async run(sql) {
      const caseId = await syntheticCase(sql);
      const reasoning = await text(sql, 'Control probe reasoning for a two-person restriction check that always rolls back.');
      const proposer = rnd();
      const rows = await sql<{ id: string }[]>`insert into ops.proposed_actions (case_id, version_no, status, restriction_scope, review_on, reason_code, reason_code_version, reasoning_sha256, evidence_item_ids, pay_effect, notice_template_version_id, preview_checklist, preview_checklist_schema_version, proposed_by, proposed_at, practitioner_snapshot_sha256)
        values (${caseId}::uuid, 1, 'draft', 'new_briefs', current_date + 7, 'RESTRICT/payment_fraud', 1, ${reasoning}, array[${rnd()}::uuid], 'none', ${rnd()}::uuid, '{}'::jsonb, 1, ${proposer}::uuid, now(), ${reasoning}) returning id`;
      await sql`update ops.proposed_actions set approved_by = proposed_by where id = ${rows[0]?.id as string}::uuid`;
    },
  },
  'ops.c4.protective_lock_human_review': {
    expect: 'OPS.AUTOMATED_ACTOR_NOT_ALLOWED',
    async run(sql) {
      await sql`insert into ops.protective_locks (practitioner_id, trigger, status, applied_by, applied_at, applied_dr_id, notify_clock_id, review_clock_id)
        values (${rnd()}::uuid, 'self_report', 'active', ${rnd()}::uuid, now(), ${rnd()}::uuid, ${rnd()}::uuid, ${rnd()}::uuid)`;
    },
  },
  'ops.c14.override_only_lowers': {
    expect: 'OPS.CAP_OVERRIDE_ABOVE_DEFAULT',
    async run(sql) {
      const rationale = await text(sql, 'Control probe rationale for an engagement cap above the C14 default.');
      const rows = await sql<{ id: string }[]>`insert into ops.exposure_cap_overrides (lab_org_id, engagement_id, daily_cap_seconds, status, effective_from, rationale_sha256, proposed_by)
        values (${rnd()}::uuid, ${rnd()}::uuid, 86400 * 7, 'proposed', now(), ${rationale}, ${rnd()}::uuid) returning id`;
      await sql`update ops.exposure_cap_overrides set status = 'approved', approved_by = ${rnd()}::uuid, dr_id = ${rnd()}::uuid where id = ${rows[0]?.id as string}::uuid`;
    },
  },
  'ops.c5.fraud_finding_two_person': {
    expect: 'OPS.SECOND_APPROVER_REQUIRED',
    async run(sql) {
      const caseId = await syntheticCase(sql);
      const statement = await text(sql, 'Control probe finding statement for the fraud two-person check.');
      const f = await sql<{ id: string }[]>`insert into ops.case_findings (case_id, finding_no, kind, finding_category, rule_ref_kind, rule_ref, statement_sha256)
        values (${caseId}::uuid, 1, 'assert', 'payment', 'agreement_clause', 'probe', ${statement}) returning id`;
      const p = await sql<{ id: string }[]>`select id from ops.commitment_parameters limit 1`;
      if (!p[0]) return;
      const proposer = rnd();
      const rows = await sql<{ id: string }[]>`insert into ops.fraud_findings (case_id, status, basis_finding_ids, affected_pay_line_ids, amount_minor, currency, standard_of_proof_param_id, reasoning_sha256, proposed_by, proposed_at)
        values (${caseId}::uuid, 'proposed', array[${f[0]?.id as string}::uuid], array[${rnd()}::uuid], 1, 'GBP', ${p[0].id}::uuid, ${statement}, ${proposer}::uuid, now()) returning id`;
      await sql`update ops.fraud_findings set status = 'approved', approved_by = ${proposer}::uuid, approver_role = 'ts_lead', approved_at = now(), dr_id = ${rnd()}::uuid where id = ${rows[0]?.id as string}::uuid`;
    },
  },
  'ops.c12.removal_requires_rule': {
    expect: '23514',
    async run(sql) {
      const r = await sql<{ id: string }[]>`insert into ops.moderation_reports (floor_post_id, rule_cited) values (${rnd()}::uuid, 'other') returning id`;
      await sql`insert into ops.moderation_actions (report_id, action, rule, public_summary_key, decided_by, dr_id) values (${r[0]?.id as string}::uuid, 'remove', null, 'probe', ${rnd()}::uuid, ${rnd()}::uuid)`;
    },
  },
};

/**
 * Runs one probe as `role` (writer_ops for table guards, app_system for the AP4 checks) inside a savepoint that is
 * always rolled back. Returns `pass` when the expected refusal happened.
 */
export async function runProbe(tx: DbTransaction, testName: string, role: 'writer_ops' | 'app_system' = 'writer_ops'): Promise<{ outcome: ProbeOutcome; detail: string | null }> {
  const probe = PROBES[testName];
  if (!probe) return { outcome: 'error', detail: 'no probe' };
  const sql = sqlOf(tx);
  try {
    await sql.savepoint(async (sp) => {
      await sp.unsafe(setLocalRoleStatement(role));
      await probe.run(sp);
      throw new ProbeRollback();
    });
  } catch (error) {
    if (error instanceof ProbeRollback) return { outcome: 'fail', detail: 'the forbidden write was not refused' };
    const e = error as { code?: string; message?: string };
    const msg = e.message ?? '';
    if (msg.startsWith(probe.expect) || e.code === probe.expect) return { outcome: 'pass', detail: null };
    return { outcome: 'error', detail: `${e.code ?? ''} ${msg.slice(0, 160)}` };
  }
  return { outcome: 'fail', detail: null };
}

/** Which role each probe runs as (the lock probe proves AP4: the system role is refused). */
export const PROBE_ROLE: Readonly<Record<string, 'writer_ops' | 'app_system'>> = {
  'ops.c4.protective_lock_human_review': 'writer_ops',
};
