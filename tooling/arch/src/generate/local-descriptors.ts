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
 *
 * **11 October 2026: the remaining 21 were swept.** 19's six, 18's two and 13 of 12's 18 now import the owner's
 * descriptor, and the drifts they hid are named in the commits (`fix(vetting): …`, `fix(record,standing): …`).
 * The five entries left are **not** a backlog any more — none of them can be closed by importing, and each stays
 * for a reason recorded beside the descriptor itself:
 *
 * - `vetting|profile.GetVerificationStatus` — **deliberately narrower than the owner's.** 11's descriptor carries
 *   identity-verification detail (attempt counts, failure codes, handoff state, document country, manual-review
 *   reasons), the work-authorisation declaration and every background check; 12 reads the credential list only,
 *   and parses with a stripping `z.object` so the rest never crosses the boundary. Importing it would be a privacy
 *   regression of exactly the kind that got `ProfileGetWorkAuthorisation` reverted (ADR-0025, principle 4). The
 *   field names were wrong (`id`/`label`/`verifiedOn` for 11's `credentialId`/`typeLabel`/`verifiedAt`) and are
 *   fixed, so the narrowing is now narrowing rather than a silent re-parse failure.
 * - `vetting|standing.GetConflictExclusions` — 18 registers neither of the case types 12 decides on
 *   (`application`, `qualification_attempt`), so the owner cannot serve the call at all.
 * - `vetting|standing.GetDecisionRecord` — 18's DR card carries no actor user id by design (D-40); 12's
 *   append-only `decided_by` needs one.
 * - `vetting|quality.GetReviewOutcomesForAttempt` — 16's published query takes submission ids and answers a
 *   per-submission summary; 12 needs criterion bands by brief with the Referee.
 * - `vetting|quality.GetRefereeEligibilityForField` — 16's published query answers a count for a field, not
 *   whether a person is an eligible Referee in it.
 *
 * **What this file would need to say that in data.** It cannot today: one list, one meaning ("a drift we have not
 * got to yet"), and check 10 reads it only to downgrade an error to a warning. To hold the two cases apart it
 * would need a second exported list of **sanctioned** entries — narrow on purpose, or blocked on an owner gap —
 * each with its reason, which check 10 would report in its own category ("warning 10 upstream-descriptor-
 * sanctioned") and never ask to be imported; a sanctioned entry that disappears is then not a stale backlog row
 * but a resolved one. That is a change to `checks.ts` as much as to this file, so it is written down here rather
 * than invented: until it exists, the five rows above stay in this list and the warnings they raise are expected.
 */
export const KNOWN_LOCAL_UPSTREAM_DESCRIPTORS: readonly string[] = [
  'vetting|profile.GetVerificationStatus',
  'vetting|quality.GetRefereeEligibilityForField',
  'vetting|quality.GetReviewOutcomesForAttempt',
  'vetting|standing.GetConflictExclusions',
  'vetting|standing.GetDecisionRecord',
];
