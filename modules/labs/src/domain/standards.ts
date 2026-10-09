/**
 * Standards under Rule Lock (13 §2.2 standards…standard_releases, §3.8–§3.10, §4.6, §4.7; C3, C1, D-44): the clause
 * body schema, structure validation, the content-hash input, change markers and diff, the approval rule bound to the
 * hash, and the release guards (grace, two-person, Legal for safety_urgent, refresher). Pure.
 */
import { z } from 'zod';
import { canonicalJson } from './canonical';
import { CLAUSE_KINDS, type ApproverSide, type ChangeType, type ClauseKind, type StandardVersionStatus } from './enums';

export const CLAUSE_BODY_SCHEMA_VERSION = 1;
export const SCORING_SCHEME_SCHEMA_VERSION = 1;

/** `ClauseBody` v1: normative spans, score options with descriptors, example refs (13 §2.2 standard_clauses.body). */
export const clauseBodySchema = z.object({
  normative: z.array(z.object({ level: z.enum(['must', 'should', 'may', 'note']), text: z.string().trim().min(1).max(4000) })).max(50).default([]),
  scoreOptions: z.array(z.object({ score: z.number().int().min(-100).max(100), descriptor: z.string().trim().min(1).max(1000) })).max(20).default([]),
  exampleRefs: z.array(z.object({ itemId: z.uuid(), verdict: z.string().max(200) })).max(20).default([]),
});
export type ClauseBody = z.infer<typeof clauseBodySchema>;

/** House default scoring scheme (D-62): integer scale with descriptors; labs may change it in a draft. */
export const scoringSchemeSchema = z.object({
  scale: z.array(z.number().int()).min(2).max(20).default([0, 1, 3, 5]),
  aggregation: z.enum(['sum', 'mean', 'min']).default('mean'),
  passThreshold: z.number().optional(),
});
export type ScoringScheme = z.infer<typeof scoringSchemeSchema>;
export const HOUSE_DEFAULT_SCORING_SCHEME: ScoringScheme = { scale: [0, 1, 3, 5], aggregation: 'mean' };

export interface ClauseForHash {
  readonly clauseKey: string;
  readonly number: string;
  readonly parentClauseKey: string | null;
  readonly kind: ClauseKind;
  readonly title: string;
  readonly body: unknown;
  readonly appliesToBriefTypes: readonly string[];
  readonly sortOrder: number;
}

/** Per-clause hash input (`body_sha256`, used for change markers and diffs). */
export function clauseHashInput(c: Pick<ClauseForHash, 'number' | 'kind' | 'title' | 'body' | 'appliesToBriefTypes' | 'parentClauseKey'>): string {
  return canonicalJson({
    applies_to_brief_types: [...c.appliesToBriefTypes].sort(),
    body: c.body,
    kind: c.kind,
    number: c.number,
    parent: c.parentClauseKey,
    title: c.title,
  });
}

/** Version hash input: the canonical clauses in order plus the scoring scheme (13 §2.2 content_sha256). */
export function versionHashInput(clauses: readonly ClauseForHash[], scoringScheme: unknown): string {
  const ordered = [...clauses].sort((a, b) => a.sortOrder - b.sortOrder || (a.clauseKey < b.clauseKey ? -1 : 1));
  return canonicalJson({
    clauses: ordered.map((c) => ({
      applies_to_brief_types: [...c.appliesToBriefTypes].sort(),
      body: c.body,
      clause_key: c.clauseKey,
      kind: c.kind,
      number: c.number,
      parent: c.parentClauseKey,
      title: c.title,
    })),
    scoring_scheme: scoringScheme,
  });
}

export type StructureProblem =
  | { kind: 'criterion_without_scores'; clauseKey: string }
  | { kind: 'duplicate_number'; number: string }
  | { kind: 'duplicate_key'; clauseKey: string }
  | { kind: 'unknown_parent'; clauseKey: string }
  | { kind: 'empty_version' }
  | { kind: 'invalid_body'; clauseKey: string };

