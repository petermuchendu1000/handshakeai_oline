/**
 * In-transaction operations shared by the entry commands (19 §3.1, §4.1, §4.5): gathering engagement facts from the
 * owners' queries (before the writer role is entered), writing an entry with its visibility row, events and code,
 * and superseding a final entry into a new version.
 */
import { RecordEntryCreated, RecordEntryFinalised, RecordEntrySuperseded } from '@pantheons/contracts/record';
import { fail, ok, toEpochMs, uuidV7FromParts, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { RECORD_ERRORS } from '../../domain/errors';
import { outcomeFromEndKind, validateFacts, type EntryType } from '../../domain/facts';
import { supersedeCode, findCodeForTarget } from '../../infra/codes';
import { ensureSettings, insertEntry, insertVisibility, markSuperseded, type EntryRow, type NewEntry } from '../../infra/entries';
import { issueVerifyCode } from '../../infra/issue-code';
import { recordPorts } from '../../infra/runtime';
import { LabsGetEngagementTerms, QualityGetRecordReviewFacts, StaffingGetPlacementSummary, WorkGetPractitionerEngagementTimeStats } from '../../infra/upstream';
import { typed } from '../_support';

export function newId(ctx: Pick<CommandContext, 'now'>): string {
  return uuidV7FromParts(toEpochMs(ctx.now), recordPorts().random.bytes(10));
}

function upstream(error: { code: string }): Result<never> {
  return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: error.code } });
}

export interface EngagementFactsBundle {
  readonly practitionerId: string;
  readonly engagementId: string;
  readonly labOrgId: string;
  readonly fieldId: string;
  readonly role: string;
  readonly startedOn: string | null;
  readonly endedOn: string | null;
  readonly ended: boolean;
  readonly sectorLabel: string;
  readonly fieldLabel: string | null;
  readonly openChallenges: number;
  readonly facts: Record<string, unknown>;
}

/**
 * Facts for an engagement entry from 14, 13, 15 and 16 (19 §4.1 item 4). Every source must answer: an entry never
 * finalises with partial facts (item 6). Runs in the actor's base role (call it before `asWriter`).
 */
export async function gatherEngagementFacts(ctx: CommandContext, placementId: string, options: { excludeReviewIds?: readonly string[] } = {}): Promise<Result<EngagementFactsBundle>> {
  const summary = await ctx.query(StaffingGetPlacementSummary, ctx.tx, { placementId });
  if (!summary.ok) return upstream(summary.error);
  const s = summary.value;
  const terms = await ctx.query(LabsGetEngagementTerms, ctx.tx, { engagementId: s.engagementId });
  if (!terms.ok) return upstream(terms.error);
  // 15 answers the practitioner's own focused time on this engagement (`work.GetPractitionerEngagementTimeStats`);
  // accepted briefs come from 16's decisive review bands. The query is `app_system` only and never reaches a lab
  // surface (C20, C9, D-07); 19 shows the figure only when the holder has `show_hours` on.
  const time = await ctx.query(WorkGetPractitionerEngagementTimeStats, ctx.tx, { engagementId: s.engagementId, practitionerId: s.practitionerId });
  if (!time.ok) return upstream(time.error);
  const review = await ctx.query(QualityGetRecordReviewFacts, ctx.tx, { practitionerId: s.practitionerId, engagementId: s.engagementId });
  if (!review.ok) return upstream(review.error);
  const r = review.value;
  const accepted = (r.bands['meets'] ?? 0) + (r.bands['exceeds'] ?? 0);
  const reversed = r.challenges.revised + r.challenges.overturned;
  // 14's summary now carries the role (from its mirror of 19's level), the notice actually given, and
  // `upheldAfterReview` — true only for a C4 performance ending whose notice became effective. The previous
  // derivation compared `endingReasonCategory` with `'performance_upheld'`, which no `^ENG-END/[a-z_]+$` reason
  // code can ever equal, so it was always false and no entry was ever marked upheld after review.
  const ended = s.endedOn !== null;
  const upheldAfterReview = s.upheldAfterReview;
  void options;
  const facts = {
    sector_label: terms.value.sectorLabel,
    standard_version_labels: terms.value.standardVersionLabels,
    outcome_category: ended ? outcomeFromEndKind(s.endKind, upheldAfterReview) : null,
    notice_days: s.noticeDays,
    briefs_accepted: accepted,
    review_agreement_bps: r.decisiveReviews > 0 ? Math.round((accepted * 10000) / r.decisiveReviews) : null,
    review_n: r.decisiveReviews,
    challenges_upheld: Math.max(0, r.challenges.decided - reversed),
    challenges_reversed: reversed,
    // Seconds on closed sessions, as hours to two decimals (00 §7.1: the Record carries the figure, not the log).
    hours_logged: Math.round((Number(time.value.loggedSeconds) / 3600) * 100) / 100,
    ...(terms.value.fieldLabel ? { field_label: terms.value.fieldLabel } : {}),
    as_of: ctx.now,
  };
  const valid = validateFacts('engagement', facts);
  if (!valid.ok) return fail({ ...RECORD_ERRORS.factsSchemaInvalid, details: { issues: valid.issues } });
  return ok({
    practitionerId: s.practitionerId,
    engagementId: s.engagementId,
    labOrgId: terms.value.labOrgId,
    fieldId: s.fieldId,
    role: s.role,
    startedOn: s.startOn,
    endedOn: s.endedOn,
    ended,
    sectorLabel: terms.value.sectorLabel,
    fieldLabel: terms.value.fieldLabel,
    openChallenges: 0,
    facts: valid.facts,
  });
}

