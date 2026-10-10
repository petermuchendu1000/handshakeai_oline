/**
 * Queries Quality calls on other modules (16 §8, 35 R-070). Where the owner's contract (`@pantheons/contracts/<schema>`)
 * already declares the descriptor it is imported; where it does not yet, the descriptor is declared here with the
 * shape this module needs, named as the owner's document names it, and listed in the build report so the owner
 * adopts it. A query nobody registered returns `<MODULE>.QUERY_NOT_REGISTERED`; `callUpstream` turns that (and any
 * shape mismatch) into `QUALITY.UPSTREAM_SHAPE` / dependency errors, so commands fail closed (16 §8 "fail closed").
 */
import { err, kernelError, queryDescriptor, type AnyQueryDescriptor, type DbTransaction, type QueryCaller, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { GetProject as LabsProjectDescriptor, GetSow as LabsSowDescriptor, GetStandardVersion as LabsStandardVersionDescriptor } from '@pantheons/contracts/labs';
import { GetLevel as RecordLevelDescriptor } from '@pantheons/contracts/record';
import { ListReferralLinks as StaffingReferralDescriptor } from '@pantheons/contracts/staffing';

const uuid = z.uuid();
const instant = z.iso.datetime({ offset: true });

/**
 * 15 `GetSubmissionFacts` [requested from 15; 16 §4.1 step 2 needs author, field, tenant and purpose, which
 * `work.GetSubmissionForReview` (Referee-facing) does not carry]: the facts Quality samples and projects.
 */
export const WorkGetSubmissionFacts = queryDescriptor({
  name: 'work.GetSubmissionFacts',
  input: z.object({ submissionId: uuid }),
  output: z.object({
    submissionId: uuid,
    briefId: uuid,
    itemId: uuid,
    labOrgId: uuid.nullable(),
    projectId: uuid.nullable(),
    engagementId: uuid.nullable(),
    authorPractitionerId: uuid,
    fieldId: uuid,
    briefTypeCode: z.string(),
    purpose: z.string(),
    revisionNo: z.number().int().positive(),
    standardVersionId: uuid,
    submittedAt: instant,
    answers: z.record(z.string(), z.unknown()).nullable(),
    /** Characters in rationale and free-text answers (input to time_length_anomaly, 16 §4.10). */
    freeTextCharacters: z.number().int().nonnegative(),
    coAuthorPractitionerIds: z.array(uuid),
  }),
});

/*
 * 13, 19, 18 and 14 now publish their descriptors; Quality calls them through the adapters below, which map the
 * owner's shape to the facts this module needs (and fail closed on a missing registration or shape).
 */

/*
 * 11's published surface is used as 11 publishes it (the owner's shape wins):
 *   - pseudonyms: `profile.GetPseudonyms` already answers in batch, `practitioner_id -> code`, per audience scope.
 *     The earlier local `profile.GetPseudonymousProfile` descriptor here asked for a batch of a query that answers
 *     one code at a time, so every call failed the output parse and the workspace showed no pseudonym at all.
 *   - cohorts: `profile.GetCohortAttributes` answers field, sub-field, region group and practice setting. It carries
 *     no level: a level is 19's, and 19 publishes only `record.GetLevel` for one practitioner at a time, so a
 *     batch level cohort is not available (reported to 19; the fairness cohorts below use what 11 and 16 publish).
 */
export { GetPseudonyms as ProfileGetPseudonyms, GetCohortAttributes as ProfileGetCohortAttributes } from '@pantheons/contracts/profile';

export function isNotRegistered(code: string): boolean {
  return code.endsWith('.QUERY_NOT_REGISTERED');
}

/** Calls another module's query; a missing registration or failure is a dependency error (fail closed). */
export async function callUpstream<D extends AnyQueryDescriptor>(query: QueryCaller, tx: DbTransaction, descriptor: D, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>> {
  const result = await query(descriptor, tx, input);
  if (result.ok) {
    const parsed = descriptor.output.safeParse(result.value);
    if (!parsed.success) return err(kernelError('quality', 'dependencyUnavailable', { query: descriptor.name, reason: 'shape' }));
    return { ok: true, value: parsed.data as z.output<D['output']> };
  }
  if (isNotRegistered(result.error.code)) return err(kernelError('quality', 'dependencyUnavailable', { query: descriptor.name, reason: 'not_registered' }));
  return result;
}

/** Same, but a missing dependency is an absent value (lab sections that fail independently). */
export async function tryUpstream<D extends AnyQueryDescriptor>(query: QueryCaller, tx: DbTransaction, descriptor: D, input: z.input<D['input']>): Promise<z.output<D['output']> | null> {
  const r = await callUpstream(query, tx, descriptor, input);
  return r.ok ? r.value : null;
}

type Caller = { query: QueryCaller; tx: DbTransaction };

/** Clauses of a pinned Standard version (C3 clause check). */
export async function standardClauses(c: Caller, standardVersionId: string): Promise<Result<{ standardVersionId: string; projectId: string; contentSha256: string | null; clauses: { clauseId: string; number: string }[] }>> {
  const r = await callUpstream(c.query, c.tx, LabsStandardVersionDescriptor, { standardVersionId, headerOnly: false });
  if (!r.ok) return r;
  return { ok: true, value: { standardVersionId: r.value.standardVersionId, projectId: r.value.projectId, contentSha256: r.value.contentSha256, clauses: r.value.clauses.map((x) => ({ clauseId: x.clauseId, number: x.number })) } };
}

/** Phase, tenant and security tier of a project (16 §3.9, 21 §2.5). */
export async function projectFacts(c: Caller, projectId: string): Promise<Result<{ projectId: string; labOrgId: string; name: string; phase: string; securityTier: string; contentRetentionDays: number }>> {
  const r = await callUpstream(c.query, c.tx, LabsProjectDescriptor, { projectId });
  if (!r.ok) return r;
  const p = r.value.project;
  return { ok: true, value: { projectId: p.projectId, labOrgId: p.labOrgId, name: p.name, phase: p.phase, securityTier: p.securityTier, contentRetentionDays: p.contentRetentionDays } };
}

const exitCriterion = z.object({ key: z.string(), text: z.string(), metric: z.string(), op: z.enum(['gte', 'lte']), value: z.number() });

/**
 * Quality terms of the current SOW version: exit criteria and targets (16 §4.7, 21 §4.2). 13 publishes them inside
 * `version.terms` (`acceptance_criteria`, `agreement_target_bps`); an absent or unparseable criteria list is empty
 * (every pilot criterion then reads "not measurable", never "met").
 */
export async function sowQualityTerms(c: Caller, projectId: string): Promise<Result<{ sowVersionId: string; exitCriteria: z.infer<typeof exitCriterion>[]; agreementTargetBps: number | null; terms: Record<string, unknown> }>> {
  const r = await callUpstream(c.query, c.tx, LabsSowDescriptor, { projectId });
  if (!r.ok) return r;
  const terms = r.value.version.terms;
  const ac = (terms.acceptance_criteria ?? terms.acceptanceCriteria ?? {}) as Record<string, unknown>;
  const parsed = z.array(exitCriterion).safeParse(ac.exit_criteria ?? ac.exitCriteria ?? terms.exit_criteria ?? []);
  const target = terms.agreement_target_bps ?? terms.agreementTargetBps;
  return { ok: true, value: { sowVersionId: r.value.version.sowVersionId, exitCriteria: parsed.success ? parsed.data : [], agreementTargetBps: typeof target === 'number' ? target : null, terms } };
}

/** The practitioner's level in a field (C18). */
export async function fieldLevel(c: Caller, practitionerId: string, fieldId: string): Promise<Result<{ level: string | null }>> {
  const r = await callUpstream(c.query, c.tx, RecordLevelDescriptor, { practitionerId, fieldId });
  if (!r.ok) return r;
  return { ok: true, value: { level: r.value.field?.levelCode ?? null } };
}

/** Practitioners linked to this one by a referral, either direction (16 §4.2 conflicts). */
export async function referralPartners(c: Caller, practitionerId: string): Promise<Result<string[]>> {
  const r = await callUpstream(c.query, c.tx, StaffingReferralDescriptor, { practitionerId });
  if (!r.ok) return r;
  const out = new Set<string>();
  for (const p of r.value.pairs) {
    if (p.referrerPractitionerId === practitionerId) out.add(p.inviteePractitionerId);
    if (p.inviteePractitionerId === practitionerId) out.add(p.referrerPractitionerId);
  }
  return { ok: true, value: [...out] };
}
