/** SQL for the pay method: card resolution through `pay.get_rate_card` (35 R-100) and the A-20 tables. */
import type { CardTerms } from '../domain/pricing';
import type { Level, PaySubject, RateUnit } from '../domain/types';
import { iso, q, type Tx } from './db';

export interface ResolvedCard extends CardTerms {
  readonly rateMethodId: string;
  readonly versionNo: number;
  readonly paySubject: PaySubject;
  readonly fieldId: string | null;
  readonly level: Level | null;
  readonly payLocationGroup: string;
}

type RawCard = {
  rate_card_id: string; rate_method_id: string; rate_method_version_id: string; version_no: number; pay_subject: PaySubject; field_id: string | null;
  level: Level | null; pay_location_group: string; rate_minor: string; rate_unit: RateUnit; currency: string; estimate_min_seconds: number | null;
  estimate_max_seconds: number | null; cap_seconds: number | null; overrun_cap_kind: CardTerms['overrunCapKind']; overrun_cap_multiple_bps: number | null;
  protected_premium_bps: number; unit_overrun_rule: CardTerms['unitOverrunRule'];
};

export async function getRateCard(tx: Tx, input: { paySubject: string; fieldId: string | null; level: string | null; payLocationGroup: string | null; at: string; rateUnit?: string | null }): Promise<ResolvedCard | null> {
  const rows = await q(tx)<RawCard[]>`
    select c.rate_card_id, c.rate_method_id, c.rate_method_version_id, c.version_no, c.pay_subject, c.field_id, c.level, c.pay_location_group,
           c.rate_minor::text, c.rate_unit, c.currency, c.estimate_min_seconds, c.estimate_max_seconds, c.cap_seconds, c.overrun_cap_kind,
           c.overrun_cap_multiple_bps, c.protected_premium_bps, v.unit_overrun_rule
      from pay.get_rate_card(${input.paySubject}, ${input.fieldId}::uuid, ${input.level}, ${input.payLocationGroup}, ${input.at}::timestamptz, ${input.rateUnit ?? null}) c
      join pay.rate_method_versions v on v.id = c.rate_method_version_id`;
  const r = rows[0];
  if (!r) return null;
  return mapCard(r);
}

function mapCard(r: RawCard): ResolvedCard {
  return {
    rateCardId: r.rate_card_id, rateMethodId: r.rate_method_id, rateMethodVersionId: r.rate_method_version_id, versionNo: r.version_no,
    paySubject: r.pay_subject, fieldId: r.field_id, level: r.level, payLocationGroup: r.pay_location_group, rateMinor: BigInt(r.rate_minor),
    rateUnit: r.rate_unit, currency: r.currency.trim(), estimateMinSeconds: r.estimate_min_seconds, estimateMaxSeconds: r.estimate_max_seconds,
    capSeconds: r.cap_seconds, overrunCapKind: r.overrun_cap_kind, overrunCapMultipleBps: r.overrun_cap_multiple_bps,
    protectedPremiumBps: r.protected_premium_bps, unitOverrunRule: r.unit_overrun_rule,
  };
}

/** The card a line was priced with (rate method of record, for corrections and outage credits). */
export async function cardById(tx: Tx, rateCardId: string): Promise<ResolvedCard | null> {
  const rows = await q(tx)<RawCard[]>`
    select c.id as rate_card_id, v.rate_method_id, v.id as rate_method_version_id, v.version_no, c.pay_subject, c.field_id, c.level,
           c.pay_location_group, c.rate_minor::text, c.rate_unit, c.currency, c.estimate_min_seconds, c.estimate_max_seconds, c.cap_seconds,
           v.overrun_cap_kind, v.overrun_cap_multiple_bps, v.protected_premium_bps, v.unit_overrun_rule
      from pay.rate_cards c join pay.rate_method_versions v on v.id = c.rate_method_version_id where c.id = ${rateCardId}`;
  return rows[0] ? mapCard(rows[0]) : null;
}

export interface VersionRow {
  readonly id: string;
  readonly rateMethodId: string;
  readonly versionNo: number;
  readonly status: 'draft' | 'in_review' | 'published' | 'superseded';
  readonly createdBy: string | null;
  readonly contentSha256: string | null;
  readonly overrunCapKind: 'multiple_of_estimate_max' | 'fixed_per_subject';
  readonly parameterSnapshot: unknown;
  readonly body: unknown;
  readonly effectiveFromAt: string | null;
}

export async function getVersion(tx: Tx, id: string): Promise<VersionRow | null> {
  const rows = await q(tx)<{ id: string; rate_method_id: string; version_no: number; status: VersionRow['status']; created_by: string | null; content_sha256: string | null; overrun_cap_kind: VersionRow['overrunCapKind']; parameter_snapshot: unknown; body: unknown; effective_from_at: Date | null }[]>`
    select id, rate_method_id, version_no, status, created_by, content_sha256, overrun_cap_kind, parameter_snapshot, body, effective_from_at
      from pay.rate_method_versions where id = ${id}`;
  const r = rows[0];
  return r ? { id: r.id, rateMethodId: r.rate_method_id, versionNo: r.version_no, status: r.status, createdBy: r.created_by, contentSha256: r.content_sha256, overrunCapKind: r.overrun_cap_kind, parameterSnapshot: r.parameter_snapshot, body: r.body, effectiveFromAt: iso(r.effective_from_at) } : null;
}

