/** Description operations shared by entry and description commands (19 §3.2, §4.2). */
import { fail, ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { RECORD_ERRORS } from '../../domain/errors';
import { sectorDefaultTitle } from '../../domain/sharing';
import { findEffectiveDescription, insertDescription, nextDescriptionVersion, type DescriptionRow } from '../../infra/entries';
import { LabsGetEngagementTerms } from '../../infra/upstream';
import { listEntriesForEngagement, type EntryRow } from '../../infra/entries';
import { holderName } from '../../infra/issue-code';
import { supersedeEntry } from './entries';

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


/** Final entries of an engagement that a description change affects, read as writer (labs cannot read entries). */
export async function affectedEntries(ctx: CommandContext, engagementId: string, filter: (e: EntryRow) => boolean): Promise<{ entries: EntryRow[]; names: Map<string, string | null> }> {
  const entries = (await ctx.asWriter('record', (w) => listEntriesForEngagement(w, engagementId))).filter((e) => e.status === 'final' && filter(e));
  const names = new Map<string, string | null>();
  for (const e of entries) if (!names.has(e.practitioner_id)) names.set(e.practitioner_id, await holderName(ctx, e.practitioner_id));
  return { entries, names };
}

/**
 * Supersedes each affected entry onto a description (19 §3.2): approval rebinds and resolves, decline and lapse
 * resolve pending entries on the sector default, a named-credit withdrawal rebinds without the name (C13).
 */
export async function rebindEntries(
  ctx: CommandContext,
  w: DbTransaction,
  affected: { entries: EntryRow[]; names: Map<string, string | null> },
  to: { descriptionId: string; reason: 'description_approved' | 'named_credit_changed'; drId: string },
): Promise<Result<number>> {
  let n = 0;
  for (const old of affected.entries) {
    const next = await supersedeEntry(ctx, w, {
      old,
      facts: old.facts,
      recordDescriptionId: to.descriptionId,
      descriptionState: 'resolved',
      reason: to.reason,
      drId: to.drId,
      authorisedByDrId: to.drId,
      remedyId: null,
      holderName: affected.names.get(old.practitioner_id) ?? null,
    });
    if (!next.ok) return next;
    n += 1;
  }
  return ok(n);
}
