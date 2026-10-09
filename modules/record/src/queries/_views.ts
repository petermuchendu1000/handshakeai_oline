/** View builders shared by 19's queries (19 §5.2): entry rows, the masthead and public entries. */
import type { RecordEntryView } from '@pantheons/contracts/record';
import type { DbTransaction, QueryContext } from '@pantheons/kernel';
import { isLevelCode, type LevelCode } from '../domain/levels';
import { listCodesForPractitioner, type CodeRow } from '../infra/codes';
import { findDescription, listAllVersions, listVisibilities, type DescriptionRow, type EntryRow } from '../infra/entries';
import { listCurrentLevels, listProgress } from '../infra/levels';
import { ProfileGetRecordHolder, ProfileGetTaxonomy, ProfileListRecordCredentials } from '../infra/upstream';
import { displayCode } from '../domain/verify';

export function codeView(c: CodeRow | undefined | null) {
  return c ? { code: displayCode(c.code), status: c.status, issuedAt: c.issued_at, fingerprint: c.fingerprint } : null;
}

export async function entryViews(tx: DbTransaction, practitionerId: string): Promise<{ views: RecordEntryView[]; current: EntryRow[]; codes: CodeRow[] }> {
  const all = await listAllVersions(tx, practitionerId);
  const current = all.filter((e) => e.status !== 'superseded');
  const visibilities = new Map((await listVisibilities(tx, practitionerId)).map((v) => [v.lineage_id, v]));
  const codes = await listCodesForPractitioner(tx, practitionerId);
  const codeOf = new Map(codes.filter((c) => c.target_type === 'record_entry').map((c) => [c.target_id, c]));
  const progress = await listProgress(tx, practitionerId);
  const challengeOpen = progress.some((p) => p.under_review_note === 'challenge_open');
  const descriptions = new Map<string, DescriptionRow | null>();
  const views: RecordEntryView[] = [];
  for (const e of current) {
    let d: DescriptionRow | null = null;
    if (e.record_description_id) {
      if (!descriptions.has(e.record_description_id)) descriptions.set(e.record_description_id, await findDescription(tx, e.record_description_id));
      d = descriptions.get(e.record_description_id) ?? null;
    }
    const v = visibilities.get(e.lineage_id);
    views.push({
      entryId: e.id,
      lineageId: e.lineage_id,
      versionNo: e.version_no,
      entryType: e.entry_type,
      status: e.status,
      title: d?.title ?? null,
      sectorLabel: d?.sector_label ?? (typeof e.facts['sector_label'] === 'string' ? (e.facts['sector_label'] as string) : null),
      clientDisplayName: d?.named_credit_allowed ? d.client_display_name : null,
      namedCreditAvailable: d?.named_credit_allowed ?? false,
      descriptionState: e.description_state,
      fieldId: e.field_id,
      role: e.role,
      startedOn: e.started_on,
      endedOn: e.ended_on,
      facts: e.facts,
      visibility: v?.visibility ?? 'private',
      showClientName: v?.show_client_name ?? false,
      showOutcomeReason: v?.show_outcome_reason ?? false,
      showHours: v?.show_hours ?? false,
      visibilityLockVersion: v?.lock_version ?? 0,
      underReview: e.entry_type === 'engagement' && e.status === 'final' && challengeOpen,
      verifyCode: codeView(codeOf.get(e.id)),
      finalisedAt: e.finalised_at,
      supersededVersions: all.filter((x) => x.lineage_id === e.lineage_id && x.status === 'superseded').length,
    });
  }
  return { views, current, codes };
}

export async function fieldLabels(ctx: Pick<QueryContext, 'query' | 'tx'>): Promise<Map<string, string>> {
  const t = await ctx.query(ProfileGetTaxonomy, ctx.tx, {});
  return new Map(t.ok ? t.value.fields.map((f) => [f.id, f.label]) : []);
}

export interface LevelLine {
  readonly field_id: string;
  readonly level_code: string;
  readonly since: string;
}

export async function masthead(ctx: Pick<QueryContext, 'query' | 'tx'>, practitionerId: string, recordRef: string, hidden: readonly string[], lastUpdated: string | null, publicView: boolean, levelLines?: readonly LevelLine[]) {
  const holder = await ctx.query(ProfileGetRecordHolder, ctx.tx, { practitionerIds: [practitionerId] });
  const creds = await ctx.query(ProfileListRecordCredentials, ctx.tx, { practitionerId });
  const levels: readonly LevelLine[] = levelLines ?? (await listCurrentLevels(ctx.tx, practitionerId));
  const labels = await fieldLabels(ctx);
  const head = levels[0];
  return {
    holderName: holder.ok ? (holder.value[0]?.verifiedName ?? null) : null,
    recordRef,
    headlineLevel: head && isLevelCode(head.level_code) ? (head.level_code as LevelCode) : null,
    fields: levels.filter((l) => isLevelCode(l.level_code)).map((l) => ({ fieldId: l.field_id, label: labels.get(l.field_id) ?? null, levelCode: l.level_code as LevelCode })),
    practitionerSince: levels.length > 0 ? levels.map((l) => l.since).sort()[0] ?? null : null,
    lastUpdated,
    credentials: creds.ok
      ? creds.value
          .filter((c) => !publicView || !hidden.includes(c.credentialId))
          .map((c) => ({
            credentialId: c.credentialId,
            typeLabel: c.typeLabel,
            issuerLabel: null,
            method: c.method,
            verifiedOn: c.verifiedOn,
            status: c.status,
            expiredOn: c.status === 'expired' ? c.activeUntil : null,
            hidden: hidden.includes(c.credentialId),
          }))
      : [],
    credentialsAvailable: creds.ok,
  };
}

/** Public projection of a resolver row (record.public_record / record.resolve_share_link). */
export function publicEntry(row: Record<string, unknown>) {
  const s = (k: string) => (typeof row[k] === 'string' ? (row[k] as string) : null);
  return {
    lineageId: (row['lineage_id'] ?? row['item_id']) as string,
    entryType: String(row['entry_type'] ?? 'engagement'),
    title: s('title'),
    sectorLabel: s('sector_label'),
    clientDisplayName: s('client_display_name'),
    startedOn: s('started_on'),
    endedOn: s('ended_on'),
    role: s('role'),
    facts: (row['facts'] as Record<string, unknown>) ?? {},
    verifyCode: s('verify_code') ? displayCode(s('verify_code') as string) : null,
  };
}
