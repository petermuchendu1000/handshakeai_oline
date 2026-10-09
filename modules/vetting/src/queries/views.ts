/**
 * View builders shared by the vetting queries: checklist rows as the pages read them, band labels, decision cards
 * (owner view through `my_decisions_v`, D-40) and criterion reasons (texts read through RLS as the caller).
 */
import type { QueryContext } from '@pantheons/kernel';
import type { ChecklistStepView } from '@pantheons/contracts/vetting';
import type { z } from 'zod';
import type { DecisionView } from '@pantheons/contracts/vetting';
import type { StepRow } from '../infra/applications-repo';
import { decisionsOf, myDecisions } from '../infra/decisions-repo';
import { getBandSchemesByIds, getVersionsByIds, listQualifications, type VersionRow } from '../infra/qualifications-repo';
import { readTexts } from '../infra/texts';
import { callUpstream, GetTaxonomy } from '../infra/upstream';
import type { Band } from '../domain/schemas';

export async function taxonomyLabels(ctx: Pick<QueryContext, 'query' | 'tx'>): Promise<Map<string, string>> {
  const t = await callUpstream(ctx.query, ctx.tx, GetTaxonomy, {});
  return t.available ? new Map(t.value.fields.map((f) => [f.id, f.label])) : new Map();
}

export async function stepViews(ctx: Pick<QueryContext, 'tx'>, steps: readonly StepRow[]): Promise<z.input<typeof ChecklistStepView>[]> {
  const qualIds = [...new Set(steps.filter((s) => s.subjectType === 'qualification' && s.subjectId).map((s) => s.subjectId as string))];
  const names = qualIds.length > 0 ? new Map((await listQualifications(ctx.tx, { ids: qualIds })).map((q) => [q.id, q.name])) : new Map<string, string>();
  return steps.map((s) => ({
    stepId: s.id,
    kind: s.kind,
    groupKey: s.groupKey,
    requirement: s.requirement,
    status: s.status,
    lockReasonKey: s.lockReason,
    isPaid: s.isPaid,
    payRate: s.payRateMinor !== null && s.payRateCurrency !== null ? { minor: s.payRateMinor.toString(), currency: s.payRateCurrency, unit: 'hour' as const } : null,
    estimateMinSeconds: s.estimateMinSeconds,
    estimateMaxSeconds: s.estimateMaxSeconds,
    subjectId: s.subjectId,
    subjectName: s.subjectId ? (names.get(s.subjectId) ?? null) : null,
    reusedDoneAt: s.reusedDoneAt,
    doneAt: s.doneAt,
    waitingDetailKey: s.waitingDetailKey,
    c1ThresholdSeconds: s.c1ThresholdSeconds,
  }));
}

export function bandLabel(bands: readonly Band[], code: string | null): string | null {
  if (code === null) return null;
  return bands.find((b) => b.code === code)?.practitioner_label ?? null;
}

export function bandList(bands: readonly Band[]): { code: string; label: string; rank: number }[] {
  return [...bands].sort((a, b) => a.rank - b.rank).map((b) => ({ code: b.code, label: b.practitioner_label, rank: b.rank }));
}

export async function bandsForVersions(ctx: Pick<QueryContext, 'tx'>, versionIds: readonly string[]): Promise<{ versions: Map<string, VersionRow>; bands: (versionId: string) => Band[] }> {
  const versions = await getVersionsByIds(ctx.tx, versionIds);
  const schemes = await getBandSchemesByIds(ctx.tx, [...versions.values()].map((v) => v.bandSchemeId));
  return { versions, bands: (versionId) => schemes.get(versions.get(versionId)?.bandSchemeId ?? '')?.bands ?? [] };
}

/**
 * Decision cards for applications: the owner reads `my_decisions_v` (role label only, D-40); system and staff read
 * the base table under their own RLS. Texts ("what would change") are read as the caller.
 */
export async function decisionCards(ctx: Pick<QueryContext, 'tx' | 'actor'>, applicationIds: readonly string[], bandLabels: (code: string | null) => string | null): Promise<Map<string, z.input<typeof DecisionView>[]>> {
  const out = new Map<string, z.input<typeof DecisionView>[]>();
  if (applicationIds.length === 0) return out;
  const rows =
    ctx.actor.kind === 'practitioner'
      ? await myDecisions(ctx.tx, applicationIds)
      : (await Promise.all(applicationIds.map((id) => decisionsOf(ctx.tx, id)))).flat();
  const texts = await readTexts(ctx.tx, rows.map((r) => r.whatWouldChangeSha256));
  for (const r of rows) {
    const list = out.get(r.applicationId) ?? [];
    list.push({
      decisionId: r.id,
      outcome: r.outcome,
      reasonCode: r.reasonCode,
      bandCode: r.bandCode,
      bandLabel: bandLabels(r.bandCode),
      whatWouldChange: r.whatWouldChangeSha256 ? (texts.get(r.whatWouldChangeSha256) ?? null) : null,
      decidedByRoleLabel: r.decidedByRoleLabel,
      reviewRoute: r.reviewRoute,
      reviewDeadlineOn: r.reviewDeadlineOn,
      reapplyAvailableOn: r.reapplyAvailableOn,
      decisionRecordId: r.decisionRecordId,
      cause: r.cause,
      issuedAt: r.issuedAt,
    });
    out.set(r.applicationId, list);
  }
  return out;
}

export const isStaffActor = (ctx: Pick<QueryContext, 'actor'>) => ctx.actor.kind === 'staff';
export const isOwnerActor = (ctx: Pick<QueryContext, 'actor'>) => ctx.actor.kind === 'practitioner';
