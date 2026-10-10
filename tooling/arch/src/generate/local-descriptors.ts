/**
 * Local upstream query descriptors as data, for check 10: which modules declare a descriptor for a query another
 * module owns, and whether that owner publishes one in `@pantheons/contracts/<owner>`.
 *
 * The query registry resolves a call **by name** and validates the answer against the **owner's** descriptor
 * (`QueryRegistry.caller` → `executeQuery`, `packages/kernel/src/query.ts`). A caller's own descriptor is therefore
 * never checked against anything: it only decides the static type the caller sees. A local descriptor that disagrees
 * with the owner's is a compile-time fiction — `tsc` is happy, the call succeeds, and the caller reads fields the
 * owner never returned (`undefined` behind a non-optional type) or re-parses the owner's answer against its own
 * shape and silently treats a healthy owner as unavailable. This class has surfaced three times (17's
 * `staffing.GetPlacementTerms` / `record.GetLevel`, 16's profile descriptors, 12/19/25's drifted mirrors), so it is
 * checked in the module graph rather than left to review.
 *
 * R-021: modules never import each other, so the only honest way to share a query shape is the owner's descriptor in
 * `@pantheons/contracts/<owner>/descriptors.ts`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { MODULES, REPO_ROOT } from '../docs.js';

/** `export const X = queryDescriptor({ name: '<schema>.<Name>' …` — the only way a descriptor is declared. */
const DESCRIPTOR_NAME = /queryDescriptor\(\s*\{[^}]*?name:\s*'([a-z]+\.[A-Z][A-Za-z0-9]*)'/g;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (entry.endsWith('.ts')) out.push(path);
  }
  return out;
}

/** Every query name `packages/contracts/src/<schema>/descriptors.ts` publishes a typed descriptor for. */
export function publishedQueryDescriptors(): Set<string> {
  const out = new Set<string>();
  const root = join(REPO_ROOT, 'packages/contracts/src');
  for (const entry of readdirSync(root)) {
    const file = join(root, entry, 'descriptors.ts');
    let source: string;
    try {
      source = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const hit of source.matchAll(DESCRIPTOR_NAME)) out.add(hit[1] as string);
  }
  return out;
}

export interface LocalDescriptor {
  /** The module declaring it (the caller). */
  readonly module: string;
  /** The query name, e.g. `staffing.GetPlacementTerms`. */
  readonly name: string;
  /** The owning schema the name resolves to. */
  readonly owner: string;
  /** Repository-relative path of the file that declares it. */
  readonly file: string;
}

/**
 * Every `queryDescriptor({ name: '<other>.<Query>' … })` a module declares for a query it does not own, wherever in
 * `modules/<m>/src` it sits (`infra/upstream.ts` by convention, but the class also hides in `queries/`,
 * `subscribers.ts` and command files).
 */
export function localUpstreamDescriptors(): LocalDescriptor[] {
  const out: LocalDescriptor[] = [];
  for (const m of MODULES) {
    const dir = join(REPO_ROOT, `modules/${m.schema}/src`);
    for (const file of sourceFiles(dir)) {
      for (const hit of readFileSync(file, 'utf8').matchAll(DESCRIPTOR_NAME)) {
        const name = hit[1] as string;
        const owner = name.split('.')[0] as string;
        if (owner === m.schema) continue;
        out.push({ module: m.schema, name, owner, file: file.slice(REPO_ROOT.length).replace(/^[/\\]+/, '') });
      }
    }
  }
  return out;
}

/**
 * The local upstream descriptors that existed when check 10 was written, as a **shrinking backlog**: each is a real
 * drift risk whose owner module was being worked on by someone else at the time, so the check reports it as a
 * warning instead of failing the build. It is never added to — a new local descriptor for a published query is an
 * error — and an entry is deleted the moment the module imports the owner's descriptor (a stale entry is itself a
 * warning, so deleting a drift never breaks the build).
 *
 * Every entry below was compared field by field against the owner's contract on 10 October 2026; the drifts are
 * listed in the audit that introduced this check. The worst of them are silent: vetting's `profile.GetReusableSteps`
 * (owner answers an array, the local shape an object) and vetting's `comms.RenderPractitionerNotice` and
 * `standing.GetDecisionRecord` (the local input keys are not the owner's, so every call is INPUT_INVALID).
 *
 * Resolved and removed: record's `labs.GetEngagementTerms` (`clientNameDisclosure` had two values where 13 answers
 * three, so for `withheld` and `after_contract` the output parse failed and 13 read as unavailable — C15/C20) and
 * record's `standing.GetReviewableDecision` (a flat `appealOpen` the owner's output has no field for). 19 now
 * imports 13's contract and derives `labOrgId`, `standardVersionLabels` and `fieldLabel` from what 13 and 11
 * publish; the dead `GetReviewableDecision` restatement is deleted.
 */
export const KNOWN_LOCAL_UPSTREAM_DESCRIPTORS: readonly string[] = [
  'record|iam.ListDeclaredConflicts',
  'record|iam.ListStaffWithRole',
  'record|pay.GetPublicPaySheet',
  'record|profile.GetRecordHolder',
  'record|staffing.GetPanelField',
  'record|standing.GetActiveRestrictions',
  'staffing|content.GetLegalDocumentText',
  'staffing|content.GetPublishedEntry',
  'staffing|iam.ListEligibleStaff',
  'staffing|labs.GetEngagementTerms',
  'staffing|labs.GetProject',
  'staffing|labs.ListDemandSchedule',
  'staffing|labs.ListEngagementListings',
  'staffing|pay.CalculateWindDown',
  'staffing|pay.GetPayOwed',
  'staffing|pay.GetPayeeReadiness',
  'staffing|pay.GetRateCard',
  'staffing|pay.GetReferenceFxRate',
  'staffing|quality.CountAcceptedSubmissions',
  'standing|iam.GetReportingLine',
  'standing|iam.ListDeclaredConflicts',
  'vetting|comms.RenderPractitionerNotice',
  'vetting|content.GetLegalDocument',
  'vetting|iam.GetContactEmailHash',
  'vetting|labs.GetEngagementTerms',
  'vetting|labs.GetStandardVersion',
  'vetting|pay.GetRateCard',
  'vetting|profile.GetProfile',
  'vetting|profile.GetReusableSteps',
  'vetting|profile.GetTaxonomy',
  'vetting|profile.GetVerificationStatus',
  'vetting|quality.GetRefereeEligibilityForField',
  'vetting|quality.GetReviewOutcomesForAttempt',
  'vetting|staffing.GetPanelCapacity',
  'vetting|staffing.GetPanelOutlook',
  'vetting|standing.GetConflictExclusions',
  'vetting|standing.GetDecisionRecord',
  'vetting|standing.GetStandingStatus',
  'vetting|standing.ListReasonCodes',
  'vetting|work.GetQualificationRun',
];
