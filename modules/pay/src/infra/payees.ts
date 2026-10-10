/** SQL for payees, contracting entities, rails, provider accounts, payout methods and tax profiles (17 §2.2.1, §2.2.2). */
import type { RailView } from '@pantheons/contracts/pay';
import { parseFeeFormula } from '../domain/methods-tax';
import { civil, iso, isoReq, q, type Tx } from './db';

export interface PayeeRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly contractingEntityId: string;
  readonly countryCode: string;
  readonly contractCurrency: string;
  readonly status: 'active' | 'closure_pending' | 'closed';
  readonly closureRequestedAt: string | null;
  readonly paidThisYearBasis: 'calendar_year' | 'tax_year';
}

export async function getPayee(tx: Tx, practitionerId: string): Promise<PayeeRow | null> {
  const rows = await q(tx)<{ id: string; practitioner_id: string; contracting_entity_id: string; country_code: string; contract_currency: string; status: PayeeRow['status']; closure_requested_at: Date | null; paid_this_year_basis: PayeeRow['paidThisYearBasis'] }[]>`
    select id, practitioner_id, contracting_entity_id, country_code, contract_currency, status, closure_requested_at, paid_this_year_basis
      from pay.payees where practitioner_id = ${practitionerId}`;
  const r = rows[0];
  return r ? { id: r.id, practitionerId: r.practitioner_id, contractingEntityId: r.contracting_entity_id, countryCode: r.country_code.trim(), contractCurrency: r.contract_currency.trim(), status: r.status, closureRequestedAt: iso(r.closure_requested_at), paidThisYearBasis: r.paid_this_year_basis } : null;
}

export async function insertPayee(w: Tx, p: { practitionerId: string; contractingEntityId: string; countryCode: string; contractCurrency: string }): Promise<string> {
  const rows = await q(w)<{ id: string }[]>`
    insert into pay.payees (practitioner_id, contracting_entity_id, country_code, contract_currency)
    values (${p.practitionerId}, ${p.contractingEntityId}, ${p.countryCode}, ${p.contractCurrency})
    on conflict (practitioner_id) do update set practitioner_id = excluded.practitioner_id returning id`;
  return (rows[0] as { id: string }).id;
}

export async function updatePayeeCountry(w: Tx, practitionerId: string, countryCode: string, contractingEntityId: string): Promise<void> {
  await q(w)`update pay.payees set country_code = ${countryCode}, contracting_entity_id = ${contractingEntityId} where practitioner_id = ${practitionerId} and status <> 'closed'`;
}

export async function setPayeeStatus(w: Tx, practitionerId: string, status: PayeeRow['status'], fields: { closureRequestedAt?: string | null; accountClosureRef?: string | null; settledAt?: string | null }): Promise<number> {
  const rows = await q(w)<{ id: string }[]>`
    update pay.payees set status = ${status},
           closure_requested_at = case when ${fields.closureRequestedAt !== undefined} then ${fields.closureRequestedAt ?? null}::timestamptz else closure_requested_at end,
           account_closure_ref = case when ${fields.accountClosureRef !== undefined} then ${fields.accountClosureRef ?? null}::uuid else account_closure_ref end,
           settled_at = case when ${fields.settledAt !== undefined} then ${fields.settledAt ?? null}::timestamptz else settled_at end
     where practitioner_id = ${practitionerId} and status <> ${status} returning id`;
  return rows.length;
}

/** The contracting entity for a country: the entity of its active rail, else the only active entity (ADR-0015: one Ltd). */
export async function entityForCountry(tx: Tx, countryCode: string | null): Promise<{ id: string; baseCurrency: string } | null> {
  const rows = await q(tx)<{ id: string; base_currency: string }[]>`
    select e.id, e.base_currency from pay.contracting_entities e
     where e.status = 'active'
       and (${countryCode}::text is null or exists (select 1 from pay.pay_rails r where r.contracting_entity_id = e.id and r.country_code = ${countryCode} and r.status in ('active','retiring'))
            or (select count(*) from pay.contracting_entities x where x.status = 'active') = 1)
     order by e.created_at limit 1`;
  const r = rows[0];
  return r ? { id: r.id, baseCurrency: r.base_currency.trim() } : null;
}

