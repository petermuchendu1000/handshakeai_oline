/** Description operations shared by entry and description commands (19 §3.2, §4.2). */
import { fail, ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { RECORD_ERRORS } from '../../domain/errors';
import { sectorDefaultTitle } from '../../domain/sharing';
import { findEffectiveDescription, insertDescription, nextDescriptionVersion, type DescriptionRow } from '../../infra/entries';
import { LabsGetEngagementTerms } from '../../infra/upstream';

export interface EngagementTermsView {
  readonly labOrgId: string;
  readonly sectorLabel: string;
  readonly fieldLabel: string | null;
  readonly clientNameDisclosure: 'permitted' | 'not_permitted';
  readonly clientNames: readonly string[];
}

/** 13's terms for an engagement; fails closed when 13 does not answer (19 §8: "Description proposal refused"). */
export async function engagementTerms(ctx: CommandContext, engagementId: string): Promise<Result<EngagementTermsView>> {
  const r = await ctx.query(LabsGetEngagementTerms, ctx.tx, { engagementId });
  if (!r.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: r.error.code } });
  return ok({ labOrgId: r.value.labOrgId, sectorLabel: r.value.sectorLabel, fieldLabel: r.value.fieldLabel, clientNameDisclosure: r.value.clientNameDisclosure, clientNames: r.value.clientNames });
}

/** The effective description, creating the sector default when none exists (19 §3.1 CreateRecordEntry guard). */
export async function ensureSectorDefault(w: DbTransaction, engagementId: string, terms: EngagementTermsView): Promise<DescriptionRow> {
  const existing = await findEffectiveDescription(w, engagementId);
  if (existing) return existing;
  return insertDescription(w, {
    labOrgId: terms.labOrgId,
    engagementId,
    versionNo: await nextDescriptionVersion(w, terms.labOrgId, engagementId),
    kind: 'sector_default',
    status: 'approved',
    title: sectorDefaultTitle(terms.sectorLabel, terms.fieldLabel),
    sectorLabel: terms.sectorLabel,
    scopeNote: null,
    namedCreditAllowed: false,
    clientDisplayName: null,
    proposedByUserId: null,
    approvalDueOn: null,
  });
}