export interface EntrySpec {
  readonly entryType: EntryType;
  readonly status: 'in_progress' | 'final';
  readonly sourceType: NewEntry['sourceType'];
  readonly sourceId: string;
  readonly practitionerId: string;
  readonly fieldId: string | null;
  readonly engagementId: string | null;
  readonly recordDescriptionId: string | null;
  readonly descriptionState: NewEntry['descriptionState'];
  readonly role: string | null;
  readonly startedOn: string | null;
  readonly endedOn: string | null;
  readonly facts: Record<string, unknown>;
  readonly holderName: string | null;
  /** Overrides the Record default (letters are private by default, E-37). */
  readonly visibility?: 'private' | 'link' | 'public';
}

export interface WrittenEntry {
  readonly entry: EntryRow;
  readonly codeIssued: boolean;
}

/**
 * Creates version 1 of a lineage (19 §3.1): visibility from the Record default (C15: `private` unless the owner
 * chose otherwise; an in-progress entry is never shown outside the owner view), events, and a code when final.
 */
export async function writeNewEntry(ctx: CommandContext, w: DbTransaction, spec: EntrySpec): Promise<Result<WrittenEntry>> {
  const valid = validateFacts(spec.entryType, spec.facts);
  if (!valid.ok) return fail({ ...RECORD_ERRORS.factsSchemaInvalid, details: { issues: valid.issues } });
  const settings = await ensureSettings(w, spec.practitionerId);
  const id = newId(ctx);
  const entry = await insertEntry(w, {
    id,
    lineageId: id,
    versionNo: 1,
    practitionerId: spec.practitionerId,
    entryType: spec.entryType,
    status: spec.status,
    sourceType: spec.sourceType,
    sourceId: spec.sourceId,
    fieldId: spec.fieldId,
    engagementId: spec.engagementId,
    recordDescriptionId: spec.recordDescriptionId,
    descriptionState: spec.descriptionState,
    role: spec.role,
    startedOn: spec.startedOn,
    endedOn: spec.endedOn,
    facts: valid.facts,
    supersedesId: null,
    supersedeReason: null,
    supersedeDrId: null,
  });
  await insertVisibility(w, spec.practitionerId, entry.lineage_id, spec.visibility ?? (spec.status === 'in_progress' ? 'private' : settings.default_visibility));
  const meta = { aggregateId: entry.id, subjectPractitionerId: spec.practitionerId };
  const created = await ctx.emit(
    RecordEntryCreated,
    {
      entry_id: typed.entry(entry.id),
      lineage_id: typed.entry(entry.lineage_id),
      entry_type: entry.entry_type,
      status: entry.status,
      source: { type: entry.source_type, id: entry.source_id },
      field_id: spec.fieldId ? typed.field(spec.fieldId) : typed.entry(entry.id),
    },
    meta,
  );
  if (!created.ok) return created;
  let codeIssued = false;
  if (entry.status === 'final') {
    const finalised = await ctx.emit(
      RecordEntryFinalised,
      {
        entry_id: typed.entry(entry.id),
        lineage_id: typed.entry(entry.lineage_id),
        entry_type: entry.entry_type,
        ...(entry.engagement_id ? { engagement_id: typed.engagement(entry.engagement_id) } : {}),
        description_state: entry.description_state,
      },
      meta,
    );
    if (!finalised.ok) return finalised;
    if (entry.entry_type !== 'engagement' || entry.description_state === 'resolved') {
      const code = await issueVerifyCode(w, { type: 'record_entry', id: entry.id }, { now: ctx.now, holderName: spec.holderName });
      if (!code.ok && code.error.code !== RECORD_ERRORS.noActiveSigningKey.code) return code;
      codeIssued = code.ok;
    }
  }
  return ok({ entry, codeIssued });
}