export async function entityById(tx: Tx, id: string): Promise<{ id: string; legalName: string; registeredAddress: string; statementLegalTextKey: string; baseCurrency: string; calendarCode: string } | null> {
  const rows = await q(tx)<{ id: string; legal_name: string; registered_address: string; statement_legal_text_key: string; base_currency: string; business_calendar_code: string }[]>`
    select id, legal_name, registered_address, statement_legal_text_key, base_currency, business_calendar_code from pay.contracting_entities where id = ${id}`;
  const r = rows[0];
  return r ? { id: r.id, legalName: r.legal_name, registeredAddress: r.registered_address, statementLegalTextKey: r.statement_legal_text_key, baseCurrency: r.base_currency.trim(), calendarCode: r.business_calendar_code } : null;
}

type RawRail = { id: string; country_code: string; rail: RailView['rail']; source_currency: string; payout_currency: string; fee_formula: unknown; fee_borne_by: RailView['feeBorneBy']; speed_min_business_days: number; speed_max_business_days: number; priority: number; status: RailView['status']; retire_on: Date | null; provider_account_id: string; contracting_entity_id: string };

export function railView(r: RawRail): RailView {
  const fee = parseFeeFormula(r.fee_formula);
  return {
    payRailId: r.id, countryCode: r.country_code.trim(), rail: r.rail, sourceCurrency: r.source_currency.trim(), payoutCurrency: r.payout_currency.trim(),
    fee: fee ? { fixedMinor: BigInt(fee.fixed_minor).toString(), fixedCurrency: fee.fixed_currency, bps: fee.bps, fxBps: fee.fx_bps } : null,
    feeBorneBy: r.fee_borne_by, speedMinBusinessDays: r.speed_min_business_days, speedMaxBusinessDays: r.speed_max_business_days, priority: r.priority,
    status: r.status, retireOn: civil(r.retire_on),
  };
}

const RAIL_COLS = 'id, country_code, rail, source_currency, payout_currency, fee_formula, fee_borne_by, speed_min_business_days, speed_max_business_days, priority, status, retire_on, provider_account_id, contracting_entity_id';

/** Rails of a country as data (C20, K5): no country logic in code. Public readers see live rails only (RLS). */
export async function railsForCountry(tx: Tx, countryCode: string | null, includeAll = false): Promise<(RailView & { providerAccountId: string; contractingEntityId: string })[]> {
  const rows = await q(tx).unsafe<RawRail[]>(
    `select ${RAIL_COLS} from pay.pay_rails where ($1::text is null or country_code = $1) ${includeAll ? '' : "and status in ('active','retiring')"} order by country_code, priority, rail`,
    [countryCode],
  );
  return rows.map((r) => ({ ...railView(r), providerAccountId: r.provider_account_id, contractingEntityId: r.contracting_entity_id }));
}

export async function railById(tx: Tx, id: string): Promise<(RailView & { providerAccountId: string; contractingEntityId: string }) | null> {
  const rows = await q(tx).unsafe<RawRail[]>(`select ${RAIL_COLS} from pay.pay_rails where id = $1`, [id]);
  const r = rows[0];
  return r ? { ...railView(r), providerAccountId: r.provider_account_id, contractingEntityId: r.contracting_entity_id } : null;
}

export interface ProviderAccountRow {
  readonly id: string;
  readonly provider: 'stripe' | 'wise';
  readonly product: 'connect' | 'global_payouts' | 'wise_business';
  readonly externalAccountRef: string;
  readonly currency: string;
  readonly contractingEntityId: string;
  readonly mode: 'test' | 'live';
  readonly status: 'active' | 'suspended' | 'closed';
  readonly secretsRef: string;
}

