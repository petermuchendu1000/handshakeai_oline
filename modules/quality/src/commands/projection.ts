/**
 * Rating-observation projection (16 §4.1 step 7, §4.8.2, §4.8.3): one row per unit of a verdict.
 */
import type { BriefType } from '../domain/agreement';
import { ratingUnits, verdictAnswersV1 } from '../domain/verdict';
import type { NewObservation } from '../infra/assessments';

export interface ProjectionSource {
  readonly labOrgId: string | null;
  readonly projectId: string | null;
  readonly engagementId: string | null;
  readonly itemId: string;
  readonly briefType: BriefType;
  readonly purpose: string;
  readonly standardVersionId: string;
  readonly fieldId: string;
  readonly raterPractitionerId: string | null;
  readonly raterRole: 'author' | 'referee' | 'double_blind_referee' | 'adjudicator' | 'ceiling_rater' | 'lab_reference';
  readonly sourceType: 'submission' | 'review' | 'adjudication' | 'gold_reference';
  readonly sourceId: string;
  readonly revisionNo: number | null;
  readonly isIndependent: boolean;
  readonly observedAt: string;
}

/** Observations for an answers object; unknown shapes yield none (never a guessed value). */
export function project(source: ProjectionSource, answers: unknown): NewObservation[] {
  const parsed = verdictAnswersV1.safeParse(answers ?? {});
  if (!parsed.success) return [];
  const isFirst = source.sourceType === 'submission' && source.revisionNo === 1;
  return ratingUnits(source.briefType, parsed.data).map((u) => ({
    labOrgId: source.labOrgId,
    projectId: source.projectId,
    engagementId: source.engagementId,
    itemId: source.itemId,
    unitKey: u.unitKey,
    scaleKind: u.scaleKind,
    scaleKey: u.scaleKey,
    valueNum: u.scaleKind === 'nominal' ? null : Number(u.value),
    valueCat: u.scaleKind === 'nominal' ? String(u.value) : null,
    raterPractitionerId: source.raterPractitionerId,
    raterRole: source.raterRole,
    sourceType: source.sourceType,
    sourceId: source.sourceId,
    submissionRevisionNo: source.sourceType === 'submission' ? source.revisionNo : null,
    isFirstRevision: isFirst,
    isFinal: false,
    isIndependent: source.isIndependent && (source.sourceType !== 'submission' || isFirst),
    purpose: source.purpose,
    standardVersionId: source.standardVersionId,
    fieldId: source.fieldId,
    briefType: source.briefType,
    clauseId: u.clauseId,
    observedAt: source.observedAt,
  }));
}
