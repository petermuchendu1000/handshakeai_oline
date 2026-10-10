/** Line construction shared by the accrual commands (17 §4.1, §4.7, §4.10, §5.1). */
import { ok, type CommandContext, type Result } from '@pantheons/kernel';
import { utcDateOf } from '../domain/schedule';
import type { LineType } from '../domain/types';
import { newId, type Tx } from '../infra/db';
import type { NewLine } from '../infra/lines';
import { accrueLine, openCycle, payFail, publishedVersion } from './_shared';

export interface SimpleLineSpec {
  readonly practitionerId: string;
  readonly lineType: LineType;
  readonly sourceType: NewLine['sourceType'];
  readonly sourceId: string;
  readonly revision?: number;
  readonly correctsLineId?: string | null;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly rateSource: NewLine['rateSource'];
  readonly rateCardId?: string | null;
  readonly rateMethodVersionId?: string | null;
  readonly rateMinor?: bigint | null;
  readonly rateUnit?: string | null;
  readonly loggedSeconds?: number | null;
  readonly paidSeconds?: number | null;
  readonly capSeconds?: number | null;
  readonly units?: number | null;
  readonly billableClass: NewLine['billableClass'];
  readonly explanationCode?: string | null;
  readonly decisionRecordId?: string | null;
  readonly fraudFindingId?: string | null;
  readonly placementId?: string | null;
  readonly engagementId?: string | null;
  readonly projectId?: string | null;
  readonly labOrgId?: string | null;
  readonly briefId?: string | null;
  readonly fieldId?: string | null;
  readonly level?: string | null;
  readonly workDateOn?: string | null;
  readonly baseLineId?: string | null;
  readonly estimateMinSeconds?: number | null;
  readonly estimateMaxSeconds?: number | null;
}

/** Builds and accrues one accepted (or submitted) line in the open cycle with the published method of record. */
export async function accrueSimple(ctx: CommandContext, w: Tx, spec: SimpleLineSpec, first: 'accepted' | 'submitted' = 'accepted', causeEventId: string | null = null): Promise<Result<{ id: string; created: boolean; line: NewLine }>> {
  const cycle = await openCycle(w);
  if (cycle === null) return payFail('noOpenCycle');
  let versionId = spec.rateMethodVersionId ?? null;
  if (versionId === null) {
    const v = await publishedVersion(w, ctx.now);
    if (v === null) return payFail('methodNotPublished');
    versionId = v.id;
  }
  const line: NewLine = {
    id: newId(ctx.now), practitionerId: spec.practitionerId, lineType: spec.lineType, direction: spec.lineType === 'adjustment_debit' ? 'debit' : 'credit',
    sourceType: spec.sourceType, sourceId: spec.sourceId, revision: spec.revision ?? 0, correctsLineId: spec.correctsLineId ?? null, cycleId: cycle.id,
    workDateOn: spec.workDateOn ?? utcDateOf(ctx.now), placementId: spec.placementId ?? null, engagementId: spec.engagementId ?? null,
    projectId: spec.projectId ?? null, labOrgId: spec.labOrgId ?? null, briefId: spec.briefId ?? null, fieldId: spec.fieldId ?? null, level: spec.level ?? null,
    rateSource: spec.rateSource, rateCardId: spec.rateCardId ?? null, rateMethodVersionId: versionId, rateMinor: spec.rateMinor ?? null,
    rateUnit: spec.rateUnit ?? null, loggedSeconds: spec.loggedSeconds ?? null, paidSeconds: spec.paidSeconds ?? null, capSeconds: spec.capSeconds ?? null,
    estimateMinSeconds: spec.estimateMinSeconds ?? null, estimateMaxSeconds: spec.estimateMaxSeconds ?? null, units: spec.units ?? null, premiumBps: null,
    baseLineId: spec.baseLineId ?? null, amountMinor: spec.amountMinor, currency: spec.currency, billableClass: spec.billableClass,
    explanationCode: spec.explanationCode ?? null, decisionRecordId: spec.decisionRecordId ?? null, fraudFindingId: spec.fraudFindingId ?? null,
  };
  const r = await accrueLine(ctx, w, line, first, { causeEventId, cutoffAt: cycle.cutoffAt });
  if (!r.ok) return r;
  return ok({ ...r.value, line: { ...line, id: r.value.id } });
}