export async function providerAccounts(tx: Tx, ids?: readonly string[]): Promise<ProviderAccountRow[]> {
  const rows = await q(tx)<{ id: string; provider: ProviderAccountRow['provider']; product: ProviderAccountRow['product']; external_account_ref: string; currency: string; contracting_entity_id: string; mode: ProviderAccountRow['mode']; status: ProviderAccountRow['status']; secrets_ref: string }[]>`
    select id, provider, product, external_account_ref, currency, contracting_entity_id, mode, status, secrets_ref from pay.provider_accounts
     where (${ids === undefined} or id = any(${(ids ?? []) as never}::uuid[])) order by provider, product, currency`;
  return rows.map((r) => ({ id: r.id, provider: r.provider, product: r.product, externalAccountRef: r.external_account_ref, currency: r.currency.trim(), contractingEntityId: r.contracting_entity_id, mode: r.mode, status: r.status, secretsRef: r.secrets_ref }));
}

export interface MethodRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly payRailId: string;
  readonly providerAccountId: string;
  readonly providerPayeeRef: string | null;
  readonly displayHint: string | null;
  readonly payoutCurrency: string;
  readonly status: 'pending_setup' | 'verifying' | 'ready' | 'needs_attention' | 'disabled' | 'removed';
  readonly priority: 1 | 2;
  readonly changedAt: string;
  readonly eligibleFromAt: string;
  readonly requirements: string[];
  readonly statusReasonCode: string | null;
  readonly frozenByLockId: string | null;
  readonly rail: string;
}

type RawMethod = { id: string; practitioner_id: string; pay_rail_id: string; provider_account_id: string; provider_payee_ref: string | null; display_hint: string | null; payout_currency: string; status: MethodRow['status']; priority: 1 | 2; changed_at: Date; eligible_from_at: Date; provider_requirements: string[]; status_reason_code: string | null; frozen_by_lock_id: string | null; rail: string };

function mapMethod(r: RawMethod): MethodRow {
  return { id: r.id, practitionerId: r.practitioner_id, payRailId: r.pay_rail_id, providerAccountId: r.provider_account_id, providerPayeeRef: r.provider_payee_ref, displayHint: r.display_hint, payoutCurrency: r.payout_currency.trim(), status: r.status, priority: r.priority, changedAt: isoReq(r.changed_at), eligibleFromAt: isoReq(r.eligible_from_at), requirements: r.provider_requirements, statusReasonCode: r.status_reason_code, frozenByLockId: r.frozen_by_lock_id, rail: r.rail };
}

const METHOD_SELECT = `select m.id, m.practitioner_id, m.pay_rail_id, m.provider_account_id, m.provider_payee_ref, m.display_hint, m.payout_currency, m.status,
  m.priority, m.changed_at, m.eligible_from_at, m.provider_requirements, m.status_reason_code, m.frozen_by_lock_id, r.rail
  from pay.payout_methods m join pay.pay_rails r on r.id = m.pay_rail_id`;

export async function methodsOf(tx: Tx, practitionerIds: readonly string[], includeRemoved = false): Promise<MethodRow[]> {
  if (practitionerIds.length === 0) return [];
  const rows = await q(tx).unsafe<RawMethod[]>(`${METHOD_SELECT} where m.practitioner_id = any($1::uuid[]) ${includeRemoved ? '' : "and m.status <> 'removed'"} order by m.practitioner_id, m.priority`, [practitionerIds as never]);
  return rows.map(mapMethod);
}

export async function methodById(tx: Tx, id: string): Promise<MethodRow | null> {
  const rows = await q(tx).unsafe<RawMethod[]>(`${METHOD_SELECT} where m.id = $1`, [id]);
  return rows[0] ? mapMethod(rows[0]) : null;
}

export async function methodByPayeeRef(tx: Tx, providerPayeeRef: string): Promise<MethodRow | null> {
  const rows = await q(tx).unsafe<RawMethod[]>(`${METHOD_SELECT} where m.provider_payee_ref = $1 and m.status <> 'removed'`, [providerPayeeRef]);
  return rows[0] ? mapMethod(rows[0]) : null;
}

export interface TaxProfileRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly formType: 'w9' | 'w8ben' | 'none_required';
  readonly collectedVia: 'stripe_connect' | 'in_app';
  readonly status: 'submitted' | 'validating' | 'valid' | 'invalid' | 'expiring' | 'expired' | 'superseded';
  readonly signedAt: string | null;
  readonly validUntilOn: string | null;
  readonly treatyClaimed: boolean;
  readonly invalidReasonCode: string | null;
  readonly fileId: string | null;
  readonly providerRef: string | null;
}

