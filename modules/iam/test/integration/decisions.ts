/**
 * The Decision Recorder module 10's integration tests see, built to be **no easier to satisfy than the real
 * one** (18's `createDecisionRecorder` plus `standing.record_decision`).
 *
 * A module's tests may not import another module's package (37 §13), so IAM cannot use 18's recorder. The
 * previous fake answered a bare `crypto.randomUUID()` and accepted every input, and that one difference hid a
 * live defect: a typed `dcr_…` went into a uuid column untranslated in production while the suite was green.
 * The fake answers the canonical typed id now — and this file closes the other half of the same hole, which is
 * that it accepted inputs the real recorder refuses.
 *
 * It enforces, in app code, what 18 enforces in app code:
 *   · `recordDecisionInputSchema` (the kernel's);
 *   · the banned-word lint of the reasoning, with 18's own audience rules.
 *
 * And `assertDecisionsWouldBeAccepted` then replays every recorded input against the **live catalogues** —
 * `standing.decision_action_types`, `standing.reason_codes`, `standing.decision_subject_types` — which is what
 * `standing.record_decision` checks in SQL. `withRollback` in `fixtures.ts` runs it after every test body, so a
 * command that records something 18 would refuse fails the suite here rather than in production.
 */
import { lintBannedWords } from '@pantheons/lexicon';
import { fail, formatTypedId, ok, recordDecisionInputSchema, reasonFamilyOf, type DecisionRecorder, type RecordDecisionInput } from '@pantheons/kernel';

/** 18's rule: these families reach the Standing pages, so the stricter "final" wording list applies. */
const STANDING_FAMILIES: ReadonlySet<string> = new Set(['RESTRICT', 'REVIEW', 'PROTECT', 'FRAUD', 'ENG-END', 'PAY-HOLD', 'CLOCK']);

export interface RecordedDecisionInput {
  readonly input: RecordDecisionInput;
  readonly decisionRecordId: string;
}

const recorded: RecordedDecisionInput[] = [];

export function recordedDecisions(): readonly RecordedDecisionInput[] {
  return recorded;
}

export function clearRecordedDecisions(): void {
  recorded.length = 0;
}

/**
 * The recorder itself. It answers the canonical **typed** id, exactly as `createDecisionRecorder` does, so a
 * command that forgets `toUuid` at its boundary fails here the way it fails in production.
 */
export const decisions: DecisionRecorder = {
  recordDecision: async (raw) => {
    const parsed = recordDecisionInputSchema.safeParse(raw);
    if (!parsed.success) {
      return fail({ code: 'STANDING.INPUT_INVALID', category: 'validation', details: { issues: parsed.error.issues.map((i) => i.path.join('.')) } });
    }
    const input = parsed.data as RecordDecisionInput;
    const findings = lintBannedWords(input.reasoning, {
      audience: input.snapshot !== undefined ? 'practitioner' : 'staff',
      standing: STANDING_FAMILIES.has(reasonFamilyOf(input.action)),
    });
    if (findings.length > 0) {
      return fail({ code: 'STANDING.BANNED_WORDS', category: 'validation', details: { terms: [...new Set(findings.map((f) => f.termId))] } });
    }
    const decisionRecordId = formatTypedId('dcr', crypto.randomUUID());
    recorded.push({ input, decisionRecordId });
    return ok({ decisionRecordId, ref: `DR-2026-10-11-${String(recorded.length).padStart(6, '0')}` });
  },
};

interface ActionTypeRow {
  action: string;
  allowed_families: string[];
  allowed_actor_kinds: string[];
  requires_second_approver: boolean;
  min_reasoning_chars: number;
  default_commitments: string[];
}

interface ReasonCodeRow {
  code: string;
  family: string;
  is_active: boolean;
  default_commitments: string[];
}

/** The catalogue 18 validates against, read once per process. */
export interface DecisionCatalogues {
  readonly actions: readonly ActionTypeRow[];
  readonly reasonCodes: readonly ReasonCodeRow[];
  readonly subjectTypes: readonly string[];
}

type CatalogueLoader = () => Promise<DecisionCatalogues>;

let cached: DecisionCatalogues | undefined;

/**
 * Loads the catalogues **outside** the test transaction, through the loader the fixtures give it. Outside,
 * because a test that asserts a write is refused (`access_grants` is append-only, so an `update` raises) leaves
 * its own transaction aborted, and a check that then read from it would fail with `25P02` and blame the wrong
 * thing. The catalogues are reference data that no test changes, so reading them once is also faster.
 */