/** SubmitStandardVersionForApproval structure check: every criterion has score options, numbers and keys unique. */
export function structureProblems(clauses: readonly ClauseForHash[]): StructureProblem[] {
  const out: StructureProblem[] = [];
  if (clauses.length === 0) out.push({ kind: 'empty_version' });
  const numbers = new Set<string>();
  const keys = new Set(clauses.map((c) => c.clauseKey));
  const seenKeys = new Set<string>();
  for (const c of clauses) {
    if (numbers.has(c.number)) out.push({ kind: 'duplicate_number', number: c.number });
    numbers.add(c.number);
    if (seenKeys.has(c.clauseKey)) out.push({ kind: 'duplicate_key', clauseKey: c.clauseKey });
    seenKeys.add(c.clauseKey);
    if (c.parentClauseKey !== null && !keys.has(c.parentClauseKey)) out.push({ kind: 'unknown_parent', clauseKey: c.clauseKey });
    const parsed = clauseBodySchema.safeParse(c.body);
    if (!parsed.success) out.push({ kind: 'invalid_body', clauseKey: c.clauseKey });
    else if (c.kind === 'criterion' && parsed.data.scoreOptions.length === 0) out.push({ kind: 'criterion_without_scores', clauseKey: c.clauseKey });
  }
  return out;
}

export type ChangeMarker = 'unchanged' | 'added' | 'modified';

/** Change markers against the base version's per-clause hashes (computed at submit). */
export function changeMarkers(current: readonly { clauseKey: string; bodySha256: string }[], base: readonly { clauseKey: string; bodySha256: string }[] | null): Map<string, ChangeMarker> {
  const prior = new Map((base ?? []).map((c) => [c.clauseKey, c.bodySha256]));
  return new Map(current.map((c) => [c.clauseKey, !prior.has(c.clauseKey) ? 'added' : prior.get(c.clauseKey) === c.bodySha256 ? 'unchanged' : 'modified']));
}

export type ClauseDiff = { clauseKey: string; change: 'added' | 'removed' | 'modified' | 'unchanged' };

export function diffClauses(before: readonly { clauseKey: string; bodySha256: string }[], after: readonly { clauseKey: string; bodySha256: string }[]): ClauseDiff[] {
  const prior = new Map(before.map((c) => [c.clauseKey, c.bodySha256]));
  const rows: ClauseDiff[] = after.map((c) => ({
    clauseKey: c.clauseKey,
    change: !prior.has(c.clauseKey) ? 'added' : prior.get(c.clauseKey) === c.bodySha256 ? 'unchanged' : 'modified',
  }));
  const afterKeys = new Set(after.map((c) => c.clauseKey));
  for (const c of before) if (!afterKeys.has(c.clauseKey)) rows.push({ clauseKey: c.clauseKey, change: 'removed' });
  return rows;
}

/** Proposed change type from the diff (13 §4.6 item 3): first version initial; scoring changes are threshold changes. */
export function proposeChangeType(hasBase: boolean, diff: readonly ClauseDiff[], scoringChanged: boolean): ChangeType {
  if (!hasBase) return 'initial';
  if (scoringChanged) return 'threshold_change';
  if (diff.some((d) => d.change === 'added' || d.change === 'removed')) return 'criterion_change';
  return 'clarification';
}

/** Next version label: `major.minor`; minor bumps for clarifications, major for every other change. */
export function nextVersionLabel(previous: string | null, changeType: ChangeType | null): string {
  if (previous === null) return '1.0';
  const [maj, min] = previous.split('.').map((p) => Number.parseInt(p, 10)) as [number, number];
  return changeType === 'clarification' || changeType === null ? `${maj}.${min + 1}` : `${maj + 1}.0`;
}

export interface ApprovalRow {
  readonly approverUserId: string;
  readonly approverSide: ApproverSide;
  readonly decision: 'approved' | 'changes_requested';
  readonly contentSha256: string;
}

/** L4 (D-44): approvals count only for the current hash; one lab side and one platform side, from different people. */
export function approvalState(rows: readonly ApprovalRow[], contentSha256: string | null): { lab: boolean; platform: boolean; legal: boolean; approvers: Set<string> } {
  const current = rows.filter((r) => contentSha256 !== null && r.contentSha256 === contentSha256 && r.decision === 'approved');
  const lab = current.filter((r) => r.approverSide === 'lab');
  const platform = current.filter((r) => r.approverSide === 'platform');
  const distinct = lab.some((l) => platform.some((p) => p.approverUserId !== l.approverUserId));
  return {
    lab: lab.length > 0,
    platform: platform.length > 0 && distinct,
    legal: current.some((r) => r.approverSide === 'legal'),
    approvers: new Set(current.map((r) => r.approverUserId)),
  };
}