export async function taxProfilesOf(tx: Tx, practitionerId: string): Promise<TaxProfileRow[]> {
  const rows = await q(tx)<{ id: string; practitioner_id: string; form_type: TaxProfileRow['formType']; collected_via: TaxProfileRow['collectedVia']; status: TaxProfileRow['status']; signed_at: Date | null; valid_until_on: Date | null; treaty_claimed: boolean; invalid_reason_code: string | null; file_id: string | null; provider_ref: string | null }[]>`
    select id, practitioner_id, form_type, collected_via, status, signed_at, valid_until_on, treaty_claimed, invalid_reason_code, file_id, provider_ref
      from pay.tax_profiles where practitioner_id = ${practitionerId} order by created_at desc`;
  return rows.map((r) => ({ id: r.id, practitionerId: r.practitioner_id, formType: r.form_type, collectedVia: r.collected_via, status: r.status, signedAt: iso(r.signed_at), validUntilOn: civil(r.valid_until_on), treatyClaimed: r.treaty_claimed, invalidReasonCode: r.invalid_reason_code, fileId: r.file_id, providerRef: r.provider_ref }));
}

export function currentTaxProfile(rows: readonly TaxProfileRow[]): TaxProfileRow | null {
  return rows.find((r) => ['submitted', 'validating', 'valid', 'expiring'].includes(r.status)) ?? rows[0] ?? null;
}

// ---- Writes (writer_pay) ----------------------------------------------------------------------------------------

export async function insertMethod(w: Tx, m: { id: string; practitionerId: string; payRailId: string; providerAccountId: string; providerPayeeRef: string | null; displayHint: string | null; payoutCurrency: string; priority: 1 | 2; changedAt: string; eligibleFromAt: string }): Promise<void> {
  await q(w)`insert into pay.payout_methods (id, practitioner_id, pay_rail_id, provider_account_id, provider_payee_ref, display_hint, payout_currency, priority, changed_at, eligible_from_at)
    values (${m.id}, ${m.practitionerId}, ${m.payRailId}, ${m.providerAccountId}, ${m.providerPayeeRef}, ${m.displayHint}, ${m.payoutCurrency}, ${m.priority}, ${m.changedAt}, ${m.eligibleFromAt})`;
}

export async function updateMethod(w: Tx, id: string, fields: Record<string, unknown>): Promise<void> {
  const sql = q(w);
  const sets = Object.entries(fields).map(([k, v]) => sql`${sql(k)} = ${v as never}`);
  if (sets.length === 0) return;
  await sql`update pay.payout_methods set ${sets.reduce((a, b) => sql`${a}, ${b}`)} where id = ${id}`;
}

export async function insertTaxProfile(w: Tx, t: { id: string; practitionerId: string; formType: string; collectedVia: string; status: string; signedAt: string | null; signatureDrId: string | null; fileId: string | null; documentSha256: string | null; treatyClaimed: boolean; validUntilOn: string | null; supersedesId: string | null }): Promise<void> {
  await q(w)`insert into pay.tax_profiles (id, practitioner_id, form_type, collected_via, status, signed_at, signature_dr_id, file_id, document_sha256, treaty_claimed, valid_until_on, supersedes_id)
    values (${t.id}, ${t.practitionerId}, ${t.formType}, ${t.collectedVia}, ${t.status}, ${t.signedAt}, ${t.signatureDrId}, ${t.fileId}, ${t.documentSha256}, ${t.treatyClaimed}, ${t.validUntilOn}, ${t.supersedesId})`;
}

export async function updateTaxProfile(w: Tx, id: string, fields: Record<string, unknown>): Promise<void> {
  const sql = q(w);
  const sets = Object.entries(fields).map(([k, v]) => sql`${sql(k)} = ${v as never}`);
  if (sets.length === 0) return;
  await sql`update pay.tax_profiles set ${sets.reduce((a, b) => sql`${a}, ${b}`)} where id = ${id}`;
}
