/** SQL for referral codes and referrals (v1, 14 §2.2, §3.14, §3.15). */
import type { DbTransaction } from '@pantheons/kernel';
import { sql } from './db';

export interface CodeRow { id: string; referrerPractitionerId: string; panelId: string | null; engagementId: string | null; code: string; status: 'active' | 'paused' | 'revoked'; referrerDisplay: string; monthlyUseCap: number; bonusTermsVersionRef: string; createdAt: string }
type RawCode = { id: string; referrer_practitioner_id: string; panel_id: string | null; engagement_id: string | null; code: string; status: CodeRow['status']; referrer_display: string; monthly_use_cap: number; bonus_terms_version_ref: string; created_at: Date };
const toCode = (r: RawCode): CodeRow => ({ id: r.id, referrerPractitionerId: r.referrer_practitioner_id, panelId: r.panel_id, engagementId: r.engagement_id, code: r.code, status: r.status, referrerDisplay: r.referrer_display, monthlyUseCap: r.monthly_use_cap, bonusTermsVersionRef: r.bonus_terms_version_ref, createdAt: r.created_at.toISOString() });
const CODE_COLS = 'id, referrer_practitioner_id, panel_id, engagement_id, code, status, referrer_display, monthly_use_cap, bonus_terms_version_ref, created_at';