export function bothSidesApproved(rows: readonly ApprovalRow[], contentSha256: string | null): boolean {
  const s = approvalState(rows, contentSha256);
  return s.lab && s.platform;
}

export type ReleaseProblem =
  | 'APPROVALS_MISSING'
  | 'GRACE_BELOW_MINIMUM'
  | 'SAME_PERSON_APPROVAL'
  | 'RETRAINING_MODULE_MISSING'
  | 'URGENT_REQUIRES_LEGAL'
  | 'REASON_LINT_FAILED'
  | 'SECOND_APPROVER_REQUIRED';

export interface ReleaseGuardInput {
  readonly changeType: ChangeType;
  readonly approvals: readonly ApprovalRow[];
  readonly contentSha256: string | null;
  readonly publishedAtMs: number;
  readonly effectiveAtMs: number;
  readonly graceEndsAtMs: number;
  /** Earliest effective instant from `C3.min_grace_days.<change_type>` on the contracting entity's calendar. */
  readonly minimumEffectiveAtMs: number;
  readonly publisherUserId: string;
  readonly secondApproverUserId: string | null;
  readonly legalApproverUserId: string | null;
  readonly versionAuthorUserId: string | null;
  /** An `initial` release with no placement or offer on any engagement using the Standard (14). */
  readonly initialWithoutPractitioners: boolean;
  readonly requiresRetraining: boolean;
  readonly refresherPublishedForVersion: boolean;
  readonly reasonLintFindings: number;
}

/** §4.6 step 5 guards; empty = publishable. */
export function releaseProblems(g: ReleaseGuardInput): ReleaseProblem[] {
  const out: ReleaseProblem[] = [];
  if (!bothSidesApproved(g.approvals, g.contentSha256)) out.push('APPROVALS_MISSING');
  const exemptFromGrace = g.changeType === 'initial' && g.initialWithoutPractitioners;
  if (!exemptFromGrace && g.effectiveAtMs < g.minimumEffectiveAtMs) out.push('GRACE_BELOW_MINIMUM');
  if (g.effectiveAtMs < g.publishedAtMs || g.graceEndsAtMs < g.effectiveAtMs) out.push('GRACE_BELOW_MINIMUM');
  const secondNeeded = !(g.changeType === 'initial' && g.initialWithoutPractitioners);
  if (secondNeeded && g.secondApproverUserId === null) out.push('SECOND_APPROVER_REQUIRED');
  if (
    g.secondApproverUserId !== null &&
    (g.secondApproverUserId === g.publisherUserId || (g.versionAuthorUserId !== null && g.secondApproverUserId === g.versionAuthorUserId))
  ) {
    out.push('SAME_PERSON_APPROVAL');
  }
  if (g.changeType === 'safety_urgent') {
    if (g.legalApproverUserId === null) out.push('URGENT_REQUIRES_LEGAL');
    else if (g.legalApproverUserId === g.publisherUserId || g.legalApproverUserId === g.secondApproverUserId) out.push('SAME_PERSON_APPROVAL');
  }
  if (g.requiresRetraining && !g.refresherPublishedForVersion) out.push('RETRAINING_MODULE_MISSING');
  if (g.reasonLintFindings > 0) out.push('REASON_LINT_FAILED');
  return out;
}

/** The parameter that sets the minimum grace for a change type (`C3.min_grace_days.<change_type>`). */
export function minGraceParameterKey(changeType: ChangeType): string {
  return `C3.min_grace_days.${changeType}`;
}

/** Version states from which content is immutable (L1) and states practitioners may read. */
export function versionIsEditable(status: StandardVersionStatus): boolean {
  return status === 'draft';
}
export function versionIsPractitionerVisible(status: StandardVersionStatus): boolean {
  return status === 'scheduled' || status === 'live' || status === 'superseded';
}

export const CLAUSE_KIND_ORDER: readonly ClauseKind[] = CLAUSE_KINDS;
