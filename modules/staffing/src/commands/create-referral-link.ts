/**
 * staffing.CreateReferralLink (v1, 14 §3.14, §4.12; E-44; C7, I-18). Links exist only for targets with work: a
 * panel with open intake, or an open engagement. The referrer must be eligible (D-56 default: no active
 * restriction and at least one accepted brief, read from the projection and 16). The monthly cap is the parameter
 * in force, shown as a fact.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingReferralLinkCreated } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { isPractitioner } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { referralCodeFrom } from '../domain/referrals';
import { guarded, readNumber } from '../infra/db';
import { callExternal, QualityCountAcceptedSubmissions } from '../infra/external';
import { findFeatures } from '../infra/features-repo';
import { findPanel } from '../infra/panels-repo';
import { readText } from '../infra/params-text';
import { codesOf, insertCode } from '../infra/referrals-repo';
import { loadTerms } from './_match-inputs';

export const CreateReferralLink = defineCommand({
  name: 'staffing.CreateReferralLink',
  input: z
    .object({ panelId: z.uuid().nullable().default(null), engagementId: z.uuid().nullable().default(null), referrerDisplay: z.enum(['name', 'colleague_in_field']), note: z.string().trim().max(500).nullable().default(null), codeBytes: z.array(z.number().int().min(0).max(255)).length(7) })
    .refine((v) => (v.panelId === null) !== (v.engagementId === null), { path: ['panelId'] }),
  output: z.object({ referralCodeId: z.uuid(), code: z.string(), monthlyUseCap: z.number().int() }),
  consequential: false,
  errors: [STAFFING_ERRORS.referralTargetHasNoWork.code, STAFFING_ERRORS.referrerNotEligible.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const me = ctx.actor.practitionerId as string;
    if (input.panelId) {
      const panel = await findPanel(ctx.tx, input.panelId);
      if (!panel || panel.intakeStatus !== 'open') return fail(STAFFING_ERRORS.referralTargetHasNoWork);
    } else {
      const t = await loadTerms(ctx, input.engagementId as string);
      if (!t.ok || t.value.status !== 'open') return fail(STAFFING_ERRORS.referralTargetHasNoWork);
    }
    const features = await ctx.asWriter('staffing', (w) => findFeatures(w, me));
    const accepted = await callExternal(ctx, QualityCountAcceptedSubmissions, { practitionerId: me });
    if (!features || features.offerRestricted || !accepted.ok || accepted.value.count < 1) return fail(STAFFING_ERRORS.referrerNotEligible);
    const existing = (await codesOf(ctx.tx, me)).find((c) => c.status !== 'revoked' && (c.panelId === input.panelId || c.engagementId === input.engagementId));
    if (existing) return ok({ referralCodeId: existing.id, code: existing.code, monthlyUseCap: existing.monthlyUseCap });
    const cap = await readNumber(ctx, 'staffing.referral_link_monthly_cap');
    if (!cap.ok) return cap;
    const terms = await readText(ctx, 'staffing.referral_bonus_terms_version_ref');
    if (!terms.ok) return terms;
    const code = referralCodeFrom(Uint8Array.from(input.codeBytes));
    return ctx.asWriter('staffing', (w) =>
      guarded(w, async (g) => {
        const id = await insertCode(g, { referrerPractitionerId: me, panelId: input.panelId, engagementId: input.engagementId, code, referrerDisplay: input.referrerDisplay, note: input.note, monthlyUseCap: cap.value, bonusTermsVersionRef: terms.value });
        const e = await ctx.emit(StaffingReferralLinkCreated, { referral_code_id: formatTypedId('rfc', id), target: input.panelId ? formatTypedId('pnl', input.panelId) : formatTypedId('eng', input.engagementId as string) }, { aggregateId: id, subjectPractitionerId: me });
        return e.ok ? ok({ referralCodeId: id, code, monthlyUseCap: cap.value }) : e;
      }),
    );
  },
});
