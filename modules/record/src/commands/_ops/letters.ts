/** Letter operations (19 §3.7, §4.6): eligible signers, and the draft generated from Record facts. */
import { fail, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { RECORD_ERRORS } from '../../domain/errors';
import { generateLetterDraft, type LetterDraft, type LetterEntry, type LetterPurpose } from '../../domain/letters';
import { isEligibleSigner, isLevelCode, LEVEL_LABEL, LEVEL_RANK, pickLeastLoaded, type CandidateLevel } from '../../domain/levels';
import { findCurrentVersion, findDescription } from '../../infra/entries';
import { listHoldersAtOrAbove } from '../../infra/levels';
import { signerLoads } from '../../infra/letters';
import {
  IamListDeclaredConflicts,
  ProfileGetRecordHolder,
  ProfileGetTaxonomy,
  StandingGetActiveRestrictions,
} from '../../infra/upstream';

export interface FieldTree {
  readonly parentOf: Map<string, string | null>;
  readonly label: Map<string, string>;
}

/** 11's taxonomy; unavailable → an empty tree (exact-field matches still work). */
export async function fieldTree(ctx: CommandContext): Promise<FieldTree> {
  const t = await ctx.query(ProfileGetTaxonomy, ctx.tx, {});
  const parentOf = new Map<string, string | null>();
  const label = new Map<string, string>();
  if (t.ok) for (const f of t.value.fields) {
    parentOf.set(f.fieldId, f.parentFieldId);
    label.set(f.fieldId, f.label);
  }
  return { parentOf, label };
}

export interface SignerChoice {
  readonly userId: string;
  readonly practitionerId: string;
  readonly levelCode: string;
  readonly fieldId: string;
}

/**
 * Eligible signers (19 §3.7, REC-12): rank ≥ referee in the field or its taxonomy parent, not the practitioner, no
 * declared conflict, no active `referee`/`account` restriction, open load below `record.letter_signer_max_open`.
 * Conflict and restriction lookups that cannot be made fail closed (no assignment).
 */
export async function eligibleSigners(ctx: CommandContext, practitionerId: string, fieldId: string, maxOpen: number, exclude: readonly string[] = []): Promise<Result<SignerChoice[]>> {
  const tree = await fieldTree(ctx);
  const fields = [fieldId, ...(tree.parentOf.get(fieldId) ? [tree.parentOf.get(fieldId) as string] : [])];
  const holders = (await listHoldersAtOrAbove(ctx.tx, fields, LEVEL_RANK.referee)).filter((h) => h.practitioner_id !== practitionerId);
  if (holders.length === 0) return ok([]);
  const users = await ctx.query(ProfileGetRecordHolder, ctx.tx, { practitionerIds: [...new Set(holders.map((h) => h.practitioner_id))] });
  if (!users.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: users.error.code } });
  const userOf = new Map(users.value.map((u) => [u.practitionerId, u.userId]));
  const loads = await signerLoads(ctx.tx, [...userOf.values()]);
  const out: (CandidateLevel & { levelCode: string })[] = [];
  for (const h of holders) {
    const userId = userOf.get(h.practitioner_id);
    if (!userId || exclude.includes(userId)) continue;
    const candidate: CandidateLevel = { userId, practitionerId: h.practitioner_id, fieldId: h.field_id, level: h.level_code, isStaffQaLead: false, openLoad: loads.get(userId) ?? 0 };
    if (!isEligibleSigner(candidate, practitionerId, fieldId, tree.parentOf) || candidate.openLoad >= maxOpen) continue;
    const restrictions = await ctx.query(StandingGetActiveRestrictions, ctx.tx, { practitionerId: h.practitioner_id });
    if (!restrictions.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: restrictions.error.code } });
    if (restrictions.value.some((r) => r.scope === 'account' || r.scope === 'referee')) continue;
    const conflicts = await ctx.query(IamListDeclaredConflicts, ctx.tx, { userId });
    if (!conflicts.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: conflicts.error.code } });
    if (conflicts.value.some((c) => c.subjectPractitionerId === practitionerId)) continue;
    out.push({ ...candidate, levelCode: h.level_code });
  }
  const ordered: SignerChoice[] = [];
  let pool = out;
  while (pool.length > 0) {
    const next = pickLeastLoaded(pool, true)!;
    ordered.push({ userId: next.userId, practitionerId: next.practitionerId as string, levelCode: next.levelCode, fieldId: next.fieldId });
    pool = pool.filter((p) => p !== next);
  }
  return ok(ordered);
}

/** The letter entries for the covered lineages, at their current versions. */
export async function letterEntries(ctx: CommandContext, lineageIds: readonly string[]): Promise<LetterEntry[]> {
  const out: LetterEntry[] = [];
  for (const lineageId of lineageIds) {
    const e = await findCurrentVersion(ctx.tx, lineageId);
    if (!e || e.status !== 'final' || (e.entry_type !== 'engagement' && e.entry_type !== 'level')) continue;
    const d = e.record_description_id ? await findDescription(ctx.tx, e.record_description_id) : null;
    const code = typeof e.facts['level_code'] === 'string' ? (e.facts['level_code'] as string) : null;
    out.push({
      lineageId: e.lineage_id,
      entryId: e.id,
      entryType: e.entry_type,
      title: d?.title ?? null,
      sectorLabel: d?.sector_label ?? (e.facts['sector_label'] as string | undefined) ?? null,
      role: e.role,
      startedOn: e.started_on,
      endedOn: e.ended_on,
      facts: e.facts,
      ...(code && isLevelCode(code) ? { levelLabel: LEVEL_LABEL[code] } : {}),
      finalisedOn: e.finalised_at?.slice(0, 10) ?? null,
    });
  }
  return out;
}

export async function draftFor(ctx: CommandContext, input: { purpose: LetterPurpose; holder: string | null; recordRef: string; lineageIds: readonly string[]; sectorOnly?: boolean }): Promise<LetterDraft> {
  const entries = await letterEntries(ctx, input.lineageIds);
  return generateLetterDraft({ purpose: input.purpose, holder: input.holder ?? `the holder of Practice Record ${input.recordRef}`, entries, sectorOnly: input.sectorOnly ?? false });
}
