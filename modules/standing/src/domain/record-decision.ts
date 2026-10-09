/**
 * Pure part of the kernel command `standing.RecordDecision` (18 §4.1 step 2, §5.1): the guards the database does
 * not enforce (banned-word lint of the reasoning, the per-family minimum length parameter) and the mapping of the
 * kernel's `RecordDecisionInput` onto the argument of `standing.record_decision(jsonb)`. No I/O, no clock.
 */
import { lintBannedWords } from '@pantheons/lexicon';
import { reasonFamilyOf, toUuid, type ActorContext, type RecordDecisionInput, type SchemaName } from '@pantheons/kernel';
import { STANDING_ERRORS } from './errors';

/** Which command is recording (the DR's `producer_module` and `command_name`). */
export interface RecordingCommand {
  readonly module: SchemaName;
  readonly command: string;
}

export type GuardFailure = { readonly error: (typeof STANDING_ERRORS)[keyof typeof STANDING_ERRORS]; readonly details?: Record<string, unknown> };

/** Families whose reasoning is shown to the practitioner verbatim (E-41, E-43): the Standing wording rules apply. */
const STANDING_FAMILIES: ReadonlySet<string> = new Set(['RESTRICT', 'REVIEW', 'PROTECT', 'FRAUD', 'ENG-END', 'PAY-HOLD', 'CLOCK']);

/**
 * Banned-word lint of the reasoning (18 §4.1 step 2, `STANDING.BANNED_WORDS`). Practitioner wording applies when the
 * decision carries a practitioner-visible snapshot; Standing wording ("final") when the family reaches the
 * Standing pages. Staff-only decisions get the all-strings list.
 */
export function lintReasoning(input: Pick<RecordDecisionInput, 'action' | 'reasoning' | 'snapshot'>): GuardFailure | null {
  const family = reasonFamilyOf(input.action);
  const practitionerFacing = input.snapshot !== undefined;
  const findings = lintBannedWords(input.reasoning, {
    audience: practitionerFacing ? 'practitioner' : 'staff',
    standing: STANDING_FAMILIES.has(family),
  });
  if (findings.length === 0) return null;
  return { error: STANDING_ERRORS.bannedWords, details: { terms: [...new Set(findings.map((f) => f.termId))] } };
}

/**
 * `standing.reasoning_min_chars.<family>` (18 §2.2 `min_reasoning_chars` note). Parameter keys are lower-case
 * (`ck_config_parameters__key`), so the family is written lower-case with `_` for `-` (`ENG-END` → `eng_end`).
 * [decided in build]
 */
export function reasoningMinCharsKey(action: string): string {
  return `standing.reasoning_min_chars.${reasonFamilyOf(action).toLowerCase().replace(/-/g, '_')}`;
}

export function checkReasoningLength(reasoning: string, minChars: number | null): GuardFailure | null {
  if (minChars === null) return null;
  return reasoning.trim().length < minChars ? { error: STANDING_ERRORS.reasoningTooShort, details: { minimum: minChars } } : null;
}

/** `proposedByRule` is `<rule id>@<rule version>` (AP4); both parts are recorded or neither. */
export function parseProposedByRule(value: string | undefined): { id: string; version: string } | null | 'invalid' {
  if (value === undefined) return null;
  const at = value.lastIndexOf('@');
  if (at <= 0 || at === value.length - 1) return 'invalid';
  return { id: value.slice(0, at), version: value.slice(at + 1) };
}

const uuidOf = (v: string | undefined): string | null => (v === undefined ? null : toUuid(v));

/** The staff role recorded on the DR: only when it is unambiguous (one active role), otherwise not recorded. */
export function actorRoleOf(actor: ActorContext): string | null {
  return actor.kind === 'staff' && actor.staffRoles?.length === 1 ? (actor.staffRoles[0] ?? null) : null;
}

/** Builds the `standing.record_decision(jsonb)` argument (shape documented in 20261008200100). */
export function toKernelSqlInput(args: {
  input: RecordDecisionInput;
  actor: ActorContext;
  recording: RecordingCommand;
  commandExecutionId: string;
  release: string | null;
}): Record<string, unknown> | GuardFailure {
  const { input, actor, recording } = args;
  const rule = parseProposedByRule(input.proposedByRule);
  if (rule === 'invalid') return { error: STANDING_ERRORS.unknownAction, details: { field: 'proposedByRule', expected: '<id>@<version>' } };
  return {
    action: input.action,
    producerModule: recording.module,
    commandName: recording.command,
    commandExecutionId: toUuid(args.commandExecutionId),
    correlationId: toUuid(actor.correlationId),
    actor: {
      kind: actor.kind,
      userId: actor.userId,
      role: actorRoleOf(actor),
      fieldId: uuidOf(input.actorFieldId),
      systemJob: actor.kind === 'system' ? (actor.job ?? null) : null,
      apiKeyId: actor.kind === 'api_key' ? (actor.apiKeyId ?? null) : null,
    },
    reasonCode: input.reasonCode,
    reasoning: input.reasoning,
    locale: actor.locale.split('-')[0]?.toLowerCase() ?? 'en',
    evidence: (input.evidence ?? []).map((e) => ({
      evidenceItemId: toUuid(e.evidenceItemId),
      visible: e.visible,
      redactionReasonCode: e.redactionReasonCode ?? null,
      redactionNote: e.redactionNote ?? null,
    })),
    subject: { type: input.subject.type, id: toUuid(input.subject.id) },
    subjectPractitionerId: uuidOf(input.subjectPractitionerId),
    labOrgId: uuidOf(input.labOrgId),
    case: input.case ? { type: input.case.type, id: toUuid(input.case.id) } : null,
    secondApproverUserId: uuidOf(input.secondApproverUserId),
    commitments: input.commitments,
    snapshot: input.snapshot
      ? { templateVersionId: toUuid(input.snapshot.templateVersionId), channel: input.snapshot.channel, text: input.snapshot.text, sha256: input.snapshot.sha256 }
      : null,
    reviewRoute: input.reviewRoute ?? null,
    reversesDrId: uuidOf(input.reversesDrId),
    reversalKind: input.reversalKind ?? null,
    authorisedByDrId: uuidOf(input.authorisedByDrId),
    proposedByRule: rule,
    actorFieldId: uuidOf(input.actorFieldId),
    facts: input.facts ?? {},
    producerRelease: args.release,
  };
}

export function isGuardFailure(v: unknown): v is GuardFailure {
  return typeof v === 'object' && v !== null && 'error' in v && typeof (v as GuardFailure).error === 'object';
}