export async function versionCards(tx: Tx, versionId: string): Promise<{ id: string; paySubject: PaySubject; fieldId: string | null; level: Level | null; payLocationGroup: string; rateUnit: RateUnit; rateMinor: bigint; currency: string; capSeconds: number | null; estimateMinSeconds: number | null; estimateMaxSeconds: number | null }[]> {
  const rows = await q(tx)<{ id: string; pay_subject: PaySubject; field_id: string | null; level: Level | null; pay_location_group: string; rate_unit: RateUnit; rate_minor: string; currency: string; cap_seconds: number | null; estimate_min_seconds: number | null; estimate_max_seconds: number | null }[]>`
    select id, pay_subject, field_id, level, pay_location_group, rate_unit, rate_minor::text, currency, cap_seconds, estimate_min_seconds, estimate_max_seconds
      from pay.rate_cards where rate_method_version_id = ${versionId} order by pay_subject, field_id nulls first, level nulls first, id`;
  return rows.map((r) => ({ id: r.id, paySubject: r.pay_subject, fieldId: r.field_id, level: r.level, payLocationGroup: r.pay_location_group, rateUnit: r.rate_unit, rateMinor: BigInt(r.rate_minor), currency: r.currency.trim(), capSeconds: r.cap_seconds, estimateMinSeconds: r.estimate_min_seconds, estimateMaxSeconds: r.estimate_max_seconds }));
}

// ---- Writes (writer_pay) ----------------------------------------------------------------------------------------

export async function ensureRateMethod(w: Tx, key: string, name: string): Promise<string> {
  const rows = await q(w)<{ id: string }[]>`insert into pay.rate_methods (key, name) values (${key}, ${name}) on conflict (key) do update set name = excluded.name returning id`;
  return (rows[0] as { id: string }).id;
}

export async function nextVersionNo(tx: Tx, rateMethodId: string): Promise<number> {
  const rows = await q(tx)<{ n: number }[]>`select coalesce(max(version_no), 0)::int + 1 as n from pay.rate_method_versions where rate_method_id = ${rateMethodId}`;
  return rows[0]?.n ?? 1;
}

export async function insertVersion(w: Tx, v: { id: string; rateMethodId: string; versionNo: number; locationPolicy: string; overrunCapKind: string; overrunCapMultipleBps: number | null; protectedPremiumBps: number; unitOverrunRule: string; parameterSnapshot: unknown; body: unknown; changelog: string | null }): Promise<void> {
  const sql = q(w);
  await sql`insert into pay.rate_method_versions (id, rate_method_id, version_no, location_policy, overrun_cap_kind, overrun_cap_multiple_bps, protected_premium_bps, unit_overrun_rule, wind_down_formula_version, late_credit_formula_version, parameter_snapshot, body, changelog)
    values (${v.id}, ${v.rateMethodId}, ${v.versionNo}, ${v.locationPolicy}, ${v.overrunCapKind}, ${v.overrunCapMultipleBps}, ${v.protectedPremiumBps}, ${v.unitOverrunRule}, 'wd_v1', 'lc_v1', ${sql.json(v.parameterSnapshot as never)}, ${sql.json(v.body as never)}, ${v.changelog})`;
}

export async function insertCard(w: Tx, versionId: string, c: { paySubject: string; fieldId: string | null; level: string | null; payLocationGroup: string; rateMinor: bigint; rateUnit: string; currency: string; estimateMinSeconds: number | null; estimateMaxSeconds: number | null; capSeconds: number | null }): Promise<void> {
  await q(w)`insert into pay.rate_cards (rate_method_version_id, pay_subject, field_id, level, pay_location_group, rate_minor, rate_unit, currency, estimate_min_seconds, estimate_max_seconds, cap_seconds)
    values (${versionId}, ${c.paySubject}, ${c.fieldId}, ${c.level}, ${c.payLocationGroup}, ${c.rateMinor.toString()}, ${c.rateUnit}, ${c.currency}, ${c.estimateMinSeconds}, ${c.estimateMaxSeconds}, ${c.capSeconds})`;
}

export async function setVersionStatus(w: Tx, id: string, status: string, fields: Record<string, unknown> = {}): Promise<void> {
  const sql = q(w);
  const sets = [sql`status = ${status}`, ...Object.entries(fields).map(([k, v]) => sql`${sql(k)} = ${v as never}`)];
  await sql`update pay.rate_method_versions set ${sets.reduce((a, b) => sql`${a}, ${b}`)} where id = ${id}`;
}

export async function publishedVersionOf(tx: Tx, rateMethodId: string): Promise<string | null> {
  const rows = await q(tx)<{ id: string }[]>`select id from pay.rate_method_versions where rate_method_id = ${rateMethodId} and status = 'published'`;
  return rows[0]?.id ?? null;
}

export async function setCurrentVersion(w: Tx, rateMethodId: string, versionId: string): Promise<void> {
  await q(w)`update pay.rate_methods set current_version_id = ${versionId} where id = ${rateMethodId}`;
}