export async function loadDecisionCatalogues(load: CatalogueLoader): Promise<DecisionCatalogues> {
  cached ??= await load();
  return cached;
}

/**
 * Replays what `standing.record_decision` checks in SQL. Anything it would refuse is thrown with the code 18
 * would answer, so the failure names the rule rather than "a test broke".
 */
export async function assertDecisionsWouldBeAccepted(load: CatalogueLoader, actorKind: string): Promise<void> {
  if (recorded.length === 0) return;
  const catalogues = await loadDecisionCatalogues(load);
  const problems: string[] = [];
  for (const { input } of recorded) {
    const action = catalogues.actions.find((a) => a.action === input.action);
    if (action === undefined) {
      problems.push(`STANDING.UNKNOWN_ACTION: ${input.action} is not in standing.decision_action_types`);
      continue;
    }
    if (!catalogues.subjectTypes.includes(input.subject.type)) {
      problems.push(`fk_decision_records__subject_type: subject type "${input.subject.type}" (${input.action}) is not in standing.decision_subject_types`);
    }
    /**
     * `reasonCode` is `FAMILY/code`, and this replay must split it exactly as the function does.
     *
     * It used to compare the WHOLE `reasonCode` against `reason_codes.code`, which is the bare code — so it
     * passed a bare `review_not_confirmed` (which `standing.record_decision` resolves to the family
     * `review_not_confirmed` and the EMPTY code, matching nothing) and refused the correct
     * `ACCESS/review_not_confirmed`. The gate asserted the opposite of the rule it claims to replay, which is
     * why a malformed reason code survived here. The function is
     * `20261008200100_standing_create_kernel_commands.sql` step 2: `split_part(reasonCode, '/', 1)` is the
     * family, `split_part(reasonCode, '/', 2)` the code, and the family must then be in the action's
     * `allowed_families`. Real Decision Records confirm the shape: `standing.decision_records.reason_code`
     * holds `COMMIT/owner_named` for a write whose input was `COMMIT/owner_named`.
     */
    const slash = input.reasonCode.indexOf('/');
    const family = slash < 0 ? '' : input.reasonCode.slice(0, slash);
    const bare = slash < 0 ? '' : input.reasonCode.slice(slash + 1);
    const code = catalogues.reasonCodes.find((c) => c.code === bare && c.family === family);
    if (code === undefined || !code.is_active) {
      problems.push(
        slash < 0
          ? `STANDING.REASON_CODE_NOT_CURRENT: "${input.reasonCode}" (${input.action}) is not FAMILY/code, so it resolves to the family "${input.reasonCode}" and the empty code and matches nothing`
          : `STANDING.REASON_CODE_NOT_CURRENT: "${input.reasonCode}" is not an active reason code (${input.action})`,
      );
    } else if (!action.allowed_families.includes(family)) {
      problems.push(`STANDING.REASON_CODE_FAMILY_MISMATCH: "${input.reasonCode}" is family ${family}, and ${input.action} allows ${action.allowed_families.join(', ')}`);
    }
    if (input.reasoning.trim().length < action.min_reasoning_chars) {
      problems.push(`STANDING.REASONING_TOO_SHORT: ${input.action} needs ${action.min_reasoning_chars} characters, got ${input.reasoning.trim().length}`);
    }
    if (!action.allowed_actor_kinds.includes(actorKind)) {
      problems.push(`STANDING.ACTOR_KIND_NOT_ALLOWED: ${actorKind} may not record ${input.action}`);
    }
    if (action.requires_second_approver && (input.secondApproverUserId ?? null) === null) {
      problems.push(`STANDING.SECOND_APPROVER_REQUIRED: ${input.action}`);
    }
    const required = new Set([...action.default_commitments, ...(code?.default_commitments ?? [])]);
    const given = new Set(input.commitments ?? []);
    if ([...required].some((c) => !given.has(c))) {
      problems.push(`STANDING.COMMITMENTS_REMOVED: ${input.action} must carry ${[...required].sort().join(',')}, got ${[...given].sort().join(',') || 'none'}`);
    }
  }
  if (problems.length > 0) {
    throw new Error(`The Decision Records this test wrote would be refused by standing.record_decision:\n  - ${problems.join('\n  - ')}`);
  }
}
