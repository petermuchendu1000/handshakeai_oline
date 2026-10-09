/**
 * Queries Quality calls on other modules (16 §8, 35 R-070). Where the owner's contract (`@pantheons/contracts/<schema>`)
 * already declares the descriptor it is imported; where it does not yet, the descriptor is declared here with the
 * shape this module needs, named as the owner's document names it, and listed in the build report so the owner
 * adopts it. A query nobody registered returns `<MODULE>.QUERY_NOT_REGISTERED`; `callUpstream` turns that (and any
 * shape mismatch) into `QUALITY.UPSTREAM_SHAPE` / dependency errors, so commands fail closed (16 §8 "fail closed").
 */
import { err, kernelError, queryDescriptor, type AnyQueryDescriptor, type DbTransaction, type QueryCaller, type Result } from '@pantheons/kernel';
import { z } from 'zod';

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

/** 13 `GetStandardVersion` [shape requested]: the clauses of a pinned version (C3 clause check). */
export const LabsGetStandardVersion = queryDescriptor({
  name: 'labs.GetStandardVersion',
  input: z.object({ standardVersionId: uuid }),
  output: z.object({
    standardVersionId: uuid,
    versionLabel: z.string(),
    contentSha256: z.string(),
    clauses: z.array(z.object({ clauseId: uuid, number: z.string(), title: z.string() })),
  }),
});

/** 13 `GetProject` [shape requested]: phase, security tier and retention (16 §3.9, 21 §2.5). */
export const LabsGetProject = queryDescriptor({
  name: 'labs.GetProject',
  input: z.object({ projectId: uuid }),
  output: z.object({
    projectId: uuid,
    labOrgId: uuid,
    name: z.string(),
    phase: z.string(),
    securityTier: z.enum(['standard', 'restricted']),
    fieldId: uuid.nullable(),
  }),
});

/** 13 `GetSow` [shape requested]: quality targets and exit criteria (16 §4.7, 21 §4.2). */
export const LabsGetSow = queryDescriptor({
  name: 'labs.GetSow',
  input: z.object({ projectId: uuid }),
  output: z.object({
    sowVersionId: uuid,
    exitCriteria: z.array(z.object({ key: z.string(), text: z.string(), metric: z.string(), op: z.enum(['gte', 'lte']), value: z.number() })),
    agreementTarget: z.object({ kind: z.enum(['absolute', 'ceiling_fraction']), bps: z.number().int() }).nullable(),
    goldAccuracyTargetBps: z.number().int().nullable(),
  }),
});

/** 19 `GetLevel` [shape requested] (C18). */
export const RecordGetLevel = queryDescriptor({
  name: 'record.GetLevel',
  input: z.object({ practitionerId: uuid, fieldId: uuid }),
  output: z.object({ level: z.enum(['practitioner', 'senior', 'referee', 'standards_author', 'panel_lead']).nullable() }),
});

/** 11 `GetPseudonymousProfile` batch [shape requested]: per-tenant pseudonyms (C15, X10). */
export const ProfileGetPseudonyms = queryDescriptor({
  name: 'profile.GetPseudonymousProfile',
  input: z.object({ labOrgId: uuid.nullable(), practitionerIds: z.array(uuid).max(500) }),
  output: z.array(z.object({ practitionerId: uuid, pseudonym: z.string(), level: z.string().nullable() })),
});

/** 18 `GetConflictExclusions` [shape requested] (35 R-085). */
export const StandingGetConflictExclusions = queryDescriptor({
  name: 'standing.GetConflictExclusions',
  input: z.object({ caseType: z.string(), caseId: uuid, subjectPractitionerId: uuid }),
  output: z.array(z.object({ practitionerId: uuid, rule: z.string() })),
});

/** 14 `ListReferralLinks` [shape requested] (16 §4.2 conflicts). */
export const StaffingListReferralLinks = queryDescriptor({
  name: 'staffing.ListReferralLinks',
  input: z.object({ practitionerId: uuid }),
  output: z.array(z.object({ practitionerId: uuid })),
});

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