export interface SupersedeSpec {
  readonly old: EntryRow;
  readonly facts: Record<string, unknown>;
  readonly recordDescriptionId: string | null;
  readonly descriptionState: EntryRow['description_state'];
  readonly endedOn?: string | null;
  readonly reason: 'challenge_outcome' | 'description_approved' | 'named_credit_changed' | 'appeal_remedy' | 'data_correction';
  readonly drId: string;
  readonly authorisedByDrId: string | null;
  readonly remedyId: string | null;
  readonly holderName: string | null;
}

/**
 * Supersedes a final entry (19 §3.1, REC-2): a new version in the same lineage, the old row `superseded`, the old
 * code `superseded` pointing at the new one. A code that cannot be re-issued (no active key) fails the supersession
 * rather than leave a valid code on a superseded version.
 */
export async function supersedeEntry(ctx: CommandContext, w: DbTransaction, spec: SupersedeSpec): Promise<Result<EntryRow>> {
  if (spec.old.status !== 'final') return fail(RECORD_ERRORS.entryNotFinal);
  const valid = validateFacts(spec.old.entry_type, spec.facts);
  if (!valid.ok) return fail({ ...RECORD_ERRORS.factsSchemaInvalid, details: { issues: valid.issues } });
  const id = newId(ctx);
  const next = await insertEntry(w, {
    id,
    lineageId: spec.old.lineage_id,
    versionNo: spec.old.version_no + 1,
    practitionerId: spec.old.practitioner_id,
    entryType: spec.old.entry_type,
    status: 'final',
    sourceType: spec.old.source_type,
    sourceId: spec.old.source_id,
    fieldId: spec.old.field_id,
    engagementId: spec.old.engagement_id,
    recordDescriptionId: spec.recordDescriptionId,
    descriptionState: spec.descriptionState,
    role: spec.old.role,
    startedOn: spec.old.started_on,
    endedOn: spec.endedOn === undefined ? spec.old.ended_on : spec.endedOn,
    facts: valid.facts,
    supersedesId: spec.old.id,
    supersedeReason: spec.reason,
    supersedeDrId: spec.drId,
  });
  if (!(await markSuperseded(w, spec.old.id, next.id))) return fail(RECORD_ERRORS.conflict);
  const oldCode = await findCodeForTarget(w, 'record_entry', spec.old.id);
  if (next.entry_type !== 'engagement' || next.description_state === 'resolved') {
    const code = await issueVerifyCode(w, { type: 'record_entry', id: next.id }, { now: ctx.now, holderName: spec.holderName });
    if (!code.ok) return code;
    if (oldCode && oldCode.status === 'valid') await supersedeCode(w, oldCode.id, code.value.id);
  }
  const emitted = await ctx.emit(
    RecordEntrySuperseded,
    {
      entry_id: typed.entry(next.id),
      superseded_id: typed.entry(spec.old.id),
      lineage_id: typed.entry(next.lineage_id),
      reason: spec.reason,
      ...(spec.remedyId ? { remedy_id: spec.remedyId } : {}),
      ...(spec.authorisedByDrId ? { authorised_by_dr_id: typed.dr(spec.authorisedByDrId) } : {}),
    },
    { aggregateId: next.id, subjectPractitionerId: next.practitioner_id, decisionRecordId: spec.drId },
  );
  if (!emitted.ok) return emitted;
  return ok(next);
}
