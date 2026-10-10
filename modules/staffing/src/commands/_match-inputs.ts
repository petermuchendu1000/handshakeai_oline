/**
 * Assembling one run's inputs (14 §4.5.1): engagement terms (13), the confirmed spec, the published policy, the
 * pool's features, commitments in flight, country eligibility (12) and FX (17). Shared by ComputeMatches and the
 * practitioner's live explanation (E-16).
 */
import { fail, ok, type DbTransaction, type QueryCaller, type Result } from '@pantheons/kernel';
import { STAFFING_ERRORS } from '../domain/errors';
import { type MatchParameters, type Policy, type GateCode, type TierCode } from '../domain/matching';
import { engagementSnapshot, POLICY_PARAMETER_KEYS, type TermsFacts } from '../domain/snapshots';
import { readNumber } from '../infra/db';
import { callExternal, engagementTermsFrom, LabsGetEngagementTerms, type EngagementTerms } from '../infra/external';
import { findPanelByField } from '../infra/panels-repo';
import { publishedPolicy } from '../infra/policy-repo';

export type Ctx = { readonly query: QueryCaller; readonly tx: DbTransaction; readonly getParameter: Parameters<typeof readNumber>[0]['getParameter']; readonly now: Parameters<typeof readNumber>[0]['now'] };

export function termsFacts(t: EngagementTerms): TermsFacts {
  return {
    engagementId: t.engagementId, labOrgId: t.labOrgId, projectId: t.projectId, fieldId: t.fieldId, places: t.places, sectorLabel: t.sectorLabel,
    rate: { amountMinor: t.rate.amountMinor, currency: t.rate.currency, unit: t.rate.unit }, hourlyEquivalentMinor: t.hourlyEquivalentMinor,
    expectedWeeklySeconds: t.expectedWeeklySeconds, startOn: t.startOn, eligibleCountries: t.eligibleCountries, protectedCategory: t.protectedCategory,
    mustRequirements: t.mustRequirements, acceptedQualifications: t.acceptedQualifications, taskFamily: t.taskFamily,
    excludeConcurrentTaskFamily: t.excludeConcurrentTaskFamily, standardVersionId: t.standardVersionId, requiresIdentityVerification: t.requiresIdentityVerification,
    requiresCalibration: t.requiresCalibration, securityTier: t.securityTier,
  };
}

export async function loadTerms(ctx: Ctx, engagementId: string): Promise<Result<EngagementTerms>> {
  const answer = await callExternal(ctx, LabsGetEngagementTerms, { engagementId }, { code: 'STAFFING.DEPENDENCY_UNAVAILABLE', category: 'dependency' });
  return answer.ok ? engagementTermsFrom(answer.value) : answer;
}

/** The pool's panels: the engagement field's panel, plus its parent when the engagement accepts the parent field. */
export async function poolPanels(ctx: Ctx, t: EngagementTerms): Promise<string[]> {
  const panel = await findPanelByField(ctx.tx, t.fieldId);
  if (!panel) return [];
  return t.acceptsParentField && panel.parentPanelId ? [panel.id, panel.parentPanelId] : [panel.id];
}

export async function engagementOf(ctx: Ctx, t: EngagementTerms) {
  return engagementSnapshot(termsFacts(t), await poolPanels(ctx, t));
}

/** The published policy with every parameter resolved (the snapshot wins; missing keys read the parameter in force). */
export async function loadPolicy(ctx: Ctx): Promise<Result<Policy>> {
  const row = await publishedPolicy(ctx.tx);
  if (!row) return fail({ ...STAFFING_ERRORS.validation, category: 'precondition', details: { reason: 'no_published_policy' } });
  const parameters = {} as MatchParameters;
  for (const [name, key] of Object.entries(POLICY_PARAMETER_KEYS) as [keyof MatchParameters, string][]) {
    const snap = row.parameters[key];
    if (typeof snap === 'number') {
      parameters[name] = snap;
      continue;
    }
    const v = await readNumber(ctx, `staffing.${key}`);
    if (!v.ok) return v;
    parameters[name] = v.value;
  }
  return ok({ versionId: row.id, gates: row.gates as GateCode[], tiers: row.tiers as TierCode[], parameters });
}