export async function codesOf(tx: DbTransaction, practitionerId: string): Promise<CodeRow[]> {
  const rows = await sql(tx).unsafe<RawCode[]>(`select ${CODE_COLS} from staffing.referral_codes where referrer_practitioner_id = $1 order by created_at desc`, [practitionerId]);
  return rows.map(toCode);
}
export async function findCode(tx: DbTransaction, id: string): Promise<CodeRow | null> {
  const rows = await sql(tx).unsafe<RawCode[]>(`select ${CODE_COLS} from staffing.referral_codes where id = $1`, [id]);
  return rows[0] ? toCode(rows[0]) : null;
}
export async function findCodeByCode(tx: DbTransaction, code: string): Promise<CodeRow | null> {
  const rows = await sql(tx).unsafe<RawCode[]>(`select ${CODE_COLS} from staffing.referral_codes where code = $1`, [code]);
  return rows[0] ? toCode(rows[0]) : null;
}
export async function codesForTarget(tx: DbTransaction, target: { panelId?: string; engagementId?: string }): Promise<CodeRow[]> {
  const rows = await sql(tx).unsafe<RawCode[]>(`select ${CODE_COLS} from staffing.referral_codes where ($1::uuid is not null and panel_id = $1) or ($2::uuid is not null and engagement_id = $2)`, [target.panelId ?? null, target.engagementId ?? null]);
  return rows.map(toCode);
}
export async function insertCode(w: DbTransaction, c: { referrerPractitionerId: string; panelId: string | null; engagementId: string | null; code: string; referrerDisplay: string; note: string | null; monthlyUseCap: number; bonusTermsVersionRef: string }): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`insert into staffing.referral_codes (referrer_practitioner_id, panel_id, engagement_id, code, referrer_display, note, monthly_use_cap, bonus_terms_version_ref)
    values (${c.referrerPractitionerId}, ${c.panelId}, ${c.engagementId}, ${c.code}, ${c.referrerDisplay}, ${c.note}, ${c.monthlyUseCap}, ${c.bonusTermsVersionRef}) returning id`;
  return (rows[0] as { id: string }).id;
}
export async function setCodeStatus(w: DbTransaction, id: string, from: readonly string[], to: string): Promise<boolean> {
  const rows = await sql(w)`update staffing.referral_codes set status = ${to} where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}

export interface ReferralRow { id: string; referralCodeId: string; inviteePractitionerId: string | null; status: string; notEligibleReasonCode: string | null; attributedAt: string | null; qualifiedAt: string | null; createdAt: string; referrerPractitionerId: string; bonusTermsVersionRef: string }
type RawRef = { id: string; referral_code_id: string; invitee_practitioner_id: string | null; status: string; not_eligible_reason_code: string | null; attributed_at: Date | null; qualified_at: Date | null; created_at: Date; referrer_practitioner_id: string; bonus_terms_version_ref: string };
const toRef = (r: RawRef): ReferralRow => ({ id: r.id, referralCodeId: r.referral_code_id, inviteePractitionerId: r.invitee_practitioner_id, status: r.status, notEligibleReasonCode: r.not_eligible_reason_code, attributedAt: r.attributed_at?.toISOString() ?? null, qualifiedAt: r.qualified_at?.toISOString() ?? null, createdAt: r.created_at.toISOString(), referrerPractitionerId: r.referrer_practitioner_id, bonusTermsVersionRef: r.bonus_terms_version_ref });
const REF_COLS = 'r.id, r.referral_code_id, r.invitee_practitioner_id, r.status, r.not_eligible_reason_code, r.attributed_at, r.qualified_at, r.created_at, c.referrer_practitioner_id, c.bonus_terms_version_ref';

export async function referralsWhere(tx: DbTransaction, where: { codeIds?: readonly string[]; inviteePractitionerId?: string; id?: string; statuses?: readonly string[] }): Promise<ReferralRow[]> {
  const rows = await sql(tx).unsafe<RawRef[]>(
    `select ${REF_COLS} from staffing.referrals r join staffing.referral_codes c on c.id = r.referral_code_id
      where ($1::uuid[] is null or r.referral_code_id = any($1)) and ($2::uuid is null or r.invitee_practitioner_id = $2) and ($3::uuid is null or r.id = $3)
        and ($4::text[] is null or r.status = any($4)) order by r.created_at desc`,
    [(where.codeIds as string[] | undefined) ?? null, where.inviteePractitionerId ?? null, where.id ?? null, (where.statuses as string[] | undefined) ?? null],
  );
  return rows.map(toRef);
}
export async function usesThisMonth(tx: DbTransaction, codeId: string, now: string): Promise<number> {
  const rows = await sql(tx)<{ n: number }[]>`select count(*)::int as n from staffing.referrals where referral_code_id = ${codeId} and created_at >= date_trunc('month', ${now}::timestamptz)`;
  return rows[0]?.n ?? 0;
}
export async function insertReferral(w: DbTransaction, r: { codeId: string; inviteeEmail: string | null; inviteeEmailHmac: string | null }): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`insert into staffing.referrals (referral_code_id, invitee_email, invitee_email_hmac) values (${r.codeId}, ${r.inviteeEmail}, ${r.inviteeEmailHmac}) returning id`;
  return (rows[0] as { id: string }).id;
}
export async function findInvited(tx: DbTransaction, codeId: string, emailHmac: string | null): Promise<string | null> {
  const rows = await sql(tx)<{ id: string }[]>`select id from staffing.referrals where referral_code_id = ${codeId} and status = 'invited'
      and (${emailHmac}::text is null or invitee_email_hmac = ${emailHmac}) order by created_at limit 1`;
  return rows[0]?.id ?? null;
}
export async function moveReferral(w: DbTransaction, id: string, from: readonly string[], to: string, extra: { inviteePractitionerId?: string; at?: string; reasonCode?: string; drId?: string } = {}): Promise<boolean> {
  const rows = await sql(w)`update staffing.referrals set status = ${to}, invitee_practitioner_id = coalesce(invitee_practitioner_id, ${extra.inviteePractitionerId ?? null}::uuid),
      attributed_at = case when ${to} = 'signed_up' then ${extra.at ?? null}::timestamptz else attributed_at end,
      qualified_at = case when ${to} = 'qualified' then ${extra.at ?? null}::timestamptz else qualified_at end,
      not_eligible_reason_code = case when ${to} = 'not_eligible' then ${extra.reasonCode ?? null} else not_eligible_reason_code end,
      decision_record_id = coalesce(${extra.drId ?? null}::uuid, decision_record_id),
      invitee_email = case when ${to} in ('expired','signed_up') then null else invitee_email end
    where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}
